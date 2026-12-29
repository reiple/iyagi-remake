import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { id, roomKey } from "./growth.mjs";
import { graveyard, summit, zones } from "./routes.mjs";
import { lapRoute, world } from "./graveyard.fixture.mjs";
import { runAgent } from "./agent.fixture.mjs";
import { den, Homeward, learn, route } from "./graveyard-map.mjs";
import { huntView, lapDue, recordLap } from "./trial.mjs";

// 2026-12-16 실서버의 첫 시험이 남긴 상태. 완주하지 못했고 광장에도 돌아오지 못했다.
const failedFirst = {
  id,
  initialized: true,
  script: summit,
  hit: { damage: 9000, samples: 3 },
  rates: { 산촌: { gained: 2_510_000, elapsedMs: 3_600_000 } },
  missions: Object.fromEntries([1, 2, 3, 4, 5].map((n) => ["1-" + n, "완료"])),
  trial: {
    no: 1,
    stage: "done",
    result: { complete: false, home: false, reason: "제한 시간 25분 초과" },
  },
};
const there = zones[graveyard].outward;
const opposite = { 북: "남", 남: "북", 서: "동", 동: "서", 나가는길: "광장" };
const inverse = (dirs) => dirs.toReversed().map((dir) => opposite[dir]);
const toSummit = ["시작 산촌"];
// 산촌에서 광장까지 온 뒤의 명령만 본다.
const afterSummit = (sent) => sent.slice(1 + zones[summit].outward.length);
const isMove = (cmd) => /^(?:동|서|남|북|나가는길|광장|밖|시작 .*)$/.test(cmd);
const afterLap = (sent, n = 1) =>
  sent.join("|").split("시작 묘지|")[n].split("|").filter(isMove);
// 1번 방에서 확인된 길(남 서 북 북 동)로 입구에 간 뒤 광장으로 나온다.
const fromFirst = ["남", "서", "북", "북", "동", ...inverse(there)];

test("묘지의 길과 마지막 방 번호가 원본과 같다", () => {
  assert.deepEqual(route, lapRoute.flat());
  assert.deepEqual(there, lapRoute[0]);
  assert.equal(lapRoute.length - 1, zones[graveyard].last);
});

