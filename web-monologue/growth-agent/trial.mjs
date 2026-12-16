import { mountain } from "./mountain.mjs";
import { graveyard, summit, zones } from "./routes.mjs";
import { entry } from "./region-advisor.mjs";

// 묘지 몹의 세기는 기록이 없다. 절반은 평소 사냥을 허용하는 80%보다 충분히 낮아
// 전투 한 번으로 시험이 끝나지 않고, 돌아오는 길에 전투를 한 번 더 치를 몫이 남는 값이다.
const minHpRatio = 0.5;
// 산촌 한 바퀴 실측(약 8분 30초)의 세 배. 이동 확인 시간과 정신력 대기를 포함한다.
export const huntLimitMs = 25 * 60_000;
export const idleLimitMs = 5 * 60_000;
// 회차 중간에서 광장까지 최대 약 90칸이므로 출발 기준과 같은 값을 남긴다.
export const minMovement = 100;
export const holdMs = 30 * 60_000;
export const maxReturns = 5;
export const returnWaitMs = 90_000;
export const minHpOf = (stats) => Math.ceil(stats.hp.max * minHpRatio);

export function trialNumber(value) {
  const no = Number(value || 0);
  if (!Number.isSafeInteger(no) || no < 0)
    throw Error("GRAVEYARD_TRIAL 설정 오류");
  return no;
}

// 번호마다 한 번만 시작한다. 첫 이동 전에 번호를 저장하므로 다시 시작해도 반복하지 않는다.
export function trialDue(no, memory, selected, view, now = Date.now()) {
  if (!no || memory.trial?.no === no || selected !== summit || !memory.trail)
    return false;
  const held = now - memory.trialHoldAt;
  if (held >= 0 && held < holdMs) return false;
  // 한 바퀴 도는 동안 허기지지 않게 출발 기준 40보다 조금 높을 때 간다. 30 이하면 먼저 먹는다.
  if (!(view.fullness >= 50 || view.meal)) return false;
  return Object.entries(entry("묘지")).every(
    ([name, min]) => view.stats?.[name] >= min,
  );
}

export function newTrial(no, gen, stats, now = Date.now()) {
  return {
    no,
    gen,
    stage: "survey",
    script: summit,
    startedAt: now,
    minHp: minHpOf(stats),
    maxHp: stats.hp.max,
    maxMp: stats.mp.max,
    fights: 0,
    tries: 0,
    kills: 0,
    mobs: {},
    damage: { count: 0, sum: 0, min: null, max: null },
    lowHp: stats.hp.current,
    lowMp: stats.mp.current,
  };
}

const mobLine = [
  /^([가-힣][가-힣 ]{0,11}?)[을를] [^\n]*태워버립니다\. \[\d+\]$/,
  /^당신은 ([가-힣][가-힣 ]{0,11}?)[을를] [^\n]*(?:때렸습니다|후려갈겼다)\. \[\d+\]$/,
  /^([가-힣][가-힣 ]{0,11}?)의 (?:공격이 빗나갔다|혼이 쓰러졌다)\.$/,
  /^([가-힣][가-힣 ]{0,11}?)[이가] 당신을 [^\n]*공격한다/,
];

// 새로 온 완성된 줄만 받아 시험 중 측정값을 쌓는다.
export function track(trial, added) {
  for (const raw of added.split("\n")) {
    for (const [, hp, mp, movement] of raw.matchAll(/\[(\d+),(\d+),(\d+)\]/g)) {
      trial.lowHp = Math.min(trial.lowHp, Number(hp));
      trial.lowMp = Math.min(trial.lowMp, Number(mp));
      trial.movement = Number(movement);
    }
    const line = raw.replace(/^(?:\s*\[\d+,\d+,\d+\])+/, "").trim();
    if (!line) continue;
    const before = trial.spell?.samples ?? 0;
    const { damage, samples, pending, step } = mountain(
      trial.spell,
      line + "\n",
      {},
      0,
      true,
    );
    trial.spell = { damage, samples, pending, step };
    if (samples > before) {
      const d = trial.damage;
      d.count++;
      d.sum += damage;
      d.min = Math.min(d.min ?? damage, damage);
      d.max = Math.max(d.max ?? damage, damage);
    }
    const mob = mobLine.map((re) => re.exec(line)?.[1]).find(Boolean);
    if (mob && (mob in trial.mobs || Object.keys(trial.mobs).length < 30))
      trial.mobs[mob] = (trial.mobs[mob] ?? 0) + 1;
    const total = /^당신 : \d+회차 -?\d+\/\d+ .*총\[(\d+)\]마리/.exec(line)?.[1];
    if (total) trial.kills = Math.max(trial.kills, Number(total));
  }
}

