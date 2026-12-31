import { mountain } from "./mountain.mjs";
import { summit, village } from "./routes.mjs";
import { entry, resourceGaps } from "./region-advisor.mjs";
import { ownNames } from "./nest-lap.mjs";
import { characterName } from "./character.mjs";

// 첫 시험의 최저 체력은 94%였다. 절반은 전투 한 번으로 회차가 끝나지 않고,
// 돌아오는 길에 전투를 한 번 더 치를 몫이 남는 값이다.
const minHpRatio = 0.5;
// 마녀촌에서 새 몹을 치기 시작하는 체력. 이보다 낮으면 먼저 덤빈 몹만 상대하고 지나간다.
export const engageHpRatio = 0.7;
// 실측 속도(24.8분에 11/40)로 한 바퀴는 약 90분이다. 총 시간은 그 두 배까지 둔다.
export const lapLimitMs = 180 * 60_000;
// 방도 처치 수도 늘지 않는 시간. 멸겁화를 30번 넘게 쓴 왕역귀 전투(5분 이상)의 약 네 배다.
export const stallLimitMs = 20 * 60_000;
// 이동도 전투도 전혀 없는 시간.
export const idleLimitMs = 5 * 60_000;
// 회차 중간에서 광장까지 최대 약 90칸이므로 그만큼 남긴다. 출발할 때는 두 배를 확인한다.
export const minMovement = 100;
// 마녀촌·폐허수도원·카타 1층은 한 칸 이동력 소모가 크고 공격 금지 방에서는 쉴 수 없어
// 안전 방에서는 최대치의 30%(최소 minMovement) 아래로 내려가면 먼저 쉰다.
export const westMinMovement = (maxMovement = 0) =>
  Math.max(minMovement, Math.ceil((maxMovement || 0) * 0.3));
export const startMovement = 200;
// 포만감은 40분에 약 6 줄었다. 50에서 출발하면 총 제한 시간을 다 써도 약 23이 남는다.
export const startFullness = 50;
export const minFullness = 20;
export const holdMs = 30 * 60_000;
// 회차 실패의 기본 보류 시간이다. 서양 사냥터의 첫 겹침·불 없음 중단은 예외다.
export const failHoldMs = 60 * 60_000;
const westShortHoldMs = 15 * 60_000;
export const maxFails = 2;
// 광장에서 조회 응답을 놓쳐 묘지 준비를 마치지 못했을 때 다시 준비하는 횟수.
export const maxPrepRetries = 2;
export const maxReturns = 5;
export const returnWaitMs = 90_000;
export const minHpOf = (stats) => Math.ceil(stats.hp.max * minHpRatio);

export function settingNumber(name, value) {
  const no = Number(value || 0);
  if (!Number.isSafeInteger(no) || no < 0) throw Error(name + " 설정 오류");
  return no;
}
// 마녀촌은 오번 몫을 남기며 118방을 돌아야 해서 정신력이 이만큼 찬 뒤 떠난다. 시험 5번은 광장에서
// 70%로 떠나 최저 674/5,800까지 내려갔다.
export const witchStartMp = 0.9;
// 마녀촌은 길이 길어 이동력도 최대치의 이만큼 찬 뒤 떠난다. 2026-12-19 전산학과는 이동력 200으로
// 떠나 3분 만에 50이 되어 10/118방에서 멈췄다.
export const witchStartMovement = 0.9;
// 이동력 부족, 응답 확인 실패, 도착 방 미확인처럼 광장에서 회복하고 다시 가면 되는 중단이다.
// 광장에 돌아왔으면 연달아 maxRetries번까지 실패로 세지 않는다.
export const recoverable = (reason = "") =>
  /이동력|응답 확인 실패|응답 없음|응답 지연|도착 방 미확인|현재 방 미확인|결과 불명|정신력 회복 제한/.test(
    reason,
  );
