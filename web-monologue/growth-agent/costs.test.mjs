import test from "node:test";
import assert from "node:assert/strict";
import { estimate } from "./costs.mjs";

const goal = Object.freeze({ 민첩성: 80, 지능: 80, 인내: 60, 오행술: 40 });
const stats = Object.freeze({ 민첩성: 77, 지능: 76, 인내: 60 });
const prices = Object.freeze({
  민첩성: Object.freeze({ value: 77, cost: 72000, coins: 50 }),
  지능: Object.freeze({ value: 76, cost: 62000, coins: 300 }),
  인내: Object.freeze({ value: 60, cost: 100, coins: 0 }),
  오행술: Object.freeze({ value: 39, cost: 51000, coins: 10 }),
});

test("미달 목표 중 가장 싼 한 번의 수련 비용과 예비금 경계", () => {
  const { threshold, reason, affordable } = estimate(goal, stats, prices);
  assert.equal(threshold, 62000);
  assert.match(reason, /지능/);
  assert.equal(affordable(61999, 1300), false);
  assert.equal(affordable(62000, 1299), false);
  assert.equal(affordable(62000, 1300), true);
});

test("경험치와 동전 조건을 같은 수련이 충족해야 한다", () => {
  const { affordable } = estimate(goal, stats, prices);
  assert.equal(affordable(71999, 1050), false);
  assert.equal(affordable(72000, 1049), false);
  assert.equal(affordable(72000, 1050), true);
});

test("지정 최소값이 더 높으면 수련 가능해도 최소값까지 대기", () => {
  const { threshold, affordable } = estimate(goal, stats, prices, 80000);
  assert.equal(threshold, 80000);
  assert.equal(affordable(79999, 1300), false);
  assert.equal(affordable(80000, 1300), true);
});

test("현재 수치가 별도로 확인된 미달 오행술만 반영", () => {
  for (const [오행술, expected] of [
    [undefined, 62000],
    [39, 51000],
    [40, 62000],
    [41, 62000],
    [38, 50000],
  ]) {
    assert.equal(
      estimate(goal, { ...stats, 오행술 }, prices).threshold,
      expected,
    );
  }
});

test("모든 목표 달성 또는 오행술 수치만 미확인이면 복귀하지 않는다", () => {
  const done = { 민첩성: 80, 지능: 81, 인내: 60 };
  for (const current of [done, { ...done, 오행술: 40 }]) {
    const result = estimate(goal, current, prices);
    assert.equal(result.threshold, 50000);
    assert.equal(result.affordable(100000, 10000), false);
  }
});

test("누락, 수치 불일치, 잘못된 비용은 기본 기준으로 재확인", () => {
  for (const patch of [
    { value: 75 },
    { value: 77 },
    { cost: 0 },
    { cost: Infinity },
    { cost: "62000" },
    { coins: -1 },
    { coins: undefined },
  ]) {
    const result = estimate(goal, stats, {
      ...prices,
      지능: { ...prices.지능, ...patch },
    });
    assert.equal(result.threshold, 50000);
    assert.match(result.reason, /재확인/);
  }
  assert.equal(estimate(goal, undefined, prices).threshold, 50000);
  const { threshold, affordable } = estimate(goal, stats, undefined, 45000);
  assert.equal(threshold, 45000);
  assert.equal(affordable(44999, 1000), false);
  assert.equal(affordable(45000, 999), false);
  assert.equal(affordable(45000, 1000), true);
});

test("동전 비용 0도 예비금은 유지하고 입력 변경은 기존 판단에 영향 없음", () => {
  const row = { value: 76, cost: 49000, coins: 0 };
  const { threshold, affordable } = estimate({ 지능: 80 }, stats, {
    지능: row,
  });
  row.coins = 1;
  assert.equal(threshold, 50000);
  assert.equal(affordable(50000, 999), false);
  assert.equal(affordable(50000, 1000), true);
  assert.equal(affordable(NaN, 1000), false);
  assert.equal(affordable(50000, undefined), false);
});
