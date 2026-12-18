import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { graveyard, summit } from "./routes.mjs";
import { runAgent } from "./agent.fixture.mjs";
import { direct } from "./chat.mjs";
import { lapForNest, maxNestSkip, recordVisit, visitDue, visitView } from "./trial.mjs";

// 묘지 완주와 복귀를 확인한 상태에서 묘지 주 사냥과 둥지 방문을 켠다.
let provenMemory;
function proven() {
  if (!provenMemory) {
    const r = runAgent({ minutes: 12 });
    assert.equal(r.memory.graveyard.proof?.no, 1, r.out);
    provenMemory = r.memory;
  }
  return structuredClone(provenMemory);
}
const run = (scenario, extra = {}) =>
  runAgent({ minutes: 60, ...scenario }, {
    trial: "1",
    hunt: "1",
    nestHunt: "1",
    memory: proven(),
    ...extra,
  });
// 묘지 회차와 둥지 방문의 순서.
const order = (r) =>
  [...r.out.matchAll(/묘지 사냥 회차 시작|벌레둥지 방문 시작/g)].map(([x]) =>
    x.startsWith("묘지") ? "묘지" : "둥지",
  );
const visits = (r) => r.out.split("벌레둥지 방문 시작").length - 1;
function yardKeepsGoing(r) {
  const yard = r.memory.graveyard;
  assert.equal(yard.fails ?? 0, 0, r.out);
  assert.equal(yard.stopped, undefined);
  assert(r.runs.every(([name]) => name === graveyard), r.out);
}