export const maxRetries = 3;
// 불이 없어 어두운 방을 못 지난 중단은 복귀하면 중지 횟수에 세지 않는다.
export const unlit = (reason = "") => /^어두운 방 · [^\n]*없음$/.test(reason);
const westShortReasons = new Set([
  "다른 사용자와 3곳 연속 겹침",
  "어두운 방 · 호롱불·관솔불 없음",
]);
const westFailureHold = (book) => book.benignFails === 1 ? westShortHoldMs : failHoldMs;
// full이면 마녀촌 출발 기준(정신력 witchStartMp)을 쓴다.
export function lapGaps(stats, full = false) {
  const gaps = resourceGaps(stats).filter(
    (gap) => !/이동력|포만감/.test(gap) && !(full && /정신력/.test(gap)),
  );
  if (full && !(stats.mp?.max > 0 && stats.mp.current >= stats.mp.max * witchStartMp))
    gaps.push("정신력 " + Math.round(witchStartMp * 100) + "%");
  const movement = full
    ? Math.ceil(stats.movement.max * witchStartMovement)
    : Math.min(startMovement, stats.movement.max * 0.8);
  if (stats.movement.current < movement) gaps.push("이동력 " + movement);
  if (!(stats.fullness >= startFullness)) gaps.push("포만감 " + startFullness);
  return gaps;
}

// 묘지를 주 사냥터로 쓸 수 있는지. 완주와 자동 복귀를 상태 기록으로 확인한 뒤에만 쓴다.
export function huntView(no, yard, now = Date.now()) {
  const left = yard.failedAt + failHoldMs - now;
  const [label, reason] = !no
    ? ["꺼짐", "산촌에서 사냥합니다."]
    : !yard.proof
      ? ["시험 필요", "한 바퀴 완주와 자동 복귀를 확인할 때까지 산촌에서 사냥합니다."]
      : yard.stopped === no
        ? [
            "중지",
            `묘지 회차가 ${maxFails}번 연달아 실패해 산촌에서 사냥합니다. 다시 하려면 GRAVEYARD_HUNT 번호를 바꾸세요.`,
          ]
        : left > 0 && left <= failHoldMs
          ? ["보류", `지난 회차 실패 · ${Math.ceil(left / 60_000)}분 뒤 다시 갑니다.`]
          : ["사용", "묘지에서 회차를 반복합니다."];
  return { on: !!no, label, reason, laps: yard.laps ?? 0, fails: yard.fails ?? 0 };
}

// 다음에 광장에 있을 때 묘지로 갈지. 시험은 번호마다 한 번만 시작한다.
// 첫 이동 전에 번호를 저장하므로 다시 시작해도 반복하지 않는다.
export function lapDue(trialNo, huntNo, memory, selected, view, now = Date.now()) {
  if (selected === village || !memory.trail) return null;
  const held = now - memory.trialHoldAt;
  if (held >= 0 && held < holdMs) return null;
  if (
    !Object.entries(entry("묘지")).every(([name, min]) => view.stats?.[name] >= min)
  )
    return null;
  if (huntView(huntNo, memory.graveyard, now).label === "사용") return "hunt";
  return trialNo && memory.trial?.no !== trialNo && selected === summit
    ? "trial"
    : null;
}

