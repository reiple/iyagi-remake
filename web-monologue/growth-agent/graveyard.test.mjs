import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { id, roomKey } from "./growth.mjs";
import { graveyard, Path, summit, zones } from "./routes.mjs";
import { lapRoute, world } from "./graveyard.fixture.mjs";

// 에이전트 본체를 별도 프로세스로 실행한다. fixture가 fetch를 바꾸므로
// 웹 모노로그나 게임 서버에는 요청이 나가지 않는다.
function runAgent(scenario, { trial = "1", memory } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "growth-graveyard-"));
  const state = path.join(dir, "growth.json");
  fs.writeFileSync(
    state,
    JSON.stringify(
      memory ?? {
        id,
        initialized: true,
        script: summit,
        hit: { damage: 9000, samples: 3 },
        rates: { 산촌: { gained: 2_510_000, elapsedMs: 3_600_000 } },
        missions: Object.fromEntries(
          [1, 2, 3, 4, 5].map((n) => ["1-" + n, "완료"]),
        ),
      },
    ),
  );
  fs.writeFileSync(path.join(dir, "agent.json"), '{"events":[]}');
  const env = {
    ...process.env,
    ACTIVE: "1",
    MIN_XP: "50000",
    MOUNTAIN_TRIAL: "0",
    STATUS_DIR: dir,
    GRAVEYARD_SCENARIO: JSON.stringify(scenario),
  };
  if (trial === null) delete env.GRAVEYARD_TRIAL;
  else env.GRAVEYARD_TRIAL = trial;
  try {
    const out = execFileSync(
      process.execPath,
      ["--import", "./graveyard.fixture.mjs", "growth.mjs"],
      {
        cwd: path.dirname(fileURLToPath(import.meta.url)),
        encoding: "utf8",
        timeout: 60000,
        maxBuffer: 64 * 1024 * 1024,
        env,
      },
    );
    const memory = JSON.parse(fs.readFileSync(state, "utf8"));
    return {
      ...JSON.parse(out.split("RESULT ")[1]),
      out: out.split("RESULT ")[0],
      memory,
      result: memory.trial?.result,
      snapshot: JSON.parse(fs.readFileSync(path.join(dir, "agent.json"), "utf8")),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const there = zones[graveyard].outward;
const opposite = { 북: "남", 남: "북", 서: "동", 동: "서", 나가는길: "광장" };
const inverse = (dirs) => dirs.toReversed().map((dir) => opposite[dir]);
const toSummit = ["시작 산촌"];
// 산촌에서 광장까지 온 뒤의 명령만 본다.
const afterSummit = (sent) => sent.slice(1 + zones[summit].outward.length);
const isMove = (cmd) => /^(?:동|서|남|북|나가는길|광장|밖|시작 .*)$/.test(cmd);

test("묘지의 가는 길과 마지막 방 번호가 원본과 같다", () => {
  assert.deepEqual(there, lapRoute[0]);
  assert.equal(lapRoute.length - 1, zones[graveyard].last);
});

test("왕복 확인 뒤 한 바퀴만 돌고 검증한 길로 돌아와 산촌을 재개한다", () => {
  const r = runAgent({ minutes: 60 });
  const lap = lapRoute.flat();
  assert.deepEqual(
    afterSummit(r.sent).filter(isMove),
    [
      ...there,
      ...inverse(there),
      "시작 묘지",
      ...lap,
      // 가짜 지도에서는 마지막 방이 1번 방과 같다. 거기서 북쪽이 가는 길의 끝이다.
      ...inverse([...there, "남"]),
      ...toSummit,
    ],
    r.out,
  );
  assert.deepEqual(r.runs, [
    [graveyard, true],
    [summit, false],
  ]);
  const { result } = r;
  assert.equal(result.complete, true);
  assert.equal(result.home, true);
  assert.equal(result.reason, null);
  assert.equal(result.returned, "검증한 길");
  assert.equal(result.room, "1회차 40/40");
  assert(result.kills > 30);
  assert.equal(result.xp, result.kills * 10_000);
  assert(result.minutes > 1 && result.minutes < result.totalMinutes);
  assert.equal(
    result.xpPerHour,
    Math.round((result.xp * 60) / result.minutes),
  );
  assert(Math.abs(result.summitXpPerHour - 2_510_000) < 10_000);
  assert.deepEqual(result.mobs, ["무덤귀신"]);
  assert.deepEqual(result.damage, {
    count: result.kills,
    average: 9000,
    min: 9000,
    max: 9000,
  });
  assert.equal(result.lowHp, 2860);
  assert(result.lowMp < 3950);
  assert.equal(result.missed, false);
  assert.deepEqual(r.snapshot.trial.result, result);
  assert.match(r.out, /묘지 시험 결과/);
  assert.match(r.out, /묘지 한 바퀴 완료 · 광장 복귀 확인/);
});

test("환경변수를 주지 않거나 0이면 묘지에 가지 않고, 같은 번호는 한 번만 한다", () => {
  for (const trial of [null, "", "0"]) {
    const off = runAgent({ minutes: 40 }, { trial });
    assert.deepEqual(off.sent, [], off.out);
    assert.equal(off.memory.trial, undefined);
  }
  const once = runAgent({ minutes: 120 });
  assert.equal(once.runs.filter(([name]) => name === graveyard).length, 1);
  // 에이전트를 다시 시작해도 저장된 번호와 같으면 반복하지 않는다.
  const again = runAgent({ minutes: 60, saved: once.saved }, { memory: once.memory });
  assert.equal(again.runs.length, once.runs.length, again.out);
  assert.deepEqual(again.sent, once.sent);
  const compose = fs.readFileSync(new URL("./compose.yaml", import.meta.url), "utf8");
  assert.match(compose, /GRAVEYARD_TRIAL:-0/);
  const dockerfile = fs.readFileSync(new URL("./Dockerfile", import.meta.url), "utf8");
  assert.match(dockerfile, /trial\.mjs/);
});

test("능력치가 모자라거나 웹 모노로그가 한 바퀴 실행을 모르면 시작하지 않는다", () => {
  const weak = runAgent({ minutes: 20, stats: { agility: 149 } });
  assert(!weak.runs.some(([name]) => name === graveyard), weak.out);
  assert.equal(weak.memory.trial, undefined);
  const old = runAgent({ minutes: 20, singleLap: false });
  assert.deepEqual(old.sent, [], old.out);
  assert.equal(old.memory.trial, undefined);
  assert.match(old.out, /웹 모노로그 업데이트 필요/);
});

test("가는 길에 출구가 없으면 멈추고 확인한 길로만 돌아온다", () => {
  const r = runAgent({ minutes: 30, world: { brokenRoad: 10 } });
  const walked = there.slice(0, 10);
  assert.deepEqual(
    afterSummit(r.sent).filter(isMove),
    [...walked, ...inverse(walked), ...toSummit],
    r.out,
  );
  assert.deepEqual(r.runs, [[summit, false]]);
  assert.match(r.result.reason, /묘지 출구 불일치/);
  assert.equal(r.result.home, true);
  assert.equal(r.result.minutes, null);
});

test("가는 길에서 전투가 걸리면 멸겁화로 끝내고 같은 방을 확인한 뒤 잇는다", () => {
  const r = runAgent({ minutes: 60, world: { roadFight: 9 } });
  const at = r.sent.indexOf("멸겁화");
  assert.deepEqual(r.sent.slice(at - 1, at + 3), ["서", "멸겁화", "봐", "서"], r.out);
  assert.equal(r.result.complete, true);
  assert.equal(r.result.home, true);
});

test("마지막 방이 가는 길과 다르면 지나온 방을 거꾸로 확인하며 돌아온다", () => {
  const r = runAgent({ minutes: 60, world: { strangeEnd: true } });
  const moves = r.sent.slice(r.sent.indexOf("시작 묘지") + 1).filter(isMove);
  const lap = lapRoute.flat();
  assert.deepEqual(moves, [...lap, ...inverse(lap), ...toSummit], r.out);
  assert.equal(r.result.complete, true);
  assert.equal(r.result.returned, "지나온 길");
});

test("체력이 절반보다 낮아지면 새로 싸우지 않고 지나온 길로 돌아와 산촌을 재개한다", () => {
  const r = runAgent({ minutes: 90, world: { hurtAt: 20 } });
  const { result } = r;
  assert.equal(result.complete, false, r.out);
  assert.match(result.reason, /체력 저하 · 1200 < 1430/);
  assert.equal(result.lowHp, 1200);
  assert.equal(result.home, true);
  const moves = r.sent.slice(r.sent.indexOf("시작 묘지") + 1).filter(isMove);
  const half = moves.length / 2;
  assert.deepEqual(moves.slice(half), inverse(moves.slice(0, half)));
  // 광장에서 체력 80%를 회복하기 전에는 산촌으로 가지 않는다.
  assert(!r.runs.some(([name]) => name === summit));
  assert.match(r.out, /광장 회복 대기 · 체력 80%/);
  r.saved.game.hp = 2860;
  const healed = runAgent({ minutes: 10, saved: r.saved }, { memory: r.memory });
  assert.deepEqual(healed.runs.at(-1), [summit, false], healed.out);
});

test("회차 중 에이전트가 다시 시작해도 남은 회차를 지켜보고 기록을 잇는다", () => {
  const first = runAgent({ minutes: 60, stopAt: 15 });
  assert.equal(first.memory.trial.stage, "hunt");
  const r = runAgent({ minutes: 30, saved: first.saved }, { memory: first.memory });
  assert.equal(r.result.complete, true, r.out);
  assert.equal(r.result.home, true);
  assert.equal(r.result.missed, false);
  assert.equal(r.result.damage.count, r.result.kills);
  assert.deepEqual(r.runs, [
    [graveyard, true],
    [summit, false],
  ]);
});

test("회차 중 시험을 끄고 다시 시작하면 멈추고 지나온 길로 돌아온다", () => {
  const first = runAgent({ minutes: 60, stopAt: 8 });
  const r = runAgent(
    { minutes: 30, saved: first.saved },
    { memory: first.memory, trial: "0" },
  );
  assert.equal(r.result.reason, "시험 설정 꺼짐", r.out);
  assert.equal(r.result.complete, false);
  assert.equal(r.result.home, true);
  assert.deepEqual(r.runs.at(-1), [summit, false]);
});

test("복귀 도중 다시 시작하면 저장한 방과 같을 때만 이어서 돌아온다", () => {
  const first = runAgent({ minutes: 60, world: { hurtAt: 20 }, stopAt: 5 });
  const { memory, saved } = first;
  const rooms = saved.lap.rooms.map(({ dir, key }) => ({ dir, key }));
  const trial = { ...memory.trial, stage: "return", path: { rooms, pending: null } };
  const stopped = { ...saved, scriptState: "stopped", token: "stop-1" };
  const resume = (extra) =>
    runAgent(
      { minutes: 8, saved: { ...stopped, ...extra } },
      { memory: { ...memory, agentStop: "stop-1", trial: structuredClone(trial) } },
    );
  const ok = resume({});
  assert.equal(ok.result.home, true, ok.out);
  // 저장한 방과 현재 방이 다르면 이동 명령을 추측해 보내지 않는다.
  const moved = resume({ game: { ...saved.game, at: "산촌 14", sent: [] } });
  assert.equal(moved.result.home, false, moved.out);
  assert.match(moved.result.returned, /기록과 다른 방/);
  assert.deepEqual(moved.sent.filter(isMove), []);
  assert.deepEqual(moved.runs.at(-1), [graveyard, true]);
});

test("멈춘 순간의 이동 결과를 확인할 수 없으면 움직이지 않는다", () => {
  const map = world();
  const moves = lapRoute.slice(1).flat();
  map.state.at = map.graveRoad.at(-1);
  const keys = [roomKey(map.key(map.state.at))];
  for (const dir of moves) {
    map.state.fighting = null;
    keys.push(roomKey(map.reply(dir)));
  }
  // 이름과 출구가 같은 방 사이라면 실제로 옮겨졌는지 알 수 없다.
  const same = keys.findIndex((key, i) => i > 1 && key === keys[i - 1]);
  const lost = runAgent({ minutes: 30, loseReplyAt: same });
  assert.match(lost.result.reason, /도착 미확인/, lost.out);
  assert.equal(lost.result.home, false);
  assert.match(lost.result.returned, /결과 불명/);
  const after = lost.sent.slice(lost.sent.lastIndexOf("경험치") + 1);
  assert.deepEqual([...new Set(after)], ["봐"]);
  assert.equal(lost.runs.length, 1);
  // 방이 달라졌으면 이동한 것으로 확인하고 돌아온다.
  const other = keys.findIndex((key, i) => i > 1 && key !== keys[i - 1]);
  const moved = runAgent({ minutes: 30, loseReplyAt: other });
  assert.match(moved.result.reason, /도착 미확인/, moved.out);
  assert.equal(moved.result.home, true);
});

test("치료소로 옮겨지면 광장으로 나와 시험을 끝낸다", () => {
  const r = runAgent({ minutes: 60, world: { deathAt: 12 } });
  assert.match(r.result.reason, /치료소|도착 미확인/, r.out);
  assert.equal(r.result.home, true);
  assert.equal(r.result.returned, "치료소");
  assert.equal(r.room, "광장");
  const end = r.sent.indexOf("응급조치");
  assert.deepEqual(r.sent.slice(end, end + 3), ["응급조치", "밖", "동"]);
});

test("접속이 끊기거나 사용자가 멈추면 명령을 보내지 않는다", () => {
  for (const [scenario, reason] of [
    [{ disconnectAt: 10 }, "접속 끊김"],
    [{ manualStopAt: 10 }, "수동 정지"],
  ]) {
    const r = runAgent({ minutes: 60, ...scenario });
    assert.equal(r.result.reason, reason, r.out);
    assert.equal(r.result.home, false);
    const hunted = lapRoute.slice(0, 10).flat();
    assert.deepEqual(r.sent.slice(r.sent.indexOf("시작 묘지") + 1), hunted);
    assert.equal(r.runs.length, 1);
  }
});

test("끝 방이 입구와 같아 보여도 이어지는 방이 다르면 되짚고 지나온 길을 따른다", async () => {
  // 입구(나)와 회차 끝 방(나')의 이름과 출구가 같지만, 끝 방의 동쪽은 다른 방이다.
  const places = {
    광장: ["광장/서/승강기 게시판", { 서: "나" }],
    나: ["나/동 남/", { 동: "광장", 남: "다" }],
    다: ["다/북 남/", { 북: "나", 남: "나'" }],
    "나'": ["나/동 남/", { 동: "라", 북: "다" }],
    라: ["라/서/", { 서: "나'" }],
  };
  places["나'"][0] = places.나[0] = "나/동 남 북/";
  let at = "나'";
  const sent = [];
  const move = async (cmd) => {
    sent.push(cmd);
    if (cmd !== "봐") at = places[at][1][cmd];
    return places[at][0];
  };
  const rooms = [
    ["", "광장"],
    ["서", "나"],
    ["남", "다"],
    ["남", "나'"],
  ].map(([dir, name]) => ({ dir, key: places[name][0] }));
  const path = new Path({ rooms });
  assert.equal(await path.home(move, 1), "지나온 길");
  assert.deepEqual(sent, ["봐", "동", "서", "북", "북", "동"]);
  assert.equal(at, "광장");
});