test("묘지 회차를 마칠 때마다 다음 회차 전에 둥지를 한 바퀴 들르고 결과를 나란히 남긴다", () => {
  const r = run({ minutes: 90 });
  yardKeepsGoing(r);
  // 묘지 회차와 둥지 방문이 번갈아 온다. 첫 묘지 회차 전에는 들르지 않는다.
  const seq = order(r);
  assert.equal(seq[0], "묘지", seq.join(" "));
  for (let i = 1; i < seq.length; i++)
    assert(!(seq[i] === "둥지" && seq[i - 1] === "둥지"), seq.join(" "));
  assert(visits(r) >= 3, r.out);
  const { nest } = r.memory;
  assert.equal(nest.total.visits, nest.visits.length);
  const last = nest.visits[0];
  assert.equal(last.complete, true);
  assert.equal(last.kills, 24);
  assert.equal(last.xp, 240_000);
  assert.equal(last.dodged, 0);
  assert(last.minutes > 0 && last.xpPerHour > 0);
  // 정식 방문은 시험 번호를 쓰지 않는다.
  assert.equal(nest.no, undefined);
  assert.equal(nest.result, undefined);
  const view = r.snapshot.nest;
  assert.equal(view.hunt, true);
  assert(view.rate > 0 && view.yardRate > 0);
  assert.match(
    direct(r.snapshot, "벌레둥지 방문 결과는?"),
    /시간당 경험치 둥지 [\d,]+ · 묘지 [\d,]+ · 방문 \d+번 · 마지막 방문 한 바퀴 완료/,
  );
  assert.match(r.out, /벌레둥지 회차 결과 \{/);
  // 둥지에서도 명령은 350ms보다 촘촘하게 나가지 않는다.
  for (let i = 1; i < r.timeline.length; i++)
    assert(r.timeline[i][0] - r.timeline[i - 1][0] >= 350);
});

test("켜지 않으면 지금처럼 묘지만 돌고, 켜면 번호 시험 대신 방문한다", () => {
  const off = run({ minutes: 30 }, { nestHunt: "0" });
  assert(!off.sent.includes("땅속"), off.out);
  assert.equal(off.memory.nest.visits, undefined);
  assert.notEqual(off.snapshot.nest.hunt, true);
  const both = run({ minutes: 40 }, { nest: "3" });
  assert.equal(both.memory.nest.no, undefined, both.out);
  assert(!both.out.includes("한 바퀴 시험 사냥 시작"));
  assert(visits(both) >= 1, both.out);
  const compose = fs.readFileSync(new URL("./compose.yaml", import.meta.url), "utf8");
  assert.match(compose, /NEST_HUNT: "\$\{NEST_HUNT:-0\}"/);
});

test("다른 사용자와 겹쳐 일찍 돌아오면 다음 묘지 회차는 둥지 없이 돌고 겹칠수록 오래 쉰다", () => {
  const r = run({ minutes: 120, world: { follow: true } });
  yardKeepsGoing(r);
  const { nest } = r.memory;
  assert(nest.visits.length >= 2, r.out);
  for (const visit of nest.visits) {
    assert.equal(visit.reason, "다른 사용자와 3칸 연속 겹침");
    assert.equal(visit.home, true);
    assert.equal(visit.dodged, 3);
  }
  // 둥지 사이의 묘지 회차가 겹칠 때마다 하나씩 늘고 상한에서 멈춘다.
  const gaps = order(r)
    .join("")
    .split("둥지")
    .slice(1, -1)
    .map((x) => x.length / 2 - 1);
  assert(gaps.length >= 4, order(r).join(" "));
  assert.deepEqual(
    gaps,
    gaps.map((_, i) => Math.min(i + 1, maxNestSkip)),
    order(r).join(" "),
  );
  assert.match(direct(r.snapshot, "벌레둥지 방문 기록"), /일찍 돌아옴 · 다른 사용자와 3칸 연속 겹침/);
});

test("쉬는 회차는 겹친 횟수만큼 늘고 상한이 있으며, 겹치지 않으면 바로 다시 들른다", () => {
  const nest = {};
  const visit = (reason, dodged = 0) =>
    recordVisit(nest, {
      result: { reason, dodged, xp: 0, totalMinutes: 5, complete: !reason, home: true },
    });
  const skips = [];
  for (let i = 0; i < 6; i++) {
    visit("다른 사용자와 3칸 연속 겹침", 3);
    skips.push(nest.skip);
  }
  assert.deepEqual(skips, [1, 2, 3, 4, maxNestSkip, maxNestSkip]);
  // 비켜 간 방이 많은 것도 겹친 것으로 본다.
  visit(null, 5);
  assert.equal(nest.skip, maxNestSkip);
  visit(null, 4);
  assert.equal(nest.skip, 0);
  // 그 밖의 이유로 그만두면 한 회차만 쉰다.
  visit("이동력 회복 제한 시간 초과 · 90");
  assert.deepEqual([nest.skip, nest.crowded], [1, 0]);
  lapForNest(nest);
  assert.equal(nest.visitDue, undefined);
  lapForNest(nest);
  assert.equal(nest.visitDue, true);
  assert.equal(nest.visits.length, 9);
  assert.equal(nest.total.visits, 9);
  // 수련 우선 목표와 묘지 회차가 이어지는지 확인한다.
  const stats = { 민첩성: 240, 지능: 220, 정확도: 180, 다리힘: 130 };
  const memory = { nest, prices: { 오행술: { value: 120 } } };
  assert(visitDue(true, memory, true, stats));
  assert(!visitDue(false, memory, true, stats));
  assert(!visitDue(true, memory, false, stats));
  assert(!visitDue(true, memory, true, { ...stats, 다리힘: 129 }));
  assert(!visitDue(true, { ...memory, prices: {} }, true, stats));
  assert.deepEqual(visitView({ ...memory, prices: {} }, stats).reason, "오행술 120");
});

test("둥지에서 응답이 늦거나 길을 확인하지 못하면 둥지만 그만두고 묘지를 잇는다", () => {
  const late = run({ minutes: 70, monitor: true, late: { at: 6, ms: 400_000 } });
  yardKeepsGoing(late);
  const visit = late.memory.nest.visits.at(-1);
  assert.match(visit.reason, /응답 없음/, late.out);
  assert.equal(visit.home, true);
  assert(order(late).lastIndexOf("묘지") > order(late).indexOf("둥지"), order(late).join(" "));
  // 한 번 그만둔 뒤 다음 묘지 회차 한 번은 둥지 없이 돈다.
  assert.equal(late.memory.nest.skip <= 1, true);
  // 원본 길의 출구가 보이지 않으면 거기서 멈추고 돌아온다.
  const odd = run({ minutes: 50, world: { sealed: "2 동" } });
  yardKeepsGoing(odd);
  assert.match(odd.memory.nest.visits.at(-1).reason, /동 출구 없음/, odd.out);
  assert.equal(odd.memory.nest.visits.at(-1).home, true);
});

test("수련 우선 목표를 채우지 않았으면 둥지에 들르지 않는다", () => {
  const memory = proven();
  memory.prices.오행술 = { value: 119, cost: 1000, coins: 100 };
  // 수련도 실패해 오행술이 119에 머문다.
  const r = run(
    { minutes: 30, world: { start: { skill: 119 }, lessonReply: "수련할수 없습니다.\n" } },
    { memory },
  );
  assert(!r.sent.includes("땅속"), r.out);
  assert.equal(r.snapshot.nest.label, "조건 미달");
  assert(r.runs.some(([name]) => name === graveyard) && !r.runs.some(([n]) => n === summit));
});