// 마지막 목표보다 먼저 채우고, 그 뒤에도 유지한다. 벌레둥지 시험도 둘 다 채운 뒤에 한다.
// 값은 여기서만 바꾼다.
export const focus = { 다리힘: 130, 오행술: 120 };
// 광장에 있을 때 벌레둥지 시험을 시작할지. 묘지 주 사냥이 켜져 있어도 번호마다 한 번 한다.
// 거대풍뎅이도 잡으므로 공략의 지능 기준까지 본다.
const nestEntry = { ...entry("벌레둥지"), 지능: 220, ...focus };
export function nestDue(no, memory, selected, view, now = Date.now()) {
  return nestView(no, memory, selected, view.stats, now).label === "대기";
}
export function nestView(no, memory, selected, stats, now = Date.now()) {
  const { trial, nest = {} } = memory;
  const left = nest.holdAt + holdMs - now;
  // 오행술은 점수에 나오지 않아 주술학원에서 확인한 값을 쓴다. 확인 전이면 시작하지 않는다.
  const values = { ...stats, 오행술: memory.prices?.오행술?.value };
  const gaps = Object.entries(nestEntry).filter(([name, min]) => !(values[name] >= min));
  const [label, reason] =
    trial?.nest && !trial.result
      ? ["진행 중", "마치면 광장으로 돌아옵니다."]
      : !no
        ? ["꺼짐", "NEST_TRIAL 번호를 지정하면 한 번 시험합니다."]
        : nest.no === no
          ? ["시험 마침", `${no}번 시험을 마쳤습니다. 다시 하려면 NEST_TRIAL 번호를 바꾸세요.`]
          : left > 0 && left <= holdMs
            ? [
                "보류",
                `${nest.holdReason ?? "준비를 마치지 못함"} · ${Math.ceil(left / 60_000)}분 뒤 다시 봅니다.`,
              ]
            : selected === village || !memory.trail || gaps.length
              ? [
                  "조건 미달",
                  gaps.map(([name, min]) => name + " " + min).join(", ") ||
                    "산촌 길을 확인한 뒤에 시험합니다.",
                ]
              : ["대기", "다음에 광장에 있을 때 한 번 시험합니다."];
  return { on: !!no, label, reason, result: nest.result ?? null };
}
// 벌레둥지 정식 방문(NEST_HUNT=1). 묘지 회차가 끝날 때마다 한 번 들를 차례가 된다.
// 다른 사용자와 겹쳐 일찍 돌아오면 그다음부터 묘지 회차를 이만큼 연달아 겹친 횟수만큼
// (최대 maxNestSkip) 둥지 없이 돈다. 그 밖의 이유로 그만둔 방문 뒤에는 한 회차만 쉰다.
export const maxNestSkip = 4;
export const crowdedDodges = 5;
const keepVisits = 20;
const fits = (memory, stats) => {
  const values = { ...stats, 오행술: memory.prices?.오행술?.value };
  return Object.entries(nestEntry).filter(([name, min]) => !(values[name] >= min));
};
// 묘지 회차를 광장에서 마쳤을 때 부른다.
export function lapForNest(nest) {
  if (nest.skip > 0) nest.skip--;
  else nest.visitDue = true;
}
// 지금 둥지에 들를지. 묘지 회차를 이어 가는 중이고 수련 우선 목표를 채웠을 때만이다.
export function visitDue(on, memory, yardNext, stats) {
  return !!(on && memory.nest?.visitDue && yardNext && !fits(memory, stats).length);
}
// 무기 착용에 따른 차이를 비교할 값. casts는 피해가 확인된 주술 횟수다.
const weaponUse = (r) =>
  r.weapon
    ? { weapon: r.weapon, casts: r.damage?.count ?? 0, mpWaitMinutes: r.mpWaitMinutes }
    : {};
export function recordVisit(nest, trial) {
  const r = trial.result;
  const crowded = /겹침/.test(r.reason ?? "") || r.dodged >= crowdedDodges;
  const visit = {
    at: r.endedAt,
    complete: r.complete,
    home: r.home,
    reason: r.reason,
    minutes: r.totalMinutes,
    xp: r.xp,
    xpPerHour:
      r.xp !== null && r.totalMinutes > 0 ? Math.round((r.xp * 60) / r.totalMinutes) : null,
    kills: r.kills,
    dodged: r.dodged,
    restMinutes: r.restMinutes,
    strange: r.strange,
    ...(r.own?.length && { own: r.own }),
    ...weaponUse(r),
  };
  nest.visits = [visit, ...(nest.visits ?? [])].slice(0, keepVisits);
  const total = (nest.total ??= { visits: 0, xp: 0, minutes: 0 });
  total.visits++;
  if (r.xp !== null) {
    total.xp += r.xp;
    total.minutes += r.totalMinutes;
  }
  nest.crowded = crowded ? (nest.crowded ?? 0) + 1 : 0;
  nest.skip = crowded ? Math.min(nest.crowded, maxNestSkip) : r.reason ? 1 : 0;
  return visit;
}
export const visitRate = (nest) =>
  nest?.total?.minutes > 0 ? Math.round((nest.total.xp * 60) / nest.total.minutes) : null;