test("왕복 확인 뒤 한 바퀴만 돌고 확인된 길로 돌아와 산촌을 재개한다", () => {
  const r = runAgent({ minutes: 60 });
  const lap = lapRoute.flat();
  assert.deepEqual(
    afterSummit(r.sent).filter(isMove),
    [
      ...there,
      ...inverse(there),
      "시작 묘지",
      ...lap,
      // 가짜 지도에서는 마지막 방이 1번 방과 같다.
      ...fromFirst,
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
  assert.equal(result.returned, "새로 확인한 길");
  assert.equal(r.memory.graveyard.proof.no, 1);
  // 새로 지나온 방과 마지막 방에서 이어지는 길을 다음 복귀에 쓸 수 있게 남긴다.
  assert.equal(Object.keys(r.memory.graveyard.keys).length, 13 + 86 - 41);
  assert.deepEqual(r.memory.graveyard.links, [["86", "남", "19"]]);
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
  const once = runAgent({ minutes: 120, disk: true });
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

test("25분이 넘는 실제 속도의 한 바퀴를 시험 번호 2로 끝까지 돈다", () => {
  const slow = 130_000; // 한 바퀴 약 90분
  const r = runAgent({ minutes: 110, slow }, { trial: "2", memory: failedFirst });
  assert.equal(r.result.complete, true, r.out);
  assert.equal(r.result.home, true);
  assert(r.result.minutes > 80, String(r.result.minutes));
  assert.equal(r.memory.graveyard.proof.no, 2);
  assert.deepEqual(r.runs.at(-1), [summit, false]);
});

test("오래 걸리는 왕역귀 전투는 멈춤으로 보지 않는다", () => {
  // 12초마다 한 번, 60번 시전한다. 새 방도 처치도 없이 12분이 지난다.
  const r = runAgent({
    minutes: 60,
    slow: 12_000,
    world: { tough: { at: 24, casts: 60 } },
  });
  assert.equal(r.result.complete, true, r.out);
  assert(r.result.mobs.includes("왕역귀"));
  // 출력이 똑같이 되풀이돼 새로 온 부분을 가릴 수 없어도 마찬가지다.
  const echo = runAgent({
    minutes: 20,
    slow: 12_000,
    world: { tough: { at: 24, casts: 60 }, echo: true },
  });
  assert.equal(echo.memory.trial.reason, undefined, echo.out);
  assert.equal(echo.memory.trial.stage, "hunt", echo.out);
  // 끝나지 않는 전투는 20분, 전투도 이동도 없으면 5분 뒤에 멈춘다.
  const endless = runAgent({
    minutes: 40,
    slow: 12_000,
    world: { tough: { at: 24, casts: 10_000 } },
  });
  assert.equal(endless.memory.trial.reason, "20분간 새 방과 처치 없음", endless.out);
  const stuck = runAgent({ minutes: 20, stuckAt: 10 });
  assert.equal(stuck.result.reason, "5분간 이동과 전투 없음", stuck.out);
  assert.equal(stuck.result.home, true);
});

test("돌아오는 길의 벌레굴 입구에서 왕역귀가 덤비면 끝까지 잡고 잇는다", () => {
  const r = runAgent({ minutes: 60, world: { hurtAt: 20, denMob: 35 } });
  assert.equal(r.result.home, true, r.out);
  assert.equal(r.sent.filter((cmd) => cmd === "멸겁화").length, 35);
  const at = r.sent.lastIndexOf("멸겁화");
  // 중간에 포기하고 다시 움직여 보지 않는다.
  assert(r.sent.slice(at - 34, at).every((cmd) => cmd === "멸겁화"));
  assert.deepEqual(r.sent.slice(at + 1, at + 5), ["봐", "동", "동", "동"]);
});

const laps = (r) => r.runs.filter(([name]) => name === graveyard).length;
const hours = (n) => n * 60;
test("완주와 복귀를 확인하면 묘지에서 회차를 반복하고 식사도 한다", () => {
  const r = runAgent(
    { minutes: hours(8), slow: 130_000, world: { mealSize: 45 } },
    { trial: "1", hunt: "1" },
  );
  assert(laps(r) >= 5, r.out);
  assert(!r.runs.some(([name]) => name === summit), JSON.stringify(r.runs));
  assert.equal(r.memory.graveyard.laps, laps(r) - 2);
  // 포만감이 50 아래로 내려간 회차 사이에 광장에서 먹는다.
  assert(r.sent.includes("불갈비 먹어"), r.out);
  assert(r.saved.game.fullness >= 30);
  // 왕복 확인은 시험 때 한 번만 한다.
  const moves = r.sent.join(" ");
  assert.equal(moves.split(inverse(there).join(" ") + " 점수 경험치").length - 1, 1);
  // 두 번째부터는 앞에서 확인한 길로 돌아온다.
  const back = [...route, ...fromFirst];
  assert.deepEqual(afterLap(r.sent, 3).slice(0, back.length), back);
  const { snapshot } = r;
  assert.equal(snapshot.region, "묘지");
  assert.equal(snapshot.graveyard.label, "사용");
  assert.equal(snapshot.trial.hunt, true);
  assert.match(snapshot.advisor.compare ?? "", /산촌 [\d,]+점.*묘지 [\d,]+점/);
  assert.equal(snapshot.advisor.next, "벌레둥지");
});

test("완주 기록이 없거나 설정이 꺼져 있으면 산촌을 유지한다", () => {
  const none = runAgent({ minutes: 60 }, { trial: "0", hunt: "1" });
  assert.deepEqual(none.sent, [], none.out);
  assert.equal(none.snapshot.graveyard.label, "시험 필요");
  const off = runAgent({ minutes: 60 }, { trial: "0", hunt: "0", memory: proven() });
  assert.deepEqual(off.sent, [], off.out);
  // 완주했어도 치료소를 거쳐 돌아왔거나 광장에 돌아오지 못했으면 확인한 것이 아니다.
  for (const result of [
    { complete: true, home: false, returned: "기록과 다른 방" },
    { complete: true, home: true, returned: "치료소" },
    { complete: false, home: true, returned: "확인된 길" },
  ]) {
    const yard = {};
    recordLap(yard, { no: 2, result }, 1);
    assert.equal(huntView(1, yard).label, "시험 필요");
  }
});

// 완주를 확인한 상태에서 산촌 사냥 중인 기록.
let provenMemory;
function proven() {
  if (!provenMemory) {
    const r = runAgent({ minutes: 12 });
    assert.equal(r.memory.graveyard.proof?.no, 1, r.out);
    provenMemory = r.memory;
  }
  return structuredClone(provenMemory);
}
const hunting = (scenario, extra = {}) =>
  runAgent(scenario, { trial: "0", hunt: "1", memory: proven(), ...extra });

test("회차 뒤 광장에서 영기를 교환하고 수련한 다음 묘지로 돌아간다", () => {
  const r = hunting({ minutes: 30, world: { needTraining: 1 } });
  const first = r.sent.indexOf("시작 묘지");
  const second = r.sent.indexOf("시작 묘지", first + 1);
  const between = r.sent.slice(first, second);
  for (const cmd of ["접수", "지능 수련"]) assert(between.includes(cmd), r.out);
  assert(second > 0 && !between.includes("시작 산촌"), r.out);
});

// 묘지 회차와 다음 회차 사이에 보낸 명령.
const between = (r) =>
  r.sent
    .join("|")
    .split("시작 묘지|")
    .slice(1, -1)
    .map((sent) => sent.split("|"));
const count = (sent, cmd) => sent.filter((x) => x === cmd).length;
// 2026-12-17 실서버의 경험치와 동전.
const now = { xp: 63_000_000, coins: 1_700_000, spirit: 0 };
const neverSummit = (r) =>
  assert(!r.runs.some(([name]) => name === summit), r.out);

test("묘지 회차 뒤 동전 대기 중이어도 영기 접수, 흡령부교환, 수련 순서로 진행한다", () => {
  const r = hunting(
    {
      minutes: 12,
      world: {
        needTraining: 1,
        paperCoins: 2_000_000,
        start: { ...now, coins: 20_000, spirit: 10, fullPaperLine: " 4개의 꽉찬 흡령부\n" },
      },
    },
    { memory: { ...proven(), coinShortAt: Date.now(), coins: 20_000 } },
  );
  const [trip] = between(r);
  assert.deepEqual(trip.filter((cmd) => /^(접수|흡령부교환|지능 수련|은행)$/.test(cmd)), [
    "접수",
    "흡령부교환",
    "지능 수련",
  ], r.out);
  assert.match(r.out, /흡령부교환 · 꽉찬 흡령부 4 → 0 · 동전 20010 → 2020010.*교환 뒤의 모의 응답/);
});

const paperWorld = {
  stats: { 지능: 219 },
  realCost: true,
  start: { ...now, coins: 20_000, fullPaperLine: " 꽉 찬 흡령부\n" },
};
const coinWaitMemory = () => ({ ...proven(), coinShortAt: Date.now(), coins: 20_000 });

for (const inventoryLength of [1950, 3250]) {
  test(`산촌 회차 끝 소지품이 ${inventoryLength}자여도 꽉 찬 흡령부를 교환한다`, () => {
    const r = runAgent(
      { minutes: 2, world: { ...paperWorld, paperCoins: 2_000_000, inventoryLength } },
      { trial: "0", memory: coinWaitMemory() },
    );
    assert.doesNotMatch(r.out, /회차 확인 실패/);
    assert.equal(count(r.sent, "흡령부교환"), 1, r.out);
    assert(r.sent.includes("지능 수련"), r.out);
  });
}

test("동전 대기 중 포만감 30이면 긴 소지품에 꽉 찬 흡령부가 없어도 식사하러 복귀한다", () => {
  const r = runAgent(
    {
      minutes: 2,
      world: {
        ...paperWorld,
        inventoryLength: 3250,
        start: { ...paperWorld.start, fullness: 30, fullPaperLine: undefined },
      },
    },
    { trial: "0", memory: coinWaitMemory() },
  );
  assert.doesNotMatch(r.out, /회차 확인 실패/);
  assert(r.sent.includes("식당가"), r.out);
  assert(r.sent.includes("불갈비 먹어"), r.out);
  assert.equal(count(r.sent, "흡령부교환"), 0, r.out);
});

test("산촌 회차 뒤 영기 없이도 교환하고 거절, 미인식 응답, 무응답 뒤 사냥을 잇는다", () => {
  for (const paperReply of ["교환할 수 없습니다.\n", "모르는 명령입니다. 모의 응답\n", ""]) {
    const r = runAgent(
      { minutes: 20, world: { ...paperWorld, paperReply } },
      { trial: "0", memory: coinWaitMemory() },
    );
    assert.equal(count(r.sent, "접수"), 0, r.out);
    assert.equal(count(r.sent, "흡령부교환"), 1, r.out);
    assert.equal(count(r.sent, "체질개선소"), 1, r.out);
    assert(r.sent.indexOf("은행") > r.sent.indexOf("체질개선소"), r.out);
    assert.match(r.out, /사냥 재개/);
    assert.match(r.out, /흡령부교환 · 꽉찬 흡령부 1 → 1 · 동전 20000 → 20000/);
    assert(r.out.includes(paperReply.trim() || "흡령부교환 응답 없음"), r.out);
    if (!paperReply) assert.match(r.saved.text, /\n> 흡령부교환\n\n> 소지품\n/);
    assert(r.memory.soulFailedAt > 0, r.out);
  }
});

test("교환에 성공하면 동전 대기 중 다음 회차에서 새로 얻은 흡령부도 교환한다", () => {
  // 지난 실패는 남아 있어도 첫 복귀는 평소 수련을 위해 간다.
  const memory = { ...coinWaitMemory(), coinShortAt: undefined, soulFailedAt: Date.now() };
  const r = runAgent(
    { minutes: 12, paperAtSummitLap: 2, world: { ...paperWorld, paperCoins: 1000 } },
    { trial: "0", memory },
  );
  assert.deepEqual(
    r.out.match(/흡령부교환 · 꽉찬 흡령부 1 → 0 · 동전 \d+ → \d+/g),
    [
      "흡령부교환 · 꽉찬 흡령부 1 → 0 · 동전 20000 → 21000",
      "흡령부교환 · 꽉찬 흡령부 1 → 0 · 동전 21000 → 22000",
    ],
    r.out,
  );
  assert(r.memory.coinShortAt > 0, r.out);
});

test("교환에 실패하면 에이전트를 다시 시작한 뒤에도 동전 대기 중에는 교환하러 가지 않는다", () => {
  const world = { ...paperWorld, paperReply: "교환할 수 없습니다.\n" };
  const first = runAgent(
    { minutes: 2, world, disk: true },
    { trial: "0", memory: coinWaitMemory() },
  );
  assert.equal(count(first.sent, "흡령부교환"), 1, first.out);
  assert.equal(first.saved.game.fullPaperLine, paperWorld.start.fullPaperLine);
  assert(first.memory.soulFailedAt > 0 && first.memory.coinShortAt > 0, first.out);
  const again = runAgent(
    { minutes: 12, world, saved: first.saved, resumeAt: first.memory.coinShortAt + 120_000 },
    { trial: "0", memory: first.memory },
  );
  assert.match(again.out, /산촌 2회차 50\/50/);
  assert.equal(again.snapshot.coinWait, true, again.out);
  assert.equal(count(again.sent.slice(first.sent.length), "접수계"), 0, again.out);
  assert.equal(again.memory.soulFailedAt, first.memory.soulFailedAt, again.out);
});

test("수련은 광장에서 시작해 정해진 길만 지나 광장에서 끝난다", () => {
  const r = hunting({ minutes: 8, world: { needTraining: 1, start: now } });
  const [trip] = between(r);
  assert.deepEqual(
    trip
      .slice(trip.indexOf("접수계") - 1)
      .filter((cmd) => cmd && !/^(?:소지품|수련도|점수|경험치|봐|나 봐|엑토스탭 봐)$/.test(cmd)),
    // 첫 회차 뒤에는 바꿀 영기가 없어 접수를 건너뛴다.
    [
      ...["남", "접수계", "밖", "북"],
      ...["승강기", "지하1층", "체질개선소", "지능 수련", "밖"],
      ...["승강기", "4층", "주술학원", "북", "북"],
      ...["남", "남", "밖", "승강기", "1층"],
    ],
    r.out,
  );
  assert.match(r.out, /지능 220 달성/);
  assert.equal(r.memory.trainingAt, undefined);
  neverSummit(r);
});

test("동전이 모자라면 가능한 만큼만 올리고 2시간 동안 묘지 사냥을 잇는다", () => {
  // 실측처럼 한 바퀴에 약 87분이 걸리고 회차마다 영기가 들어온다.
  const r = hunting({
    minutes: 540,
    slow: 130_000,
    income: 200_000,
    world: { stats: { 지능: 180 }, realCost: true, start: now },
  });
  neverSummit(r);
  // 묘지로 옮기기 전에 가진 동전으로 9번 올린다.
  const before = r.sent.slice(0, r.sent.indexOf("시작 묘지"));
  assert.equal(count(before, "지능 수련"), 9, r.out);
  const visits = between(r).map((sent) => [
    count(sent, "체질개선소"),
    count(sent, "지능 수련"),
  ]);
  const label = JSON.stringify(visits);
  assert(visits.length >= 4, r.out);
  // 2시간이 안 된 회차 뒤에는 가지 않고, 간 회차에는 반드시 올린다.
  assert.equal(visits[0][0], 0, label);
  assert(visits.filter(([went]) => went).length >= 2, label);
  for (const [i, [went, trained]] of visits.entries()) {
    assert.equal(trained > 0, went > 0, label);
    if (went) assert(!visits[i + 1]?.[0], label);
  }
  assert(r.saved.game.coins >= 1000);
});

// 이전 최종 목표를 마친 2026-12-17 실서버의 능력치. 지금 목표에는 모자라다.
const reached = { 민첩성: 180, 지능: 220, 정확도: 150 };
const lessons = (sent) =>
  sent.filter((cmd) => / 수련$/.test(cmd)).map((cmd) => cmd.slice(0, -3));

test("마지막 목표가 높아져도 묘지 전환 기준은 민첩성 150, 정확도 120이다", () => {
  const due = (stats) =>
    lapDue("", "1", proven(), graveyard, { stats: { ...reached, ...stats } });
  assert.equal(due({}), "hunt");
  assert.equal(due({ 민첩성: 150, 정확도: 120 }), "hunt");
  assert.equal(due({ 민첩성: 149 }), null);
  assert.equal(due({ 정확도: 119 }), null);
});

test("마지막 목표가 다시 미달이어도 묘지 회차 사이에 수련하고 묘지로 돌아간다", () => {
  const r = hunting({
    minutes: 540,
    slow: 130_000,
    income: 800_000,
    world: {
      stats: reached,
      realCost: true,
      start: { xp: 57_000_000, coins: 6_000_000, spirit: 0 },
    },
  });
  neverSummit(r);
  const first = r.sent.slice(0, r.sent.indexOf("시작 묘지"));
  assert.equal(lessons(first).length, 30, r.out);
  const after = between(r).map(lessons);
  const label = JSON.stringify(after) + r.out;
  assert(after.length >= 4, label);
  assert(after.some((x) => x.length), label);
  assert.deepEqual(
    new Set([...lessons(first), ...after.flat()]),
    new Set(["민첩성", "정확도"]),
  );
  assert.equal(r.memory.graveyard.fails ?? 0, 0);
});

test("새 목표의 동전이 모자라면 수련만 미루고 묘지 사냥을 계속한다", () => {
  const r = hunting({
    minutes: 100,
    world: {
      stats: reached,
      realCost: true,
      start: { xp: 57_000_000, coins: 20_000, spirit: 0 },
    },
  });
  neverSummit(r);
  assert.deepEqual(lessons(r.sent), [], r.out);
  // 한 번 확인한 뒤 2시간 동안은 수련하러 가지 않는다.
  assert.equal(count(r.sent, "체질개선소"), 1, r.out);
  assert(r.memory.coinShortAt > 0, r.out);
  assert(laps(r) > 10, r.out);
});

test("한 번에 40단계를 수련해도 답을 확인한 뒤 350ms 이상 간격으로 보낸다", () => {
  const r = hunting({
    minutes: 8,
    world: {
      stats: reached,
      realCost: true,
      start: { xp: 1_000_000_000, coins: 100_000_000, spirit: 0 },
    },
  });
  const from = r.timeline.findIndex(([, cmd]) => cmd === "체질개선소");
  const to = r.timeline.findIndex(([, cmd], i) => i > from && cmd === "밖");
  const visit = r.timeline.slice(from + 1, to);
  // 수련도를 한 번 읽고, 한 단계마다 수련과 수련도를 하나씩 보낸다.
  assert.equal(visit.length, 81, r.out);
  assert.equal(lessons(visit.map(([, cmd]) => cmd)).length, 40);
  for (let i = 1; i < visit.length; i++)
    assert(visit[i][0] - visit[i - 1][0] >= 350, JSON.stringify(visit[i]));
  neverSummit(r);
});

test("경험치가 다음 비용에 닿은 회차 뒤에만 수련하러 간다", () => {
  const r = hunting({
    minutes: 60,
    world: {
      stats: { 지능: 180 },
      realCost: true,
      start: { xp: 3_000_000, coins: 50_000_000, spirit: 0 },
    },
  });
  neverSummit(r);
  // 회차마다 35만이 들어오고 한 번에 150만 넘게 든다.
  const visits = between(r).map((sent) => [
    count(sent, "접수계"),
    count(sent, "지능 수련"),
  ]);
  const label = JSON.stringify(visits) + r.out;
  assert(visits.filter(([went]) => went).length >= 2, label);
  assert(visits.filter(([went]) => !went).length >= 6, label);
  for (const [went, trained] of visits) assert.equal(trained, went, label);
  assert.equal(r.memory.coinShortAt, undefined);
});

test("묘지 회차 뒤 수련에 실패해도 묘지로 돌아가고 30분 동안 다시 가지 않는다", () => {
  for (const broken of [
    { absent: { 구루: 999 } },
    { absent: { 준후: 999 } },
    { lessonReply: "수련할수 없습니다.\n" },
  ]) {
    const world = { needTraining: 1, start: now, ...broken };
    const label = JSON.stringify(broken);
    const r = hunting({ minutes: 25, world });
    neverSummit(r);
    assert.equal(count(r.sent, "체질개선소"), 1, label + r.out);
    assert(laps(r) > 4, label + r.out);
    assert.equal(r.memory.graveyard.fails ?? 0, 0, label);
    assert(r.memory.trainingAt > 0, label);
    const later = hunting({ minutes: 50, world });
    neverSummit(later);
    assert.equal(count(later.sent, "체질개선소"), 2, label + later.out);
  }
});

test("수련하는 길에서 응답이 끊겨도 광장을 거쳐 묘지로 돌아간다", () => {
  // 접수계와 주술학원 안쪽 방은 앞선 방문의 기록으로 알아보므로 두 번째 방문에서 끊는다.
  for (const loseCommand of [
    ...["접수계", "접수", "승강기", "지하1층", "체질개선소"],
    ...["지능 수련", "4층", "주술학원", "1층"],
  ]) {
    const r = hunting({
      minutes: 25,
      income: 1000,
      loseCommand,
      loseVisit: 2,
      world: { needTraining: 1, start: now },
    });
    neverSummit(r);
    const label = loseCommand + r.out;
    assert.match(r.out, /응답 없음/, label);
    assert(laps(r) >= 5, label);
    assert.notEqual(r.snapshot.phase, "복구 대기", label);
    assert.equal(r.memory.graveyard.fails ?? 0, 0, label);
  }
});

test("회차를 마치고 포만감이 31~39여도 광장에서 먹고 바로 잇는다", () => {
  // 실측처럼 느린 회차로 포만감 52에서 39까지 줄어든 채 광장에 온다.
  const r = hunting({
    minutes: 190,
    slow: 130_000,
    world: { start: { fullness: 52 } },
  });
  assert(between(r)[0].includes("불갈비 먹어"), r.out);
  assert.doesNotMatch(r.out, /광장 회복 대기 · 포만감/);
});

// 2026-12-17 실서버 순서: 회차 종료 → 광장 → 점수 → (경험치·수련) → 점수 → 점수.
// 몇 초 안의 세 번째 점수에 답이 없었고, 웹 모노로그의 조회까지 겹치면 두 번째부터 빠졌다.
test("회차 사이에 점수를 몰아 묻지 않아 응답을 놓치지 않는다", () => {
  for (const extra of [
    {},
    { world: { needTraining: 1, start: now } },
    // 광장에서 먹을 때는 식사 전후로 한 번씩 더 묻는다.
    { slow: 60_000, minutes: 150, world: { start: { fullness: 52 } } },
  ]) {
    const r = hunting({
      minutes: 40,
      monitor: true,
      chatter: "행인이 남쪽으로 갑니다.\n",
      ...extra,
    });
    neverSummit(r);
    assert(laps(r) >= 2, r.out);
    if (extra.slow) assert(r.sent.includes("불갈비 먹어"), r.out);
    assert.doesNotMatch(r.out, /응답 없음|응답 확인 실패|확인 필요/, r.out);
    assert(Number.isFinite(r.memory.trial.xpStart), r.out);
  }
});

test("응답 대신 다른 출력만 오면 한 번 다시 묻고 묘지로 간다", () => {
  for (const cmd of ["점수", "경험치"])
    for (const chatter of ["", "행인이 남쪽으로 갑니다.\n"]) {
      const r = hunting({
        minutes: 20,
        mute: { cmd, count: 1 },
        chatter,
      });
      neverSummit(r);
      const label = cmd + chatter + r.out;
      assert.match(r.out, new RegExp(cmd + " 응답 없음 · 한 번 재조회"), label);
      assert.equal(/응답 대신 받은 출력/.test(r.out), !!chatter, label);
      assert.doesNotMatch(r.out, /확인 필요/, label);
      assert(laps(r) >= 2, label);
    }
});

test("모의 출력은 운영과 같이 끝의 128000자만 보관한다", () => {
  const r = hunting({
    minutes: 5,
    mute: { cmd: "점수", count: 1 },
    chatter: "오래된 출력\n" + "행인이 남쪽으로 갑니다.\n".repeat(9000),
  });
  assert.equal(r.saved.text.length, 128000);
  assert.doesNotMatch(r.saved.text, /오래된 출력/);
  assert.match(r.saved.text, /행인이 남쪽으로 갑니다/);
});

test("묘지 준비에서 재조회까지 실패하면 90초 뒤 다시 준비하고, 세 번이면 산촌으로 간다", () => {
  const chatter = "행인이 남쪽으로 갑니다.\n";
  // 한 번 준비할 때 두 번씩 묻는다.
  const twice = hunting({
    minutes: 30,
    mute: { cmd: "경험치", count: 4 },
    chatter,
  });
  neverSummit(twice);
  assert.match(twice.out, /묘지 준비 재시도 1\/2 대기/);
  assert.match(twice.out, /묘지 준비 재시도 2\/2 대기/);
  assert(laps(twice) >= 2, twice.out);
  assert.equal(twice.memory.prepTries, undefined);
  const at = (text) =>
    Date.parse(
      twice.out.split("\n").find((line) => line.includes(text)).split(" ")[0],
    );
  assert(at("재시도 2/2") - at("재시도 1/2") >= 90_000, twice.out);

  const never = hunting({
    minutes: 30,
    mute: { cmd: "경험치", count: 999 },
    chatter,
  });
  assert.deepEqual(never.runs.slice(-2), [
    [graveyard, true],
    [summit, false],
  ]);
  assert.match(
    never.out,
    /묘지 대신 산촌에서 사냥 · 묘지 준비 3번 실패 · 경험치 응답 없음/,
  );
  assert.equal(never.out.match(/묘지 준비 재시도/g).length, 2, never.out);
  // 회차를 시작하지 못한 것은 회차 실패로 세지 않는다.
  assert.equal(never.memory.graveyard.fails ?? 0, 0);
});

test("산촌에서 묘지로 옮기다 점수를 놓쳐도 산촌으로 돌아가지 않는다", () => {
  const r = hunting({
    minutes: 30,
    mute: { cmd: "점수", count: 2, anywhere: true },
  });
  assert.match(r.out, /묘지 준비 재시도 1\/2 대기 · 점수 응답 없음/);
  neverSummit(r);
  assert(laps(r) >= 1, r.out);
});

test("회차가 실패하면 산촌으로 돌아가고, 연달아 두 번이면 다시 가지 않는다", () => {
  const r = hunting({ minutes: hours(4), world: { hurtAt: 5, heal: true }, disk: true });
  assert.deepEqual(
    r.runs.map(([name]) => name),
    [graveyard, summit, graveyard, summit],
    r.out,
  );
  const { graveyard: yard } = r.memory;
  assert.equal(yard.fails, 2);
  assert.equal(yard.stopped, 1);
  assert.equal(r.snapshot.graveyard.label, "중지");
  assert.match(r.out, /묘지 대신 산촌에서 사냥 · 지난 회차 실패/);
  assert.match(r.out, /묘지 대신 산촌에서 사냥 · 묘지 회차가 2번 연달아 실패해/);
  // 첫 실패 뒤에는 한 시간 동안 산촌에 머문다.
  const at = [...r.out.matchAll(/묘지 사냥 회차 시작/g)];
  assert.equal(at.length, 2);
  // 다시 시작해도 같은 번호로는 가지 않고, 번호를 바꾸면 다시 간다.
  const again = hunting({ minutes: 60, saved: r.saved }, { memory: r.memory });
  assert.equal(again.runs.length, 4, again.out);
  const renewed = hunting(
    { minutes: 60, saved: r.saved },
    { memory: r.memory, hunt: "2" },
  );
  assert(laps(renewed) > 2, renewed.out);
});

test("치료소로 옮겨지거나 돌아오지 못한 회차도 실패로 센다", () => {
  const dead = hunting({ minutes: 12, world: { deathAt: 12 } });
  assert.equal(dead.result.returned, "치료소", dead.out);
  assert.equal(dead.memory.graveyard.fails, 1);
  const first = hunting({ minutes: 20, stopAt: 5 });
  const lost = hunting(
    {
      minutes: 20,
      saved: {
        ...first.saved,
        scriptState: "completed",
        lap: { ...first.saved.lap, done: true },
        game: { ...first.saved.game, at: "산촌 14", sent: [] },
      },
    },
    { memory: first.memory },
  );
  assert.equal(lost.result.home, false, lost.out);
  assert.equal(lost.memory.graveyard.fails, 1);
  assert.deepEqual(lost.sent.filter(isMove), []);
});

test("포만감이 바닥나면 회차를 멈추고 돌아와 먹고 산촌을 잇는다", () => {
  const r = hunting({ minutes: 60, slow: 60_000, hunger: 20 });
  assert.match(r.out, /묘지 회차 중단 · 포만감 부족/);
  assert(r.sent.includes("불갈비 먹어"), r.out);
  assert.deepEqual(r.runs.at(-1), [summit, false], r.out);
});

test("사냥을 끄면 하던 회차를 마치고 산촌으로 돌아간다", () => {
  const first = hunting({ minutes: 60, stopAt: 8 });
  assert.equal(first.memory.trial.stage, "hunt");
  const r = hunting(
    { minutes: 60, saved: first.saved },
    { memory: first.memory, hunt: "0" },
  );
  assert.equal(r.result.complete, true, r.out);
  assert.deepEqual(r.runs.slice(-1), [[summit, false]]);
  assert.equal(laps(r), 1);
  assert.equal(r.memory.graveyard.fails ?? 0, 0);
});

test("묘지 사냥 중 다시 시작하거나 끊기거나 멈추면 실패로 세지 않는다", () => {
  const first = hunting({ minutes: 60, stopAt: 8 });
  const r = hunting({ minutes: 30, saved: first.saved }, { memory: first.memory });
  assert(laps(r) > 1, r.out);
  for (const [scenario, reason] of [
    [{ disconnectAt: 10 }, "접속 끊김"],
    [{ manualStopAt: 10 }, "수동 정지"],
  ]) {
    const stopped = hunting({ minutes: 60, ...scenario });
    assert.equal(stopped.result.reason, reason, stopped.out);
    assert.equal(stopped.runs.length, 1);
    assert.equal(stopped.memory.graveyard.fails ?? 0, 0);
    assert.equal(stopped.sent.at(-1), lapRoute[9].at(-1));
  }
});

test("능력치가 모자라거나 웹 모노로그가 한 바퀴 실행을 모르면 시작하지 않는다", () => {
  const weak = runAgent({ minutes: 8, world: { stats: { 민첩성: 149 } } });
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

test("마지막 방이 입구나 1번 방이 아니면 확인된 길이 나올 때까지 되짚는다", () => {
  const r = runAgent({ minutes: 60, world: { strangeEnd: true } });
  const lap = lapRoute.flat();
  // 25번에서 온 길로는 돌아갈 수 없다. 북쪽 벌레굴 입구를 거쳐 23번으로 간다.
  assert.deepEqual(
    afterLap(r.sent),
    [
      ...lap,
      ...inverse(lap.slice(25)),
      ...["북", "동", "동", "동"],
      ...inverse(there),
      ...toSummit,
    ],
    r.out,
  );
  assert.equal(r.result.complete, true);
  assert.equal(r.result.home, true);
});

test("체력이 절반보다 낮아지면 새로 싸우지 않고 확인된 길로 돌아와 산촌을 재개한다", () => {
  const r = runAgent({ minutes: 90, world: { hurtAt: 20 }, disk: true });
  const { result } = r;
  assert.equal(result.complete, false, r.out);
  assert.match(result.reason, /체력 저하 · 1200 < 1430/);
  assert.equal(result.lowHp, 1200);
  assert.equal(result.home, true);
  const walked = lapRoute.flat().slice(0, 37);
  assert.deepEqual(afterLap(r.sent), [
    ...walked,
    ...inverse(route.slice(25, 37)),
    ...["북", "동", "동", "동"],
    ...inverse(there),
  ]);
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

test("회차 중 시험을 끄고 다시 시작하면 멈추고 광장으로 돌아온다", () => {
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
  const walk = Homeward.locate(saved.lap.rooms, null, null);
  const trial = { ...memory.trial, stage: "return", walk };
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
  const twin = (from) =>
    keys.findIndex((key, i) => i > from && key === keys[i - 1]);
  // 이름과 출구가 같은 방 사이라도 두 방을 모두 확인했으면 갈림길로 가려 돌아온다.
  assert.equal(17 + twin(1), 30);
  const sorted = runAgent({ minutes: 30, loseReplyAt: twin(1) });
  assert.match(sorted.result.reason, /도착 미확인/, sorted.out);
  assert.equal(sorted.result.home, true);
  // 처음 가는 방이면 실제로 옮겨졌는지 알 수 없다.
  const lost = runAgent({ minutes: 30, loseReplyAt: twin(26) });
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

