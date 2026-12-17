import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { slipAway } from "./growth.mjs";
import { graveyard, nest, summit, zones } from "./routes.mjs";
import { nestRoute } from "./graveyard.fixture.mjs";
import { roomAt } from "./nest-map.mjs";
import { runAgent } from "./agent.fixture.mjs";
import { direct } from "./chat.mjs";
import { lapDue, nestDue, nestView } from "./trial.mjs";

const there = zones[nest].outward;
const opposite = { 북: "남", 남: "북", 서: "동", 동: "서", 나가는길: "광장", 땅속: "위" };
const back = there.toReversed().map((dir) => opposite[dir]);
const isMove = (cmd) =>
  /^(?:(?:동|서|남|북|나가는길|광장|땅속|위|밖)(?: 도망)?|시작 .*)$/.test(cmd);
const runs = (r, name) => r.runs.filter(([x]) => x === name).length;
// 마지막 "시작 벌레둥지" 뒤의 이동.
const after = (r) =>
  r.sent.join("|").split("시작 벌레둥지|").at(-1).split("|").filter(isMove);

// 묘지 완주와 복귀를 확인한 상태. 여러 시험이 함께 쓴다.
let provenMemory;
function proven() {
  if (!provenMemory) {
    const r = runAgent({ minutes: 12 });
    assert.equal(r.memory.graveyard.proof?.no, 1, r.out);
    provenMemory = r.memory;
  }
  return structuredClone(provenMemory);
}
// 묘지 주 사냥을 켠 채 벌레둥지 시험을 켠다.
const run = (scenario, extra = {}) =>
  runAgent({ minutes: 40, ...scenario }, {
    trial: "1",
    hunt: "1",
    nest: "1",
    memory: proven(),
    ...extra,
  });
// 시험이 끝난 뒤 묘지 주 사냥이 실패 기록 없이 이어지는지 본다.
function backToYard(r) {
  assert.equal(runs(r, nest) <= 1, true, r.out);
  assert(runs(r, graveyard) >= 1, r.out);
  assert.equal(runs(r, summit), 0, r.out);
  const yard = r.memory.graveyard;
  assert.equal(yard.fails ?? 0, 0, r.out);
  assert.equal(yard.failedAt, undefined);
  assert.equal(yard.stopped, undefined);
  assert.equal(yard.proof.no, 1);
  assert.equal(r.memory.trial.no, 1);
}