export function visitView(memory, stats, yardRate) {
  const { trial, nest = {} } = memory;
  const gaps = fits(memory, stats);
  const [label, reason] =
    trial?.nest && trial.hunt && !trial.result
      ? ["방문 중", "한 바퀴를 마치면 광장으로 돌아와 묘지를 잇습니다."]
      : gaps.length
        ? ["조건 미달", gaps.map(([name, min]) => name + " " + min).join(", ")]
        : nest.visitDue
          ? ["대기", "다음 묘지 회차 전에 들릅니다."]
          : nest.skip > 0
            ? ["쉬는 중", `다른 사용자와 겹치거나 그만둔 방문 뒤라 묘지 회차 ${nest.skip}번을 둥지 없이 돕니다.`]
            : ["다음 회차 뒤", "묘지 회차를 마치면 들릅니다."];
  return {
    on: true,
    hunt: true,
    label,
    reason,
    rate: visitRate(nest),
    yardRate: yardRate ?? null,
    total: nest.total ?? { visits: 0, xp: 0, minutes: 0 },
    visits: (nest.visits ?? []).slice(0, 5),
    skip: nest.skip ?? 0,
    result: nest.result ?? null,
  };
}
// 강한 캐릭터의 벌레둥지 주 사냥(NEST_MAIN). 산촌 길이나 묘지 시험 없이 광장에서 바로 간다.
// 소유자 규칙(2026-12-19): 다음 단계 사냥터로 넘어갔으면 이전 사냥터는 거치지 않는다. 마녀촌 완주와
// 광장 복귀를 확인했으면(witch.proof) 재개·재접속 때도 벌레둥지로 돌아가지 않는다.
// 지능 220은 거대풍뎅이까지 잡는 판(풍뎅이포함)의 기준이다. 전산학과 수련 순서인 다리힘·오행술(focus)은
// 보지 않는다. 오행술은 점수에 나오지 않는다.
const nestMainEntry = { ...entry("벌레둥지"), 지능: 220 };
// 회차를 일찍 마치면 쉬는 시간. 다른 사용자와 겹쳤으면 짧게, 그 밖의 이유면 길게 쉰다.
export const nestMainRest = { crowded: 10 * 60_000, other: holdMs };
export function nestMainView(on, memory, stats, now = Date.now()) {
  const { trial, nest = {}, witch = {} } = memory;
  const gaps = Object.entries(nestMainEntry)
    .filter(([name, min]) => !(stats?.[name] >= min))
    .map(([name, min]) => name + " " + min);
  const left = nest.mainHoldUntil - now;
  const [label, reason] = !on
    ? ["꺼짐", "NEST_MAIN을 켜면 마녀촌으로 넘어가기 전까지 벌레둥지를 주 사냥터로 돕니다."]
    : trial?.nest && trial.main && !trial.result
      ? ["진행 중", "한 바퀴를 마치면 광장으로 돌아옵니다."]
      : witch.proof
        ? ["마녀촌으로 넘어감", "마녀촌 완주와 광장 복귀를 확인해 벌레둥지에는 가지 않습니다."]
        : left > 0 && left <= holdMs
          ? [
              "보류",
              `${nest.mainHoldReason ?? "준비를 마치지 못함"} · ${Math.ceil(left / 60_000)}분 뒤 다시 갑니다.`,
            ]
          : gaps.length
            ? ["조건 미달", gaps.join(", ")]
            : ["대기", "광장에서 바로 벌레둥지로 갑니다."];
  return {
    ...visitView(memory, stats),
    on: !!on,
    main: true,
    hunt: true,
    label,
    reason,
  };
}
export const nestMainDue = (on, memory, stats, now = Date.now()) =>
  nestMainView(on, memory, stats, now).label === "대기";
// 주 사냥 회차를 마쳤을 때 부른다. 일찍 돌아왔으면 쉬는 시간을 남긴다.
export function recordNestMain(nest, trial, now = Date.now()) {
  const r = trial.result;
  delete nest.mainHoldUntil;
  delete nest.mainHoldReason;
  if (!r.reason && r.home) return;
  const crowded = /겹침/.test(r.reason ?? "") || r.dodged >= crowdedDodges;
  nest.mainHoldUntil = now + (crowded ? nestMainRest.crowded : nestMainRest.other);
  nest.mainHoldReason = "지난 회차 " + (r.reason ?? "광장 복귀 못 함");
}
const rate = (n) => (n == null ? "미측정" : n.toLocaleString("ko-KR"));
export function visitSummary(view) {
  const last = view.visits[0];
  return [
    `벌레둥지 방문 · ${view.label}. ${view.reason}`,
    `시간당 경험치 둥지 ${rate(view.rate)} · 묘지 ${rate(view.yardRate)}`,
    `방문 ${view.total.visits}번`,
    ...(last
      ? [
          `마지막 방문 ${last.complete ? "한 바퀴 완료" : "일찍 돌아옴 · " + last.reason}` +
            ` · ${last.minutes.toFixed(1)}분 · 처치 ${last.kills}마리 · 경험치 ${rate(last.xp)}` +
            ` · 비켜 간 방 ${last.dodged}곳`,
        ]
      : []),
  ].join(" · ");
}
// 묘지 완주 확인과 실패 횟수는 건드리지 않는다.
export function recordNest(nest, trial) {
  nest.result = { no: trial.nest, ...trial.result };
}

