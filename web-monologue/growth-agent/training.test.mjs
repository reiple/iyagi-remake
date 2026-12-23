import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  assessment,
  command,
  CommandFailed,
  cycle,
  id,
  recoveryPosition,
  returnToSquare,
  script,
  trainingPlace,
} from "./growth.mjs";
import { game, rooms } from "./training.fixture.mjs";

const goal = { 민첩성: 80, 지능: 80, 오행술: 40 };
const back = ["밖", "승강기", "1층"];

// 광장 이후의 수련 방문만 확인하려고 폐가촌 복귀 길은 건너뛴다.
async function visit(options) {
  const world = game({ ...options, room: "사냥터" });
  const events = [];
  let waits = 0;
  const send = async (cmd, pattern) => {
    const reply = world.reply(cmd);
    if (/모르는 명령|수련할수 없/.test(reply))
      throw new CommandFailed(cmd + " 중단");
    if (!pattern.test(reply))
      throw reply.includes("전투중엔")
        ? Error(cmd + " 이동 결과 불명")
        : new CommandFailed(cmd + " 응답 확인 실패");
    return reply;
  };
  let error;
  try {
    await cycle(
      send,
      goal,
      () => {},
      (e) => events.push(e),
      null,
      false,
      async () => waits++,
    );
  } catch (e) {
    error = e;
  }
  const trip = world.sent.slice(world.sent.indexOf("접수계") - 1);
  return {
    world,
    trip,
    error,
    waits,
    learned: trip.filter((x) => x.endsWith(" 수련")),
    marks: events.filter((e) => "training" in e).map((e) => e.training),
    places: Object.fromEntries(
      events.filter((e) => e.place && e.key).map((e) => [e.place, e.key]),
    ),
  };
}

test("구루와 준후가 잠깐 없다가 나타나면 기다렸다가 수련한다", async () => {
  const r = await visit({ absent: { 구루: 2, 준후: 1 } });
  assert.equal(r.error, undefined);
  assert.equal(r.waits, 3);
  assert.deepEqual(r.learned, ["지능 수련", "오행술 수련"]);
  assert.deepEqual(r.marks, [true, false]);
  assert.equal(r.world.room, "광장");
});

test("구루가 끝까지 없으면 네 번만 다시 보고 광장으로 돌아온다", async () => {
  const r = await visit({ absent: { 구루: Infinity } });
  assert.equal(r.error, undefined);
  assert.equal(r.waits, 4);
  assert.deepEqual(r.trip.slice(r.trip.indexOf("체질개선소")), [
    "체질개선소",
    ...Array(4).fill("봐"),
    ...back,
  ]);
  assert.deepEqual(r.marks, [true]);
  assert.equal(r.world.room, "광장");
});

test("준후가 끝까지 없어도 능력치 수련은 남기고 광장으로 돌아온다", async () => {
  const r = await visit({ absent: { 준후: Infinity } });
  assert.equal(r.error, undefined);
  assert.equal(r.waits, 4);
  assert.deepEqual(r.learned, ["지능 수련"]);
  assert.deepEqual(r.trip.slice(-9), [
    ...Array(4).fill("봐"),
    "남",
    "남",
    ...back,
  ]);
  assert.deepEqual(r.marks, [true]);
});

test("수련이 거절되거나 반영되지 않으면 반복하지 않고 광장으로 돌아온다", async () => {
  for (const train of [
    "수련할수 없습니다.\n[1,2,3]",
    "구루 : 동전도 없으면서..\n[1,2,3]",
    "지능을 수련하였습니다.\n[1,2,3]",
  ]) {
    const r = await visit({ train });
    assert.equal(r.error, undefined, train);
    assert.deepEqual(r.learned, ["지능 수련"]);
    assert.deepEqual(r.trip.slice(-4), ["봐", ...back]);
    assert.deepEqual(r.marks, [true]);
    assert.equal(r.world.room, "광장");
  }
});

test("전투 중이면 이동을 되풀이하지 않고 멈춘다", async () => {
  const world = game({ room: "체질개선소", combat: true });
  await assert.rejects(
    returnToSquare(
      async (cmd, pattern) => {
        const reply = world.reply(cmd);
        assert.match(reply, pattern);
        return reply;
      },
      () => {},
      world.show(),
      "체질개선소",
    ),
  );
  assert.deepEqual(world.sent, ["밖"]);
});

