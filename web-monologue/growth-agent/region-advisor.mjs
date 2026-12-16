// Guide thresholds are entry criteria, independent of the training budget.
// This subagent receives measurements only. It cannot send game commands.
const progression = {
  폐가촌: {
    next: "산촌",
    targets: {
      민첩성: 80,
      지능: 80,
      인내: 60,
      정확도: 60,
      오행술: 40,
      "멸겁화 피해": 3000,
    },
  },
  산촌: { next: "별장", targets: { 민첩성: 120, 정확도: 100 } },
  별장: { next: "묘지", targets: { 민첩성: 150, 정확도: 120 } },
  묘지: { next: "벌레둥지", targets: { 민첩성: 180, 정확도: 150 } },
  벌레둥지: {
    next: "마녀촌",
    targets: { 민첩성: 240, 정확도: 180, 레벨: 130 },
    mission: "1-4",
  },
  마녀촌: { next: "폐허수도원", targets: { 민첩성: 280, 정확도: 230 } },
  폐허수도원: {
    next: "카타 1층",
    targets: { 민첩성: 300, 정확도: 260, 인내: 250, 레벨: 200 },
    mission: "1-5",
  },
  "카타 1층": { next: "카타 2층", targets: { 민첩성: 340, 정확도: 300 } },
};
// 이 지역에 들어가는 능력치 기준.
export const entry = (zone) =>
  Object.values(progression).find(({ next }) => next === zone).targets;
const format = (n) => n.toLocaleString("ko-KR");
export function resourceGaps(s) {
  const gaps = [];
  if (!(s.hp?.max > 0 && s.hp.current >= s.hp.max * 0.8)) gaps.push("체력 80%");
  if (!(s.mp?.max > 0 && s.mp.current >= s.mp.max * 0.7))
    gaps.push("정신력 70%");
  if (!(s.movement?.current >= 100)) gaps.push("이동력 100");
  if (!(s.fullness >= 40)) gaps.push("포만감 40");
  return gaps;
}

// 실제로 오가는 두 사냥터의 누적 시간당 경험치.
function compareRates(rates) {
  const rows = ["산촌", "묘지"].filter((zone) =>
    Number.isFinite(rates?.[zone]?.xpPerHour),
  );
  if (rows.length < 2) return null;
  return (
    "지금까지 시간당 경험치는 " +
    rows
      .map(
        (zone) =>
          `${zone} ${format(rates[zone].xpPerHour)}점(${Math.round(rates[zone].minutes)}분)`,
      )
      .join(", ") +
    "입니다."
  );
}

export function adviseRegion(s, now = Date.now()) {
  const rule = Object.hasOwn(progression, s.region)
    ? progression[s.region]
    : null;
  const base = {
    current: s.region,
    next: rule?.next ?? null,
    requirements: [],
  };
  const compare = ["산촌", "묘지"].includes(s.region) ? compareRates(s.rates) : null;
  function verdict(label, reason) {
    return {
      ...base,
      label,
      reason,
      compare,
      summary:
        (base.next ? base.current + " → " + base.next + " · " : "") +
        label +
        ". " +
        reason +
        (compare ? " " + compare : ""),
    };
  }
  if (!rule)
    return verdict(
      "판단 보류",
      "이 지역의 다음 이동 기준을 확인하지 못했습니다.",
    );
  const age = now - Date.parse(s.observedAt);
  if (
    !["사냥 중", "복귀 대기"].includes(s.phase) ||
    s.stale ||
    s.state !== "ok" ||
    !(age >= -5000 && age < 120000)
  )
    return verdict("판단 보류", "사냥 중에 측정한 최신 상태가 필요합니다.");
  const values = {
    ...s.stats,
    레벨: s.level,
    오행술: s.skill,
    "멸겁화 피해": s.mountain?.damage,
  };
  const gaps = [];
  let missing = false;
  for (const [name, target] of Object.entries(rule.targets)) {
    const value = values[name];
    const known = Number.isFinite(value);
    base.requirements.push({ name, target, value: known ? value : null });
    if (!known) {
      missing = true;
      gaps.push(name + " 미확인");
    } else if (value < target)
      gaps.push(name + " " + format(target - value) + " 부족");
  }
  if (gaps.length)
    return verdict(
      missing ? "판단 보류" : "현재 지역 유지",
      gaps.join(", ") + ".",
    );
  if (
    rule.mission &&
    !(
      Array.isArray(s.completedMissions) &&
      s.completedMissions.includes(rule.mission)
    )
  )
    return verdict(
      "임무 확인",
      "임무 " + rule.mission + " 완료 여부를 먼저 확인하세요.",
    );
  const resources = resourceGaps(s);
  if (resources.length)
    return verdict(
      "회복 대기",
      "이동 전 " + resources.join(", ") + " 이상이 필요합니다.",
    );
  if (rule.next === "산촌" && !s.mountain?.ready)
    return verdict("판단 보류", "멸겁화 실측 기록을 다시 확인합니다.");
  const a = s.rates?.[s.region],
    b = s.rates?.[rule.next];
  const enough = (r) =>
    r?.minutes >= 10 && Number.isFinite(r.xpPerHour) && r.xpPerHour >= 0;
  const tip =
    rule.next === "벌레둥지" && !(s.stats?.지능 >= 220)
      ? " 풍뎅이는 제외하세요."
      : "";
  const caution =
    rule.next === "산촌"
      ? " 실제 전환 전에 광장에서 왕복 경로를 점검합니다."
      : " 왕복 경로가 검증되기 전에는 자동으로 이동하지 않습니다.";
  if (!enough(a) || !enough(b))
    return verdict(
      "시험 권장",
      "진입 기준을 충족했습니다. 두 지역의 사냥 기록이 각각 10분 이상 있어야 효율을 비교할 수 있습니다." +
        tip +
        caution,
    );
  const comparison =
    "시간당 경험치는 " +
    s.region +
    " " +
    format(a.xpPerHour) +
    "점, " +
    rule.next +
    " " +
    format(b.xpPerHour) +
    "점입니다.";
  return b.xpPerHour > a.xpPerHour
    ? verdict("이동 권장", comparison + tip + caution)
    : verdict(
        "현재 지역 유지",
        comparison + " 다음 지역의 효율이 더 높지 않습니다.",
      );
}