// 회차가 끝날 때마다 완주 확인과 실패 횟수를 남긴다.
export function recordLap(yard, trial, huntNo, now = Date.now()) {
  const { complete, home, returned } = trial.result;
  if (complete && home && returned !== "치료소")
    yard.proof ??= { at: now, no: trial.no, hunt: !!trial.hunt };
  if (!trial.hunt) return;
  if (trial.fault) {
    yard.fails = (yard.fails ?? 0) + 1;
    yard.failedAt = now;
    if (yard.fails >= maxFails) yard.stopped = huntNo;
  } else if (complete && home) {
    yard.fails = 0;
    yard.laps = (yard.laps ?? 0) + 1;
    delete yard.failedAt;
  }
}

// 마녀촌(WITCH_TRIAL·WITCH_HUNT). 공략의 진입 기준(민첩성 240, 정확도 180, 레벨 130, 임무 1-4)과
// 광장으로 돌아오는 오번에 쓰는 십이지신술 31, 십이지번을 확인한다. stats.레벨은 부르는 쪽이
// 여섯 능력치로 계산해 넣는다.
// 마녀촌, 폐허수도원(RUIN_TRIAL·RUIN_HUNT), 카타 1·2층(CATA1_*·CATA2_*)은 같은 규칙을 쓴다. key는 상태 파일의 기록 이름이다.
export const westNames = { witch: "마녀촌", ruin: "폐허수도원", cata1: "카타 1층", cata2: "카타 2층" };
const westEnv = { witch: "WITCH", ruin: "RUIN", cata1: "CATA1", cata2: "CATA2" };
const westMission = { witch: "1-4", ruin: "1-4", cata1: "1-5", cata2: "1-5" };
// 진행 중이거나 끝난 서쪽 회차의 사냥터. trial.witch는 서쪽 회차라는 표시다.
export const westKey = (trial) => (trial?.cata2 ? "cata2" : trial?.cata1 ? "cata1" : trial?.ruin ? "ruin" : "witch");
const westEntry = (key) => ({ ...entry(westNames[key]), 십이지신술: 31 });
// 진행 중인 회차가 이 사냥터의 것인지.
const openAt = (trial, key) => !!trial?.witch && !trial.result && westKey(trial) === key;
export function witchGaps(memory, stats = {}, now = Date.now(), key = "witch") {
  const values = { ...stats, 십이지신술: memory.prices?.십이지신술?.value };
  const gaps = Object.entries(westEntry(key))
    .filter(([name, min]) => !(values[name] >= min))
    // 십이지신술은 점수에 나오지 않는다. 모르면 광장에서 기술 응답이나 수련도로 확인한다.
    .map(([name, min]) => name + " " + min + (values[name] === undefined && name === "십이지신술" ? "(미확인 · 기술·수련도로 확인)" : ""));
  const mission = westMission[key];
  if (memory.missions?.[mission] !== "완료") gaps.push("임무 " + mission);
  const wait = bannerWait(memory.banner, now);
  if (wait > 0) gaps.push(`십이지번(${memory.banner.state} · ${Math.ceil(wait / 60_000)}분 뒤 다시 확인)`);
  return gaps;
}
// 십이지번 준비가 보류나 "시도 중"으로 남았으면 30분부터 실패할 때마다 두 배(최대 4시간) 뒤
// 광장에서 다시 본다. 다시 볼 때가 되면 조건 미달로 보지 않아 에이전트가 광장으로 돌아온다.
export const bannerRetryMs = (tries = 0) => Math.min(holdMs * 2 ** tries, 4 * 60 * 60_000);
// 다시 보기까지 남은 시간. 준비됐거나 다시 볼 때가 되었으면 0이다.
// 십이지번이 준비된 상태. "준비됨"은 소지품에 있거나 산 것, "착용함"은 광장을 벗어나 입은 것이다.
// "착용 명령 보냄"은 광장에서 입던 옛 기록이다(광장에서는 "광장에서는 이러지 맙시다."로 거절된다).
export const bannerReady = (banner) =>
  ["준비됨", "착용함", "착용 명령 보냄"].includes(banner?.state);
// 2026-12-19 실서버 구입 응답: "주인이 당신에게 십이지번을 주었습니다." "당신은 십이지번을 구입했습니다."
export const bannerBought = /십이지번을\s*구입했습니다|당신에게\s*십이지번을\s*주었습니다/;
// 산 뒤 소지품에서 확인하지 못한 보류. 다시 사지 않고 다음 광장에서 바로 소지품과 구입 응답을 다시 본다.
export const bannerUnchecked = (banner) =>
  banner?.state === "보류" && /^십이지번 구입 미확인/.test(banner.reason ?? "");
