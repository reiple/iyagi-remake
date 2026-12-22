import test from "node:test";
import assert from "node:assert/strict";
import { runAgent } from "./agent.fixture.mjs";
import { id } from "./growth.mjs";
import { summit } from "./routes.mjs";

// 2026-12-23 실서버의 전산학과: 산촌 안에서 멈춘 뒤 "복귀 경로 미확인 · 좁은 산길"만 되풀이했고
// 소지품에 음식 2,800개를 둔 채 포만감 0, 정신력 0이 됐다.
const count = (list, cmd) => list.filter((x) => x === cmd).length;
const ate = (list) => list.filter((x) => /^(?:닭고기|개떡) 먹어$/.test(x)).length;
const memory = (extra = {}) => ({
  id,
  initialized: true,
  script: summit,
  hit: { damage: 9000, samples: 3 },
  prices: { 오행술: { value: 120 }, 십이지신술: { value: 31 } },
  rates: {},
  missions: Object.fromEntries([1, 2, 3, 4, 5].map((n) => ["1-" + n, "완료"])),
  banner: { at: 0, state: "착용함" },
  ...extra,
});
const starved = {
  at: "산촌 10",
  fullness: 0,
  mp: 0,
  hp: 1,
  movement: 1,
  starving: true,
  banner: true,
  ownBanner: true,
};
const stopped = (start, world = {}, extra = {}) =>
  runAgent(
    { minutes: 30, idle: { file: summit, trail: true }, world: { weak: true, heal: true, ...world, start: { ...starved, ...start } } },
    { trial: "0", memory: memory({ agentStop: "manual-0", ...extra }) },
  );

test("산촌 안에서 굶어 멈추면 먹고 회복한 뒤 오번으로 광장에 돌아온다", () => {
  const r = stopped({ food: { 닭고기: 2066, 개떡: 807 } });
  assert(ate(r.sent) >= 3 && ate(r.sent) <= 12, r.out);
  assert.equal(count(r.sent, "전산학과 오번"), 1, r.out);
  assert(r.sent.indexOf("닭고기 먹어") < r.sent.indexOf("전산학과 오번"));
  assert(r.saved.game.fullness >= 50);
  assert(r.sent.includes("점수") && r.sent.indexOf("전산학과 오번") > 0);
});

test("소지품에 없으면 더블백에서 꺼내 먹는다", () => {
  const r = stopped({}, { doubleBag: { 개떡: 100 } });
  assert(r.sent.includes("더블백 개떡 10 꺼내"), r.out);
  assert(count(r.sent, "개떡 먹어") >= 3, r.out);
  assert.equal(count(r.sent, "전산학과 오번"), 1, r.out);
});

test("음식이 전혀 없으면 분명히 남기고 조회를 되풀이하지 않는다", () => {
  const r = stopped({});
  assert.match(r.out, /먹을 것 없음 · 소지품과 더블백 모두 확인/, r.out);
  assert.equal(ate(r.sent), 0);
  // 30분에 한 번만 다시 확인한다.
  assert(count(r.sent, "더블백 속봐") <= 2, String(count(r.sent, "더블백 속봐")));
  assert(count(r.sent, "전산학과 오번") <= 3, r.out);
});

test("수동으로 멈춘 산촌에서는 먹기만 하고 움직이지 않는다", () => {
  const r = stopped({ food: { 닭고기: 50 } }, {}, { agentStop: undefined });
  assert(ate(r.sent) >= 3, r.out);
  assert.equal(count(r.sent, "전산학과 오번"), 0, r.out);
  assert.equal(r.room, "산촌 10");
});

test("산촌 혼잣말이 도는 동안 포만감이 떨어지면 멈추지 않고 먹는다", () => {
  const r = runAgent(
    { minutes: 4, startSignal: true, world: { start: { fullness: 0, food: { 닭고기: 100 } } } },
    { trial: "0", memory: memory() },
  );
  assert(ate(r.sent) >= 3 && ate(r.sent) <= 12, r.out);
  assert.equal(r.saved.scriptState, "running", r.out);
  assert.deepEqual(r.runs, []);
  assert(r.saved.game.fullness >= 50);
  assert.equal(count(r.sent, "소지품"), 1, r.sent.join());
});

test("포만감이 충분하면 산촌에서 식사 명령을 보내지 않는다", () => {
  const r = runAgent(
    { minutes: 4, startSignal: true, world: { start: { fullness: 60, food: { 닭고기: 100 } } } },
    { trial: "0", memory: memory() },
  );
  assert.equal(ate(r.sent), 0, r.out);
  assert.deepEqual(r.sent, []);
});
