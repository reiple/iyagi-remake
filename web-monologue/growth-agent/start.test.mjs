import test from "node:test";
import assert from "node:assert/strict";
import { graveyard, nest, summit } from "./routes.mjs";
import { runAgent } from "./agent.fixture.mjs";

// 소유자 지시(2026-12-19): 다음 사냥터로 넘어갔으면 이전 사냥터를 거치지 않는다. 산촌 혼잣말
// 실행은 시작 신호로만 쓰고, 마녀촌 주 사냥 중에는 묘지 회차 사이 벌레둥지를 들르지 않는다.
const runs = (r, name) => r.runs.filter(([x]) => x === name).length;
const banner = { start: { ownBanner: true } };

let yardMemory, witchMemory;
// 묘지 완주와 복귀를 확인한 상태.
function yardProven() {
  if (!yardMemory) {
    const r = runAgent({ minutes: 12 });
    assert.equal(r.memory.graveyard.proof?.no, 1, r.out);
    yardMemory = r.memory;
  }
  return structuredClone(yardMemory);
}
// 묘지와 마녀촌 모두 완주와 복귀를 확인한 상태.
function witchProven() {
  if (!witchMemory) {
    const r = runAgent(
      { minutes: 75, world: banner },
      { trial: "0", witch: "1", memory: yardProven() },
    );
    assert.equal(r.memory.witch.proof?.no, 1, r.out);
    witchMemory = r.memory;
  }
  return structuredClone(witchMemory);
}

test("산촌 혼잣말을 막 실행하면 산촌 회차를 돌지 않고 가는 길 끝에서 멈춰 바로 묘지로 간다", () => {
  const r = runAgent(
    { minutes: 20, startSignal: true },
    { trial: "1", hunt: "1", memory: yardProven() },
  );
  assert.match(r.out, /산촌 혼잣말은 시작 신호 · 산촌 회차 없이 묘지에 가러 복귀/, r.out);
  // 산촌 회차가 끝나기(8분 30초) 전에 묘지 회차를 시작했다.
  assert.doesNotMatch(r.out, /회차 종료, 묘지로 옮기러 복귀/);
  assert.equal(r.runs[0][0], graveyard, r.out);
  assert.equal(runs(r, summit), 0);
  assert(r.memory.graveyard.laps >= 1 || r.memory.trial?.hunt, r.out);
});

test("묘지가 차례가 아니면 산촌 혼잣말을 그대로 둔다", () => {
  // 묘지 주 사냥을 켜지 않았고 시험도 이미 마쳤다.
  const r = runAgent({ minutes: 6, startSignal: true }, { trial: "1", memory: yardProven() });
  assert.doesNotMatch(r.out, /시작 신호/);
  assert.equal(r.runs.length, 0, r.out);
});

test("마녀촌 주 사냥을 켜면 산촌에서 바로 마녀촌으로 가고 묘지를 거치지 않는다", () => {
  const r = runAgent(
    { minutes: 40, startSignal: true, world: banner },
    { trial: "1", hunt: "1", nestHunt: "1", witch: "1", witchHunt: "1", memory: witchProven() },
  );
  assert.match(r.out, /산촌 회차 없이 마녀촌에 가러 복귀/, r.out);
  assert(r.sent.includes("서양이동"));
  assert.equal(runs(r, graveyard), 0, r.out);
  assert.equal(runs(r, summit), 0);
});

// 소유자 규칙(2026-12-19, 시험 5번 뒤): WITCH_HUNT를 켜면 묘지·둥지 회차 대신 마녀촌 회차만 돈다.
test("마녀촌 주 사냥을 켜면 마녀촌 회차가 실패해도 묘지나 벌레둥지로 가지 않는다", () => {
  const settings = { trial: "1", hunt: "1", nestHunt: "1", witch: "1" };
  const scenario = { minutes: 150, world: { witchHurtAt: 30, heal: true, ...banner } };
  const r = runAgent(scenario, { ...settings, witchHunt: "1", memory: witchProven() });
  const first = r.memory.witch.runs.findLast((run) => run.hunt);
  assert.equal(first.hunt, true, r.out);
  assert.match(first.reason, /^체력 저하/);
  assert.equal(runs(r, graveyard), 0, r.out);
  assert(!r.sent.includes("땅속"), r.out);
  assert.equal(r.memory.nest.visits, undefined);
  // 실패 보류가 끝나면 다시 마녀촌으로 간다.
  assert(r.memory.witch.runs.filter((run) => run.hunt).length >= 2, r.out);
  // 마녀촌 주 사냥을 끄면 지금처럼 묘지 회차 사이에 둥지를 들른다.
  const off = runAgent(
    { minutes: 150 },
    { ...settings, witch: "0", witchHunt: "0", memory: witchProven() },
  );
  assert(runs(off, graveyard) >= 1, off.out);
  assert(off.sent.includes("땅속"), off.out);
  assert.equal(runs(off, nest), 0);
});
