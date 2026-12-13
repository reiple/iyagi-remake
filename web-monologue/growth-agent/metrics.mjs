const maxGapMs = 120_000;

function resourceWarnings(s) {
  const warnings = [];
  if (Number.isFinite(s?.fullness) && s.fullness <= 30)
    warnings.push(`포만감 낮음 (${s.fullness}/100)`);

  function check(label, points, threshold) {
    const { current, max } = points ?? {};
    if (
      Number.isFinite(current) &&
      Number.isFinite(max) &&
      max > 0 &&
      current < threshold(max)
    )
      warnings.push(`${label} 부족 (${current}/${max})`);
  }
  check("정신력", s?.mp, (max) => max * 0.3);
  check("이동력", s?.movement, () => 35);
  check("체력", s?.hp, (max) => max * 0.8);
  return warnings;
}

// Keep only totals and the latest observation. A null baseline blocks reuse
// of cached observations across a pause or a missing measurement.
export function measure(previous, snapshot, hunting) {
  let {
    gained = 0,
    elapsedMs = 0,
    lastAt = null,
    lastXp = null,
  } = previous ?? {};
  const at = Date.parse(snapshot?.observedAt);
  const xp = snapshot?.experience;
  const fresh = Number.isFinite(at) && (lastAt === null || at > lastAt);
  const valid = hunting && Number.isSafeInteger(xp) && xp >= 0;

  if (fresh) {
    const gap = at - lastAt;
    if (valid && lastXp !== null && gap <= maxGapMs && xp >= lastXp) {
      gained += xp - lastXp;
      elapsedMs += gap;
    }
    lastAt = at;
    lastXp = valid ? xp : null;
  } else if (!valid || at !== lastAt || xp !== lastXp) {
    lastXp = null;
  }

  return {
    xpPerHour: elapsedMs ? Math.round((gained * 3_600_000) / elapsedMs) : null,
    minutes: elapsedMs / 60_000,
    warnings: resourceWarnings(snapshot),
    gained,
    elapsedMs,
    lastAt,
    lastXp,
  };
}