export function bannerWait(banner, now = Date.now()) {
  if (!banner || bannerReady(banner) || bannerUnchecked(banner)) return 0;
  return Math.max(0, banner.at + bannerRetryMs(banner.tries) - now) || 0;
}
export const witchRate = (book) =>
  book?.total?.minutes > 0 ? Math.round((book.total.xp * 60) / book.total.minutes) : null;
// 시험(no)은 번호마다 한 번 한다. 주 사냥(hunt)은 시험이나 회차로 한 바퀴 완주와 광장 복귀를
// 확인한 뒤에만 쓰고, 묘지처럼 연달아 maxFails번 실패하면 번호를 바꿀 때까지 쓰지 않는다.
export function witchView(no, hunt, memory, selected, stats, now = Date.now(), key = "witch") {
  const { trial, [key]: book = {} } = memory;
  const env = westEnv[key];
  const gaps = witchGaps(memory, stats, now, key);
  const held = book.holdAt + holdMs - now;
  const failHold = westFailureHold(book);
  const failed = book.failedAt + failHold - now;
  const heldAt = held > 0 && held <= holdMs ? book.holdAt + holdMs : null;
  const failedAt = failed > 0 && failed <= failHold ? book.failedAt + failHold : null;
  const noKills = key === "cata2" && !book.proof &&
    book.result?.complete && book.result.home && book.result.kills === 0
    ? " 처치 0마리로 주 사냥 증거가 남지 않았습니다."
    : "";
  const [label, reason] =
    openAt(trial, key)
      ? ["진행 중", "마치면 확인된 길이나 오번으로 광장에 돌아옵니다."]
      : !no && !hunt
        ? ["꺼짐", env + "_TRIAL 번호를 지정하면 한 바퀴를 한 번 시험합니다."]
        : heldAt !== null
          ? [
              "보류",
              `${book.holdReason ?? "준비를 마치지 못함"} · ${Math.ceil(held / 60_000)}분 뒤 다시 봅니다.`,
            ]
          : selected === village || gaps.length
            ? ["조건 미달", gaps.join(", ") || "산촌 길을 확인한 뒤에 갑니다."]
            : no && book.no !== no
              ? ["대기", "다음에 광장에 있을 때 한 바퀴를 한 번 시험합니다."]
              : !hunt
                ? ["시험 마침", `${no}번 시험을 마쳤습니다. 다시 하려면 ${env}_TRIAL 번호를 바꾸세요.` + noKills]
                : !book.proof
                  ? ["시험 필요", "한 바퀴 완주와 광장 복귀를 확인할 때까지 가지 않습니다." + noKills]
                  : book.stopped === hunt
                    ? [
                        "중지",
                        `${westNames[key]} 회차가 ${maxFails}번 연달아 실패했습니다. 다시 하려면 ${env}_HUNT 번호를 바꾸세요.`,
                      ]
                    : failedAt !== null
                      ? ["보류", `지난 회차 실패 · ${Math.ceil(failed / 60_000)}분 뒤 다시 갑니다.`]
                      : ["사용", westNames[key] + "에서 회차를 반복합니다."];
  return {
    on: !!(no || hunt),
    hunt: !!hunt,
    label,
    reason,
    ...(label === "보류" && { retryAt: heldAt ?? failedAt }),
    laps: book.laps ?? 0,
    fails: book.fails ?? 0,
    rate: witchRate(book),
    total: book.total ?? { runs: 0, xp: 0, minutes: 0 },
    runs: (book.runs ?? []).slice(0, 5),
    result: book.result ?? null,
  };
}
// 광장에 있을 때 마녀촌으로 갈지. "witch"는 한 바퀴 시험, "witchHunt"는 주 사냥 회차다.
export function witchDue(no, hunt, memory, selected, stats, now = Date.now(), key = "witch") {
  const { label } = witchView(no, hunt, memory, selected, stats, now, key);
  return label === "대기" ? key : label === "사용" ? key + "Hunt" : null;
}
// 회차마다 결과를 쌓고, 완주 확인과 실패 횟수를 남긴다.
export function recordWitch(book, trial, hunt, now = Date.now()) {
  const r = trial.result;
  const run = {
    at: r.endedAt,
    hunt: !!trial.hunt,
    complete: r.complete,
    home: r.home,
    returned: r.returned,
    reason: r.reason,
    minutes: r.minutes,
    totalMinutes: r.totalMinutes,
    xp: r.xp,
    xpPerHour: r.xpPerHour,
    kills: r.kills,
    dodged: r.dodged,
    strange: r.strange,
    ...(r.users?.length && { users: r.users }),
    ...(r.own?.length && { own: r.own }),
    lowHp: r.lowHp,
    maxHp: r.maxHp,
    ...weaponUse(r),
  };
  book.runs = [run, ...(book.runs ?? [])].slice(0, keepVisits);
  const total = (book.total ??= { runs: 0, xp: 0, minutes: 0 });
  total.runs++;
  if (r.xp !== null && r.minutes > 0) {
    total.xp += r.xp;
    total.minutes += r.minutes;
  }
  if (!trial.hunt) book.result = { no: trial.witch, ...r };
  // 몹을 모두 지나쳐 처치 0인 완주는 사냥할 수 있다는 증거가 아니다.
  if (r.complete && r.home && r.returned !== "치료소" && r.kills > 0)
    book.proof ??= { at: now, no: trial.witch, hunt: !!trial.hunt };
  // 광장에 돌아온 복구 가능한 중단은 실패로 세지 않는다. 시험이면 같은 번호를 다시 쓴다.
  const normalHome = r.home && r.returned !== "치료소";
  const retry = trial.fault && normalHome && recoverable(r.reason) && (book.retries ?? 0) < maxRetries;
  if (retry) {
    book.retries = (book.retries ?? 0) + 1;
    run.retry = book.retries;
    if (!trial.hunt && book.no === trial.witch) delete book.no;
  } else book.retries = 0;
  if (!trial.hunt) return run;
  if (retry || (!trial.fault && !(r.complete && r.home))) {
    // 기존 보류는 유지하고, 복구나 접속 중단으로 끝난 새 회차에서 지난 보류만 정리한다.
    if (book.benignFails && now >= book.failedAt + westFailureHold(book)) {
      delete book.benignFails;
      delete book.failedAt;
    }
    return run;
  }
  const safeStop = trial.fault && !r.complete && normalHome && !trial.fled && !trial.dead;
  if (safeStop && westShortReasons.has(r.reason)) {
    book.benignFails = (book.benignFails ?? 0) + 1;
    book.failedAt = now;
    return run;
  }
  delete book.benignFails;
  if (trial.fault && r.home && unlit(r.reason)) {
    book.failedAt = now;
    return run;
  }
  if (trial.fault) {
    book.fails = (book.fails ?? 0) + 1;
    book.failedAt = now;
    if (book.fails >= maxFails) book.stopped = hunt;
  } else if (r.complete && r.home) {
    book.fails = 0;
    book.laps = (book.laps ?? 0) + 1;
    delete book.failedAt;
  }
  return run;
}
export function witchSummary(view, name = "마녀촌") {
  const last = view.runs[0];
  return [
    `${name} · ${view.label}. ${view.reason}`,
    `시간당 경험치 ${rate(view.rate)}`,
    `${view.total.runs}번 다녀옴 · 회차 완료 ${view.laps}번`,
    ...(last
      ? [
          `마지막 ${last.hunt ? "회차" : "시험"} ${last.complete ? "한 바퀴 완료" : "중단 · " + last.reason}` +
            ` · ${last.home ? "광장 복귀(" + last.returned + ")" : "광장 복귀 못 함"}` +
            ` · 처치 ${last.kills}마리 · 경험치 ${rate(last.xp)} · 비켜 간 방 ${last.dodged}곳`,
        ]
      : []),
  ].join(" · ");
}