test("방 이름과 출구로 수련 경로의 방만 알아본다", async () => {
  const { places } = await visit({});
  const show = (room, options) => game({ room, ...options }).show();
  for (const room of ["접수계 앞", "승강기", "지하1층", "4층", "체질개선소"])
    assert.equal(trainingPlace(show(room, { absent: { 구루: 1 } })), room);
  for (const room of ["접수계", "주술학원", "수련장 앞", "수련장"]) {
    assert.equal(trainingPlace(show(room)), null, "기록 없는 방 " + room);
    assert.equal(trainingPlace(show(room), places), room);
  }
  assert.equal(trainingPlace(show("낯선방"), places), null);
  assert.equal(trainingPlace(show("광장"), places), null);
  assert.equal(recoveryPosition(show("광장"), null, script, places), "광장");
  // 방이 둘이거나 프롬프트 전에 끊긴 응답, 채팅 속 문구는 근거가 아니다.
  assert.equal(trainingPlace(show("지하1층") + show("낯선방"), places), null);
  assert.equal(
    trainingPlace(show("체질개선소").replace(/\[\d+,.*/, "")),
    null,
  );
  assert.equal(
    trainingPlace(
      "\t\t체질개선소\n남씨 : 갈수 있는 곳은 승강기 체질개선소 이다\n[1,2,3]",
    ),
    null,
  );
  assert.equal(
    trainingPlace(show("수련장 앞"), { ...places, 수련장: places["수련장 앞"] }),
    null,
  );
});

test("수련 경로의 모든 방에서 광장까지 돌아온다", async () => {
  for (const room of Object.keys(rooms)) {
    if (["광장", "낯선방"].includes(room)) continue;
    const world = game({ room });
    const reply = await returnToSquare(
      async (cmd, pattern) => {
        const text = world.reply(cmd);
        assert.match(text, pattern);
        return text;
      },
      () => {},
      world.show(),
      room,
    );
    assert.equal(world.room, "광장", room);
    assert.match(reply, /게시판/);
    assert(!world.sent.includes("모르는 명령"));
  }
});

test("거절 응답만 수련 실패로 넘기고 다른 입력이 끼면 멈춘다", async (t) => {
  let text = "시작",
    reply;
  let now = Date.now();
  t.mock.method(Date, "now", () => (now += 3500));
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (options?.method === "POST")
      text += `\n> ${JSON.parse(options.body).text}\n${reply}`;
    return Response.json({
      character: {
        id,
        name: "전산학과",
        connected: true,
        loginState: "ready",
        connectionGeneration: 1,
        scriptState: "stopped",
        fileName: script.split("/").at(-1),
      },
      text,
    });
  });
  const failure = async (value) => {
    reply = value;
    return command(1, "지능 수련", /지능을 수련/).catch((e) => e);
  };
  assert((await failure("수련할수 없습니다.\n[1,2,3]")) instanceof CommandFailed);
  assert(
    (await failure("구루 : 동전도 없으면서..\n[1,2,3]")) instanceof
      CommandFailed,
  );
  for (const value of [
    "수련할수 없습니다.\n> 서\n[1,2,3]",
    "전투중엔 할 수 없습니다.\n[1,2,3]",
  ])
    assert(!((await failure(value)) instanceof CommandFailed), value);
});

test("마치지 못한 수련은 30분 뒤에 다시 복귀한다", () => {
  const decide = (minutes) =>
    assessment(
      {
        gameStatus: {
          state: "ok",
          latest: {
            name: "전산학과",
            observedAt: new Date().toISOString(),
            experience: 100000,
            level: 39,
            fullness: 80,
            hp: { current: 100, max: 100 },
            movement: { current: 100 },
            stats: { agility: 70, intelligence: 70 },
          },
        },
      },
      50000,
      {},
      undefined,
      minutes === undefined ? undefined : Date.now() - minutes * 60000,
    );
  assert(decide().goal);
  assert.equal(decide(10).goal, undefined);
  assert.match(decide(10).view.reason, /지난 수련.*20분 뒤/);
  assert(decide(30).goal);
  // 시계가 뒤로 바뀌어도 대기가 길어지지 않는다.
  assert(decide(-60).goal);
});

