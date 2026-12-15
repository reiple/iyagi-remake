import test from "node:test";
import assert from "node:assert/strict";
import { adviseRegion } from "./region-advisor.mjs";
import { direct } from "./chat.mjs";
const now = Date.now();
const base = {
  at: now,
  observedAt: new Date(now).toISOString(),
  phase: "사냥 중",
  state: "ok",
  xp: 200,
  region: "산촌",
  stats: { 민첩성: 120, 정확도: 100 },
  hp: { current: 80, max: 100 },
  mp: { current: 70, max: 100 },
  movement: { current: 100 },
  fullness: 40,
};
const advise = (patch) => adviseRegion({ ...base, ...patch }, now);
test("지역마다 바로 다음 후보만 평가", () => {
  const route = [
    "폐가촌",
    "산촌",
    "별장",
    "묘지",
    "벌레둥지",
    "마녀촌",
    "폐허수도원",
    "카타 1층",
    "카타 2층",
  ];
  for (const [i, region] of route.entries()) {
    const r = advise({
      region,
      stats: { 민첩성: 340, 정확도: 300, 지능: 220, 인내: 250 },
      skill: 40,
      mountain: { damage: 3000, ready: true },
      level: 200,
      completedMissions: ["1-4", "1-5"],
    });
    assert.equal(r.next, route[i + 1] ?? null);
    assert.equal(r.label, r.next ? "시험 권장" : "판단 보류");
  }
});
test("부족량과 미측정 구분", () => {
  const r = advise({ stats: { 민첩성: 102, 정확도: 85 } });
  assert.equal(r.label, "현재 지역 유지");
  assert.match(r.reason, /민첩성 18 부족, 정확도 15 부족/);
  assert.equal(advise({ stats: {} }).label, "판단 보류");
  assert.equal(
    advise({
      region: "폐가촌",
      stats: { ...base.stats, 지능: 80, 인내: 60 },
      skill: 40,
      mountain: { ready: true, damage: 2999 },
    }).label,
    "현재 지역 유지",
  );
});
test("수련 중, 지연, 알 수 없는 지역은 보류", () => {
  for (const patch of [
    { phase: "수련" },
    { stale: true },
    { state: "offline" },
    { observedAt: new Date(now - 120000).toISOString() },
    { region: "광장" },
  ])
    assert.equal(advise(patch).label, "판단 보류");
});
test("출발 자원 및 임무 확인", () => {
  for (const patch of [
    { mp: { current: 69, max: 100 } },
    { hp: null },
    { movement: { current: 99 } },
    { fullness: 39 },
  ])
    assert.equal(advise(patch).label, "회복 대기");
  assert.equal(
    advise({
      region: "벌레둥지",
      level: 130,
      stats: { 민첩성: 240, 정확도: 180 },
    }).label,
    "임무 확인",
  );
});
test("두 지역 10분 이상 실측 후 더 높은 효율일 때만 이동 권장", () => {
  const rate = (xpPerHour, minutes = 10) => ({ minutes, xpPerHour });
  const result = (a, b) => advise({ rates: { 산촌: a, 별장: b } }).label;
  assert.equal(result(rate(1), rate(2, 9)), "시험 권장");
  assert.equal(result(rate(1, 9), rate(2)), "시험 권장");
  assert.equal(result(rate(2), rate(2)), "현재 지역 유지");
  assert.equal(result(rate(2), rate(1)), "현재 지역 유지");
  assert.equal(result(rate(1), rate(2)), "이동 권장");
});
test("지역 질문은 사냥터 판정을 읽고 이동 명령은 거절", () => {
  const s = { ...base, mountain: { ready: true }, advisor: advise({}) };
  for (const q of [
    "다음 사냥터는?",
    "산촌에서 별장으로 넘어가도 돼?",
    "다음 지역으로 넘어가야 할까?",
  ])
    assert.equal(direct(s, q), s.advisor.summary);
  assert.match(direct(s, "별장으로 이동해줘"), /조회 전용/);
});