export function finishTrial(trial, { home, reason, lap, summitRate, now }) {
  const enteredAt = trial.enteredAt;
  const endedAt = trial.endedAt ?? now;
  const minutes = enteredAt ? (endedAt - enteredAt) / 60_000 : null;
  const xp =
    Number.isFinite(trial.xpStart) && Number.isFinite(trial.xpEnd)
      ? trial.xpEnd - trial.xpStart
      : null;
  const { count, sum, min, max } = trial.damage;
  trial.stage = "done";
  trial.result = {
    complete: !!trial.complete,
    home,
    reason: trial.reason ?? reason ?? null,
    returned: home ? (trial.way ?? null) : (reason ?? null),
    room: trial.room ?? null,
    minutes,
    totalMinutes: (now - trial.startedAt) / 60_000,
    xp,
    xpPerHour:
      xp !== null && minutes > 0 ? Math.round((xp * 60) / minutes) : null,
    summitXpPerHour: summitRate ?? null,
    kills: trial.kills,
    mobs: Object.keys(trial.mobs),
    damage: count
      ? { count, average: Math.round(sum / count), min, max }
      : null,
    lowHp: trial.lowHp,
    maxHp: trial.maxHp,
    lowMp: trial.lowMp,
    maxMp: trial.maxMp,
    missed: !!trial.missed,
    endedAt: now,
  };
  for (const key of ["path", "tail", "spell", "trail"]) delete trial[key];
  return trial.result;
}

export function trialView(trial) {
  if (!trial) return null;
  const { no, stage, startedAt, reason, kills, lowHp, lowMp, result } = trial;
  return { no, stage, startedAt, reason, kills, lowHp, lowMp, result };
}

const fmt = (n) => (n == null ? "미확인" : n.toLocaleString("ko-KR"));
export function trialSummary(trial) {
  if (!trial) return "묘지 시험 기록이 없습니다.";
  const r = trial.result;
  if (!r)
    return (
      "묘지 시험 진행 중입니다. 처치 " +
      fmt(trial.kills) +
      "마리, 최저 체력 " +
      fmt(trial.lowHp) +
      "."
    );
  return [
    r.complete ? "묘지 한 바퀴 완료" : "묘지 시험 중단 · " + r.reason,
    r.home ? "광장 복귀 확인" : "광장 복귀 못 함 · " + r.returned,
    "사냥 " + (r.minutes == null ? "시작 안 함" : r.minutes.toFixed(1) + "분"),
    "경험치 " + fmt(r.xp),
    "시간당 " + fmt(r.xpPerHour) + " (산촌 " + fmt(r.summitXpPerHour) + ")",
    "처치 " + fmt(r.kills) + "마리",
    "몹 " + (r.mobs.join(", ") || "미확인"),
    "멸겁화 " +
      (r.damage
        ? `평균 ${fmt(r.damage.average)} (${fmt(r.damage.min)}~${fmt(r.damage.max)}, ${r.damage.count}회)`
        : "미측정"),
    "최저 체력 " + fmt(r.lowHp) + "/" + fmt(r.maxHp),
    "최저 정신력 " + fmt(r.lowMp) + "/" + fmt(r.maxMp),
    ...(r.missed ? ["일부 구간 기록 누락"] : []),
  ].join(" · ");
}

export const graveyardRooms = zones[graveyard].outward.length;