test("왕복을 확인하고 한 바퀴만 돈 뒤 광장으로 돌아와 묘지 사냥을 잇는다", () => {
  const r = run();
  backToYard(r);
  assert.deepEqual(
    r.sent
      .slice(1 + zones[summit].outward.length)
      .filter(isMove)
      .slice(0, there.length * 2 + 1 + nestRoute.flat().length + back.length + 1),
    [
      ...there,
      ...back,
      "시작 벌레둥지",
      ...nestRoute.flat(),
      ...back,
      "시작 묘지",
    ],
    r.out,
  );
  const { result } = r.memory.nest;
  assert.equal(result.no, 1);
  assert.equal(result.complete, true);
  assert.equal(result.home, true);
  assert.equal(result.returned, "확인된 길");
  assert.equal(result.room, "1회차 23/23");
  // 원본은 묶음마다 멈춘 방에서만 친다. 스쳐 가는 방은 세지 않는다.
  let n = -1;
  const stops = nestRoute.map((dirs) => (n += dirs.length)).slice(2);
  assert.equal(result.kills, new Set(stops.map((at) => roomAt[at + 1])).size);
  assert.equal(result.xp, result.kills * 10_000);
  assert(result.xpPerHour > 0 && result.yardXpPerHour > 0);
  assert.deepEqual(result.mobs.toSorted(), ["거대풍뎅이", "시험벌레"]);
  assert.equal(result.damage.average, 9000);
  assert.equal(result.lowHp, 2860);
  assert(result.lowMp < 3950);
  assert(result.minutes > 0 && result.minutes < result.totalMinutes);
  assert.match(r.out, /벌레둥지 시험 결과 \{/);
  assert.match(r.out, /벌레둥지 한 바퀴 완료 · 광장 복귀 확인.*\(묘지 [\d,]+\)/);
  // 묘지 회차가 이어져도 시험 결과는 남고, 채팅으로 볼 수 있다.
  assert.equal(r.snapshot.trial.hunt, true);
  assert.deepEqual(r.snapshot.nest.result, result);
  assert.equal(r.snapshot.nest.label, "시험 마침");
  assert.match(direct(r.snapshot, "벌레둥지 시험 결과는?"), /벌레둥지 한 바퀴 완료/);
});

test("묘지 회차 사이 광장에서 시작하고 같은 번호는 다시 하지 않는다", () => {
  const first = runAgent(
    { minutes: 30 },
    { trial: "1", hunt: "1", memory: proven() },
  );
  assert(runs(first, graveyard) >= 1, first.out);
  const r = runAgent(
    { minutes: 60, saved: first.saved },
    { trial: "1", hunt: "1", nest: "3", memory: first.memory },
  );
  const order = r.runs.slice(first.runs.length).map(([name]) => zones[name].name);
  const n = order.indexOf("벌레둥지");
  assert(n >= 0, r.out);
  assert.equal(order.lastIndexOf("벌레둥지"), n);
  assert.equal(order[n + 1], "묘지", r.out);
  assert(!order.includes("산촌"), r.out);
  assert.equal(r.memory.nest.result.no, 3);
  // 묘지 회차에서 곧바로 이어지며 산촌에 들르지 않는다.
  const again = runAgent(
    { minutes: 40, saved: r.saved },
    { trial: "1", hunt: "1", nest: "3", memory: r.memory },
  );
  assert.equal(runs(again, nest), 1, again.out);
});

test("설정하지 않으면 묘지 주 사냥도 산촌 사냥도 그대로다", () => {
  const off = run({}, { nest: "0" });
  assert.equal(runs(off, nest), 0);
  assert(!off.sent.includes("땅속"));
  assert.equal(off.snapshot.nest.label, "꺼짐");
  const compose = fs.readFileSync(new URL("./compose.yaml", import.meta.url), "utf8");
  assert.match(compose, /NEST_TRIAL:-0/);
  const dockerfile = fs.readFileSync(new URL("./Dockerfile", import.meta.url), "utf8");
  assert.match(dockerfile, /nest-map\.mjs/);
  // 묘지 설정이 모두 꺼져 있으면 산촌 회차를 마치고 시험한 뒤 산촌으로 돌아간다.
  const alone = run({}, { trial: "0", hunt: "0" });
  assert.equal(alone.memory.nest.result.home, true, alone.out);
  assert.deepEqual(alone.runs.map(([name]) => name), [nest, summit]);
});

test("왕역귀가 덤비면 싸우지 않고 도망가며 오가는 길을 잇는다", () => {
  const r = run({ world: { denMob: 35, fleeFail: 3 } });
  backToYard(r);
  assert.equal(r.memory.nest.result.complete, true, r.out);
  // 만난 몹에는 남지만 공격하지는 않는다.
  assert(r.memory.nest.result.mobs.includes("왕역귀"), r.out);
  const before = r.sent.slice(0, r.sent.indexOf("시작 묘지"));
  assert(!before.includes("멸겁화"), before.join(" "));
  // 세 번 덜미를 잡힌 뒤 벗어난다. 이후 들어가고 나올 때마다 도망으로 지나간다.
  assert.equal(before.filter((cmd) => cmd === "땅속 도망").length, 3 + 2);
  assert.equal(before.filter((cmd) => cmd === "동 도망").length, 2);
});

test("땅속으로 도망갈 수 없으면 사냥하지 않고 돌아온다", () => {
  const r = run({ world: { denMob: 35, fleeDown: false } });
  backToYard(r);
  assert.equal(runs(r, nest), 0);
  const { result } = r.memory.nest;
  assert.match(result.reason, /가는 길 확인 실패/);
  assert.equal(result.complete, false);
  assert.equal(result.home, true);
  assert(!r.sent.slice(0, r.sent.indexOf("시작 묘지")).includes("멸겁화"));
  // 나오는 길에서 끝내 벗어나지 못하면 잡고 나온다.
  const held = run({ world: { denMob: 35, fleeFail: 45 } });
  backToYard(held);
  assert.match(held.memory.nest.result.reason, /땅속쪽으로 도망 실패/);
  assert.equal(held.sent.filter((cmd) => cmd === "멸겁화").length, 35);
});

test("땅속 입구까지 확인하지 못하면 사냥하지 않고 돌아온다", () => {
  // 묘지와 같은 길을 쓰므로 묘지 사냥은 끄고 본다.
  const r = run({ world: { brokenRoad: 10 } }, { trial: "0", hunt: "0" });
  assert.equal(runs(r, nest), 0, r.out);
  const { result } = r.memory.nest;
  assert.match(result.reason, /출구 불일치/);
  assert.equal(result.home, true);
  assert.equal(r.memory.graveyard.fails ?? 0, 0);
});

test("체력이 절반보다 낮아지면 멈추고 아는 길로 돌아온다", () => {
  // 벌레둥지에서 다섯 칸 간 뒤다. 온 길로 되짚는다.
  const r = run({ world: { hurtAt: 5, hurtOnce: true, heal: true } });
  backToYard(r);
  const { result } = r.memory.nest;
  assert.match(result.reason, /체력 저하 · 1200 < 1430/);
  assert.equal(result.home, true);
  assert.equal(result.lowHp, 1200);
  // 한 방향 길 너머에서 멈추면 원본 길을 이어 가서 나온다.
  const far = run({ world: { hurtAt: 8, hurtOnce: true, heal: true } });
  backToYard(far);
  assert.equal(far.memory.nest.result.home, true);
  assert.equal(far.memory.nest.result.returned, "새로 확인한 길");
  const moves = after(far);
  assert(!moves.join(" ").includes("북 남"), moves.join(" "));
});

test("잡히지 않는 몹과 오래 싸우면 20분 뒤 도망 나온다", () => {
  const r = run({
    minutes: 80,
    slow: 12_000,
    world: { tough: { room: "둥지 4", casts: 10_000 } },
  });
  const { result } = r.memory.nest;
  assert.equal(result.reason, "20분간 새 방과 처치 없음", r.out);
  assert.equal(result.home, true);
  assert.equal(r.memory.graveyard.fails ?? 0, 0);
  // 같은 몹과 다시 싸우지 않고 바로 벗어난다.
  const sent = r.sent.slice(r.sent.indexOf("시작 벌레둥지"));
  assert(sent.includes("남 도망"), sent.join(" "));
  assert(!sent.slice(0, sent.indexOf("남 도망")).includes("멸겁화"));
  const stuck = run({ stuckAt: 10 });
  assert.equal(stuck.memory.nest.result.reason, "5분간 이동과 전투 없음", stuck.out);
  assert.equal(stuck.memory.nest.result.home, true);
});

test("돌아갈 길을 모르면 움직이지 않고 이유를 남긴다", () => {
  const r = run({ world: { sealed: "8 동" } });
  const { result } = r.memory.nest;
  assert.equal(result.home, false, r.out);
  assert.match(result.returned, /광장으로 가는 길 없음/);
  assert.equal(r.room, "둥지 8");
  assert.deepEqual(after(r), nestRoute.flat().slice(0, 28), r.out);
  assert.equal(r.memory.graveyard.fails ?? 0, 0);
});

test("회차 중 다시 시작해도 이어서 지켜보고, 설정을 끄면 멈추고 돌아온다", () => {
  const cut = run({ stopAt: 12 });
  assert.equal(cut.memory.trial.stage, "hunt", cut.out);
  const settings = { trial: "1", hunt: "1", memory: cut.memory };
  const on = runAgent({ minutes: 20, saved: cut.saved }, { ...settings, nest: "1" });
  assert.equal(on.memory.nest.result.complete, true, on.out);
  const off = runAgent(
    { minutes: 20, saved: cut.saved },
    { ...settings, nest: "0", memory: structuredClone(cut.memory) },
  );
  assert.equal(off.memory.nest.result.reason, "시험 설정 꺼짐", off.out);
  assert.equal(off.memory.nest.result.home, true);
  // 시험이 끝난 직후 다시 시작해도 묘지나 산촌 사냥을 잇는다.
  assert(runs(on, graveyard) >= 1, on.out);
});

test("웹 모노로그가 오래됐거나 능력치가 모자라면 시험하지 않고 묘지로 간다", () => {
  const old = run({ lapTravel: false });
  backToYard(old);
  assert.equal(old.memory.nest.no, undefined);
  assert.match(old.snapshot.nest.reason, /웹 모노로그 업데이트 필요/);
  const weak = run({ world: { start: { stats: { 민첩성: 205, 지능: 219, 인내: 100, 정확도: 155, 다리힘: 90 }, xp: 0 } } });
  // 지능이 하나 모자라면 묘지부터 가고, 회차 사이에 수련해 채운 뒤에 시험한다.
  assert.equal(weak.runs[0][0], graveyard, weak.out);
  const stats = { 민첩성: 180, 지능: 220, 정확도: 150 };
  const memory = { trail: ["길"], nest: {} };
  assert(nestDue(1, memory, graveyard, { stats }));
  assert(!nestDue(0, memory, graveyard, { stats }));
  for (const name of Object.keys(stats))
    assert(!nestDue(1, memory, graveyard, { stats: { ...stats, [name]: stats[name] - 1 } }));
  assert.equal(nestView(1, { ...memory, nest: { no: 1 } }, graveyard, stats).label, "시험 마침");
  // 벌레둥지 시험을 해도 아직 하지 않은 묘지 시험 번호는 남는다.
  assert.equal(
    lapDue(2, 0, { trail: ["길"], graveyard: {}, trial: { no: 1, nest: 1 } }, summit, { stats }),
    "trial",
  );
});

test("광장에서 점수를 놓쳐 시험을 준비하지 못해도 묘지 준비 실패로 세지 않는다", () => {
  const mute = { cmd: "점수", count: 2, anywhere: true };
  const r = run({ minutes: 20, mute });
  assert.match(r.out, /벌레둥지 시험 보류 · 점수 응답 없음/);
  backToYard(r);
  assert.equal(runs(r, nest), 0);
  assert.equal(r.memory.nest.no, undefined);
  assert.equal(r.snapshot.nest.label, "보류");
  assert.equal(r.memory.prepTries, undefined);
  assert.equal(r.memory.trialHoldAt, undefined);
  // 30분이 지나면 묘지 회차 사이에 다시 준비한다.
  const later = run({ minutes: 50, mute });
  assert.equal(later.memory.nest.result?.home, true, later.out);
  assert.equal(later.runs[0][0], graveyard);
});

test("도망은 성공, 실패, 이미 끝난 전투를 구분하고 다른 쪽으로 가면 멈춘다", async () => {
  const room = /<<[^>]+>>/;
  const play = (replies) => {
    const sent = [];
    return [sent, async (cmd) => (sent.push(cmd), replies.shift())];
  };
  const none = async () => {};
  const [a, sendA] = play(["당신은 도망가다가 덜미를 잡혔습니다.", "당신은 동쪽으로 도망갑니다!\n<< 잔디밭 >>"]);
  assert.match(await slipAway(sendA, "동", room, undefined, none), /잔디밭/);
  assert.deepEqual(a, ["동 도망", "동 도망"]);
  const [b, sendB] = play(["뭐가 무서워서 도망을 가요?", { blocked: true }, "<< 벌레둥지 >>"]);
  assert.match(await slipAway(sendB, "땅속", room, undefined, none), /벌레둥지/);
  assert.deepEqual(b, ["땅속 도망", "땅속", "땅속 도망"]);
  const [, sendC] = play(["당신은 남쪽으로 도망갑니다!\n<< 잔디밭 >>"]);
  await assert.rejects(slipAway(sendC, "땅속", room, undefined, none), /땅속 대신 남쪽/);
  const [d, sendD] = play(Array(30).fill("덜미를 잡혔습니다."));
  assert.equal(await slipAway(sendD, "동", room, undefined, none), null);
  assert.equal(d.length, 20);
});