// 에이전트 본체를 별도 프로세스로 실행한다. fixture가 fetch를 바꾸므로
// 웹 모노로그나 게임 서버에는 요청이 나가지 않는다.
function runAgent(scenario, memory = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "growth-training-"));
  const here = path.dirname(fileURLToPath(import.meta.url));
  const state = path.join(dir, "growth.json");
  fs.writeFileSync(
    state,
    JSON.stringify({
      id,
      initialized: true,
      missions: Object.fromEntries(
        [1, 2, 3, 4, 5].map((n) => ["1-" + n, "완료"]),
      ),
      ...memory,
    }),
  );
  fs.writeFileSync(path.join(dir, "agent.json"), '{"events":[]}');
  try {
    const out = execFileSync(
      process.execPath,
      ["--import", "./training.fixture.mjs", "growth.mjs"],
      {
        cwd: here,
        encoding: "utf8",
        timeout: 60000,
        env: {
          ...process.env,
          ACTIVE: "1",
          MIN_XP: "50000",
          MOUNTAIN_TRIAL: "0",
          STATUS_DIR: dir,
          TRAINING_SCENARIO: JSON.stringify(scenario),
        },
      },
    );
    return {
      ...JSON.parse(out.split("RESULT ")[1]),
      out,
      memory: JSON.parse(fs.readFileSync(state, "utf8")),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
// 사냥을 재개하기 전에 광장에서 무기를 확인한다.
const resumed = ["봐", "점수", "나 봐", "엑토스탭 봐", "봐", "사냥 시작"];

test("체질개선소에서 다시 시작하면 광장으로 돌아와 사냥을 재개한다", () => {
  const r = runAgent(
    { world: { room: "체질개선소", absent: { 구루: 1 } }, minutes: 5 },
    { agentStop: "stop-1" },
  );
  assert.deepEqual(r.sent, ["봐", ...back, ...resumed], r.out);
  assert(r.memory.trainingAt > 0);
});

test("수련 경로 중간에서 다시 시작하면 기록한 방과 대조해 돌아온다", async () => {
  const { places } = await visit({});
  const world = { room: "수련장 앞" };
  const r = runAgent(
    { world, minutes: 5 },
    { agentStop: "stop-1", place: "수련장 앞", places },
  );
  assert.deepEqual(r.sent, ["봐", "남", ...back, ...resumed], r.out);
  assert.equal(r.memory.place, null);
  // 이미 광장에 돌아온 뒤라면 남은 기록을 위치 근거로 쓰지 않는다.
  const stale = runAgent(
    { world, minutes: 5 },
    { agentStop: "stop-1", place: null, places },
  );
  assert.deepEqual([...new Set(stale.sent)], ["봐"]);
});

test("알 수 없는 방과 수동 정지에서는 이동하지 않는다", () => {
  const unknown = runAgent(
    { world: { room: "낯선방" }, minutes: 5 },
    { agentStop: "stop-1" },
  );
  assert.deepEqual([...new Set(unknown.sent)], ["봐"]);
  assert.equal(unknown.runs, 0);
  assert.match(unknown.out, /복귀 경로 미확인/);
  const manual = runAgent({ world: { room: "체질개선소" }, minutes: 5 });
  assert.deepEqual(manual.sent, []);
});

test("회차 뒤 구루가 없으면 사냥을 재개하고 30분간 다시 가지 않는다", () => {
  const absent = { 구루: 99 };
  const trips = (r) => r.sent.filter((x) => x === "체질개선소").length;
  const r = runAgent({ world: { absent }, laps: 10, minutes: 20 });
  assert.equal(trips(r), 1, r.out);
  assert.equal(r.runs, 1);
  assert.match(r.out, /이번 수련 건너뜀 · 구루 부재/);
  const later = runAgent({ world: { absent }, laps: 60, minutes: 45 });
  assert.equal(trips(later), 2, later.out);
  assert.equal(later.runs, 2);
});