// nest는 벌레둥지 시험 번호다. 이때도 no에는 묘지 시험 번호를 그대로 둔다. witch는 마녀촌 시험
// 번호이거나 주 사냥 회차("회차")다. 둘 다 혼잣말 없이 에이전트가 방마다 직접 돈다.
export function newTrial(no, gen, stats, hunt = false, now = Date.now(), nest, witch) {
  return {
    no,
    hunt,
    ...(witch && { witch, assists: 0 }),
    ...((nest || witch) && {
      ...(nest && { nest }),
      movement: stats.movement.current,
      maxMovement: stats.movement.max,
      dodged: 0,
      strange: [],
      restMs: 0,
    }),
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
    downs: 0,
    mobs: {},
    damage: { count: 0, sum: 0, min: null, max: null },
    lowHp: stats.hp.current,
    lowMp: stats.mp.current,
  };
}

// 몹 이름으로 세지 않을 이름. 우리 캐릭터나 내 이름이 들어간 싸움 줄은 몹이 아니다.
export const notMob = (name) =>
  name === "당신" || name === characterName || ownNames.includes(name);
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
    if (/^당신은 [^\n]{1,100}흡수\s*합니다/.test(line)) trial.downs++;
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
    // 다른 캐릭터의 싸움 줄("영문학과의 공격이 빗나갔다.")과 "당신"은 몹이 아니다.
    if (mob && !notMob(mob) && (mob in trial.mobs || Object.keys(trial.mobs).length < 30))
      trial.mobs[mob] = (trial.mobs[mob] ?? 0) + 1;
    const total = /^당신 : \d+회차 -?\d+\/\d+ .*총\[(\d+)\]마리/.exec(line)?.[1];
    if (total) trial.kills = Math.max(trial.kills, Number(total));
  }
  // 벌레둥지는 혼잣말 없이 도므로 원본처럼 흡수한 횟수를 처치로 센다.
  if (trial.nest || trial.witch) trial.kills = trial.downs;
}

