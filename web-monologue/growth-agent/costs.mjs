const reserve = 1000;
const valid = (n) => Number.isSafeInteger(n) && n >= 0;

// stats에는 최신 확인값만 전달한다. 수련도 행 자체에는 측정 시각이 없다.
export function estimate(goal, stats, prices, threshold = 50000) {
  const minimum = valid(threshold) && threshold > 0 ? threshold : 50000;
  const candidates = [];
  let unknown;
  for (const [name, target] of Object.entries(goal ?? {})) {
    const current = stats?.[name];
    if (name === "오행술" && !valid(current)) continue;
    if (!valid(target) || (valid(current) && current >= target)) continue;
    const row = prices?.[name];
    if (row?.master) continue;
    if (
      !valid(current) ||
      row?.value !== current ||
      !valid(row.cost) ||
      row.cost === 0 ||
      !valid(row.coins)
    ) {
      // 확인하지 못한 목표가 더 저렴할 수 있어 복귀 기준을 높이지 않는다.
      unknown = name;
      continue;
    }
    candidates.push({ name, cost: row.cost, coins: row.coins });
  }

  const next = candidates.sort((a, b) => a.cost - b.cost)[0];
  const limit = unknown || !next ? minimum : Math.max(minimum, next.cost);
  let reason = "기본 기준 · 확인된 수련 목표 없음";
  if (unknown) reason = `기본 기준 · ${unknown} 수련도 재확인 필요`;
  else if (next)
    reason = `${next.name} 다음 수련 경험치 ${next.cost} · 최소 ${minimum}`;

  return {
    threshold: limit,
    reason,
    affordable(xp, coins) {
      if (!valid(xp) || xp < limit || !valid(coins) || coins < reserve)
        return false;
      // 비용 미확인 시 기본 기준으로 복귀해 현장에서 수련도를 다시 읽는다.
      if (unknown) return true;
      return candidates.some(
        (row) => xp >= row.cost && coins - reserve >= row.coins,
      );
    },
  };
}
