import test from "node:test";
import assert from "node:assert/strict";
import { measure } from "./metrics.mjs";

function sample(minute, experience) {
  return { observedAt: new Date(minute * 60_000).toISOString(), experience };
}

test("실측 간격으로 계산하고 경험치 변화가 없는 시간도 포함한다", () => {
  const initial = measure(undefined, sample(0, 100), true);
  assert.equal(initial.xpPerHour, null);
  assert.deepEqual(measure(initial, sample(0, 100), true), initial);
  const next = measure(initial, sample(0.5, 110), true);
  assert.equal(next.xpPerHour, 1200);
  const idle = measure(JSON.parse(JSON.stringify(next)), sample(2, 110), true);
  assert.equal(idle.minutes, 2);
  assert.equal(idle.xpPerHour, 300);
});

test("수련과 누락 이후 캐시된 측정값으로 다시 시작하지 않는다", () => {
  for (const [snapshot, hunting] of [
    [sample(1, 120), false],
    [undefined, true],
    [sample(1, null), true],
    [{ observedAt: "invalid", experience: 500 }, true],
    [sample(0, 50), true],
    [sample(1, 10), true],
  ]) {
    let m = measure(undefined, sample(0, 100), true);
    m = measure(m, sample(1, 120), true);
    m = measure(m, snapshot, hunting);
    m = measure(m, sample(1, 120), true);
    m = measure(m, sample(2, 600), true);
    m = measure(m, sample(3, 610), true);
    assert.equal(m.gained, 30);
    assert.equal(m.minutes, 2);
    assert.equal(m.xpPerHour, 900);
  }
});

test("긴 공백과 경험치 감소 구간은 제외하고 다음 증가부터 누적한다", () => {
  let m = measure(undefined, sample(0, 100), true);
  m = measure(m, sample(1, 110), true);
  m = measure(m, sample(4, 900), true);
  m = measure(m, sample(5, 10), true);
  m = measure(m, sample(6, 25), true);
  assert.equal(m.minutes, 2);
  assert.equal(m.gained, 25);
  assert.equal(m.xpPerHour, 750);
});

test("사냥 중이 아니어도 현재 자원만 경고하고 누락값은 무시한다", () => {
  const points = (current) => ({ current, max: 100 });
  const low = measure(
    undefined,
    {
      fullness: 0,
      mp: points(29),
      movement: points(34),
      hp: points(79),
    },
    false,
  );
  assert.deepEqual(
    low.warnings.map((w) => w.split(" ")[0]),
    ["포만감", "정신력", "이동력", "체력"],
  );
  const recovered = measure(
    low,
    {
      fullness: 31,
      mp: points(30),
      movement: points(35),
      hp: points(80),
    },
    true,
  );
  assert.deepEqual(recovered.warnings, []);
  assert.deepEqual(measure(low, { fullness: null }, true).warnings, []);
});

test("장시간 누적해도 이력을 저장하지 않는다", () => {
  let m;
  for (let i = 0; i <= 10000; i++) m = measure(m, sample(i, i), true);
  assert.equal(m.minutes, 10000);
  assert.equal(m.xpPerHour, 60);
  assert.ok(JSON.stringify(m).length < 256);
});