export function finishTrial(trial, { home, reason, summitRate, yardRate, now }) {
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
    ...((trial.nest || trial.witch) && {
      yardXpPerHour: yardRate ?? null,
      dodged: trial.dodged,
      strange: trial.strange,
    }),
    ...(trial.witch && { users: trial.users ?? [] }),
    ...((trial.nest || trial.witch) && trial.own?.length && { own: trial.own }),
    ...(trial.weapon && {
      weapon: trial.weapon,
      mpWaitMinutes: (trial.mpWaitMs ?? 0) / 60_000,
    }),
    ...(trial.nest && { restMinutes: trial.restMs / 60_000 }),
    ...(trial.witch && { assists: trial.assists }),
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
  for (const key of ["path", "walk", "tail", "spell"]) delete trial[key];
  return trial.result;
}

export function trialView(trial) {
  if (!trial) return null;
  const { no, hunt, nest, witch, ruin, stage, startedAt, reason, kills, lowHp, lowMp, result, cata1, cata2 } =
    trial;
  return {
    no,
    hunt: !!hunt,
    ...(nest && { nest }),
    ...(witch && { witch }),
    ...(ruin && { ruin }),
    ...(cata1 && { cata1 }),
    ...(cata2 && { cata2 }),
    stage,
    startedAt,
    reason,
    kills,
    lowHp,
    lowMp,
    result,
  };
}

const fmt = (n) => (n == null ? "미확인" : n.toLocaleString("ko-KR"));
export function trialSummary(trial) {
  if (!trial) return "묘지 시험 기록이 없습니다.";
  const r = trial.result;
  const zone = trial.witch ? westNames[westKey(trial)] : trial.nest ? "벌레둥지" : "묘지";
  const name = zone + (trial.hunt ? " 회차" : " 시험");
  if (!r)
    return (
      name +
      " 진행 중입니다. 처치 " +
      fmt(trial.kills) +
      "마리, 최저 체력 " +
      fmt(trial.lowHp) +
      "."
    );
  return [
    r.complete ? zone + " 한 바퀴 완료" : name + " 중단 · " + r.reason,
    r.home
      ? "광장 복귀 확인" + (trial.witch && r.returned ? "(" + r.returned + ")" : "")
      : "광장 복귀 못 함 · " + r.returned,
    "사냥 " + (r.minutes == null ? "시작 안 함" : r.minutes.toFixed(1) + "분"),
    "경험치 " + fmt(r.xp),
    "시간당 " +
      fmt(r.xpPerHour) +
      (trial.nest || trial.witch
        ? " (묘지 " + fmt(r.yardXpPerHour) + ")"
        : " (산촌 " + fmt(r.summitXpPerHour) + ")"),
    "처치 " + fmt(r.kills) + "마리",
    ...(r.dodged == null
      ? []
      : [
          "비켜 간 방 " + fmt(r.dodged) + "곳" + (r.dodged ? "(묘지와 비교할 때 감안)" : ""),
          ...(r.restMinutes == null ? [] : ["이동력 회복 " + r.restMinutes.toFixed(1) + "분"]),
        ]),
    ...(r.assists ? ["삼매신수 " + fmt(r.assists) + "회"] : []),
    ...(r.strange?.length ? ["모르는 줄 " + r.strange.map((x) => "“" + x + "”").join(", ")] : []),
    ...(r.users?.length ? ["사용자로 본 줄 " + r.users.map((x) => "“" + x + "”").join(", ")] : []),
    ...(r.own?.length ? ["우리 캐릭터로 본 줄(겹침 아님) " + r.own.map((x) => "“" + x + "”").join(", ")] : []),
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
