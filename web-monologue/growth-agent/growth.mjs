import { setTimeout as wait } from "node:timers/promises";
import { writeFileSync, renameSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { startChat } from "./chat.mjs";
import { characterId, characterName } from "./character.mjs";
import { observedSkills, score, experience, masterOf, masterMark } from "./rest.mjs";
import { estimate } from "./costs.mjs";
import { keys, levelGate, levelOf, parseTargets, pending } from "./targets.mjs";
import { measure } from "./metrics.mjs";
import { mountain } from "./mountain.mjs";
import { adviseRegion, resourceGaps } from "./region-advisor.mjs";
import {
  inspectMonument,
  missionForScript,
  recordMissions,
} from "./mission.mjs";
import {
  village,
  summit,
  graveyard,
  nest,
  witch,
  ruin,
  cata1,
  cata2,
  zone,
  fileOf,
  lapMark,
  roomProgress,
  lapComplete,
  survey,
  backtrack,
  reverse,
  atTrailEnd,
  hasExit,
  isSquare,
  Path,
  prompt,
  StayedPut,
} from "./routes.mjs";
import {
  finishTrial,
  focus,
  holdMs,
  huntView,
  idleLimitMs,
  lapDue,
  lapGaps,
  lapLimitMs,
  maxFails,
  maxPrepRetries,
  maxReturns,
  minFullness,
  minMovement,
  westMinMovement,
  lapForNest,
  nestDue,
  nestView,
  nestMainDue,
  nestMainView,
  recordNestMain,
  recordVisit,
  visitDue,
  visitView,
  newTrial,
  recordLap,
  recordNest,
  returnWaitMs,
  settingNumber,
  stallLimitMs,
  startFullness,
  track,
  trialSummary,
  trialView,
  recordWitch,
  witchDue,
  westKey,
  witchView,
  bannerWait,
  engageHpRatio,
  notMob,
  recoverable,
  bannerBought,
  bannerReady,
  bannerUnchecked,
  unlit,
} from "./trial.mjs";
import * as yardMap from "./graveyard-map.mjs";
import * as nestMap from "./nest-map.mjs";
import * as witchMap from "./witch-map.mjs";
import * as ruinMap from "./ruin-map.mjs";
import * as cata1Map from "./cata1-map.mjs";
import * as cata2Map from "./cata2-map.mjs";
import {
  attackedBy,
  clearRoom,
  maxCrowded,
  movementNeed,
  readView,
  rest,
  restLimitMs,
  restTotalMs,
  stepCost,
} from "./nest-lap.mjs";
import { tendWeapon } from "./weapon.mjs";

export const id = characterId;
export const name = characterName;
// 자동 수련(AUTO_TRAINING=0이면 끔). 끄면 수련 목표로 수련장에 가지 않고, 마녀촌·둥지 조건에 쓰는
// 오행술·십이지신술 수련도만 모를 때 한 번 읽으러 간다(peekGoal).
export const autoTraining = process.env.AUTO_TRAINING !== "0";
export const peekGoal = { 오행술: 0, 십이지신술: 0 };
export const script = village;
let selected = village;
const base = "http://127.0.0.1:3000/api/";
const target = "characters/" + id + "/";
const log = (...args) =>
  console.log(new Date().toISOString(), name, ...args);
// 전산학과 수련 단계. TRAINING_TARGETS의 "기본"이 이 단계들을 가리키고, 비우면 이것만 쓴다.
export const builtInStages = [
  { 민첩성: 80, 지능: 80, 인내: 60, 정확도: 60, 오행술: 40 },
  { 민첩성: 120, 지능: 120, 정확도: 100, 인내: 80, 다리힘: 70, 오행술: 40 },
  { 민첩성: 150, 지능: 150, 정확도: 120, 인내: 100, 다리힘: 90, 오행술: 40 },
  focus,
  // 힘은 레벨 130을 맞추는 몫이다. 레벨은 여섯 능력치 합으로 정해지고, 힘이 가장 싸다.
  // 십이지신술 31은 임무 1-3·1-4의 광장 귀환 기술 오번을 쓰는 몫이다(주술사기술 도움).
  { 민첩성: 240, 지능: 220, 정확도: 180, 인내: 100, 힘: 24, 십이지신술: 31, ...focus },
];
// 캐릭터마다 정하는 수련 단계(targets.mjs). 형식이 틀리면 시작하지 않는다.
const stages = parseTargets(process.env.TRAINING_TARGETS, builtInStages);
// Starts only after a visit exchanged 영기 and still lacked coins to train.
const coinWaitMs = 2 * 60 * 60 * 1000;
// NEST_MAIN에서 끝나지 않은 임무 1-4를 기념비에서 다시 보는 간격.
const missionRecheckMs = 60 * 60_000;
// 임무기념비 조사가 실패한 뒤 다시 가기까지의 시간.
const monumentRetryMs = 30 * 60_000;
// A trip marks its start and clears the mark only after both lessons, so a
// skipped, failed or interrupted trip always waits before the next one.
const trainingRetryMs = 30 * 60 * 1000;
const teacherChecks = 4;
const teacherWaitMs = 15000;
// 결과에 남길 모르는 줄. limit이 있으면 그 수까지만 남긴다(벌레둥지).
// 우리 캐릭터(OWN_CHARACTERS)로 본 줄. 사용자 겹침과 따로 결과에 남긴다.
function noteOwn(trial, view) {
  if (!trial || !view?.ownLines?.length) return;
  trial.own ??= [];
  for (const line of view.ownLines)
    if (trial.own.length < 30 && !trial.own.includes(line)) trial.own.push(line);
}
function noteStrange(trial, lines = [], limit = Infinity) {
  if (!trial) return;
  trial.strange ??= [];
  for (const line of lines)
    if (trial.strange.length < limit && !trial.strange.includes(line)) trial.strange.push(line);
}
function check(ok, message) {
  if (!ok) throw Error(message);
}

export function guard(c, generation, state, expected = selected) {
  check(c?.id === id && c.name === name, "대상 불일치");
  check(
    c.connected &&
      c.loginState === "ready" &&
      !c.secret &&
      !c.pendingInput &&
      Number.isInteger(generation) &&
      c.connectionGeneration === generation,
    "세션 변경 또는 입력 대기",
  );
  check(
    c.scriptState === state && c.fileName === fileOf(expected),
    c.fileName !== fileOf(expected)
      ? "다른 스크립트"
      : "사냥 상태 변경 · " + c.scriptState,
  );
}

export const checkpoint = lapComplete;

export function table(text) {
  const xp = /당신이 가진 경험치\s*:\s*(\d+)/.exec(text);
  check(xp, "수련도 경험치 누락");
  const rows = {};
  for (const line of text.split("\n")) {
    const m = /^\s*([가-힣 ]+?)\s*:\s*(\d+)\s+(\d+)\s+(\d+)\s*$/.exec(line);
    if (m)
      rows[m[1].replaceAll(" ", "")] = {
        value: +m[2],
        cost: +m[3],
        coins: +m[4],
      };
    // 다 배운 기술은 "마스터"처럼 숫자 대신 한 낱말로, 더 올릴 수 없는 능력치는 "인간의 한계"로
    // 나온다. 최고 수련도로 읽고 더 수련하지 않는다.
    const done = /^\s*([가-힣 ]+?)\s*:\s*(인간의 한계|\S+)\s*$/.exec(line);
    if (!m && done && masterMark.test(done[2])) {
      const name = done[1].replaceAll(" ", "");
      rows[name] = { value: masterOf(name), cost: 0, coins: 0, master: true };
    }
  }
  return { xp: +xp[1], rows };
}

export function choose(goal, { xp, rows }, coins) {
  return Object.keys(goal)
    .filter(
      (k) =>
        rows[k] &&
        rows[k].value < goal[k] &&
        rows[k].cost > 0 &&
        rows[k].cost <= xp &&
        rows[k].coins <= coins - 1000,
    )
    .sort((a, b) => rows[a].value / goal[a] - rows[b].value / goal[b])[0];
}

// 이 단계의 미달 능력치가 모두 동전(1,000개 남김) 때문에 막혔는지. 기술은 주술학원 몫이라 보지 않는다.
function coinBlocked(goal, rows, coins) {
  const unmet = Object.keys(keys).filter((k) => rows[k] && !rows[k].master && rows[k].value < goal[k]);
  return unmet.length > 0 && unmet.every((k) => rows[k].coins > coins - 1000);
}

// 수련도 표로 계산한 레벨. 마스터의 999는 능력치가 아니므로, 이 단계까지의 목표 중 가장 큰 값
// (이미 채웠거나 채우는 중인 값)으로 세고, 목표에 없던 능력치는 0으로 낮춰 센다.
function tableLevel(goal, rows, list) {
  const upTo = [...list.slice(0, Math.max(0, list.indexOf(goal))), goal];
  return levelOf(
    Object.fromEntries(
      Object.keys(keys).map((k) => [
        k,
        rows[k]?.master ? Math.max(...upTo.map((g) => g[k] ?? 0)) : rows[k]?.value,
      ]),
    ),
  );
}

// 이 단계부터 남은 단계의 능력치 목표 중 동전이 가장 싼 것. 이미 레벨 조건을 채운 단계는 뺀다.
function cheapest(goal, { xp, rows }, coins, list) {
  const from = list.indexOf(goal);
  if (from < 0) return;
  const level = tableLevel(goal, rows, list);
  const rest = list.slice(from).filter((g) => !(level >= levelGate(g)));
  return Object.keys(keys)
    .filter((k) => {
      const row = rows[k];
      return (
        row &&
        !row.master &&
        rest.some((g) => row.value < g[k]) &&
        row.cost > 0 &&
        row.cost <= xp &&
        row.coins <= coins - 1000
      );
    })
    .sort((a, b) => rows[a].coins - rows[b].coins || rows[a].cost - rows[b].cost)[0];
}

// 지금 단계를 먼저 수련하고, 동전이 모자라 모두 막혔을 때만 남은 단계의 싼 능력치를 먼저 올린다.
// want는 지금 있는 수련장에서 배울 수 있는 목표다.
export function pickLesson(goal, table, coins, list = stages, want = goal) {
  return (
    choose(want, table, coins) ??
    (coinBlocked(goal, table.rows, coins) ? cheapest(goal, table, coins, list) : undefined)
  );
}

// 실서버는 빠른 명령에 끊긴다. 게임 명령을 보낸 뒤 다음 명령까지 명령 개수 × 0.15초를 쉬고,
// 한 번에 묶어 보내는 명령은 최대 10개다. 에이전트는 명령을 하나씩 보내고 응답을 기다린다.
export const commandGapMs = 150;
export const maxBundle = 10;
let nextSendAt = 0;
export function commandCount(text) {
  return String(text).split(/[\n;]/).filter((x) => x.trim()).length || 1;
}
async function api(path, data) {
  if (path.endsWith("/send")) {
    const count = commandCount(data.text);
    check(count <= maxBundle, "한 번에 보내는 명령은 " + maxBundle + "개까지");
    if (nextSendAt > Date.now()) await wait(nextSendAt - Date.now());
    nextSendAt = Date.now() + count * commandGapMs;
  }
  const r = await fetch(base + path, {
    signal: AbortSignal.timeout(4000),
    redirect: "error",
    ...(data && {
      method: "POST",
      headers: { "content-type": "application/json", "x-iyagi-request": "1" },
      body: JSON.stringify(data),
    }),
  });
  check(r.ok, "API " + r.status);
  return r.json();
}

async function output() {
  const { character, text, lap } = await api(target + "output");
  return { character, lap, text: text.replace(/\x1b\[[0-9;]*m|\r/g, "") };
}

// Local monitor echoes can split a server sentence between TCP chunks.
const monitorEcho = /\n(?:> (?:점수|경험치)\n)+/g;
// Any local command echo (including the agent's own commands) can split a server line between TCP chunks.
const commandEcho = /\n(?:> [^\n]+\n)+/g;

// Only accept output appended after the previous snapshot, even when the log rolls.
export function delta(before, after) {
  const base = before.slice(-2048);
  check(base.length, "출력 연속성 불명");
  const first = after.indexOf(base);
  check(first >= 0, "출력 연속성 불명");
  let next = after.indexOf(base, first + 1);
  if (next < 0) return after.slice(first + base.length);
  // 이전 끝 2048자가 되풀이되면 보존된 이전 출력의 더 긴 구간으로 위치를 가린다.
  let hits = [first];
  for (; next >= 0; next = after.indexOf(base, next + 1)) hits.push(next);
  for (let len = base.length; hits.length > 1 && len < before.length; ) {
    const span = Math.min(before.length, len * 2);
    hits = hits.filter((pos) => {
      const end = pos + base.length;
      if (end <= len) return true;
      const take = Math.min(span, end);
      const from = end - take;
      const bFrom = before.length - take;
      return (
        after.charCodeAt(from) === before.charCodeAt(bFrom) &&
        after.slice(from, end - len) === before.slice(bFrom, before.length - len)
      );
    });
    len = span;
  }
  check(hits.length === 1, "출력 연속성 불명");
  return after.slice(hits[0] + base.length);
}

export function roomKey(text) {
  const block = text.split("<<").at(-1);
  const title = /^\s*([^>\n]+)>>/.exec(block)?.[1];
  const exits = /출구는 ([가-힣 ]+) 쪽/.exec(block)?.[1];
  const extra = /갈수 있는 곳은 ([가-힣0-9 ]+) 이다/.exec(block)?.[1];
  return title && exits ? [title.trim(), exits, extra].join("/") : null;
}

// A timed-out move might have succeeded. Only an explicit combat refusal
// followed by a battle end and an unchanged room permits one more attempt.
export async function moveWithCheck(
  send,
  cmd,
  pattern,
  origin,
  onWait = () => {},
  keyOf = roomKey,
) {
  for (let attempt = 0; attempt <= 2; attempt++) {
    const result = await send(cmd, pattern, !!origin);
    if (typeof result === "string") return result;
    check(origin && result?.blocked, cmd + " 전투 중 이동 거부");
    if (attempt === 2) throw new StayedPut(cmd + " 전투 중 이동 거부");
    await onWait(cmd, attempt + 1);
    const room = await send(
      "봐",
      /출구는 [가-힣 ]+ 쪽[\s\S]*\[\d+,\d+,\d+\]/,
      false,
    );
    check(keyOf(room) === origin, cmd + " 재시도 전 위치 불일치");
  }
}

export class MissingReply extends Error {
  constructor(cmd, other = "", message = cmd + " 응답 없음 · 실행 여부 불명") {
    super(message);
    this.command = cmd;
    this.other = other;
  }
}
// The server answered, but the command did not do what was asked.
export class CommandFailed extends Error {}
// 보내기 직전이나 응답을 기다리는 사이에 체력이 최저 기준 아래로 떨어졌다. 응답 누락과 달리 삼키지
// 않고 도망을 맡은 쪽까지 올린다. unsent면 명령을 보내지 않았다.
class LowHp extends Error {}
// alarm(출력)이 참이 되면 남은 시간을 기다리지 않는다. gap은 출력을 확인하는 간격이다.
async function waitUnless(ms, alarm, gap = 200) {
  if (!alarm) return wait(ms);
  for (const until = Date.now() + ms; Date.now() < until; ) {
    await wait(Math.min(gap, until - Date.now()));
    if (alarm((await output()).text)) throw new LowHp("대기 중 체력 저하");
  }
}
const queries = new Set(["봐", "소지품", "수련도", "점수", "경험치", "나 봐", "엑토스탭 봐"]);

// 실서버는 몇 초 안에 들어온 세 번째 점수에 답하지 않았다. 1분마다 조회하는 웹 모노로그의
// 점수·경험치도 함께 세어, 같은 조회는 이 시간 안에 두 번까지만 보낸다.
// 2026-12-17 기록에서 약 6초 안의 세 번째는 빠졌고 약 9초 간격이면 답이 왔다.
const queryWindowMs = 10_000;
const asked = { 점수: [], 경험치: [] };
async function paceQuery(cmd, alarm) {
  if (!asked[cmd]) return;
  const { character } = await output();
  const times = [
    ...asked[cmd],
    Date.parse(character.gameStatus?.lastCheckedAt ?? ""),
  ]
    .filter((at) => Date.now() - at < queryWindowMs)
    .sort((a, b) => b - a);
  if (times.length >= 2) await waitUnless(times[1] + queryWindowMs - Date.now(), alarm);
  asked[cmd] = [...asked[cmd].slice(-1), Date.now()];
}

export async function command(
  gen,
  cmd,
  pattern,
  canRetry = false,
  notify = log,
  scriptToken,
  alarm,
) {
  await paceQuery(cmd, alarm);
  try {
    return await sendOnce(gen, cmd, pattern, canRetry, "stopped", scriptToken, alarm);
  } catch (error) {
    if (!(error instanceof MissingReply) || !queries.has(cmd)) throw error;
    notify(cmd + " 응답 없음 · 한 번 재조회");
    if (error.other) log(cmd, "응답 대신 받은 출력", JSON.stringify(error.other));
    await paceQuery(cmd, alarm);
    return sendOnce(gen, cmd, pattern, canRetry, "stopped", scriptToken, alarm);
  }
}

async function sendOnce(gen, cmd, pattern, canRetry, state = "stopped", scriptToken, alarm, limit = 6500) {
  const prev = await output();
  guard(prev.character, gen, state);
  const heed = (text, unsent) => {
    if (alarm?.(text)) throw Object.assign(new LowHp(cmd + " 중단 · 체력 저하"), { unsent });
  };
  heed(prev.text, true);
  // 식사와 음용의 전투 중 거절은 부른 쪽이 응답을 보고 넘긴다. 도망은 앞 명령의 늦은 거절이 섞일 수 있다.
  const refusable = cmd === "박카스 마셔" || canRetry === "meal" || cmd.endsWith(" 도망");
  await api(target + "send", {
    text: cmd,
    scriptToken,
    connectionGeneration: gen,
    // 체질개선소의 능력치만 지름길로 보낸다. 오행술·십이지신술은 주술학원 수련장에서 한다.
    trainingShortcut: Object.keys(keys).some((k) => cmd === k + " 수련"),
  });
  let deadline = Date.now() + limit,
    blocked = false,
    silent = false,
    answered = false,
    other = "";
  while (Date.now() < deadline) {
    await wait(350);
    const now = await output();
    guard(now.character, gen, state);
    let added = delta(prev.text, now.text);
    if (cmd === "q") added = added.replace("\n> ••••\n", "\n> q\n");
    const echo = "\n> " + cmd + "\n";
    check(
      !/\n> (?!점수\n|경험치\n)/.test(added.split(echo)[0]),
      cmd + " 입력 변경",
    );
    if (!added.includes(echo)) {
      heed(now.text);
      continue;
    }
    const body = added
      .slice(added.indexOf(echo) + echo.length)
      .replace(monitorEcho, "");
    answered = true;
    silent = /^\s*(?:\[\d+,\d+,\d+\])?\s*$/.test(body);
    other = body.trim().slice(0, 200);
    check(
      !/(?:^|\n)> (?!점수\n|경험치\n)/.test(body) &&
        (cmd === "귀신 쳐" || refusable || !body.includes("싸우고 이짜")),
      cmd + " 중단",
    );
    refused(cmd, body);
    if (/모르는 명령|수련할수 없/.test(body))
      throw Object.assign(new CommandFailed(cmd + " 중단"), {
        unknown: body.includes("모르는 명령"),
        other,
      });
    if (!refusable && body.includes("전투중엔")) {
      check(
        canRetry &&
          /전투중엔 움직일\s*수 없습니다/.test(body) &&
          !body.includes("<<"),
        cmd + " 이동 결과 불명",
      );
      // 묘지로 오가는 길에서는 기다리지 않고 호출한 쪽이 바로 맞서 싸운다.
      if (canRetry === "fight") return { blocked: true };
      if (!blocked) {
        blocked = true;
        deadline = Date.now() + 45000;
      }
      if (
        body.slice(body.lastIndexOf("전투중엔")).includes("싸움이 끝났습니다.")
      )
        return { blocked: true };
    } else if (pattern.test(body)) return body;
    heed(now.text);
  }
  // 늦은 응답을 기다릴 수 있게 보내기 전 출력을 함께 남긴다.
  const late = (error) => Object.assign(error, { before: prev.text });
  if (silent && !blocked) throw late(new MissingReply(cmd));
  // 광장에서는 기다리는 동안 다른 출력이 끼어든다. 조회는 상태를 바꾸지 않으므로
  // 원하는 답이 없으면 무응답과 똑같이 다시 물어도 된다.
  if (answered && !blocked && queries.has(cmd))
    throw late(new MissingReply(cmd, other));
  if (answered && !blocked)
    throw late(Object.assign(new CommandFailed(cmd + " 응답 확인 실패"), { other }));
  throw Error(cmd + " 응답 확인 실패");
}
// 움직이지 않은 것이 확실한 응답.
function refused(cmd, body) {
  if (body.includes("그 방향은 없습니다"))
    throw new StayedPut(cmd + " 중단 · 출구 없음");
  if (/이동력이 없어 움직일/.test(body))
    throw Object.assign(new StayedPut(cmd + " 중단 · 이동력 부족"), { tired: true });
}

// 서버가 밀리면 이동 응답이 제한 시간보다 늦게 온다. 이동을 다시 보내지 않고 소지품을 한 번만
// 물어 그 답을 기다린다. 서버는 순서대로 답하므로 그때까지 온 출력에 앞 명령의 결과가 있다.
// 이렇게 하면 늦은 응답이 다음 이동의 응답으로 잘못 읽히지도 않는다. 확인하지 못하면 null이다.
const lateWaitMs = 3 * 60_000;
const roomCommand =
  /^(?:봐|동|서|남|북|나가는길|광장|땅속|위|서양이동|샛길|마녀촌|한국이동|숲|토굴|폐허수도원|돌문|아래)(?: 도망)?$/;
async function lateReply(gen, cmd, pattern, canRetry, before, notify, scriptToken, alarm) {
  const waiting = () => notify(cmd + " 응답 지연 · 다시 보내지 않고 결과 확인");
  waiting();
  const last = /물품의 무게[\s\S]*\[\d+,\d+,\d+\]/;
  try {
    await sendOnce(gen, "소지품", last, false, "stopped", scriptToken, alarm);
  } catch (error) {
    if (!(error instanceof MissingReply)) throw error;
    for (const until = Date.now() + lateWaitMs; ; ) {
      if (Date.now() > until) return null;
      await waitUnless(2000, alarm);
      waiting();
      const now = await output();
      guard(now.character, gen, "stopped");
      if (last.test(delta(error.before, now.text))) break;
    }
  }
  const echo = "\n> " + cmd + "\n";
  const added = delta(before, (await output()).text);
  const body = added
    .slice(added.indexOf(echo) + echo.length)
    .replace(/\n> (?:점수|경험치|소지품)\n/g, "\n");
  refused(cmd, body);
  if (canRetry && body.includes("전투중엔 움직일")) return { blocked: true };
  return pattern.test(body) ? body : null;
}

export function huntingActivity(text) {
  return /당신 : \d+회차 \d+\/\d+ |당신은 [^\n]{1,100}(?:흡수합니다|후려갈겼다)|당신이 손을 내밀자 이글거리는|당신을 공격한다|싸움이 끝났습니다/.test(
    text,
  );
}

export function recoveryPosition(room, trail, script, places) {
  if (square.test(room)) return "광장";
  if (script === summit && atTrailEnd(roomKey(room), trail, script))
    return "산촌";
  return trainingPlace(room, places);
}

// Reads one complete room reply. Two rooms in a reply, or a reply cut before
// its prompt, say nothing certain about the current position.
function readRoom(text) {
  let title, ways, exits, end;
  for (const [i, line] of text.split("\n").entries()) {
    title ??= /^[^가-힣:]*(?:\t{2,} *|<<\s*)([가-힣A-Za-z0-9 ()-]+?)\s*(?:>>\s*)?$/.exec(
      line,
    )?.[1];
    const way = /^[^가-힣:]*출구는 ([가-힣 ]+?) 쪽/.exec(line)?.[1];
    const exit = /^[^가-힣:]*갈수 있는 곳은 ([가-힣A-Za-z0-9 ]+?) 이다/.exec(
      line,
    )?.[1];
    if ((way && (ways || exits)) || (exit && exits)) return null;
    ways ??= way;
    exits ??= exit;
    if (way || exit) end = i;
  }
  if (
    end === undefined ||
    !/\[\d+,\d+,\d+\]/.test(text.split("\n").slice(end + 1).join("\n"))
  )
    return null;
  return {
    title,
    exits: exits?.split(/ +/) ?? [],
    key: [title ?? "", ways ?? "", exits ?? ""].join("/"),
  };
}

// Only exits or titles seen nowhere else identify a room by themselves. The
// rooms inside the school and the reception desk need the signature recorded
// during a trip that has not returned to the square yet.
export function trainingPlace(text, places) {
  const room = readRoom(text);
  if (!room) return null;
  const has = (...names) => names.every((x) => room.exits.includes(x));
  if (room.title === "체질개선소" && room.exits.join() === "밖")
    return "체질개선소";
  if (has("승강기", "체질개선소")) return "지하1층";
  if (has("승강기", "주술학원")) return "4층";
  if (has("지하1층", "1층", "4층")) return "승강기";
  if (has("접수계")) return "접수계 앞";
  if (has("승강기", "카톨릭학원")) return "3층";
  if (room.exits.join() === "밖" && /^[^:\n]*입출금기/m.test(text)) return "은행";
  if (has("승강기", "은행")) return "3층 서쪽";
  if (has("식당가")) return "식당 앞";
  if (has("클래식카페")) return "상가";
  if (room.exits.join() === "밖" && /^\s*(?:<<\s*)?클래식카페\s*(?:>>)?\s*$/m.test(text)) return "클래식카페";
  if (has("한식집")) return "식당가";
  if (room.exits.join() === "밖" && /^\s*(?:<<\s*)?한\s*식\s*집\s*(?:>>)?\s*$/m.test(text)) return "한식집";
  const known = room.title
    ? Object.keys(homeward).filter((x) => places?.[x] === room.key)
    : [];
  return known.length === 1 ? known[0] : null;
}

export function stoppedRecovery(c, gen, owner, since, retryAt, now) {
  guard(c, gen, "stopped");
  if (!ownsStop(c, owner)) return "manual";
  return now >= Math.max(since + 90000, retryAt) ? "inspect" : "waiting";
}

function ownsStop(c, token) {
  return typeof token === "string" && token.length > 0 && token === c.scriptToken;
}

export async function resumeHunt(gen, next = selected, scriptToken, lap) {
  const before = await output();
  guard(before.character, gen, "stopped");
  try {
    await api(target + "run", { catalogId: next, scriptToken, lap });
  } catch (error) {
    const now = await output();
    if (now.character.scriptState !== "running") throw error;
  }
  selected = next;
  let previous = before.text;
  for (let i = 0; i < 60; i++) {
    await wait(1000);
    const now = await output();
    guard(now.character, gen, "running", next);
    const added = delta(previous, now.text);
    if (
      huntingActivity(added) ||
      (roomKey(added) && !square.test(added.split("<<").at(-1)))
    )
      return;
    // Keep partial lines until the next poll.
    if (added.length > 8000) previous = now.text.slice(0, -512);
  }
  throw Error("사냥 시작 후 이동·전투 미확인");
}

const elevator = /갈수 있는 곳은 .*지하1층.*4층/;
const square = /갈수 있는 곳은 .*승강기.*게시판/;
const lobby = /갈수 있는 곳은 .*주술학원/;
const hall = /갈수 있는 곳은 .*체질개선소/;
const reception = /갈수 있는 곳은 .*접수계/;
// The server accepts training commands under the same title (src/room.ts).
const trainingRoom =
  /^[^가-힣:\n]*체질개선소\s*?(?:>>\s*?)?$[\s\S]*?^[^가-힣:\n]*갈수 있는 곳은 밖 이다[\s\S]*\[\d+,\d+,\d+\]/m;
// Reached only by going north from the confirmed room before it. Its title is
// not recorded anywhere, so the way back south is the fixed part to check.
const schoolRoom =
  /(?:준후가 서|출구는 (?:[가-힣]+ )*남 (?:[가-힣]+ )*쪽)[\s\S]*\[\d+,\d+,\d+\]/;
const toSquare = [
  ["승강기", elevator, "승강기"],
  ["1층", square, "광장"],
];
const fromSchool = [["밖", lobby, "4층"], ...toSquare];
const fromHallway = [["남", /갈수 있는 곳은 밖/, "주술학원"], ...fromSchool];
// The way back to the square from every room of a training trip.
const homeward = {
  "접수계 앞": [["북", square, "광장"]],
  접수계: [
    ["밖", reception, "접수계 앞"],
    ["북", square, "광장"],
  ],
  승강기: [["1층", square, "광장"]],
  지하1층: toSquare,
  "4층": toSquare,
  체질개선소: [["밖", hall, "지하1층"], ...toSquare],
  주술학원: fromSchool,
  "수련장 앞": fromHallway,
  수련장: [["남", /수련장이 보인다/, "수련장 앞"], ...fromHallway],
};
// 3층 승강기 앞(서쪽 은행, 동쪽 상점). 성구점은 동쪽 방에서 들어간다고 들었고 실서버로는
// 확인하지 못했다. 다른 방이 나오면 사지 않고 돌아온다.
const thirdFloor = /갈수 있는 곳은 승강기 카톨릭학원/;
const shopHall = /갈수 있는 곳은 [^\n]*성구점/;
const shopRoom = /성구점[\s\S]*갈수 있는 곳은 밖/;
const bankHall = /갈수 있는 곳은 승강기 은행/;
const bankRoom = /입출금기[\s\S]*갈수 있는 곳은 밖/;
// 은행 1회 출금 한도(USE_SKILL.H의 "출금 100000000").
const withdrawLimit = 100000000;
homeward["3층"] = toSquare;
homeward["3층 서쪽"] = [["동", thirdFloor, "3층"], ...toSquare];
homeward.은행 = [["밖", bankHall, "3층 서쪽"], ...homeward["3층 서쪽"]];
homeward["3층 동쪽"] = [["서", thirdFloor, "3층"], ...toSquare];
homeward.성구점 = [["밖", shopHall, "3층 동쪽"], ...homeward["3층 동쪽"]];
const dinerFront = /갈수 있는 곳은 .*식당가/;
const dinerStreet = /갈수 있는 곳은 .*한식집/;
const dinerRoom = /(?:<<\s*한\s*식\s*집\s*>>|^\s*한식집\s*$)[\s\S]*갈수 있는 곳은 .*밖/m;
const toDiner = [["동", dinerFront], ["식당가", dinerStreet], ["한식집", dinerRoom]];
const fromDiner = [["밖", dinerStreet], ["북", dinerFront], ["서", square]];
homeward["식당 앞"] = [["서", square, "광장"]];
homeward.식당가 = [["북", dinerFront, "식당 앞"], ...homeward["식당 앞"]];
homeward.한식집 = [["밖", dinerStreet, "식당가"], ...homeward.식당가];
homeward.상가 = [["서", /갈수 있는 곳은 식당가/, "식당 앞"], ...homeward["식당 앞"]];
homeward.클래식카페 = [["밖", /갈수 있는 곳은 승강기 클래식카페/, "상가"], ...homeward.상가];

// 십이지번을 살 때 남겨 둘 소지품 무게와 부피. 십이지번의 무게는 확인하지 못했다.
export const bannerRoom = 10000;
// "물품의 무게: 555080/593000"과 다음 줄 "부피: 555400/573000"에서 남은 몫을 읽는다.
export function bagRoom(text) {
  const weight = /물품의 무게\s*:\s*(\d+)\s*\/\s*(\d+)/.exec(text);
  const volume = /부피\s*:\s*(\d+)\s*\/\s*(\d+)/.exec(text);
  if (!weight || !volume) return null;
  return { weight: weight[2] - weight[1], volume: volume[2] - volume[1] };
}

// 오번(십이지신술 31)은 십이지번을 착용해야 쓴다. 광장에서 한 번만 부르며, 소지품에 있거나 사면
// "준비됨"이고 사지 못하면 이유를 돌려준다. 끝나면 광장이다. 광장에서는 착용이 "광장에서는 이러지
// 맙시다."로 거절되므로(2026-12-19 영문학과·심리학과) 여기서는 입지 않고, 마녀촌 가는 길의 숲속의
// 공터에서 입는다(stepWitch).
// worn이면 십이지번을 이미 입고 있다는 기록(오번 성공)이 있다. 입은 물건은 소지품에 나오지 않으므로
// (2026-12-19 전산학과: 소지품에 십이지번·엑토스탭이 없는데 17:36 오번은 정상) 소지품에 없어도
// 사러 가지 않는다. recheck는 산 뒤 소지품에서 확인하지 못한 지난 기록이다. 다시 사지 않고
// 소지품과 그때의 구입 응답만 다시 본다.
// 착용이 거절된 응답. "광장에서는 이러지 맙시다."(2026-12-19 실서버), 물건이 없거나 모르는 명령 등.
export const bannerRefused =
  /이러지 맙시다|가지고 있지 않|가진 것이 없|그런 물건|없습니다|모르는 명령|할 수 없|착용할 수 없/;
export const hasBanner = (text = "") => text.replace(/\s+/g, "").includes("십이지번");
export async function equipBanner(send, walk, { worn = false, recheck = null } = {}) {
  // 실서버는 "물품의 무게: 수/수" 다음 줄에 부피가 온다. 그 형식이면 부피 줄까지 기다리고,
  // 다른 형식이면 무게 줄에서 멈춰 사지 않는다.
  const bag = () =>
    send(
      "소지품",
      /물품의 무게\s*:\s*\d+\s*\/\s*\d+\s*\n\s*부피\s*:\s*\d+\s*\/\s*\d+|물품의 무게(?!\s*:\s*\d+\s*\/)/,
    );
  let items = await bag();
  if (hasBanner(items)) return { state: "준비됨", reason: "소지품에 있음 · 광장을 벗어난 뒤 착용" };
  if (worn)
    return { state: "준비됨", worn: true, reason: "소지품에 없음 · 오번 성공 기록으로 착용 중으로 봄" };
  if (recheck)
    return bannerBought.test(recheck.reply ?? "")
      ? { state: "준비됨", bought: true, reason: "구입 응답 확인 · 소지품에는 보이지 않음", reply: recheck.reply }
      : { state: "보류", reason: "구입 뒤 소지품에서 십이지번 확인 못함", reply: recheck.reply };
  {
    const room = bagRoom(items);
    if (!room) return { state: "보류", reason: "소지품 무게·부피 표시 미확인" };
    if (room.weight < bannerRoom || room.volume < bannerRoom)
      return {
        state: "보류",
        reason: `소지품 여유 부족 · 무게 ${room.weight}, 부피 ${room.volume} 남음 (각 ${bannerRoom} 필요)`,
      };
    const hall = await walk([
      ["승강기", elevator, "승강기"],
      ["3층", thirdFloor, "3층"],
      ["동", /갈수 있는 곳은 /, "3층 동쪽"],
    ]);
    // 방 이름 줄이 있으면 마지막 방만 본다.
    if (!shopHall.test(hall.slice(Math.max(0, hall.lastIndexOf("<<"))))) {
      await walk(homeward["3층 동쪽"]);
      return { state: "보류", reason: "3층 동쪽 방에 성구점 출구 없음" };
    }
    await walk([["성구점", shopRoom, "성구점"]]);
    let reply = "";
    try {
      reply = await send("십이지번 구입", anyPrompt);
    } catch (error) {
      if (!(error instanceof MissingReply)) throw error;
    }
    items = await bag();
    await walk(homeward.성구점);
    // 구입 응답(bannerBought)이나 소지품으로 확인한다. 둘 다 아니면 응답 원문을 이유에 남긴다.
    if (hasBanner(items) || bannerBought.test(reply))
      return {
        state: "준비됨",
        bought: true,
        reply: reply.slice(-300),
        ...(!hasBanner(items) && { reason: "구입 응답 확인 · 소지품에는 보이지 않음" }),
      };
    return {
        state: "보류",
        reason:
          "십이지번 구입 미확인 · 응답: " +
          (reply.replace(/\[\d+,\d+,\d+\]/g, "").replace(/\s+/g, " ").trim().slice(-120) || "없음"),
        reply: reply.slice(-300),
      };
  }
}
const cross = /<<\s*갈림길\s*>>[\s\S]{0,600}출구는 동 서 남 쪽/;
const home = [
  ["봐", cross],
  ["서", /출구는 동 서 북 쪽/],
  ["서", /초가집 입구/],
  ["서", /폐가촌 입구/],
  ["남", /오솔길/],
  ["남", /갈수 있는 곳은 아래/],
  ["아래", /갈수 있는 곳은 위/],
  ["북", /오솔길/],
  ["서", /오솔길/],
  ["북", /갈래길/],
  ["서", /커다란 나무 아래/],
  ["서", /경계선/],
  ["북", /부서진 주택가/],
  ["북", /갈수 있는 곳은 광장/],
  ["광장", /갈수 있는 곳은 나가는길/],
  ["남", square],
];

const lowFullness = (n) => Number.isInteger(n) && n >= 0 && n <= 30;

async function eatAtSquare(send, walk, observe, enough = 31) {
  const fullness = async () => {
    const re = /포만감\s*:\s*(\d+)\s*\)/;
    const value = Number(re.exec(await send("점수", re))?.[1]);
    check(value >= 0 && value <= 100, "포만감 확인 실패");
    return value;
  };
  const before = await fullness();
  if (before >= enough) return;
  const supplies = () => send("소지품", /물품의 무게/);
  const shopping = !(await supplies()).includes("불갈비");
  // A lost acknowledgement is recoverable only through a fresh state query.
  async function once(cmd) {
    try {
      await send(cmd, /\[\d+,\d+,\d+\]/);
    } catch (error) {
      if (!(error instanceof MissingReply)) throw error;
      observe({ verify: cmd });
    }
  }
  if (shopping) {
    await walk(toDiner);
    await once("불갈비 구입");
    check((await supplies()).includes("불갈비"), "불갈비 구입 미확인");
  }
  await once("불갈비 먹어");
  const after = await fullness();
  check(after > before, "불갈비 식사 후 포만감 증가 미확인");
  observe({ meal: after });
  if (shopping)
    await walk(fromDiner);
  check(!lowFullness(after), "식사 후에도 포만감 낮음");
}

const clinic = /^\s*치료소\s*$[\s\S]*?갈수 있는 곳은 밖 이다/m;
export function atClinic(text) {
  const end = text.lastIndexOf("갈수 있는 곳은 ");
  if (end < 0 || text.slice(end).includes("출구는 ")) return false;
  const start = Math.max(
    0,
    text.lastIndexOf("갈수 있는 곳은 ", end - 1),
    text.lastIndexOf("<<", end),
  );
  return clinic.test(text.slice(start, end + 35));
}

const fullScore = /레\s*벨\s*\|[^\n]+등\s*급[^\n]+\n/;
const anyPrompt = /\[\d+,\d+,\d+\]/;
async function leaveClinic(send, stats) {
  if (stats.hp.current <= 1 || stats.movement.current <= 1)
    await send("응급조치", anyPrompt);
  await send("밖", /갈수 있는 곳은 치료소/);
  await send("동", square);
}

// 혼잣말 없이 걷다가 전투가 걸리면 이동이 거절된다. 평타만으로는 오래 걸리므로
// 사냥과 같은 멸겁화로 끝낸다. 왕역귀처럼 오래 걸리는 몹도 끝까지 잡고, 제한 시간을
// 넘기거나 응답이 계속 없으면 이동 재시도 판단에 맡긴다.
// stop은 그만 싸워야 할 응답인지 판단한다. spell은 마녀촌의 보조기술 삼매신수처럼 다른 기술을
// 쓸 때 넘긴다. 삼매신수의 문구("건히 물로", "가 뻗어 나갔")는 원본 USE_SKILL.H의 대기문구다.
// 그 기술을 모른다는 응답("모르는 명령")이면 같은 기술을 되풀이하지 않고 오류를 던진다.
// 2026-12-19 실서버의 삼매신수는 "…를 적시듯이 찌릅니다. [피해]"로 끝났다.
// "정신력이 모자라"가 연달아 오면 같은 기술을 계속 보내지 않고 onShort(먹기·기다리기)를 부른다.
// 배가 고파 정신력이 차지 않을 때 같은 기술만 되풀이하던 일(벌레둥지 22/28) 때문이다.
const shortRun = 3;
export async function fightOff(
  send,
  pause = wait,
  limit = stallLimitMs,
  stop = () => false,
  spell = "멸겁화",
  onShort,
  between,
) {
  const until = Date.now() + limit;
  let short = 0,
    reply = "";
  // 마지막으로 받은 응답을 돌려준다. 멈춘 까닭이 싸움이 끝나서인지 부르는 쪽이 가린다.
  for (let silent = 0; silent < 20 && Date.now() < until; silent++) {
    reply = "";
    try {
      reply = await send(
        spell,
        /심호흡|따뜻하게\s*해|당신을\s*궁금하|건히\s*물로|뻗어\s*나갔|적시듯이|공격하나요|정신력이\s*모자라|싸움이 끝났습니다/,
      );
    } catch (error) {
      if (!(error instanceof MissingReply || error instanceof CommandFailed))
        throw error;
      if (error.unknown && spell !== "멸겁화") throw error;
    }
    // 보조기술은 아직 못 배웠을 때의 문구를 모른다. 두 번 연달아 알아볼 응답이 없으면 포기해
    // 부르는 쪽이 멸겁화로 바꾸게 한다.
    if (!reply && spell !== "멸겁화" && silent >= 1)
      throw Object.assign(new CommandFailed(spell + " 응답 없음"), { unknown: true });
    if (reply) silent = -1;
    if (/공격하나요|싸움이 끝났습니다/.test(reply) || stop(reply)) return reply;
    if (reply && between) {
      const waited = await between(reply);
      if (stop()) return reply;
      if (waited) continue;
    }
    short = /모자라/.test(reply) ? short + 1 : 0;
    if (short >= shortRun && onShort) {
      short = 0;
      await onShort();
      if (stop()) return reply;
    } else await pause(short ? 4000 : 1000);
  }
}

// 가려던 쪽으로 도망가 전투에서 벗어난다. 실서버 기록에서 성공하면 "남쪽으로 도망갑니다!"와
// 다음 방이, 실패하면 "덜미를 잡혔습니다"가 온다. 벗어나지 못하면 null이다.
const slipTries = 20;
// hopeless는 더 버티지 말아야 할 응답인지 판단한다.
export async function slipAway(send, dir, room, hopeless = () => false, pause = wait) {
  const answer = new RegExp(room.source + "|덜미를 잡혔|무서워서 도망");
  let free = false;
  for (let n = 0; n < slipTries; n++) {
    const reply = free
      ? await send(dir, room, true)
      : await send(dir + " 도망", answer);
    if (typeof reply === "string") {
      const way = /당신은 (동|서|남|북)쪽으로 도망/.exec(reply)?.[1];
      check(!way || way === dir, dir + " 대신 " + way + "쪽으로 도망감");
      if (room.test(reply)) return reply;
      if (hopeless(reply)) return null;
    }
    free = typeof reply === "string" && reply.includes("무서워서 도망");
    await pause(1000);
  }
  return null;
}

// 광장에서 은행에 다녀와 동전을 need까지 채워 보고, 가진 동전 수를 돌려준다. 끝나면 광장이다.
// 예금을 먼저 찾고, 모자라면 CD 매각, 그래도 모자라면 에너지볼 교환(OLD-UTF8 USE_SKILL.H의
// "에너지볼교환|매각")을 한다. 에너지볼은 CD 1구좌당 5개다(2026-12-26 은행 안내판). 교환 응답은
// 실서버로 확인하지 못했다.
// 응답이 예상과 다르거나 출금이 막히면 더 팔지 않고 광장으로 돌아온다.
// target은 예금에서 찾을 목표(기본 need)다. CD·에너지볼은 need에 못 미칠 때만 판다.
// 한 번 방문에 5억까지만 찾고, 가진 동전은 15억 미만으로 둔다.
export async function withdrawAtBank(send, walk, need, coins, limit, observe = () => {}, target = need) {
  await walk([
    ["승강기", elevator, "승강기"],
    ["3층", thirdFloor, "3층"],
    ["서", bankHall, "3층 서쪽"],
    ["은행", bankRoom, "은행"],
  ]);
  let funds;
  async function balance() {
    // 에너지볼 줄이 잘리지 않도록 프롬프트까지 기다린다.
    const reply = await send("잔고", /CD\s*\(5억원짜리\)\s*:\s*[\d,]+구좌[\s\S]*\[\d+,\d+,\d+\]/);
    const cash = /현금\s*:\s*([\d,]+)원/.exec(reply);
    if (!cash) throw new CommandFailed("은행 현금 미확인");
    funds = {
      cash: Number(cash[1].replaceAll(",", "")),
      cd: /CD[^\n]*:\s*[1-9][\d,]*구좌/.test(reply),
      ball: Number(/에너지볼\s*:\s*([\d,]+)개/.exec(reply)?.[1].replaceAll(",", "")) >= 5,
    };
  }
  let left = 500000000;
  // 출금이 반영되지 않거나 상한에 걸려 need를 못 채우면 false.
  async function draw() {
    while (coins < target && funds.cash > 0) {
      const amount = Math.min(limit, funds.cash, left, 1499999999 - coins);
      if (amount <= 0) return coins >= need;
      await send("출금 " + amount, anyPrompt);
      const held = /(\d+)개의 동전/.exec(await send("소지품", /물품의 무게/));
      const after = Number(held?.[1] ?? 0);
      if (after <= coins) return false;
      coins = after;
      funds.cash -= amount;
      left -= amount;
    }
    return true;
  }
  try {
    await balance();
    let open = await draw();
    if (open && coins < need && funds.cd) {
      await send("매각", anyPrompt);
      await balance();
      open = await draw();
    }
    if (open && coins < need && funds.ball) {
      await send("에너지볼교환", anyPrompt);
      await send("매각", anyPrompt);
      await balance();
      await draw();
    }
  } catch (error) {
    if (!(error instanceof CommandFailed || error instanceof MissingReply)) throw error;
    observe({ skipped: error.message });
  }
  await walk([
    ["밖", bankHall, "3층 서쪽"],
    ["동", thirdFloor, "3층"],
    ["승강기", elevator, "승강기"],
    ["1층", square, "광장"],
  ]);
  return coins;
}

export const hungerSign = /배가\s*너무\s*고파서|배가\s*고파\s*힘이|굶주린\s*나머지|허리가\s*휠/;
// 허기 1단계. 서양 사냥터에서만 먹을지 확인한다(둥지·산촌은 이 문구로 회차를 접지 않는다).
export const firstHunger = /조금씩\s*허기가/;
const cafeStreet = /갈수 있는 곳은 승강기 클래식카페/;
// 방 이름 줄의 모양(<< >> 여부)에 기대지 않는다.
const cafeRoom = /클래식\s*카페[\s\S]*갈수 있는 곳은 .*밖/;
const eastOfSquare = /갈수 있는 곳은 식당가/;
// 광장에서 클래식카페에 다녀와 박카스 100개(10,000동전)를 산다. 구입이 확인되지 않으면 광장에
// 돌아온 뒤 그 오류를 돌려준다. 걷기 실패는 그대로 던진다.
export async function buyBakkas(send, walk) {
  await walk([["동", eastOfSquare], ["동", cafeStreet], ["클래식카페", cafeRoom]]);
  let failed;
  try {
    await send("박카스 100", /박카스 100개를 주었습니다/);
    const bag = await send("소지품", /물품의 무게/);
    check(Number(/(\d+)개의 박카스/.exec(bag)?.[1]) >= 100, "박카스 구입 미확인");
  } catch (error) {
    failed = error;
  }
  await walk([["밖", cafeStreet], ["서", eastOfSquare], ["서", square]]);
  return failed;
}

// 소지품의 꽉 찬 흡령부 수. 1개면 개수 표기가 없다. 채우는 중인 "흡령부 ( 영  기 : N )"는 세지 않는다.
function fullPapers(bag) {
  const found = /^[ \t]*(?:(\d+)개의[ \t]*)?꽉[ \t]*찬[ \t]*흡령부[ \t]*$/m.exec(bag);
  return found ? Number(found[1] ?? 1) : 0;
}

const spiritInBag = /영\s*기\s*:\s*[1-9]/;
const bagReply = /물품의 무게/;
const coinsInBag = (bag) => Number(/(\d+)개의 동전/.exec(bag)?.[1] ?? 0);

// 접수계 안에서 방금 본 소지품(bag)으로 영기를 접수하고 꽉 찬 흡령부를 동전으로 바꾼다. 마지막 소지품을
// 돌려준다. "흡령부교환"의 응답 문구는 실서버로 확인하지 못해 성공을 판정하지 않고, 한 번만 보낸 뒤
// 전후의 흡령부·동전과 응답 앞부분을 남긴다.
async function tradeAtReception(send, observe, bag) {
  if (spiritInBag.test(bag)) {
    await send("접수", /동전으로 보상/);
    bag = await send("소지품", bagReply);
  }
  const held = fullPapers(bag);
  if (!held) return bag;
  let reply;
  try {
    reply = await send("흡령부교환", anyPrompt);
    if (/^\s*\[\d+,\d+,\d+\]\s*$/.test(reply))
      reply = new MissingReply("흡령부교환").message;
  } catch (error) {
    if (!(error instanceof CommandFailed || error instanceof MissingReply)) throw error;
    reply = error.other || error.message;
  }
  let after;
  try {
    after = await send("소지품", bagReply);
  } catch (error) {
    if (!(error instanceof CommandFailed || error instanceof MissingReply)) throw error;
  }
  observe({
    soul: {
      papers: [held, after === undefined ? null : fullPapers(after)],
      coins: [coinsInBag(bag), after === undefined ? null : coinsInBag(after)],
      reply: reply.trim().slice(0, 120),
    },
  });
  return after ?? bag;
}

export async function prepareAtClinic(send, observe) {
  const bag = () => send("소지품", /물품의 무게/);
  const count = (inventory, name) =>
    Number(new RegExp("(\\d+)개의 " + name).exec(inventory)?.[1] ?? 0);
  async function walk(path) {
    for (const [dir, pattern] of path) await send(dir, pattern);
  }
  async function current() {
    const value = score(await send("점수", fullScore));
    check(value && Number.isInteger(value.fullness), "점수 확인 실패");
    return value;
  }
  await send("봐", clinic);
  let stats = await current();
  check(lowFullness(stats.fullness), "치료소 포만감 재확인 · 회복 종료");
  const prompt = anyPrompt;
  await leaveClinic(send, stats);
  let inventory = await bag();
  const needed =
    (count(inventory, "불갈비") ? 0 : 300) +
    (count(inventory, "박카스") ? 0 : 10000);
  const reception = /갈수 있는 곳은 .*접수계/;
  if (
    count(inventory, "동전") < needed &&
    (spiritInBag.test(inventory) || fullPapers(inventory))
  ) {
    await walk([
      ["남", reception],
      ["접수계", /갈수 있는 곳은 밖/],
    ]);
    inventory = await tradeAtReception(send, observe, inventory);
    await walk([
      ["밖", reception],
      ["북", square],
    ]);
  }
  if (count(inventory, "동전") < needed) {
    const coins = await withdrawAtBank(send, walk, needed, count(inventory, "동전"), 500000000);
    check(coins >= needed, "회복 물품 구입 잔고 부족 · 출금 결과 미확인");
  }
  await eatAtSquare(send, walk, observe);
  inventory = await bag();
  if (!count(inventory, "박카스")) {
    const failed = await buyBakkas(send, walk);
    if (failed) throw failed;
  }
  stats = await current();
  if (stats.hp.current < stats.hp.max * 0.8 || stats.movement.current < 100) {
    await walk([
      ["북", /갈수 있는 곳은 나가는길/],
      ["나가는길", /갈수 있는 곳은 광장/],
    ]);
    for (let i = 0; i < 100; i++) {
      await send("박카스 마셔", prompt);
      const next = await current();
      if (
        (next.hp.current >= next.hp.max * 0.8 &&
          next.movement.current >= 100) ||
        (next.hp.current <= stats.hp.current &&
          next.movement.current <= stats.movement.current)
      )
        break;
      stats = next;
    }
    await walk([
      ["광장", /갈수 있는 곳은 나가는길/],
      ["남", square],
    ]);
  }
  return current();
}

function walker(send, observe) {
  let origin = null;
  return async (path) => {
    let result;
    for (const [cmd, re, place] of path) {
      try {
        result = await moveWithCheck(send, cmd, re, origin, (dir, n) =>
          observe({ retry: dir, n }),
        );
      } catch (error) {
        if (
          !(error instanceof MissingReply) ||
          error.command !== cmd ||
          !origin ||
          cmd === "봐"
        )
          throw error;
        observe({ verify: cmd });
        result = await send(
          "봐",
          /<<[^>]+>>[\s\S]*출구는 [가-힣 ]+ 쪽[\s\S]*\[\d+,\d+,\d+\]/,
        );
        const current = roomKey(result);
        check(
          current &&
            current !== origin &&
            result.split("<<").length === 2 &&
            re.test(result.slice(result.indexOf("<<"))),
          cmd + " 응답 없음 · 목적지 미확인",
        );
      }
      origin = roomKey(result);
      observe({
        position: origin ?? cmd,
        arrived: cmd,
        place,
        key: place && readRoom(result)?.key,
      });
    }
    return result;
  };
}

export async function returnToSquare(send, observe, reply, from, trail) {
  if (from === "산촌") await backtrack(routeMover(send, observe), trail);
  else if (homeward[from]) await walker(send, observe)(homeward[from]);
  else return reply;
  return send("봐", square);
}

export async function cycle(
  send,
  goal,
  report = log,
  observe = () => {},
  trail = null,
  meal = false,
  pause = wait,
) {
  const walk = walker(send, observe);
  if (trail) await backtrack(routeMover(send, observe), trail);
  else await walk(home);
  if (meal) await eatAtSquare(send, walk, observe);
  if (goal) await trainFromSquare(send, walk, goal, report, observe, pause);
}

async function trainFromSquare(send, walk, goal, report, observe, pause = wait) {
  observe({ training: true });
  await walk([
    ["남", reception, "접수계 앞"],
    ["접수계", /갈수 있는 곳은 밖/, "접수계"],
  ]);
  const bag = await tradeAtReception(send, observe, await send("소지품", bagReply));
  let coins = coinsInBag(bag);
  await walk(homeward.접수계);
  // 지금 단계가 동전 때문에 막혔으면 필요한 동전. 은행에 다녀오기 전에는 뒤 단계의 싼 능력치를 올리지 않는다.
  let need, xp;
  let banked = false;
  // Returns false when this lesson has to be skipped and the room is confirmed.
  async function lesson(teacher, reply, pattern, skill) {
    const key = readRoom(reply)?.key;
    async function look() {
      const now = await send("봐", pattern);
      check(key && readRoom(now)?.key === key, teacher + " 확인 중 방 불일치");
      return now;
    }
    for (let n = 1; !reply.includes(teacher + "가 서"); n++) {
      if (n > teacherChecks) {
        observe({ skipped: teacher + " 부재" });
        return false;
      }
      observe({ absent: teacher, n });
      await pause(teacherWaitMs);
      reply = await look();
    }
    try {
      await train(skill);
      return true;
    } catch (error) {
      if (!(error instanceof CommandFailed || error instanceof MissingReply))
        throw error;
      observe({ skipped: error.message });
      await look();
      return false;
    }
  }
  // 두 수련장에서 본 수련도. 동전 부족은 모든 목표를 함께 보고 판단한다.
  const seen = {};
  const { 오행술, 십이지신술, ...abilities } = goal;
  // 주술학원 수련장에서 준후에게 배우는 기술. 십이지신술은 마지막 목표에만 있다.
  const arts = Object.fromEntries(
    Object.entries({ 오행술, 십이지신술 }).filter(([, v]) => v !== undefined),
  );
  async function train(skill) {
    const read = async () => {
      const t = table(
        await send(
          "수련도",
          skill
            ? /부\s*적\s*술\s*:\s*(?:\d+\s+\d+\s+\d+|인간의 한계|[^\d\s:|]+)\s*\n/
            : /다리힘\s*:\s*(?:\d+\s+\d+\s+\d+|인간의 한계|[^\d\s:|]+)\s*\n/,
        ),
      );
      const unread = (skill ? Object.keys(arts) : Object.keys(keys)).filter((k) => !t.rows[k]);
      if (unread.length) throw new CommandFailed("불완전한 수련도 · " + unread.join(", "));
      return t;
    };
    let t = await read();
    observe({ rows: t.rows, xp: t.xp, coins });
    // 레벨 조건이 붙은 단계(TRAINING_TARGETS의 레벨=)는 그 레벨에 닿으면 더 올리지 않는다.
    const gate = skill ? undefined : levelGate(goal);
    const reached = () => gate !== undefined && tableLevel(goal, t.rows, stages) >= gate;
    for (let i = 0; i < 40 && !reached(); i++) {
      const k = skill
        ? choose(arts, t, coins)
        : banked
          ? pickLesson(goal, t, coins, stages, abilities)
          : choose(abilities, t, coins);
      if (!k) break;
      const row = t.rows[k];
      try {
        await send(
          k + " 수련",
          new RegExp(k + "[을를] 수련\\s*(?:하였습니다|했습니다)"),
        );
      } catch (error) {
        if (!(error instanceof MissingReply)) throw error;
        observe({ verify: k + " 수련" });
      }
      const next = await read();
      if (next.rows[k].value === row.value && next.xp === t.xp)
        throw new CommandFailed(k + " 수련 미반영");
      check(
        // 마지막 수련으로 상한에 닿으면 숫자 대신 "마스터"가 나온다.
        (next.rows[k].value === row.value + 1 || next.rows[k].master) && next.xp === t.xp - row.cost,
        "수련 결과 불일치",
      );
      coins -= row.coins;
      t = next;
      observe({ rows: t.rows, xp: t.xp, coins });
      report(k, t.rows[k].master ? row.value + 1 : t.rows[k].value, "잔여 경험치", t.xp);
    }
    Object.assign(seen, t.rows);
    const all = { xp: t.xp, rows: seen };
    const next =
      !pickLesson(goal, all, coins) &&
      (coinBlocked(goal, all.rows, coins)
        ? (cheapest(goal, all, Infinity, stages) ?? choose(goal, all, Infinity))
        : choose(goal, all, Infinity));
    const short = !choose(goal, all, coins) && choose(goal, all, Infinity);
    need = short
      ? seen[short].coins + 1000
      : coinBlocked(goal, seen, coins)
        ? Math.min(
            ...Object.keys(keys)
              .filter((k) => seen[k] && !seen[k].master && seen[k].value < goal[k])
              .map((k) => seen[k].coins),
          ) + 1000
        : undefined;
    xp = t.xp;
    observe({ coinShort: !!next });
    report(
      skill ? "주술학원" : "체질개선소",
      Object.fromEntries(Object.entries(t.rows).map(([k, r]) => [k, r.master ? "마스터" : r.value])),
    );
  }
  // 광장에서 두 수련장을 돌고 광장으로 온다. 두 수업을 모두 마쳤으면 true.
  async function attend() {
    const clinicReply = await walk([
      ["승강기", elevator, "승강기"],
      ["지하1층", hall, "지하1층"],
      ["체질개선소", trainingRoom, "체질개선소"],
    ]);
    if (!(await lesson("구루", clinicReply, trainingRoom, false))) {
      await walk(homeward.체질개선소);
      return false;
    }
    const schoolReply = await walk([
      ["밖", hall, "지하1층"],
      ["승강기", elevator, "승강기"],
      ["4층", lobby, "4층"],
      ["주술학원", /갈수 있는 곳은 밖/, "주술학원"],
      ["북", /수련장이 보인다/, "수련장 앞"],
      ["북", schoolRoom, "수련장"],
    ]);
    const learned = await lesson("준후", schoolReply, schoolRoom, true);
    await walk(homeward.수련장);
    return learned;
  }
  let learned = await attend();
  // 은행은 한 번 다녀올 때 한 번만 간다. 그래도 모자라면 coinShort가 남아 2시간 쉰다.
  if (need) {
    observe({ training: true });
    const before = coins;
    coins = await withdrawAtBank(send, walk, need, coins, withdrawLimit, observe, Infinity);
    observe({ bank: { need, before, after: coins } });
    observe({ rows: seen, xp, coins });
    banked = true;
    // 은행에 다녀와도 모자라면 이때 뒤 단계의 싼 능력치를 허용한다.
    const enough = coins >= need;
    if (enough || pickLesson(goal, { xp, rows: seen }, coins)) {
      if (enough) observe({ coinShort: false });
      learned = await attend();
    }
  }
  if (learned) observe({ training: false });
}



function routeMover(send, observe) {
  return async (cmd, re, from) => {
    const reply = await moveWithCheck(send, cmd, re, from, (retry, n) =>
      observe({ retry, n }),
    );
    const position = roomKey(reply);
    if (position) observe({ position });
    return position;
  };
}

function canReturn(c) {
  const s = c.gameStatus?.latest;
  const age = Date.now() - Date.parse(s?.observedAt);
  if (
    c.gameStatus?.state !== "ok" ||
    s?.name !== name ||
    !(age >= -5000 && age < 120000) ||
    !(
      s.level >= 10 &&
      s.hp?.current >= 0.8 * s.hp?.max &&
      s.movement?.current >= 35
    )
  )
    return;
  return true;
}

// 수련도 표에서 마스터로 확인한 능력치. 점수의 값이 목표보다 낮아도 더 올릴 수 없다.
export const masteredOf = (prices) => new Set(Object.keys(keys).filter((k) => prices?.[k]?.master));

export function plan(c, threshold, skill, zodiac, mastered) {
  const s = c.gameStatus?.latest;
  if (canReturn(c) && s.experience >= threshold) return stage(s, skill, zodiac, mastered);
}

export { levelOf };
// 지금 능력치와, 수련 단계를 모두 채웠을 때의 레벨. 레벨 조건이 붙은 단계는 그 레벨까지만 센다.
export function levelPlan(stats, list = stages, mastered) {
  const done = { ...stats };
  let floor = 0;
  for (const goal of list) {
    const gate = levelGate(goal);
    if (gate !== undefined) floor = Math.max(floor, gate);
    else
      for (const k of Object.keys(keys))
        if (!mastered?.has(k)) done[k] = Math.max(done[k], goal[k] ?? 0);
  }
  const goal = levelOf(done);
  return { now: levelOf(stats), goal: goal === undefined ? goal : Math.max(goal, floor) };
}

// 앞에서부터 아직 채우지 못한 첫 단계(targets.mjs의 pending). 다 채우면 undefined.
export function stageOf(s, skill, zodiac, list = stages, mastered) {
  const stats = Object.fromEntries(
    Object.entries(keys).map(([k, v]) => [k, s?.stats?.[v]]),
  );
  return list.find((goal) => pending(goal, stats, skill, zodiac, focus, mastered));
}
const stage = (s, skill, zodiac, mastered) => stageOf(s, skill, zodiac, stages, mastered);

export function overview(c, threshold, skill, zodiac, mastered) {
  const s = c.gameStatus?.latest;
  const valid = s?.name === name;
  const next = valid && stage(s, skill, zodiac, mastered);
  const stats =
    valid &&
    Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, s.stats[v]]));
  return {
    threshold,
    skill,
    zodiac,
    active: process.env.ACTIVE === "1",
    state: c.gameStatus?.state,
    script: c.fileName,
    ...(valid && {
      level: s.level,
      rank: s.rank,
      hp: s.hp,
      mp: s.mp,
      movement: s.movement,
      fullness: s.fullness,
      xp: s.experience,
      observedAt: s.observedAt,
      stats,
      // 자동 수련을 끄면 전산학과 수련 목표를 보여 주지도, 쓰지도 않는다.
      ...(autoTraining
        ? {
            levels: levelPlan(stats, stages, mastered),
            // focus는 일부 목표뿐이므로 보류 중인 마지막 목표까지 함께 보여 준다.
            // 다 채우면 마지막 능력치 단계를 보여 준다(레벨 조건 단계의 힘·다리힘 상한은 목표가 아니다).
            targets:
              next && next !== focus
                ? next
                : (stages.findLast((goal) => levelGate(goal) === undefined) ??
                  stages.at(-1)),
            focus: next === focus ? focus : null,
          }
        : {
            levels: { now: levelOf(stats), goal: levelOf(stats) },
            targets: {},
            focus: null,
          }),
    }),
  };
}

export function recoverPrices(text) {
  const prices = {};
  for (const part of text.split("\n> 수련도\n").slice(1)) {
    const body = part.split("\n> ")[0];
    if (!body.includes("필요경험치") || !body.includes("당신이 가진 경험치"))
      continue;
    // 한계 표는 끝까지 왔는지 가릴 수 없어 복원하지 않고 다음 수련 방문에서 읽는다.
    if (body.includes("인간의 한계")) continue;
    const { rows } = table(body);
    if (Object.keys(keys).every((k) => rows[k]) || (rows.오행술 && rows.부적술))
      Object.assign(prices, rows);
  }
  return prices;
}
export function assessment(c, threshold, prices, coinShortAt, trainingAt, coins) {
  const skill = prices.오행술?.value;
  const zodiac = prices.십이지신술?.value;
  const mastered = masteredOf(prices);
  const base = overview(c, threshold, skill, zodiac, mastered);
  const current = stage(c.gameStatus?.latest, skill, zodiac, mastered);
  // 동전이 모자라 싼 능력치를 먼저 올릴 때는 복귀 기준도 그 수련의 경험치를 따른다.
  const fallback =
    current && coinBlocked(current, prices, coins)
      ? cheapest(current, { xp: Infinity, rows: prices }, coins, stages)
      : undefined;
  const cost = fallback
    ? estimate(
        { [fallback]: prices[fallback].value + 1 },
        { [fallback]: prices[fallback].value },
        prices,
        threshold,
      )
    : estimate(
        base.focus ?? base.targets,
        { ...base.stats, 오행술: skill, 십이지신술: zodiac },
        prices,
        threshold,
      );
  const waited = Date.now() - coinShortAt;
  // 기다리는 중이어도 지난번에 본 수련도와 동전으로 살 수 있는 수련이 있으면 바로 간다.
  const coinWait =
    waited >= 0 &&
    waited < coinWaitMs &&
    !(current && pickLesson(current, { xp: base.xp, rows: prices }, coins));
  const since = Date.now() - trainingAt;
  const trainingWait = since >= 0 && since < trainingRetryMs;
  // 자동 수련을 끄면 수련하지 않는다. 오행술·십이지신술을 모를 때만 수련도를 읽으러 간다.
  const peek = !autoTraining && (skill === undefined || zodiac === undefined);
  const goal =
    coinWait || trainingWait
      ? undefined
      : autoTraining
        ? plan(c, cost.threshold, skill, zodiac, mastered)
        : peek && canReturn(c)
          ? peekGoal
          : undefined;
  const meal = lowFullness(base.fullness) && !!canReturn(c);
  let reason = cost.reason;
  if (base.focus)
    reason =
      "다리힘·오행술 먼저 · " +
      (skill === undefined ? "오행술 확인 필요" : reason);
  if (c.gameStatus?.state !== "ok") reason = "게임 상태 측정 대기";
  else if (!base.targets) reason = "목표 확인 대기";
  else if (!stage(c.gameStatus.latest, skill, zodiac, mastered)) reason = "수련 목표 달성";
  else if (coinWait)
    reason =
      "동전 부족 · " +
      Math.ceil((coinWaitMs - waited) / 60000) +
      "분 뒤부터 영기를 교환하러 복귀";
  else if (trainingWait)
    reason =
      "지난 수련을 마치지 못함 · " +
      Math.ceil((trainingRetryMs - since) / 60000) +
      "분 뒤부터 다시 복귀";
  else if (!goal && base.xp >= cost.threshold)
    reason = "복귀 보류 · 측정 시각, 레벨, 체력, 이동력 확인";
  else if (goal) reason = "회차 완료 대기 · " + reason;
  if (!autoTraining && c.gameStatus?.state === "ok")
    reason = peek
      ? trainingWait
        ? "자동 수련 꺼짐 · 지난 수련도 확인을 마치지 못함 · " +
          Math.ceil((trainingRetryMs - since) / 60000) +
          "분 뒤 다시 확인"
        : "자동 수련 꺼짐 · 오행술·십이지신술 수련도만 확인"
      : "자동 수련 꺼짐";
  if (meal) reason = "회차 완료 후 식사" + (goal ? " 및 수련" : "");
  return {
    goal,
    view: {
      ...base,
      meal,
      ready: !!goal || meal,
      threshold: cost.threshold,
      reason,
      coinWait,
      trainingWait,
    },
  };
}
async function queryAtRest(gen, deadline, cmd, parse) {
  const before = await output();
  guard(before.character, gen, "running");
  if (Date.now() >= deadline) throw new MissingReply(cmd, "", "휴식 시간 부족");
  await api(target + "send", { text: cmd, connectionGeneration: gen });
  const echo = "\n> " + cmd + "\n";
  while (Date.now() < deadline) {
    await wait(220);
    const now = await output();
    guard(now.character, gen, "running");
    const diff = delta(before.text, now.text);
    const pos = diff.indexOf(echo);
    if (pos === -1) continue;
    const answer = diff.slice(pos + echo.length);
    check(
      !/\n> (?!점수\n|경험치\n)|전투중엔|당신을 공격한다/.test(answer),
      "휴식 중 상태 변경",
    );
    const value = parse(answer);
    if (value !== undefined) return value;
  }
  throw new MissingReply(cmd, "", "회차 끝 " + cmd + " 재조회 시간 초과");
}

async function refreshAtRest(gen, deadline) {
  const stats = await queryAtRest(gen, deadline, "점수", score);
  const xp = await queryAtRest(gen, deadline, "경험치", experience);
  return {
    state: "ok",
    latest: {
      ...stats,
      experience: xp,
      observedAt: new Date().toISOString(),
      scriptState: "running",
    },
  };
}
async function main() {
  check(id, "CHARACTER_ID 설정 필요 · " + name + "의 웹 모노로그 캐릭터 ID");
  const threshold = Number(process.env.MIN_XP ?? 50000);
  check(Number.isSafeInteger(threshold) && threshold > 0, "MIN_XP 설정 오류");
  const active = process.env.ACTIVE === "1";
  // CATA2_HUNT를 켜면 묘지·벌레둥지를 포함한 이전 사냥터 설정을 모두 끈다(산촌은 topHunt가 막는다).
  const cata2Hunt = settingNumber("CATA2_HUNT", process.env.CATA2_HUNT);
  const earlier = (name) => (cata2Hunt ? 0 : settingNumber(name, process.env[name]));
  const trialNo = earlier("GRAVEYARD_TRIAL");
  const huntNo = earlier("GRAVEYARD_HUNT");
  // 묘지 회차 사이에 벌레둥지를 들른다. 켜면 NEST_TRIAL 시험은 하지 않는다.
  const nestHunt = earlier("NEST_HUNT") > 0;
  const nestNo = nestHunt ? 0 : earlier("NEST_TRIAL");
  // 마녀촌 한 바퀴 시험(번호마다 한 번)과 주 사냥터. 주 사냥터는 시험으로 완주와 광장 복귀를
  // 확인한 뒤에만 쓰며, 켜져 있으면 묘지 회차 대신 마녀촌 회차를 돈다.
  // 폐허수도원(RUIN_TRIAL·RUIN_HUNT)은 같은 규칙이다. RUIN_HUNT를 켜면 마녀촌을 포함한 이전
  // 사냥터에는 가지 않으므로 마녀촌 설정은 끈다.
  // 카타 1층(CATA1_TRIAL·CATA1_HUNT)도 같다. CATA1_HUNT를 켜면 폐허수도원 설정까지 끈다.
  // 카타 2층(CATA2_TRIAL·CATA2_HUNT)도 같다. 시험만 켜면 시험을 마친 뒤 하던 주 사냥을 잇는다.
  const cata2No = settingNumber("CATA2_TRIAL", process.env.CATA2_TRIAL);
  const cata1No = earlier("CATA1_TRIAL");
  const cata1Hunt = earlier("CATA1_HUNT");
  const ruinNo = cata1Hunt ? 0 : earlier("RUIN_TRIAL");
  const ruinHunt = cata1Hunt ? 0 : earlier("RUIN_HUNT");
  // 이 주 사냥터가 켜져 있으면 완주 전이거나 중지돼도 이전 사냥터에 가지 않는다.
  const topHunt = cata2Hunt || cata1Hunt || ruinHunt;
  const witchNo = topHunt ? 0 : earlier("WITCH_TRIAL");
  const witchHunt = topHunt ? 0 : earlier("WITCH_HUNT");
  // 광장에 다녀올 때마다 임무·십이지번·수련도를 보는 주 사냥.
  const westHunt = witchHunt || topHunt;
  const westOn = !!(witchNo || ruinNo || cata1No || cata2No || westHunt);
  // 강한 캐릭터용(NEST_MAIN=1). 산촌·묘지 없이 마녀촌 완주를 확인하기 전까지 벌레둥지를 주
  // 사냥터로 돈다. 혼잣말은 실행하지 않고, 지정해 둔 벌레둥지 혼잣말은 대상 확인에만 쓴다.
  const nestMain = settingNumber("NEST_MAIN", process.env.NEST_MAIN) > 0;
  // AUTO_RESUME=1이면 에이전트를 켜거나 다시 접속했을 때 멈춰 있는 사냥을 넘겨받는다.
  const autoResume = process.env.AUTO_RESUME === "1";
  const autoConnect = active && name === "영문학과" && process.env.AUTO_CONNECT_ON_BOOT === "1";
  if (nestMain) selected = nest;
  const dir = process.env.STATUS_DIR;
  const file = dir && dir + "/agent.json";
  const state = dir && dir + "/growth.json";
  let events = [],
    data = {},
    phase = "연결 대기",
    snapshot = {},
    memory = {},
    last,
    logged = 0,
    busy = false,
    spell;
  if (file) {
    startChat(dir + "/chat.sock", () => snapshot);
    for (const name of [file, state]) {
      try {
        const stored = JSON.parse(readFileSync(name, "utf8"));
        if (name === file) events = stored.events.slice(0, 49);
        else if (stored.id === id) memory = stored;
      } catch (e) {
        if (e.code !== "ENOENT") log("기록 읽기 실패", e.code);
      }
    }
  }
  memory.id = id;
  memory.missions ??= {};
  memory.recheckMissions ??= {};
  memory.prices ??= {};
  memory.rates ??= {};
  memory.places ??= {};
  // 묘지에서 확인한 방과 연결, 완주 확인, 실패 횟수.
  const yard = (memory.graveyard ??= {});
  yard.keys ??= {};
  yard.links ??= [];
  if (huntNo && yard.stopped && yard.stopped !== huntNo) {
    delete yard.stopped;
    delete yard.failedAt;
    yard.fails = 0;
  }
  // 벌레둥지에서 확인한 방, 시험한 번호와 마지막 결과.
  // 마녀촌에서 확인한 방과 연결, 시험 번호, 완주 확인, 실패 횟수, 회차 기록.
  // 폐허수도원의 기록은 memory.ruin에 따로 둔다.
  const coven = (memory.witch ??= {});
  const abbey = (memory.ruin ??= {});
  const crypt = (memory.cata1 ??= {});
  const depths = (memory.cata2 ??= {});
  for (const [book, hunt] of [[coven, witchHunt], [abbey, ruinHunt], [crypt, cata1Hunt], [depths, cata2Hunt]]) {
    book.keys ??= {};
    // 공백과 탭을 맞추기 전에 남긴 방 이름도 같은 모양으로 바꾼다.
    for (const n of Object.keys(book.keys)) book.keys[n] = witchMap.tidy(book.keys[n]);
    book.links ??= [];
    // 불이 없어 연달아 실패한 것만으로 중지된 기록(2026-12-23 전산학과)은 푼다. 불 없음은 이제
    // 실패로 세지 않는다(recordWitch).
    const unfair = book.runs?.length >= maxFails && book.runs.slice(0, maxFails).every(
      (r) => r.hunt !== false && !r.failed && r.home !== false && r.returned !== "치료소" && unlit(r.reason),
    );
    if (book.stopped && ((hunt && book.stopped !== hunt) || unfair)) {
      delete book.stopped;
      delete book.failedAt;
      delete book.benignFails;
      book.fails = 0;
    }
  }
  const den = (memory.nest ??= {});
  den.keys ??= {};
  den.links ??= [];
  const yardSite = { ...yardMap, name: "묘지", script: graveyard, book: yard };
  const nestSite = {
    ...nestMap,
    name: "벌레둥지",
    script: nest,
    book: den,
  };
  // WITCH_START_DELAY·RUIN_START_DELAY·CATA1_START_DELAY·CATA2_START_DELAY(분, 기본 0): 여러 캐릭터가 같은 길을 겹쳐 돌지 않게,
  // 에이전트를 켠 뒤 첫 출발을 이만큼 늦춘다. 회차 길이가 비슷해 한 번 엇갈리면 한동안 떨어져 돈다.
  const delayOf = (name) => settingNumber(name, process.env[name]) * 60_000;
  const witchSite = {
    ...witchMap, key: "witch", name: "마녀촌", script: witch, book: coven,
    no: witchNo, hunt: witchHunt, delayMs: delayOf("WITCH_START_DELAY"),
    mobNames: witchMap.mobList(process.env.WITCH_MOBS ?? ""),
  };
  const ruinSite = {
    ...ruinMap, key: "ruin", name: "폐허수도원", script: ruin, book: abbey,
    no: ruinNo, hunt: ruinHunt, delayMs: delayOf("RUIN_START_DELAY"),
    mobNames: ruinMap.mobList(process.env.RUIN_MOBS ?? ""),
    // 공격 금지 대상이 있으면 먼저 덤벼도 치지 않고, 붙잡히면 도망간다.
    careful: true,
  };
  const cata1Site = {
    ...cata1Map, key: "cata1", name: "카타 1층", script: cata1, book: crypt,
    no: cata1No, hunt: cata1Hunt, delayMs: delayOf("CATA1_START_DELAY"),
    mobNames: cata1Map.mobList(process.env.CATA1_MOBS ?? ""),
    careful: true,
  };
  const cata2Site = {
    ...cata2Map, key: "cata2", name: "카타 2층", script: cata2, book: depths,
    no: cata2No, hunt: cata2Hunt, delayMs: delayOf("CATA2_START_DELAY"),
    mobNames: cata2Map.mobList(process.env.CATA2_MOBS ?? ""),
    careful: true,
    bakkas: true,
  };
  // 광장에서 서양이동으로 가는 사냥터. 앞의 것이 차례면 먼저다.
  const wests = [cata2Site, cata1Site, ruinSite, witchSite];
  const siteByKey = (key) => wests.find((site) => site.key === key);
  const westOf = (trial) => siteByKey(westKey(trial));
  // 주 사냥터. 광장에서 기다리는 이유와 기록 대조에 쓴다.
  const mainWest = cata2Hunt ? cata2Site : cata1Hunt ? cata1Site : ruinHunt ? ruinSite : witchSite;
  const siteOf = (trial) => (trial.witch ? westOf(trial) : trial.nest ? nestSite : yardSite);
  // 레벨은 점수의 레벨 대신 여섯 능력치로 계산한다(초보메뉴얼).
  function fillSkills(skills) {
    for (const name of ["오행술", "십이지신술"]) {
      const value = skills[name];
      if (value === undefined) continue;
      const row = memory.prices[name];
      if (!row || !(row.value >= value)) memory.prices[name] = { value };
    }
  }
  const witchStats = (view) => view?.stats && { ...view.stats, 레벨: levelOf(view.stats) };
  const bootAt = Date.now();
  const westWait = (site) => Math.max(0, bootAt + site.delayMs - Date.now());
  const westView = (site, view, at) =>
    witchView(site.no, site.hunt, memory, selected, witchStats(view), at, site.key);
  const witchNext = (view) => {
    for (const site of wests) {
      const due =
        westWait(site) > 0
          ? null
          : witchDue(site.no, site.hunt, memory, selected, witchStats(view), Date.now(), site.key);
      if (due) return due;
    }
    return null;
  };
  const siteFor = (due) => siteByKey(due.replace(/Hunt$/, ""));
  const trialOpen = () => !!memory.trial && memory.trial.stage !== "done";
  if (!nestMain && memory.trail && [summit, graveyard, nest].includes(memory.script))
    selected = summit;
  if (trialOpen()) selected = memory.trial.script;
  // 묘지 회차와 벌레둥지 시험은 startLap으로만 시작한다. 그 밖에 사냥을 재개할 때는 산촌으로 간다.
  const huntScript = () => ([graveyard, nest].includes(selected) ? summit : selected);
  // NEST_MAIN에서 갈 곳이 없을 때 광장에서 다시 보기까지의 시간.
  const squareWaitMs = 5 * 60_000;
  // AUTO_RESUME: 이 접속에서 아직 아무 혼잣말도 실행하지 않았으면 정지를 넘겨받을 수 있다.
  let adoptGen,
    adoptable = false;
  let watchedGen,
    stoppedSince,
    lastRoom,
    lastActivity = Date.now(),
    lapMissing = false,
    nextProbe = 0;
  const roomReply =
    /(?:갈수 있는 곳은 [^\n]+ 이다|출구는 [^\n]+ 쪽)[\s\S]*\[\d+,\d+,\d+\]/;
  async function stopForAgent(c) {
    guard((await output()).character, c.connectionGeneration, c.scriptState);
    check(c.scriptToken, "웹 모노로그 업데이트 필요");
    const result = await api(target + "stop", { scriptToken: c.scriptToken });
    check(result.scriptToken, "정지 확인 실패");
    memory.agentStop = result.scriptToken;
    save(state, memory);
    stoppedSince = Date.now();
  }
  // 묘지를 주 사냥터로 켰는데 산촌에서 사냥하는 이유.
  function summitReason() {
    const hunt = huntView(huntNo, yard);
    if (hunt.label !== "사용") return hunt.reason;
    const left = memory.trialHoldAt + holdMs - Date.now();
    if (left > 0 && left <= holdMs)
      return (
        (memory.holdReason ?? "지난 묘지 준비를 마치지 못함") +
        " · " +
        Math.ceil(left / 60_000) +
        "분 뒤부터 다시 묘지로 이동"
      );
    return lapMissing
      ? "웹 모노로그 업데이트 필요"
      : "묘지 능력치 조건 미충족";
  }
  function holdLap(reason) {
    memory.trialHoldAt = Date.now();
    memory.holdReason = reason;
    delete memory.prepTries;
  }
  function holdNest(reason) {
    den.holdAt = Date.now();
    den.holdReason = reason;
    save(state, memory);
  }
  // 벌레둥지 시험 차례면 시작한다. 시작했으면 true, 차례가 아니면 null, 보류했으면 false다.
  // 시작하지 못해도 묘지 준비 횟수나 묘지 보류에는 남기지 않는다.
  async function tryNest(gen, view, known) {
    // 마녀촌 주 사냥을 켜면 묘지 회차 사이에 둥지를 들르지 않는다. 마녀촌이 실패해 묘지로
    // 물러난 동안에도 들르지 않는다.
    if (nestHunt) return westHunt ? null : tryVisit(gen, view, known);
    if (!nestDue(nestNo, memory, selected, view)) return null;
    try {
      return await startLap(gen, "nest", known);
    } catch (error) {
      if (trialOpen()) throw error;
      holdNest(error.message);
      throw Error("벌레둥지 시험 보류 · " + error.message);
    }
  }
  function holdNestMain(reason) {
    den.mainHoldUntil = Date.now() + holdMs;
    den.mainHoldReason = reason;
    save(state, memory);
  }
  // 벌레둥지 주 사냥(NEST_MAIN) 차례면 광장에서 바로 떠난다. 시작했으면 true, 차례가 아니면 null,
  // 보류했으면 false다.
  async function tryNestMain(gen, view, known) {
    if (topHunt || !nestMainDue(nestMain, memory, view.stats)) return null;
    try {
      return await startLap(gen, "nestMain", known);
    } catch (error) {
      if (trialOpen()) throw error;
      holdNestMain(error.message);
      status("벌레둥지 사냥 보류 · " + error.message);
      return false;
    }
  }
  // NEST_MAIN에서 아무 데도 가지 않고 광장에 머무는 이유.
  function squareReason(view) {
    const site = mainWest;
    if (westWait(site) > 0 && (site.no || site.hunt))
      return site.name + " 출발 엇갈림 대기 · " + Math.ceil(westWait(site) / 60_000) + "분 남음";
    const west = topHunt || coven.proof;
    const { label, reason } = west
      ? westView(site, view)
      : nestMainView(nestMain, memory, view.stats);
    return (west ? site.name : "벌레둥지") + " " + label + " · " + reason;
  }
  function holdWitch(reason, site = mainWest) {
    const { book } = site;
    book.holdAt = Date.now();
    book.holdReason = reason;
    save(state, memory);
  }
  // 마녀촌 차례면 시작한다. 시작했으면 true, 차례가 아니면 null, 보류했으면 false다.
  // 보류하면 묘지(또는 산촌)를 그대로 잇는다.
  async function tryWitch(gen, view, known) {
    const due = witchNext(view);
    if (!due) return null;
    try {
      // 보류된 십이지번은 떠나기 전 광장에서 다시 본다. 걸었으면 점수를 다시 확인한다.
      const send = (cmd, re, retry) => command(gen, cmd, re, retry, status, memory.agentStop);
      if (await refreshBanner(send)) {
        known = {};
        if (!bannerReady(memory.banner)) throw Error("십이지번 " + memory.banner.state + " · " + (memory.banner.reason ?? ""));
      }
      return await startLap(gen, due, known);
    } catch (error) {
      if (trialOpen()) throw error;
      holdWitch(error.message, siteFor(due));
      status(siteFor(due).name + " 보류 · " + error.message);
      return false;
    }
  }
  // 묘지 회차 사이에 둥지를 들른다. 들르지 못하면 false를 돌려 묘지를 그대로 잇는다.
  async function tryVisit(gen, view, known) {
    const yardNext = lapDue(trialNo, huntNo, memory, selected, view) === "hunt";
    if (!visitDue(nestHunt, memory, yardNext, view.stats)) return null;
    try {
      return await startLap(gen, "visit", known);
    } catch (error) {
      if (trialOpen()) throw error;
      delete den.visitDue;
      save(state, memory);
      status("벌레둥지 방문 건너뜀 · " + error.message);
      return false;
    }
  }
  // 광장에서 조회 응답만 놓쳤으면 산촌으로 빠지지 않고 다음 정지 확인 때 다시 준비한다.
  // 횟수를 넘기면 보류해 산촌에서 사냥한다. 회차 실패로는 세지 않는다.
  async function prepareLap(run) {
    try {
      return await run();
    } catch (error) {
      if (trialOpen()) throw error;
      if (!(error instanceof MissingReply) || !queries.has(error.command)) {
        if (memory.trialHoldAt) memory.holdReason ??= error.message;
        throw error;
      }
      const tries = (memory.prepTries ?? 0) + 1;
      nextProbe = Date.now() + 90000;
      if (tries > maxPrepRetries) {
        holdLap("묘지 준비 " + tries + "번 실패 · " + error.message);
        delete memory.lapEnd;
        throw Error(memory.holdReason);
      }
      memory.prepTries = tries;
      // 이유가 적힌 보류는 준비 전에 이미 정해진 것이므로 유지한다.
      if (!memory.holdReason) delete memory.trialHoldAt;
      throw Error(
        `묘지 준비 재시도 ${tries}/${maxPrepRetries} 대기 · ${error.message}`,
      );
    }
  }
  async function restart(gen, next = huntScript(), lap) {
    if (huntNo && next === summit)
      status("묘지 대신 산촌에서 사냥 · " + summitReason());
    // Consume the authorization before issuing run. An ambiguous response
    // or a subsequent manual stop must never send a second run.
    const token = memory.agentStop;
    check(token, "정지 출처 미확인");
    delete memory.agentStop;
    save(state, memory);
    await resumeHunt(gen, next, token, lap);
    lastActivity = Date.now();
    stoppedSince = undefined;
    memory.failure = null;
    memory.place = null;
    memory.script = next;
  }
  // Recorded rooms count only until a trip is back at the square.
  const position = (reply) =>
    recoveryPosition(
      reply,
      memory.trail,
      selected,
      memory.place ? memory.places : {},
    );
  function save(path, value) {
    if (!path) return;
    writeFileSync(path + ".tmp", JSON.stringify(value));
    renameSync(path + ".tmp", path);
  }
  function status(msg) {
    const at = Date.now();
    if (msg !== snapshot.msg || phase !== snapshot.phase) {
      events = [{ at, phase, msg }, ...events.slice(0, 49)];
      log(phase, msg);
      logged = at;
    } else if (at - logged > 60000) {
      log(phase, msg);
      logged = at;
    }
    snapshot = {
      ...data,
      name,
      training: autoTraining,
      at,
      phase,
      msg,
      events,
      missions: memory.missions,
      completedMissions: Object.keys(memory.missions).filter(
        (key) => memory.missions[key] === "완료",
      ),
      banner: memory.banner,
      weapon: memory.weapon,
      trial: trialView(memory.trial),
      graveyard: huntView(huntNo, yard, at),
      witch: westView(witchSite, data, at),
      ruin: westView(ruinSite, data, at),
      cata1: westView(cata1Site, data, at),
      cata2: westView(cata2Site, data, at),
      nest: nestMain
        ? nestMainView(nestMain, memory, data.stats, at)
        : nestHunt
        ? visitView(memory, data.stats, memory.rates.묘지?.xpPerHour)
        : nestView(nestNo, memory, selected, data.stats, at),
    };
    snapshot.advisor = adviseRegion(snapshot, at);
    try {
      save(file, snapshot);
      save(state, memory);
    } catch (e) {
      log("기록 실패", e.code);
    }
    writeFileSync("/tmp/status.json", JSON.stringify({ at, message: msg }));
  }
  const observe = ({
    position,
    rows,
    retry,
    n,
    xp,
    coins,
    verify,
    arrived,
    meal,
    coinShort,
    place,
    key,
    training,
    absent,
    skipped,
    bank,
    soul,
  }) => {
    if (place) {
      memory.place = place === "광장" ? null : place;
      if (key) memory.places[place] = key;
    }
    if (training !== undefined)
      memory.trainingAt = training ? Date.now() : undefined;
    if (absent)
      status(absent + " 부재 · 잠시 뒤 재확인 " + n + "/" + teacherChecks);
    if (skipped) status("이번 수련 건너뜀 · " + skipped);
    if (bank)
      status(`수련 은행 확인 · 동전 ${bank.before} → ${bank.after} · 다음 수련 기준 ${bank.need}`);
    if (soul) {
      const [before, after] = soul.papers;
      // 줄지 않았으면 동전 대기 시간 동안은 대기를 깨고 다시 가지 않는다.
      memory.soulFailedAt = after !== null && after < before ? undefined : Date.now();
      status(
        `흡령부교환 · 꽉찬 흡령부 ${before} → ${after ?? "미확인"} · 동전 ${soul.coins[0]} → ${soul.coins[1] ?? "미확인"} · 응답 ${JSON.stringify(soul.reply)}`,
      );
    }
    if (meal !== undefined) {
      data.fullness = meal;
      status("불갈비 식사 · 포만감 " + meal);
    }
    if (verify) status(verify + " 응답 없음 · 결과 재확인");
    if (position) memory.position = position;
    if (["접수계", "체질개선소", "주술학원", "1층"].includes(arrived)) {
      phase = arrived === "1층" ? "광장 복귀" : arrived;
      status(phase + " 도착");
    }
    if (retry) status("전투 종료 · 현재 방 확인 후 " + retry + " 재시도 " + n);
    if (rows) {
      Object.assign(memory.prices, rows);
      memory.coins = coins;
      data.skill = memory.prices.오행술?.value;
      data.zodiac = memory.prices.십이지신술?.value;
      data.trainingXp = xp;
    }
    if (coinShort !== undefined)
      memory.coinShortAt = coinShort ? Date.now() : undefined;
  };
  // fault는 다음 묘지 회차를 미룰 실패다. 수동 정지나 접속 끊김은 세지 않는다.
  function endTrial(reason, home = false, fault = false) {
    const { trial } = memory;
    const site = siteOf(trial);
    trial.fault ||= fault;
    if (trial.mismatch) site.forget(site.book, trial.mismatch);
    const result = finishTrial(trial, {
      home,
      reason,
      summitRate: memory.rates.산촌?.xpPerHour,
      yardRate: memory.rates.묘지?.xpPerHour,
      now: Date.now(),
    });
    if (trial.witch) {
      recordWitch(site.book, trial, site.hunt);
      // 광장에 돌아오지 못했으면 다음 정지 확인 때 십이지번을 다시 입고 오번으로 돌아온다.
      if (home) delete site.book.stranded;
      else site.book.stranded = true;
    } else if (trial.nest && trial.hunt) {
      recordVisit(den, trial);
      if (trial.main) {
        recordNestMain(den, trial);
        // 다시 접속하는 등으로 둥지에서 돌아오지 못했으면 다음 정지 확인 때 오번으로 돌아온다.
        if (home) delete den.stranded;
        else den.stranded = true;
      }
    }
    else if (trial.nest) recordNest(den, trial);
    else {
      recordLap(yard, trial, huntNo);
      if (nestHunt && trial.hunt && home) lapForNest(den);
    }
    log(site.name + (trial.hunt ? " 회차 결과" : " 시험 결과"), JSON.stringify(result));
    last = null;
    if (home) {
      memory.lapEnd = true;
      // 위치를 확인했으므로 기존 정지 복구 절차로 자원을 점검하고 산촌을 재개한다.
      stoppedSince = Date.now() - 90000;
      nextProbe = 0;
    }
    phase = home ? "광장 복귀" : "확인 필요";
    status(trialSummary(trial));
  }
  // 에이전트가 직접 도는 서쪽 회차에서 체력이 최저 기준 아래로 떨어졌는지 보는 한 곳이다. 보내기,
  // 응답 대기, 쉬는 대기가 모두 이것으로 멈춘다. 싸우는 동안(fightWest)은 언제나 보고, 그 밖에는 체력이
  // 기준 이상일 때만 본다(이미 낮으면 돌아가는 중이다).
  let fighting = false;
  // 사냥 중 최저 기준 아래를 한 번 읽으면(readVitals) 체력이 회복해도 그 회차는 끝이다. lapStop과
  // 보내기(trialSend)가 본다.
  const lowHp = () => memory.trial.walkHp < memory.trial.minHp;
  const halted = () => !!memory.trial?.fled && memory.trial.stage === "hunt";
  function lowAlarm() {
    const { trial } = memory;
    if (!trial?.witch) return;
    if (!fighting && (trial.stage !== "hunt" || lowHp() || trial.fled)) return;
    return (text) => {
      readNew(text);
      return lowHp() || halted();
    };
  }
  // 도망 응답을 기다리다 더 맞으면 아직 싸우는 중이다. 처음 부를 때(보내기 직전)는 견줄 체력만 읽는다.
  function hitAlarm() {
    let peak = 0;
    return (text) => {
      readNew(text);
      const hit = memory.trial.walkHp < peak;
      peak = Math.max(peak, memory.trial.walkHp);
      return hit;
    };
  }
  // 싸움 밖의 쉬는 대기는 몇 분씩 이어져 1초마다만 본다.
  const breathe = (ms) => waitUnless(ms, lowAlarm(), fighting ? 200 : 1000);
  const escapeLookMs = 2000;
  const trialSend = (gen) => async (cmd, re, retry) => {
    // "meal"은 전투 중 식사다. 거절 응답을 feed가 보고 넘긴다.
    const fight = retry === "meal" ? retry : retry && "fight";
    const token = memory.agentStop;
    // "escape"는 체력 저하로 벗어나는 명령(flee, escapeLowHp)이다. 응답이 늦어도 소지품을 물으며
    // 기다리지 않고(lateReply) 부른 쪽이 봐로 확인한다.
    const escape = retry === "escape";
    if (escape && roomCommand.test(cmd))
      return sendOnce(
        gen, cmd, re, fight, "stopped", token,
        cmd.endsWith(" 도망") ? hitAlarm() : undefined,
        cmd === "봐" ? escapeLookMs : undefined,
      );
    // 끝내기로 정해진 회차에서는 방 확인 말고는 보내지 않는다.
    if (halted() && !escape && cmd !== "봐") throw new LowHp(cmd + " 보류 · " + memory.trial.fled);
    const alarm = lowAlarm();
    if (!roomCommand.test(cmd)) return command(gen, cmd, re, fight, status, token, alarm);
    try {
      return await sendOnce(gen, cmd, re, fight, "stopped", token, alarm);
    } catch (error) {
      if (error.before === undefined) throw error;
      const reply = await lateReply(gen, cmd, re, fight, error.before, status, token, alarm);
      if (reply) return reply;
      if (cmd !== "봐") throw error;
      return sendOnce(gen, cmd, re, fight, "stopped", token, alarm);
    }
  };
  function trialPath() {
    const { trial } = memory;
    return new Path(trial.path, (path) => {
      trial.path = path;
      save(state, memory);
      status(snapshot.msg);
    });
  }
  // 벌레둥지 시험에서 한 칸 이동한다. 벌레굴 입구의 왕역귀는 멸겁화를 30번 넘게 버티고
  // 경험치가 없어 바로 도망가고, 다른 몹도 5분 안에 못 잡거나 체력이 낮으면 도망간다.
  const nestFightMs = 5 * 60_000;
  async function nestStep(send, cmd, re, from) {
    const { trial } = memory;
    if (!from) return send(cmd, re);
    // 왕역귀가 있는 벌레굴 입구에서는 쉬지 않는다.
    const n =
      trial.stage === "return"
        ? Number(trial.walk?.at[0])
        : (trial.path?.rooms.length ?? 1) - 1;
    const calm = from !== nestMap.denKey;
    if (calm && n >= nestMap.gate)
      await catchBreath(
        send,
        // 다른 사용자가 있는 방에서는 되도록 쉬지 않고 다음 칸으로 간다.
        movementNeed(
          trial.crowded ? 1 : nestMap.exitSteps(den, n),
          trial.maxMovement,
        ),
      );
    let reply;
    try {
      reply = await send(cmd, re, true);
    } catch (error) {
      if (!error.tired || !calm) throw error;
      // 거절되어 움직이지 않은 것이 확실하므로 쉰 뒤 같은 이동을 한 번 더 보낸다.
      trial.movement = 0;
      await catchBreath(send, stepCost);
      reply = await send(cmd, re, true);
    }
    if (typeof reply === "string") return reply;
    trial.fights++;
    if (
      from !== nestMap.denKey &&
      !trial.stalled &&
      !(trial.walkHp < trial.minHp)
    ) {
      status(cmd + " 이동 중 전투 · 멸겁화로 대응");
      await brawl(send, nestFightMs);
      const room = await send("봐", prompt);
      check(roomKey(room) === from, cmd + " 재시도 전 위치 불일치");
      reply = await send(cmd, re, true);
      if (typeof reply === "string") return reply;
    }
    status(cmd + "쪽으로 도망 · 싸우지 않고 지나가기");
    // 들어가다 체력이 절반 아래로 내려가면 더 버티지 않고 나간다.
    reply = await slipAway(
      send,
      cmd,
      re,
      (text) =>
        trial.stage !== "return" &&
        Number([...text.matchAll(/\[(\d+),\d+,\d+\]/g)].at(-1)?.[1]) < trial.minHp,
    );
    if (reply) return reply;
    // 들어가는 길이면 시험을 그만두고 돌아간다. 나오는 길이면 잡아야만 지나갈 수 있다.
    if (trial.stage !== "return") throw new StayedPut(cmd + "쪽으로 도망 실패");
    status("도망 실패 · 멸겁화로 끝까지 대응");
    return moveWithCheck(send, cmd, re, from, () => brawl(send));
  }
  // 서쪽 회차를 끝낼 사유를 남긴다. 광장을 떠난 뒤 돌아가기 전까지만 남긴다.
  function endLap(reason) {
    const { trial } = memory;
    if (!trial.witch || !trial.departReady || trial.stage !== "hunt") return;
    trial.fled = reason;
    save(state, memory);
  }
  // text의 상태 줄을 모두 본다. 가장 낮은 체력으로 중단을, 마지막 줄로 지금 상태를 정한다.
  function readVitals(text) {
    const { trial } = memory;
    const vitals = [...text.replace(commandEcho, "").matchAll(/\[(\d+),(\d+),(\d+)\]/g)].map((x) =>
      x.slice(1).map(Number),
    );
    if (!vitals.length) return false;
    const [hp, mp, movement] = vitals.at(-1);
    const least = Math.min(...vitals.map(([x]) => x));
    if (least < trial.minHp && !trial.fled?.startsWith("체력 저하")) endLap(`체력 저하 · ${least} < ${trial.minHp}`);
    trial.walkHp = hp;
    trial.lowHp = Math.min(trial.lowHp, hp);
    trial.lowMp = Math.min(trial.lowMp, mp);
    trial.mp = mp;
    if (trial.nest || trial.witch) trial.movement = movement;
    return true;
  }
  // 벌레둥지에서 다음 칸과 빠져나올 몫의 이동력이 모자라면 싸움이 없을 때 그 자리에서 쉰다.
  async function catchBreath(send, need) {
    const { trial } = memory;
    // 쉬어도 차지 않았으면 돌아가는 길에서는 다음 칸 몫만 확인한다.
    if (trial.restFailed) need = stepCost;
    if (!(trial.movement < need)) return;
    const fleeing = trial.stalled || trial.walkHp < trial.minHp;
    const inward = trial.stage !== "return";
    const token = memory.agentStop;
    let { text: seen } = await output();
    const tools = {
      pause: breathe,
      tell: status,
      ask: async () => readVitals(await send("봐", prompt)),
      async read() {
        const { character, text } = await output();
        guard(character, trial.gen, "stopped");
        check(ownsStop(character, token), "수동 조작 감지");
        let added = "";
        try {
          added = delta(seen, text);
        } catch {
          // 새로 온 부분을 가릴 수 없으면 다음 출력부터 다시 본다.
        }
        seen = text;
        return { heard: readVitals(added), attacked: attackedBy(added) };
      },
    };
    for (;;) {
      const limit = inward ? Math.min(restLimitMs, restTotalMs - trial.restMs) : restLimitMs;
      const result = await rest(tools, trial, limit);
      trial.progressAt = Date.now();
      save(state, memory);
      if (result === "attacked" && !fleeing) {
        trial.fights++;
        status("쉬는 중 전투 · 멸겁화로 대응");
        const last = await fightWest(send, lapStop, "멸겁화", nestFightMs);
        if (trial.witch && inward) await escapeLowHp(send, last);
        ({ text: seen } = await output());
        if (trial.walkHp < trial.minHp || halted()) return;
        continue;
      }
      if (result === "limit") trial.restFailed = true;
      if (result === "limit" && (inward || trial.movement < stepCost))
        throw new StayedPut("이동력 회복 제한 시간 초과 · " + trial.movement);
      return;
    }
  }
  // 묘지로 오가는 길. 방마다 이름과 출구를 확인하고, 전투가 걸리면 끝낸 뒤 같은 방에서 잇는다.
  const trialMover = (send) => async (cmd, re, from) => {
    const { trial } = memory;
    // 마녀촌 가는 숲 방에는 제목 줄이 없어 출구와 상태 줄로 도착을 확인한다.
    const keyOf = trial.witch ? witchMap.roomKeyOf : roomKey;
    if (trial.witch && re === prompt) re = witchMap.arrival;
    // 폐허수도원·카타 1층에서 가스트 같은 공격 금지 대상에게 붙잡히면 치지 않고 가려던 쪽으로 도망간다.
    const leave = Symbol("leave");
    const low = () => !!trial.witch && (lowHp() || halted());
    const shunnedHere = async () =>
      !!trial.witch && !!westOf(trial).careful &&
      westOf(trial).shunned(await send("봐", witchMap.arrival)).length > 0;
    if (
      trial.stage !== "return" &&
      trial.path?.pending?.kind === "go" &&
      trial.walkHp < trial.minHp
    )
      throw new StayedPut("체력 저하 · " + trial.walkHp + " < " + trial.minHp);
    // 서양이동·한국이동은 방 화면 없이 "특수한 힘에 의하여 당신은 서양지역으로 옮겨 집니다." 한
    // 줄과 상태 줄만 온다(2026-12-19 실서버). 그 응답을 받으면 봐로 도착한 방을 확인한다.
    // 한국이동의 응답은 확인하지 못해 어떤 응답이든 받고 봐로 확인한다.
    const teleport = trial.witch && witchMap.teleports.includes(cmd);
    let reply = trial.nest
      ? await nestStep(send, cmd, re, from)
      : await moveWithCheck(
          send,
          cmd,
          teleport ? witchMap.moved : re,
          from,
          async (dir, n) => {
            if (low() || (await shunnedHere())) throw leave;
            trial.fights++;
            status(dir + " 이동 중 전투 · 멸겁화로 대응 " + n);
            // 사용자로 센 방을 떠나다 덤벼든 것은 그 방의 몹이다.
            const here = (trial.path?.rooms.length ?? 0) - 1;
            if (trial.witch && trial.crowdedAt != null && trial.crowdedAt === here) {
              trial.crowded = Math.max(0, (trial.crowded ?? 0) - 1);
              trial.crowdedAt = null;
              status("사용자로 본 대상이 먼저 덤빈 몹 · 사용자 겹침에서 뺌");
            }
            const last = await fightWest(send, low);
            if (low() && !fightEnded.test(last)) throw leave;
            if (halted()) throw new StayedPut(trial.fled);
          },
          keyOf,
        ).catch(async (error) => {
          if (error !== leave) throw error;
          status(cmd + "쪽으로 도망 · 공격 금지 대상은 치지 않고 체력이 낮으면 싸우지 않음");
          const fled = await flee(send, cmd, from);
          if (!fled) throw new StayedPut(cmd + "쪽으로 도망 실패");
          if (halted()) trial.away = true;
          return fled;
        });
    if (teleport && !keyOf(reply)) {
      const look = await send("봐", witchMap.arrival);
      // 그대로 같은 방이면 움직이지 않은 것이 확실하다.
      if (from && keyOf(look) === from)
        throw new StayedPut(cmd + " 뒤에도 같은 방 · " + reply.trim().slice(-80));
      reply = look;
    }
    if (trial.witch && !keyOf(reply) && witchMap.dark.test(reply))
      reply = await seeInDark(send, reply, keyOf);
    readVitals(reply);
    roomReplied = reply;
    const position = keyOf(reply);
    if (trial.cata2 && position) Object.assign(trial, { bakkasFight: false, bakkasRefused: false, combatDrinks: 0 });
    if (position) observe({ position });
    return position;
  };
  // 벌레둥지 한 바퀴. 혼잣말은 같은 방의 사용자를 가리지 못하므로 에이전트가 방마다 확인하며
  // 직접 이동하고 공격한다. 부를 때마다 한 방을 처리하고 한 칸 이동한다. 지나온 길과 결과를
  // 모르는 이동은 trial.path에 저장한다.
  let roomReplied = "",
    watchedLap,
    nestRoom,
    readTail = { trial: null, text: "" };
  const inside = nestMap.end - nestMap.gate;
  // 새로 온 출력에서 처치와 피해, 체력과 이동력을 쌓는다. 지난번에 읽은 곳 다음부터 한 번씩만 읽어,
  // 출력이 길거나 다른 명령(웹 모노로그의 점수·경험치와 자체 명령)이 끼어도 놓치지 않는다.
  function readNew(text) {
    const { trial } = memory;
    const before = readTail.trial === trial ? readTail.text : (trial.tail ?? "");
    let fresh = text,
      lost = false;
    try {
      fresh = delta(before, text);
    } catch {
      lost = true;
    }
    // 상태 줄은 줄바꿈 없이 끝나기도 한다. 덜 온 줄은 다음에 읽는다.
    let added = /^[\s\S]*(?:\n|\[\d+,\d+,\d+\])/.exec(fresh.replace(commandEcho, ""))?.[0] ?? "";
    // 읽은 데까지의 원문 길이. 그 안에서 걷어낸 명령 표시를 도로 더한다.
    let read = added.length;
    for (const { 0: echo, index } of fresh.matchAll(commandEcho)) if (index < read) read += echo.length;
    const seen = text.slice(0, text.length - fresh.length + read);
    readTail = { trial, text: seen.slice(-128_000) };
    trial.tail = seen.slice(-2048);
    if (lost) {
      trial.missed = true;
      // 사냥 중이면 못 본 사이에 낮아졌을 수 있다. 광장에서는 지난 회차의 줄일 수 있어 지금 상태만 본다.
      if (trial.path?.rooms.length > 1 && !trial.fled) endLap("출력 연속성 불명 · 놓친 체력 확인 불가");
      added = added.match(/\[\d+,\d+,\d+\]/g)?.at(-1) ?? "";
    }
    const kills = trial.kills;
    track(trial, added);
    readVitals(added);
    if (hungerSign.test(added) || (trial.witch && firstHunger.test(added))) {
      trial.hungry = true;
      trial.hungerSeen = (trial.hungerSeen ?? 0) + 1;
    }
    if (lampSeller.test(added)) trial.lampSeen = true;
    if (trial.kills > kills) trial.progressAt = Date.now();
  }
  async function recordLapOutput() {
    const { text } = await output();
    readNew(text);
    memory.trial.dead = atClinic(text);
  }
  const stalled = (trial) => Date.now() - trial.progressAt > stallLimitMs;
  // 배고픔. 2026-12-19 실서버의 벌레둥지 22/28에서 "배가 너무 고파서 현기증이 납니다."가 나온 뒤
  // 정신력이 차지 않아 거대풍뎅이에게 "정신력이 모자라"만 되풀이했다. 먹을 것은 더블백에 있었다.
  // 그래서 이 문구가 보이거나 포만감이 낮으면 바로 먹고, 소지품에 없으면 더블백에서 꺼낸다.
  // 굶주림 단계의 문구는 산촌 혼잣말(USE_SKILL.H)의 대기문구와 2026-12-23 실서버에서 가져왔다.
  // 호롱불장수. 돌아다니는 NPC로, 옛 혼잣말(백금사냥_주술사 test.scs)에 "호롱불장수 : 어두운
  // 밤에도 다닐 수 있는 호롱불 안사시려우?"로 나온다. 소유자 지시(2026-12-19): 만나면 호롱불을
  // 산다. 사용자도 몹도 아니다(witchMap.passBy). 켜는 것은 아직 하지 않는다.
  const lampSeller = /호롱불\s*장수/;
  // 실패한 뒤 같은 장수를 다시 보더라도 이만큼은 다시 사지 않는다.
  const lampRetryMs = 5 * 60_000;
  // 소지품과 더블백 응답에 섞인 장수의 말에는 물품 이름도 나온다.
  const hasLamp = (text) =>
    /호롱불/.test(text.replace(/호롱불[ \t]*장수[ \t]*:[^\r\n]*|호롱불\s*장수/g, ""));
  // 호롱불을 켠다. 옛 혼잣말(혼잣말/2-1.scs 등)은 서양이동 뒤 "호롱불켜|호롱불 버려|호롱불 가져"를
  // 보낸다. 소유자: 켰다가 버리고 다시 주워 켜면 계속 켤 수 있었다. 호롱불이 없으면 false다.
  async function lightLamp(send) {
    const book = (memory.lamp ??= { tries: 0 });
    if (!book.has && !hasLamp(await send("소지품", /물품의 무게/))) return false;
    book.has = true;
    const replies = [];
    for (const cmd of ["호롱불켜", "호롱불 버려", "호롱불 가져"])
      replies.push((await send(cmd, anyPrompt)).trim().slice(-120));
    book.lit = { at: Date.now(), replies };
    // 다시 주웠는지 확인한다. 못 주웠으면 다음에 소지품을 다시 본다.
    if (!hasLamp(await send("소지품", /물품의 무게/))) {
      book.has = false;
      status("호롱불을 다시 줍지 못함 · " + replies.at(-1));
    } else status("호롱불 켬");
    save(state, memory);
    return true;
  }
  // 호롱불이 없으면 관솔불을 켠다. 관솔불은 켤 수 있는 횟수가 정해져 있고 켜 두어도 닳으므로
  // 어두운 방에서만 켜고 광장에 돌아오면 끈다. 2026-12-23 실서버: "불켜" → "당신은 관솔불에 불을
  // 붙입니다. / 관솔불로 인해 주위가 밝아지는 것을 느낄수 있습니다.", "관솔불 봐" → "불을 켤 수
  // 있는 횟수 : 9 번". 다 탔을 때와 이미 켜져 있을 때의 응답은 확인하지 못했다. 다 타면 땅에
  // 떨어지므로 소지품에서 사라진 것으로 본다. 못 켜면 까닭을, 켰으면 확인 여부를 돌려준다.
  const torchBright = /관솔불에\s*불을\s*붙|관솔불로\s*인해\s*주위가\s*밝아/;
  async function lightTorch(send) {
    if (!(await send("소지품", /물품의 무게/)).includes("관솔불"))
      return { failed: "호롱불·관솔불 없음" };
    const count = /횟수\s*:\s*(\d+)\s*번/.exec(await send("관솔불 봐", anyPrompt))?.[1];
    const left = count === undefined ? null : Number(count);
    if (left === 0) {
      memory.torch = { at: Date.now(), left };
      status("관솔불 남은 횟수 없음");
      return { failed: "관솔불 남은 횟수 없음" };
    }
    const reply = (await send("불켜", anyPrompt)).trim().slice(-200);
    memory.torch = { at: Date.now(), left, reply };
    memory.trial.torchLit = true;
    status("관솔불 켬 · 켜기 전 남은 횟수 " + (left ?? "미확인"));
    save(state, memory);
    return { bright: torchBright.test(reply) };
  }
  // 이동 응답이 어두운 방이면 호롱불(없으면 관솔불)을 켜고 다시 본다. 켜도 어두우면 한 번만 더 켜
  // 보고(관솔불은 켜졌다는 응답을 받았으면 다시 켜지 않는다), 그래도 어두우면 회차를 멈추도록
  // 오류를 던진다. 원문은 모르는 줄에 남긴다.
  async function seeInDark(send, reply, keyOf) {
    const { trial } = memory;
    // 어두운 문구가 든 줄만 남긴다. 없으면 상태 줄을 뺀 끝부분이다.
    const note = (text) => {
      const plain = text.replace(/\[\d+,\d+,\d+\]/g, "");
      const line =
        plain.split("\n").find((x) => witchMap.dark.test(x)) ?? plain.trim().slice(-160);
      noteStrange(trial, ["어두운 방 · " + line.trim().slice(0, 160)]);
    };
    note(reply);
    // 켜도 어두웠던 회차에서는(돌아오는 길 등) 다시 켜지 않는다.
    if (trial.darkFailed) throw Error(trial.darkFailed);
    status("어두운 방 · 불 켜기");
    let source = "호롱불",
      bright = false;
    for (let i = 0; i < 2 && !bright; i++) {
      if (!(await lightLamp(send))) {
        source = "관솔불";
        const torch = await lightTorch(send);
        if (torch.failed) throw Error((trial.darkFailed = "어두운 방 · " + torch.failed));
        bright = torch.bright;
      }
      const look = await send("봐", witchMap.arrival);
      if (keyOf(look)) return look;
      note(look);
    }
    throw Error((trial.darkFailed = source + "을 켜도 어두운 방"));
  }
  // 호롱불장수를 봤을 때 부른다. 소지품과 더블백에 호롱불이 없으면 "호롱불 사"를 한 번 보내고
  // 결과를 memory.lamp와 상태에 남긴다.
  async function buyLamp(send) {
    const book = (memory.lamp ??= { tries: 0 });
    if (Date.now() - (book.triedAt ?? 0) < lampRetryMs) return;
    book.triedAt = Date.now();
    try {
      const bag = await send("소지품", /물품의 무게/);
      if (hasLamp(bag)) return void (book.has = true);
      const kept = await send("더블백 속봐", anyPrompt);
      if (hasLamp(kept)) return void (book.has = true);
      book.tries++;
      const reply = (await send("호롱불 사", anyPrompt)).trim().slice(-300);
      const ok = hasLamp(await send("소지품", /물품의 무게/));
      book.last = { at: Date.now(), ok, reply };
      if (ok) book.has = true;
      const line = ok ? "호롱불장수에게서 호롱불 구입" : "호롱불 구입 실패 · " + reply.slice(-120);
      log(line);
      status(line);
    } catch (error) {
      if (!(error instanceof MissingReply || error instanceof CommandFailed)) throw error;
      book.last = { at: Date.now(), ok: false, reply: "응답 확인 실패 · " + error.message };
      status("호롱불 구입 확인 실패 · " + error.message);
    } finally {
      save(state, memory);
    }
  }
  // 원본 USE_SKILL.H의 밥먹기 목록과 개떡. 불갈비를 먼저 먹는다.
  const foods = [
    "불갈비", "닭고기", "개떡", "달걀후라이", "꼼장어", "통조림", "찬밥", "호박", "떡볶이", "튀김",
    "순대", "라면", "통닭", "도시락", "짜장면", "짬뽕", "갈비탕", "탕수육", "불고기",
  ];
  const fedEnough = 50;
  const feedGapMs = 60_000;
  const fullnessSign = /포만감\s*:\s*(\d+)/;
  // "1300개의 닭고기"와 "닭고기 1300개" 모두 센다. 더블백 속봐의 모양은 확인하지 못했다.
  const countOf = (text, food) =>
    Number(
      new RegExp("(\\d+)\\s*개의\\s*" + food + "(?![가-힣])").exec(text)?.[1] ??
        new RegExp(food + "\\s*(\\d+)\\s*개").exec(text)?.[1] ??
        0,
    );
  // 소지품에 먹을 것이 없으면 더블백에서 10개 꺼낸다. 다시 본 소지품을 돌려준다.
  async function unpackFood(send, bag) {
    status("소지품에 먹을 것 없음 · 더블백 확인");
    const kept = await send("더블백 속봐", anyPrompt);
    const food = foods.find((name) => countOf(kept, name));
    if (!food) return bag;
    await send(`더블백 ${food} 10 꺼내`, anyPrompt);
    return send("소지품", /물품의 무게/);
  }
  // 서쪽 사냥터로 떠날 때 챙길 음식 수. 1차 2층 시험(140분)에서 소지품과 더블백이 바닥났다.
  const foodStock = 25;
  const sapphires = ["핀", "반지", "목걸이", "팔찌", "브로치", "버클"].map((part) => "사파이어" + part);
  const stockOf = (bag) => foods.reduce((n, food) => n + countOf(bag, food), 0);
  // 광장에서 한식집에 다녀와 불갈비를 foodStock개까지 채운다. 수가 늘지 않으면(돈 부족 등) 그만 산다.
  async function restock(gen, bag) {
    const send = (cmd, re, retry) => command(gen, cmd, re, retry, status, memory.agentStop);
    const walk = walker(send, observe);
    status(`음식 ${stockOf(bag)}개 · 식당가에서 불갈비 보충`);
    await walk([["봐", square], ...toDiner]);
    for (let have = stockOf(bag); have < foodStock; ) {
      try {
        await send("불갈비 구입", anyPrompt);
      } catch (error) {
        if (!(error instanceof MissingReply || error instanceof CommandFailed)) throw error;
      }
      const now = stockOf(await send("소지품", /물품의 무게/));
      if (!(now > have)) break;
      have = now;
    }
    await walk(fromDiner);
    return send("소지품", /물품의 무게/);
  }
  // 2층 완주용 박카스.
  const bakkasStock = 15;
  const healRatio = 0.75;
  const bakkasMisses = 3;
  const bakkasPerFight = 15;
  const bakkasOf = (bag) => countOf(bag, "박카스");
  // 실서버 원문을 로그에서 확인할 수 있게 응답 끝을 남긴다.
  const clipOf = (text) => text.replace(/\[\d+,\d+,\d+\]/g, "").replace(/\s+/g, " ").trim().slice(-120);
  // 사지 못해도 사냥은 막지 않는다.
  async function stockBakkas(gen, bag) {
    if (bakkasOf(bag) >= bakkasStock) return bag;
    const send = (cmd, re, retry) => command(gen, cmd, re, retry, status, memory.agentStop);
    const coins = countOf(bag, "동전");
    const room = bagRoom(bag);
    if (coins < 10000 || (room && (room.weight < bannerRoom || room.volume < bannerRoom))) {
      status("경고 · 박카스 보충 건너뜀 · 동전 또는 소지품 여유 부족");
      return bag;
    }
    status(`박카스 ${bakkasOf(bag)}개 · 클래식카페에서 보충`);
    const failed = await buyBakkas(send, walker(send, observe));
    if (failed) status("경고 · 박카스 구입 실패 · " + failed.message);
    return send("소지품", /물품의 무게/);
  }
  // 싸움 밖에서는 체력이 오르는 동안 80%까지 채운다. 교전 중에는 공격 사이에 한 병만 마신다.
  const bakkasRefused = /전투[ \t]*중|싸우고 이짜/;
  const bakkasEmpty = /가지고 있지 않|가진 것이 없|그런 (물건|것)|없습니다/;
  const bakkasReply = new RegExp(`${anyPrompt.source}|(?:${bakkasRefused.source}|${bakkasEmpty.source})[^\\n]*\\n`);
  async function drinkBakkas(send, from = healRatio, fighting = false) {
    const { trial } = memory;
    if (trial.dead || trial.walkHp > trial.maxHp * from ||
      (fighting
        ? trial.walkHp < trial.minHp || trial.bakkasRefused || trial.combatDrinks >= bakkasPerFight
        : trial.bakkasFight)) return;
    const target = Math.ceil(trial.maxHp * (westOf(trial).engageRatio ?? engageHpRatio));
    while (!trial.noBakkas && trial.walkHp < target) {
      const before = trial.walkHp;
      const attempt = trial.bakkasAttempts = (trial.bakkasAttempts ?? 0) + 1;
      let reply;
      if (fighting) trial.combatDrinks = (trial.combatDrinks ?? 0) + 1;
      try {
        reply = await send("박카스 마셔", bakkasReply);
      } catch (error) {
        status(`박카스 응답 미확인 · 체력 ${before} → ${trial.walkHp} · ${error.message} · 시도 ${attempt}`);
        if (!(error instanceof MissingReply || error instanceof CommandFailed)) throw error;
        if (fighting) trial.bakkasRefused = true;
        return;
      }
      const hp = `체력 ${before} → ${trial.walkHp}`;
      if (attackedBy(reply)) trial.bakkasFight = true;
      // 거절 문구에도 "없습니다"가 있어("전투중에는 사용할 수 없습니다.") 소진보다 먼저 본다.
      if (bakkasRefused.test(reply)) {
        trial.bakkasFight = true;
        trial.bakkasRefused = true;
        status(`박카스 전투 중 거절 · ${hp} · ${clipOf(reply.split("\n").find((line) => bakkasRefused.test(line)))} · 시도 ${attempt}`);
        return;
      }
      if (bakkasEmpty.test(reply)) {
        trial.noBakkas = true;
        status(`박카스 없음 · ${hp} · ${clipOf(reply.split("\n").find((line) => bakkasEmpty.test(line)))} · 시도 ${attempt}`);
        return;
      }
      status(`박카스 · ${hp} · 시도 ${attempt}`);
      if (fighting || trial.bakkasFight || trial.dead) return;
      if (trial.walkHp > before) trial.bakkasMiss = 0;
      else {
        trial.bakkasMiss = (trial.bakkasMiss ?? 0) + 1;
        if (trial.bakkasMiss >= bakkasMisses) {
          trial.noBakkas = true;
          status("박카스로 체력이 오르지 않음 · 이번 회차는 그만 마심 · " + clipOf(reply));
        }
        return;
      }
    }
  }
  // 먹고 나서 포만감을 trial.fullness에 남긴다. 먹을 것이 없으면 trial.noFood를 세운다.
  async function feed(send, trial = memory.trial) {
    if (!trial.hungry && Date.now() - (trial.fedAt ?? 0) < feedGapMs) return;
    trial.fedAt = Date.now();
    trial.hungry = false;
    // 실서버는 7초 안의 세 번째 점수에 답하지 않아 점수 사이를 띄운다.
    const fullness = async (gap) => {
      if (gap) await breathe(4000);
      return Number(fullnessSign.exec(await send("점수", fullnessSign))?.[1]);
    };
    try {
      let now = await fullness(false);
      if (now >= fedEnough) return void Object.assign(trial, { fullness: now, fullAt: Date.now() });
      let bag = await send("소지품", /물품의 무게/);
      let food = foods.find((name) => countOf(bag, name));
      if (!food) {
        bag = await unpackFood(send, bag);
        food = foods.find((name) => countOf(bag, name));
        if (!food) {
          trial.noFood = true;
          return status("먹을 것 없음 · 소지품과 더블백 모두 확인");
        }
      }
      memory.food = food;
      let left = countOf(bag, food);
      for (let round = 0; round < 4 && now < fedEnough && left > 0; round++) {
        for (let n = 0; n < 3 && left > 0; n++, left--) {
          await send(food + " 먹어", anyPrompt);
          trial.meals = (trial.meals ?? 0) + 1;
        }
        now = await fullness(true);
      }
      Object.assign(trial, { fullness: now, fullAt: Date.now() });
      status(`${food} 식사 · 포만감 ${now}`);
    } catch (error) {
      if (!(error instanceof MissingReply || error instanceof CommandFailed)) throw error;
      status("식사 확인 실패 · " + error.message);
    }
  }
  // 전투 중 식사. 점수와 가방 조회는 60% 확인을 늦추므로 마지막으로 확인한 음식 명령만 하나씩
  // 보낸다. 허기는 남겨 두어 정확한 포만감 확인과 가방 꺼내기를 싸움 뒤 feed가 하게 한다.
  const fightMeals = 3;
  const eaten = /먹습니다|먹었습니다|못\s*먹겠다/;
  const sated = /뿌듯|못\s*먹겠다/;
  async function fightMeal(send, stop) {
    for (let n = 0; n < fightMeals && memory.food && !stop(); n++) {
      let reply;
      try {
        reply = await send(memory.food + " 먹어", anyPrompt, "meal");
      } catch (error) {
        if (!(error instanceof MissingReply || error instanceof CommandFailed)) throw error;
        return status("전투 중 식사 중단 · " + error.message);
      }
      // 거절이나 모르는 응답이면 더 보내지 않는다.
      if (bakkasRefused.test(reply) || !eaten.test(reply))
        return status("전투 중 식사 중단 · " + clipOf(reply));
      memory.trial.meals = (memory.trial.meals ?? 0) + 1;
      if (sated.test(reply)) return;
    }
  }
  // 산촌은 혼잣말이 돌아 회차 안의 식사(keepFed)가 없다. 혼잣말(USE_SKILL.H의 밥먹기)은 허기
  // 문구를 놓칠 수 있고 개떡은 먹지 않아, 2026-12-23 전산학과는 음식 2,800개를 두고 포만감 0으로
  // 멈췄다. 그래서 에이전트가 산촌에서 사냥 중이거나 멈춰 있을 때도 직접 먹인다.
  const summitFeedGapMs = 90_000;
  const summitNoFoodMs = 30 * 60_000;
  // heard는 새로 온 출력이다. 측정값은 마지막 식사 뒤에 읽은 것만 믿는다.
  function summitHungry(c, heard, below = minFullness) {
    const book = memory.summitFood ?? {};
    const now = Date.now();
    if (now - book.fedAt < (book.noFood ? summitNoFoodMs : summitFeedGapMs)) return false;
    if (hungerSign.test(heard)) return true;
    const s = c.gameStatus?.latest;
    const at = Date.parse(s?.observedAt);
    return (
      c.gameStatus?.state === "ok" &&
      s?.name === name &&
      now - at < 120000 &&
      !(at <= book.fedAt) &&
      Number.isInteger(s.fullness) &&
      s.fullness < below
    );
  }
  async function eatAtSummit(send) {
    const book = (memory.summitFood ??= {});
    // hungry면 feed의 자체 간격을 건너뛴다. 간격은 summitHungry가 지킨다.
    Object.assign(book, { hungry: true, noFood: false });
    await feed(send, book);
    book.fedAt = Date.now();
    save(state, memory);
  }
  // 혼잣말은 한 줄을 여러 번에 나눠 보내기도 한다(정보출력의 "|1회차 5/50 …"). 그 사이에 에이전트
  // 명령이 끼면 줄이 섞이므로, 진행 줄이 방금 끝났거나(그 뒤 2초를 쉰다) 출력이 2.5초 동안 그대로일
  // 때만 보낸다.
  const summitStatus = /당신 : \d+회차 \d+\/50 [^\n]*\n(?:\[\d+,\d+,\d+\]|\s)*$/;
  const quietMs = 2500;
  const windowMs = 60_000;
  async function scriptPause(gen) {
    let last = (await output()).text,
      since = Date.now();
    for (const until = since + windowMs; Date.now() < until; ) {
      await wait(300);
      const now = await output();
      guard(now.character, gen, "running", summit);
      if (now.text === last) {
        if (Date.now() - since >= quietMs) return true;
        continue;
      }
      try {
        if (summitStatus.test(delta(last, now.text))) return true;
      } catch {
        // 이어지는 부분을 가릴 수 없으면 다음 출력부터 다시 본다.
      }
      last = now.text;
      since = Date.now();
    }
    return false;
  }
  // 혼잣말이 도는 동안의 명령. 혼잣말의 응답이 섞여 오므로 내용을 검사해 멈추지 않고, 원하는 답이
  // 보이면 1초 더 받아 돌려준다. 보지 못하면 MissingReply다(다시 보내지 않는다).
  const runningSend = (gen, scriptToken) => async (cmd, pattern) => {
    await paceQuery(cmd);
    if (!(await scriptPause(gen))) throw new MissingReply(cmd);
    const prev = await output();
    guard(prev.character, gen, "running", summit);
    await api(target + "send", { text: cmd, scriptToken, connectionGeneration: gen });
    const echo = "\n> " + cmd + "\n";
    const read = async () => {
      const now = await output();
      guard(now.character, gen, "running", summit);
      const added = delta(prev.text, now.text);
      const at = added.indexOf(echo);
      return at < 0 ? null : added.slice(at + echo.length);
    };
    for (const until = Date.now() + 6500; Date.now() < until; ) {
      await wait(350);
      const body = await read();
      if (body === null || !pattern.test(body)) continue;
      await wait(1000);
      return await read();
    }
    throw new MissingReply(cmd);
  };
  // 산촌에서 멈춘 곳이 확인된 복귀 지점이 아니면 오번으로 광장에 돌아온다. 오번(십이지신술 31)과
  // 십이지번이 있어야 한다. 실패하면 10분 뒤에 다시 해 본다.
  const summitRecallMs = 10 * 60_000;
  const canRecall = () =>
    memory.prices.십이지신술?.value >= 31 &&
    (bannerReady(memory.banner) || bannerWorn()) &&
    !(Date.now() - memory.summitRecallAt < summitRecallMs);
  // 사냥 중 포만감을 확인한다. 먹었으면 그 값을, 아니면 웹 모노로그가 잰 값을 쓴다.
  // 멈춰야 하면 그 까닭을 돌려준다.
  async function keepFed(send, s, measured, eatBelow = minFullness) {
    const { trial } = memory;
    const at = measured ? Date.parse(s.observedAt) : 0;
    const known = () =>
      trial.fullAt > at ? trial.fullness : measured && s.fullness !== null ? s.fullness : null;
    const low = () => known() !== null && known() < minFullness;
    if (trial.hungry || (known() !== null && known() < eatBelow)) await feed(send);
    if (trial.noFood) return "먹을 것 없음 · 포만감 " + (known() ?? "미확인");
    return low() ? "포만감 부족 · " + known() : null;
  }
  // 회차 중 정신력을 기다린 시간은 결과에 남긴다.
  async function waitMp() {
    const { trial } = memory;
    trial.mpWaitMs = (trial.mpWaitMs ?? 0) + 15_000;
    await breathe(15_000);
  }
  // 정신력이 모자라 기술이 연달아 거절되면 먹고 기다린다.
  async function shortOfMp(send) {
    const { trial } = memory;
    trial.shortRuns = (trial.shortRuns ?? 0) + 1;
    status("정신력 모자람 반복 · 같은 기술을 멈추고 식사 확인 뒤 대기");
    await feed(send);
    await waitMp();
  }
  // 사냥 중의 전투. 정신력이 모자라면 shortOfMp로 넘긴다.
  const brawl = (send, limit = stallLimitMs, stop = () => false, spell = "멸겁화") =>
    fightOff(send, breathe, limit, stop, spell, memory.trial && (() => shortOfMp(send)));
  const fightEnded = /공격하나요|싸움이 끝났습니다/;
  // 실서버는 정신력이 차도 상태 줄을 보내지 않아 대개 끝까지 기다린 뒤 다시 쳐 본다.
  const combatMpWaitMs = 5000;
  // 체력이 최저 기준 아래로 떨어지면 응답을 기다리던 중이어도 끝내고 빈 응답을 돌려준다. 싸움이
  // 끝난 것은 응답 원문(fightEnded)으로만 알 수 있다.
  async function fightWest(...args) {
    fighting = true;
    try {
      return await fightUntilLow(...args);
    } catch (error) {
      if (!(error instanceof LowHp)) throw error;
      return "";
    } finally {
      fighting = false;
    }
  }
  async function fightUntilLow(send, stop, spell = "멸겁화", limit = stallLimitMs) {
    const { trial } = memory;
    const inCata2 = trial.cata2 && trial.stage !== "return" && trial.path.rooms.length > cata2Site.gate;
    if (!inCata2) {
      const last = await brawl(send, limit, stop, spell);
      if (trial.cata2 && fightEnded.test(last)) Object.assign(trial, { bakkasFight: false, bakkasRefused: false, combatDrinks: 0 });
      return last;
    }
    let triedMeal = false;
    let casts = 0, unanswered = 0, short = 0, lastAt, longestGap = 0, lowestMp = trial.mp;
    const startMp = trial.mp;
    const waitBefore = trial.mpWaitMs ?? 0;
    const cast = async (cmd, pattern) => {
      const now = Date.now();
      if (lastAt !== undefined) longestGap = Math.max(longestGap, now - lastAt);
      lastAt = now;
      casts++;
      try {
        const reply = await send(cmd, pattern);
        if (/정신력이\s*모자라/.test(reply)) short++;
        return reply;
      } catch (error) {
        if (error.unsent) casts--;
        else unanswered++;
        throw error;
      } finally {
        lowestMp = Math.min(lowestMp, trial.mp);
      }
    };
    try {
      // 정신력 부족은 아래에서 모두 다루므로 shortOfMp(60% 확인 없는 식사와 대기)는 넘기지 않는다.
      const last = await fightOff(cast, breathe, limit, stop, spell, undefined, async (reply) => {
        const mp = trial.mp;
        await drinkBakkas(send, healRatio, true);
        // 배고프면 자연 회복이 절반이라 정신력 부족을 기다리지 않고 먹는다.
        if (trial.hungry && !triedMeal && !stop()) {
          triedMeal = true;
          await fightMeal(send, stop);
        }
        if (!/정신력이\s*모자라/.test(reply) || stop() || trial.mp > mp) return false;
        // 원본 카타 2층은 회복 아이템을 지정하지 않고 자연 회복을 기다린다.
        const began = Date.now();
        while (!stop() && trial.mp <= mp && Date.now() - began < combatMpWaitMs) {
          await wait(Math.min(350, combatMpWaitMs - (Date.now() - began)));
          await recordLapOutput();
          lowestMp = Math.min(lowestMp, trial.mp);
        }
        trial.mpWaitMs = (trial.mpWaitMs ?? 0) + Date.now() - began;
        return true;
      });
      if (fightEnded.test(last)) Object.assign(trial, { bakkasFight: false, bakkasRefused: false, combatDrinks: 0 });
      return last;
    } finally {
      status(`카타 2층 ${trial.room ?? "가는 길"} · 멸겁화 ${casts}회 · 최장 전송 간격 ${longestGap}ms · 응답 미확인 ${unanswered}회 · 정신력 ${startMp} → ${trial.mp}, 최저 ${lowestMp} · 부족 응답 ${short}회 · 회복 대기 ${(trial.mpWaitMs ?? 0) - waitBefore}ms`);
    }
  }
  // 치료소로 옮겨졌거나 체력이 낮거나 오래 못 잡으면 멈춘다. 대상이 이미 없어 주문이 허공에
  // 나갔으면 방을 다시 본다.
  function lapStop(reply = "") {
    const { trial } = memory;
    if (!trial.cata2) readVitals(reply);
    if (trial.stage === "hunt")
      status(
        `${siteOf(trial).name} ${trial.room ?? "가는 길"} · 처치 ${trial.kills}마리 · 비켜 간 방 ${trial.dodged}곳 · 최저 체력 ${trial.lowHp}`,
      );
    return (
      trial.dead ||
      halted() ||
      trial.walkHp < trial.minHp ||
      stalled(trial) ||
      /따뜻하게\s*해|당신을\s*궁금하/.test(reply)
    );
  }
  function turnBack(reason) {
    const { trial } = memory;
    const { rooms, pending } = trial.path;
    if (reason) trial.reason = reason;
    else trial.complete = true;
    trial.fault = !!reason;
    trial.stalled = stalled(trial);
    trial.endedAt = Date.now();
    trial.tries = 0;
    trial.walk = siteOf(trial).Homeward.locate(rooms, pending, trial.mismatch ?? null);
    // 도망을 다시 보냈으면 기록한 방이 틀렸을 수 있어 걷지 않고 오번으로 돌아온다.
    if (trial.refled) trial.walk.lost = trial.fled;
    trial.stage = "return";
    save(state, memory);
    status(
      reason
        ? (trial.hunt ? "회차 중단 · " : "시험 중단 · ") + reason
        : siteOf(trial).name + " 한 바퀴 완료 · 복귀 준비",
    );
  }
  // 마녀촌 한 바퀴의 총 제한 시간. 에이전트가 118방을 직접 돌므로 묘지(혼잣말)보다 길게 둔다.
  // 실측 전의 운영 값이다.
  const witchLimitMs = 240 * 60_000;
  const westEatBelow = 40;
  // 마녀촌에서 먼저 덤비거나 길을 막은 몹과 싸운다. 좀비·흑마법사가 보이면 원본처럼 삼매신수를
  // 쓰고, 삼매신수를 모른다는 응답이면 이번 회차는 멸겁화만 쓴다.
  // 마녀촌 방 화면. 공격하지 않을 숙요마장·하급악마가 보이면 shunned에 남긴다.
  // 모르는 줄은 새 몹 이름을 모으려고 방마다 중복 없이 모두 결과에 남긴다.
  const witchRoom = (reply) => {
    const { trial } = memory;
    const site = westOf(trial);
    const view = {
      ...readView(reply, site.mobNames, [
        ...Object.keys(trial?.mobs ?? {}).filter((name) => !notMob(name)),
        ...site.passBy,
        ...site.avoid,
      ]),
      shunned: site.shunned(reply),
    };
    // 폐허수도원·카타 1층의 공격 금지 대상이 있는 방에서는 먼저 덤빈 몹이 있어도 치지 않는다.
    if (site.careful && view.shunned.length) view.attacked = false;
    // 우리 캐릭터가 있던 줄은 겹침이 아니므로 결과의 own에만 남긴다.
    noteOwn(trial, view);
    // 이미 아는 이름(지나갈 몹, NPC, 공격 금지)의 줄은 새 몹 이름 수집에 남기지 않는다.
    const known = [...site.passBy, ...site.avoid];
    noteStrange(
      trial,
      view.strange.filter((line) => !known.some((name) => line.replace(/\s+/g, "").includes(name))),
    );
    return view;
  };
  async function witchFight(send, view) {
    const { trial } = memory;
    trial.fights++;
    const spell = trial.noAssist ? "멸겁화" : westOf(trial).skillFor(view?.found);
    if (spell !== "멸겁화") trial.assists++;
    let last;
    try {
      last = await fightWest(send, lapStop, spell);
    } catch (error) {
      if (!error.unknown || spell === "멸겁화") throw error;
      trial.noAssist = true;
      status(spell + " 사용 불가 · 멸겁화로 대응");
      last = await fightWest(send, lapStop);
    }
    if (fightEnded.test(last) && nestRoom) nestRoom.attacked = false;
    if (westOf(trial).bakkas && trial.walkHp >= trial.minHp && !halted() && fightEnded.test(last))
      await drinkBakkas(send);
    await escapeLowHp(send, last);
  }
  // slipAway와 같되 도망 응답을 놓치거나 기다리다 더 맞으면 봐로 방을 확인하고, 벗어나지 못했을 때만
  // 다시 도망간다. 도망갔다는 문구, from과 다른 방, 싸우는 중이 아니라는 답이면 벗어난 것이다. 뒤늦게 온
  // 앞 봐의 화면을 도망 응답으로 읽지 않게, 한 번 놓친 뒤에는 방 화면만으로 도착을 믿지 않는다. 놓친
  // 도망은 쉬는 사이에도 늦게 실행될 수 있어, 다시 보내기 직전까지 온 출력(late)을 본다.
  function flee(send, dir, from) {
    const { trial } = memory;
    let lost = false,
      before;
    const left = (text) =>
      /당신은 [동서남북]쪽으로 도망/.test(text) ||
      (!!from && witchMap.arrival.test(text) && witchMap.roomKeyOf(text) !== from);
    const late = async () => left(delta(before, (await output()).text));
    const ask = (cmd, re) =>
      send(cmd, re, "escape").catch((error) => {
        if (!(error instanceof MissingReply || error instanceof CommandFailed || error instanceof LowHp)) throw error;
      });
    const attempt = async (cmd, re) => {
      let gone = lost && (await late());
      if (!gone) {
        if (cmd.endsWith(" 도망")) {
          // 앞의 도망도 실행되면 두 칸을 간다. 벗어나지 못한 채 또 보내면 위치를 믿지 않고 회차를 끝낸다.
          if (trial.fleeing) {
            trial.refled = true;
            if (!trial.fled) endLap("도망을 다시 보냄 · 현재 방 미확인");
          }
          trial.fleeing = true;
        }
        before = (await output()).text;
        const reply = await ask(cmd, re);
        lost ||= reply === undefined;
        if (!lost || (reply && witchMap.arrival.test(reply) && left(reply))) return reply;
        gone = !!reply?.includes("무서워서 도망");
      }
      for (const until = Date.now() + lateWaitMs; ; ) {
        if (trial.dead) throw new StayedPut("도망 중 치료소 이동");
        if (Date.now() > until) throw new MissingReply("봐");
        gone ||= await late();
        const look = await ask("봐", witchMap.arrival);
        if (!look) continue;
        if (gone || left(look)) return look;
        // 봐가 답한 뒤에 벗어났으면 앞 방의 화면이므로 다시 본다.
        if (await late()) continue;
        // 어디서 도망가는지 몰랐으면 지금 본 방에서 벗어나는지 본다.
        from ??= witchMap.roomKeyOf(look);
        return;
      }
    };
    return slipAway(attempt, dir, witchMap.arrival).then((reply) => {
      if (reply) trial.fleeing = false;
      return reply;
    });
  }
  // 싸우다 체력이 최저 기준 아래로 떨어졌다. 공격만 멈추면 몹이 계속 때리므로(2026-12-19 전산학과
  // 2회차 874/2,860) 지나온 방으로 도망가고, 도망가지 못하면 싸움을 끝낸다. 그 뒤 회차를 멈추고
  // 걸어서나 오번으로 돌아온다.
  // last가 비었으면 응답을 놓친 것이지 싸움이 끝난 것이 아니다.
  async function escapeLowHp(send, last = "") {
    const { trial } = memory;
    if (trial.dead || trial.away || !halted() || fightEnded.test(last)) return;
    const rooms = trial.path?.rooms ?? [];
    const pending = trial.path?.pending?.dir;
    // 이동 응답을 기다리다 떨어졌으면 옮겼는지 모른다. 가려던 쪽, 그 출구가 없으면 온 쪽으로 간다.
    const ways = pending ? [pending, reverse[pending]] : [rooms.length > 1 && reverse[rooms.at(-1).dir]];
    for (const way of ways.filter((dir) => ["동", "서", "남", "북"].includes(dir))) {
      status(`${trial.fled} · ${pending ? way + "쪽으로" : "지나온 방으로"} 도망`);
      let reply;
      try {
        reply = await flee(send, way, pending ? null : rooms.at(-1).key);
      } catch (error) {
        if (!(error instanceof StayedPut)) throw error;
      }
      if (trial.dead) return;
      if (!reply) continue;
      readVitals(reply);
      if (!pending) rooms.pop();
      trial.away = true;
      watchedLap = undefined;
      save(state, memory);
      return;
    }
    status(`${trial.fled} · 도망가지 못해 싸움을 끝냄`);
    await brawl((cmd, re) => send(cmd, re, "escape"));
    trial.away = true;
  }
  // 마녀촌 한 바퀴. 벌레둥지처럼 에이전트가 방마다 기록과 대조하며 직접 이동하고, 원본처럼
  // 묶음을 다 옮긴 방(118방)에서만 몹을 찾는다. 다른 방에서는 먼저 덤빈 몹만 상대한다.
  // 다음 방으로 바로 이어 가도 되면 true다.
  async function stepWitch(c, text) {
    const raw = trialSend(memory.trial.gen);
    const send = async (...args) => {
      try {
        return await raw(...args);
      } finally {
        await recordLapOutput();
      }
    };
    try {
      return await stepWitchRoom(c, text, send);
    } catch (error) {
      if (!(error instanceof LowHp)) throw error;
      // 싸움 밖의 명령이나 대기 중에 맞아 떨어졌다.
      await escapeLowHp(send);
      return true;
    }
  }
  async function stepWitchRoom(c, text, send) {
    const { trial } = memory;
    const west = westOf(trial);
    const path = trialPath();
    const s = c.gameStatus?.latest;
    const measured =
      c.gameStatus?.state === "ok" && Date.now() - Date.parse(s?.observedAt) < 120000;
    if (west.bakkas && !trial.fled && !atClinic(text) && !nestRoom?.attacked && trial.walkHp > 0 && trial.path?.rooms.length > west.west)
      await drinkBakkas(send);
    // 먼저 덤빈 몹이 있는 채로 낮으면 돌아가기 전에 싸움에서 벗어난다.
    if (!atClinic(text) && trial.fled && !trial.away && (nestRoom?.attacked || trial.bakkasFight)) throw new LowHp("싸우는 중 체력 저하");
    if (trial.fled && !atClinic(text)) return turnBack(trial.fled);
    const halt = atClinic(text)
      ? "치료소 이동 감지"
      : !(trial.hunt ? west.hunt : west.no)
        ? "시험 설정 꺼짐"
        : Date.now() - trial.huntAt > witchLimitMs
          ? `총 제한 시간 ${witchLimitMs / 60_000}분 초과`
          : stalled(trial)
            ? `${stallLimitMs / 60_000}분간 새 방과 처치 없음`
            : trial.walkHp < trial.minHp
              ? `체력 저하 · ${trial.walkHp} < ${trial.minHp}`
              : null;
    if (halt) return turnBack(halt);
    const hungry = await keepFed(send, s, measured, westEatBelow);
    if (hungry) return turnBack(hungry);
    if (trial.lampSeen) {
      trial.lampSeen = false;
      await buyLamp(send);
    }
    let guarded = false;
    try {
      if (watchedLap !== trial) {
        if (path.pending) return turnBack("에이전트 중단");
        const reply = await send("봐", witchMap.arrival);
        check(witchMap.roomKeyOf(reply) === path.key, "현재 방이 기록과 다름");
        nestRoom = witchRoom(reply);
        watchedLap = trial;
      }
      const n = path.rooms.length - 1;
      // 광장을 떠나기 직전에 정신력 90%를 다시 확인한다. 어느 경로로 시작했든(시험 첫 출발, 넘겨받은
      // 뒤의 재개, 앞서 읽은 점수로 시작한 회차) 광장에서 최대 30분 기다린 뒤에만 떠난다.
      if (n === 0 && !trial.departReady) {
        const { gaps } = await waitUntilReady(send, undefined, west.name, true);
        if (gaps) {
          const reason = "출발 전 회복 실패 · " + gaps.join(", ");
          // 떠나지 않았으므로 시험 번호를 쓰지 않은 것으로 두고 보류한다.
          if (!trial.hunt && west.book.no === trial.witch) delete west.book.no;
          endTrial(reason, true);
          holdWitch(reason, west);
          return false;
        }
        trial.departReady = true;
        save(state, memory);
        return true;
      }
      // 광장을 벗어난 숲속의 공터(서양이동 뒤)에서 십이지번을 입고 응답으로 확인한다. 입지 못하면
      // 오번을 쓸 수 없으므로 더 가지 않고 걸어서 돌아온다.
      if (n === west.west && west.book.wearPending) {
        const reply = await send("십이지번 착용", anyRoom);
        const clip = reply.replace(/\[\d+,\d+,\d+\]/g, "").replace(/\s+/g, " ").trim().slice(-120);
        west.book.banner = clip;
        delete west.book.wearPending;
        if (bannerRefused.test(reply)) {
          memory.banner = { at: Date.now(), state: "보류", reason: "십이지번 착용 실패 · " + clip, reply: clip };
          save(state, memory);
          return turnBack("십이지번 착용 실패 · " + clip);
        }
        memory.banner = { at: Date.now(), state: "착용함", reply: clip };
        save(state, memory);
        status("십이지번 착용 · " + (clip || "응답 없음"));
      }
      if (n === west.west && west.book.sapphires?.length) {
        for (const item of west.book.sapphires) {
          try {
            await send(item + " 착용", anyRoom);
          } catch (error) {
            if (!(error instanceof MissingReply || error instanceof CommandFailed)) throw error;
            status("경고 · " + item + " 착용 확인 실패");
          }
        }
        delete west.book.sapphires;
        save(state, memory);
      }
      // 숙요마장·하급악마가 보이는 방에서는 공격 명령을 보내지 않는다.
      if (nestRoom?.shunned.length && west.stops[n]) {
        trial.dodged++;
        const line = nestRoom.shunned.join("·") + " · 공격 금지";
        noteStrange(trial, [line]);
        status(line + " · 치지 않고 지나가기");
      }
      // 언제든 오번으로 돌아올 수 있게 새로 공격하기 전에 오번 몫의 정신력을 남긴다.
      // 체력이 낮으면(최대의 engageHpRatio 아래) 새로 공격하지 않고 지나간다. 마녀촌 몹 한 마리에
      // 체력이 2,000 가까이 빠지기도 해서 최저 기준(50%)에 닿기 전에 싸움을 피한다.
      // 75~80%에서 몹을 지나치지 않게, 칠 방에서는 80% 아래여도 마신다.
      if (west.bakkas && nestRoom?.mob && west.stops[n] && !nestRoom.shunned.length && !nestRoom.attacked)
        await drinkBakkas(send, west.engageRatio);
      const weak = trial.walkHp < Math.ceil(trial.maxHp * (west.engageRatio ?? engageHpRatio));
      if (weak && nestRoom?.mob && west.stops[n] && !nestRoom.attacked)
        status(`체력 낮음 · ${trial.walkHp}/${trial.maxHp} · 새로 공격하지 않고 지나가기`);
      const hunting = nestRoom && west.stops[n] && !nestRoom.shunned.length && !weak;
      if (hunting && trial.mp < recallMp) {
        status(`정신력이 오번 몫보다 적음 · ${trial.mp}/${recallMp} · 회복 뒤 공격`);
        nestRoom = witchRoom(await waitForMp(send, await send("봐", witchMap.arrival)));
      }
      if (hunting && !nestRoom.shunned.length) {
        const avoided = await clearRoom(
          {
            look: () => send("봐", witchMap.arrival),
            read: witchRoom,
            stop: lapStop,
            async strike() {
              try {
                return await send(
                  "귀신 쳐",
                  /귀신이 없습니|공격할수 없습니|공격한다|때렸습니다|후려갈|빗나갔|싸우고 이짜/,
                );
              } catch (error) {
                if (!(error instanceof MissingReply || error instanceof CommandFailed))
                  throw error;
                return "";
              }
            },
            fight: (view) => witchFight(send, view),
          },
          nestRoom,
        );
        if (lapStop()) return true;
        if (avoided) {
          trial.dodged++;
          noteStrange(trial, avoided.strange);
          // 사용자로 본 줄 원문은 다음 시험에서 원인을 볼 수 있게 결과와 상태에 남긴다.
          trial.users ??= [];
          for (const line of avoided.userLines)
            if (!trial.users.includes(line)) trial.users.push(line);
          status(
            avoided.users.length
              ? "다른 사용자 확인 · 공격하지 않고 지나가기 · " + avoided.userLines.join(" / ")
              : "모르는 대상 확인 · 공격하지 않고 지나가기 · " + avoided.strange.join(" / ").slice(0, 200),
          );
        }
        // 모르는 대상은 사용자 겹침으로 세지 않는다. 떠날 때 먼저 덤비면 몹이었던 것으로 보고
        // 겹침에서 뺀다(trialMover).
        trial.crowded = avoided?.users.length ? (trial.crowded ?? 0) + 1 : 0;
        trial.crowdedAt = avoided?.users.length ? n : null;
        save(state, memory);
        if (west.key !== "cata2" && n < west.end && trial.crowded >= maxCrowded)
          return turnBack(`다른 사용자와 ${maxCrowded}곳 연속 겹침`);
      } else if (nestRoom?.attacked) {
        status("먼저 덤빈 몹 · 싸운 뒤 지나가기");
        await witchFight(send, nestRoom);
        if (lapStop()) return true;
      }
      // 공격 금지 대상이 있는 방에서는 쉬지 않는다. 쉬다 덤비면 반격으로 그 대상을 친다.
      guarded = !!nestRoom?.shunned.length;
      nestRoom = null;
      if (n === west.end) return turnBack();
      // 이동력이 낮으면 멈추지 않고 그 자리에서 쉰 뒤 잇는다. 쉬다 덤빈 몹은 잡고, 체력이 떨어지면
      // 다음 확인에서 멈춘다. 제한 시간(한 번 8분, 회차 합계 40분)을 넘기면 돌아온다.
      const moveFloor = westMinMovement(trial.maxMovement);
      if (trial.movement < moveFloor && !guarded) {
        status(`이동력 낮음 · ${trial.movement} · 제자리에서 회복 뒤 계속`);
        await catchBreath(send, moveFloor);
        if (lapStop()) return true;
      }
      const dir = west.route[n];
      // 서양이동은 출구 목록에 나오지 않을 수 있어 확인하지 않는다.
      // "돌문"과 "아래"가 출구 목록에 나오는지 확인하지 못했다. 안 되면 응답 확인에서 멈춘다.
      if (dir !== "서양이동" && dir !== "돌문" && dir !== "아래" && !hasExit(path.key, dir))
        return turnBack(dir + " 출구 없음 · " + path.key);
      await path.go(trialMover(send), dir);
      nestRoom = witchRoom(roomReplied);
      return witchMoved(path, n);
    } catch (error) {
      if (error instanceof LowHp) throw error;
      // 이동력이 없어 움직이지 않았다(거절 응답). 그 자리에서 쉬고 같은 이동을 다시 한다.
      if (error.tired && !path.pending)
        try {
          if (guarded) return turnBack("이동력 부족 · 공격 금지 대상이 있는 방이라 쉬지 않음");
          trial.movement = 0;
          status("이동력 부족으로 이동 거절 · 제자리에서 회복 뒤 다시 이동");
          await catchBreath(send, westMinMovement(trial.maxMovement));
          return true;
        } catch (rest) {
          if (rest instanceof LowHp) throw rest;
          return turnBack(rest.message);
        }
      // 이동 응답을 확인하지 못했다. 현재 방을 다시 보고 지나온 방이면 다시, 다음 방이면 이어 간다.
      if (path.pending?.kind === "go" && !(error instanceof StayedPut) && trial.tries < 3) {
        trial.tries++;
        const moved = await relocateWitch(send, path, error).catch((lost) => {
          if (lost instanceof LowHp) throw lost;
          status("위치 복구 실패 · " + lost.message);
          return null;
        });
        if (moved === "stayed") return true;
        if (moved === "moved") return witchMoved(path, path.rooms.length - 2);
      }
      if (path.pending || error instanceof StayedPut || ++trial.tries > 3)
        return turnBack((!trial.dead && trial.fled) || error.message);
      watchedLap = undefined;
      save(state, memory);
      status("잠시 뒤 현재 방부터 다시 확인 · " + error.message);
    }
  }
  // 마녀촌 길에서 n번 방에서 다음 방으로 옮긴 뒤의 기록. 다음 방으로 바로 이어 가도 되면 true다.
  function witchMoved(path, n) {
    const { trial } = memory;
    const west = westOf(trial);
    // 어느 방인지 믿을 수 없으므로 지도에 남기지 않고 돌아간다.
    if (trial.refled) return turnBack(trial.fled);
    trial.progressAt = Date.now();
    trial.tries = 0;
    if (n + 1 === west.gate) trial.enteredAt = Date.now();
    trial.room =
      n + 1 < west.gate
        ? `가는 길 ${n + 1}/${west.gate}칸`
        : `${west.reached(n + 1)}/${west.lapRooms}방`;
    trial.mismatch = west.learn(west.book, path.rooms);
    save(state, memory);
    lapStop();
    return trial.mismatch === null ? true : turnBack("기록과 다른 방 · " + path.key);
  }
  // 이동 응답이 늦거나("동 응답 확인 실패") 도착한 방을 읽지 못했다("서 도착 방 미확인").
  // 잠시 뒤 봐로 현재 방을 보고, 떠난 방 그대로면 "stayed", 기록(또는 실서버에서 본 방)의 다음
  // 방이면 길에 더하고 "moved"다. 어느 쪽인지 가릴 수 없으면 null이다.
  async function relocateWitch(send, path, error) {
    const west = westOf(memory.trial);
    const n = path.rooms.length - 1;
    const { dir } = path.pending;
    status(error.message + " · 현재 방을 다시 보고 위치 복구");
    await breathe(3000);
    const look = await send("봐", witchMap.arrival);
    const key = witchMap.roomKeyOf(look);
    if (!key) return null;
    readVitals(look);
    const from = path.key;
    const there = west.book.keys?.[n + 1];
    const moved =
      key !== from &&
      (there !== undefined
        ? key === there
        : west.matchesSeen(n + 1, key) &&
          ["동", "서", "남", "북"].includes(dir) &&
          hasExit(key, reverse[dir]));
    if (key === from && there !== from) {
      path.pending = null;
      path.save();
      nestRoom = witchRoom(look);
      watchedLap = memory.trial;
      status("이동하지 않았음 · " + dir + " 다시 이동");
      return "stayed";
    }
    if (!moved) return null;
    path.rooms.push({ dir, key });
    path.pending = null;
    path.save();
    roomReplied = look;
    nestRoom = witchRoom(look);
    watchedLap = memory.trial;
    status(dir + " 이동 확인 · 다음 방에서 계속");
    return "moved";
  }
  // 오번(십이지신술 31, 십이지번 착용)으로 광장에 돌아온다. 실서버에서 광장으로 돌아오는 것을
  // 확인했고 정신력이 약 1,160 든다. 모자라면 그 자리에서 찰 때까지 기다리며, 먼저 덤빈 몹은
  // 끝낸다. 다시 시도하거나(again) 접속이 바뀐 뒤에는 십이지번을 먼저 다시 입는다.
  // 2026-12-19 실서버: "- 당신은 오번을 꺼내어 하늘높이 던지며 소리칩니다." 뒤 약 7초 만에
  // "전산학과의 말의 기운이 당신을 태우고 광장으로 왔습니다."가 온다. 전투 중에는
  // "전투중에는 사용할 수 없습니다."라 싸움을 끝내고 다시 부른다. 도착은 방을 다시 보아 확인한다.
  const recallMp = 1200;
  const recallRestMs = 10 * 60_000;
  const recallWaitMs = 60_000;
  const anyRoom = /\[\d+,\d+,\d+\]/;
  const mpOf = (text) => Number([...text.matchAll(/\[\d+,(\d+),\d+\]/g)].at(-1)?.[1]);
  const moveOf = (text) => Number([...text.matchAll(/\[\d+,\d+,(\d+)\]/g)].at(-1)?.[1]);
  // 오번이 "…부족하여 이 기술을 사용할 수 없습니다"로 한 번 실패했다(2026-12-19 전산학과, 정신력인지
  // 이동력인지 모름). 떠나기 전에 이동력도 이만큼 남기고, 그 응답이면 둘 다 더 채운 뒤 다시 부른다.
  const recallMove = 100;
  const recallShort = /부족하여[^\n]*사용할 수 없/;
  // 그 자리에서 정신력이 오번 몫만큼 찰 때까지 기다린다. 먼저 덤빈 몹은 끝낸다. 마지막으로 본
  // 방 화면을 돌려준다. 제한 시간을 넘기면 움직이지 않은 채로 StayedPut을 던진다.
  async function waitForMp(send, room, needMp = recallMp, needMove = 0) {
    let before;
    for (const until = Date.now() + recallRestMs; ; room = await send("봐", anyRoom)) {
      if (attackedBy(room)) {
        status("먼저 덤빈 몹 · 멸겁화로 대응");
        if (memory.trial?.cata2 && memory.trial.stage === "hunt") {
          await witchFight(send);
          if (lapStop()) return room;
        } else await brawl(send);
        continue;
      }
      if (memory.trial?.hungry) await feed(send);
      const move = moveOf(room);
      if (!(mpOf(room) < needMp) && !(move < needMove)) return room;
      if (Date.now() >= until)
        throw new StayedPut("정신력 회복 제한 시간 초과 · " + mpOf(room) + " · 이동력 " + move);
      if (mpOf(room) < needMp && mpOf(room) <= before) await feedStarved(send);
      before = mpOf(room);
      status(`오번 정신력 대기 · ${mpOf(room)}/${needMp}` + (needMove ? ` · 이동력 ${move}/${needMove}` : ""));
      if (mpOf(room) < needMp) await waitMp();
      else await wait(15_000);
    }
  }
  async function feedStarved(send) {
    const full = /포만감\s*:\s*(\d+)/;
    if (Number(full.exec(await send("점수", full))?.[1]) !== 0) return;
    const book = memory.trial ?? {};
    Object.assign(book, { hungry: true, noFood: false });
    await feed(send, book);
    if (book.noFood)
      throw new StayedPut("포만감 0 · 먹을 것 없음 · 정신력이 차지 않아 직접 확인 필요");
  }
  const recallReply = /광장으로\s*왔습니다|사용할 수 없습니다|\[\d+,\d+,\d+\]/;
  const recallFights = 3;
  async function recallHome(send, name, again) {
    const here = (text) => isSquare(witchMap.roomKeyOf(text));
    const room = await send("봐", anyRoom);
    if (here(room)) return "광장";
    await waitForMp(send, room, recallMp, recallMove);
    if (again) await send("십이지번 착용", anyRoom);
    status("오번으로 광장 복귀");
    let reply = "";
    for (let fights = 0, short = 0; ; fights++) {
      try {
        reply = await send(name + " 오번", recallReply);
      } catch (error) {
        if (!(error instanceof MissingReply || error instanceof CommandFailed)) throw error;
      }
      if (recallShort.test(reply) && short < recallFights) {
        short++;
        const { maxMp = 0, maxMovement = 0 } = memory.trial ?? {};
        const needMp = Math.max(recallMp, Math.ceil(maxMp / 2));
        const needMove = Math.max(recallMove, Math.ceil(maxMovement / 2));
        status(`오번 자원 부족 · 정신력 ${needMp}, 이동력 ${needMove}까지 채운 뒤 다시 부름`);
        await waitForMp(send, await send("봐", anyRoom), needMp, needMove);
        continue;
      }
      if (!/전투중에는\s*사용할 수 없/.test(reply) || fights >= recallFights) break;
      status("전투 중이라 오번 불가 · 싸움을 끝낸 뒤 다시 부름");
      await brawl(send);
      await waitForMp(send, await send("봐", anyRoom), recallMp, recallMove);
    }
    // 오번이 십이지번이 없다고 거절하면 입고 있다는 기록을 지운다(문구는 실서버 미확인).
    if (/십이지번[^\n]*(?:없|착용하)/.test(reply)) dropBanner();
    const worn = () => {
      memory.bannerWornAt = Date.now();
      delete memory.bannerLost;
      return "오번";
    };
    if (here(reply)) return worn();
    for (const until = Date.now() + recallWaitMs; ; ) {
      if (here(await send("봐", anyRoom))) return worn();
      check(
        Date.now() < until,
        "오번 뒤 광장 미확인 · " + (reply.trim().slice(-80) || "응답 없음"),
      );
      await wait(5000);
    }
  }
  // 확인된 길이 있으면 걸어서, 없거나 걷다 막히면 오번으로 돌아온다.
  async function witchHome(send, walk) {
    const { trial } = memory;
    if (!trial.walk.lost)
      try {
        status(westOf(trial).name + "에서 확인된 길로 광장 복귀 시도");
        const way = await walk.home(trialMover(send));
        if (isSquare(walk.key)) return way;
      } catch (error) {
        if (!(error instanceof witchMap.NeedRecall)) trial.walkFailed = error.message;
        status("걸어서 돌아갈 수 없음 · 오번으로 복귀 · " + error.message);
      }
    const again = (trial.recalls ?? 0) > 0;
    trial.recalls = (trial.recalls ?? 0) + 1;
    save(state, memory);
    return recallHome(send, name, again);
  }
  // 다음 방으로 바로 이어 가도 되면 true다.
  async function stepNest(c, text) {
    const { trial } = memory;
    const path = trialPath();
    const s = c.gameStatus?.latest;
    const measured =
      c.gameStatus?.state === "ok" && Date.now() - Date.parse(s?.observedAt) < 120000;
    const halt = atClinic(text)
      ? "치료소 이동 감지"
      : !(trial.main ? nestMain : trial.hunt ? nestHunt : nestNo)
        ? "시험 설정 꺼짐"
        : Date.now() - trial.huntAt > lapLimitMs
          ? `총 제한 시간 ${lapLimitMs / 60_000}분 초과`
          : stalled(trial)
            ? `${stallLimitMs / 60_000}분간 새 방과 처치 없음`
            : trial.walkHp < trial.minHp
              ? `체력 저하 · ${trial.walkHp} < ${trial.minHp}`
              : null;
    const raw = trialSend(trial.gen);
    const send = async (...args) => {
      try {
        return await raw(...args);
      } finally {
        await recordLapOutput();
      }
    };
    if (halt) return turnBack(halt);
    const hungry = await keepFed(send, s, measured);
    if (hungry) return turnBack(hungry);
    if (trial.lampSeen) {
      trial.lampSeen = false;
      await buyLamp(send);
    }
    try {
      if (watchedLap !== trial) {
        // 다시 시작했으면 마지막 이동이 끝났는지 알 수 없을 때만 돌아가고, 아니면 잇는다.
        if (path.pending) return turnBack("에이전트 중단");
        const reply = await send("봐", prompt);
        check(roomKey(reply) === path.key, "현재 방이 기록과 다름");
        nestRoom = readView(reply);
        noteOwn(trial, nestRoom);
        watchedLap = trial;
      }
      const n = path.rooms.length - 1;
      if (n >= nestMap.gate && nestRoom) {
        const avoided = await clearRoom(
          {
            look: () => send("봐", prompt),
            stop: lapStop,
            async strike() {
              try {
                return await send(
                  "귀신 쳐",
                  /귀신이 없습니|공격할수 없습니|공격한다|때렸습니다|후려갈|빗나갔|싸우고 이짜/,
                );
              } catch (error) {
                if (!(error instanceof MissingReply || error instanceof CommandFailed))
                  throw error;
                return "";
              }
            },
            fight() {
              trial.fights++;
              return brawl(send, stallLimitMs, lapStop);
            },
          },
          nestRoom,
        );
        nestRoom = null;
        if (lapStop()) return true;
        if (avoided) {
          trial.dodged++;
          noteStrange(trial, avoided.strange, 10);
          status("다른 사용자 또는 모르는 대상 확인 · 공격하지 않고 지나가기");
        }
        trial.crowded = avoided?.users.length ? (trial.crowded ?? 0) + 1 : 0;
        save(state, memory);
        if (n < nestMap.end && trial.crowded >= maxCrowded)
          return turnBack(`다른 사용자와 ${maxCrowded}칸 연속 겹침`);
      }
      if (n === nestMap.end) return turnBack();
      const dir = nestMap.route[n];
      if (!hasExit(path.key, dir)) return turnBack(dir + " 출구 없음 · " + path.key);
      await path.go(trialMover(send), dir);
      nestRoom = readView(roomReplied);
      noteOwn(trial, nestRoom);
      trial.progressAt = Date.now();
      trial.tries = 0;
      if (n + 1 === nestMap.gate) trial.enteredAt = Date.now();
      if (n + 1 >= nestMap.gate) trial.room = `${n + 1 - nestMap.gate}/${inside}칸`;
      trial.mismatch = nestMap.learn(den, path.rooms);
      save(state, memory);
      lapStop();
      return trial.mismatch === null
        ? true
        : turnBack("기록과 다른 방 · " + path.key);
    } catch (error) {
      if (path.pending || error instanceof StayedPut || ++trial.tries > 3)
        return turnBack(error.message);
      // 조회나 공격의 응답만 놓쳤다. 움직이지 않았으므로 방을 다시 보고 잇는다.
      watchedLap = undefined;
      save(state, memory);
      status("잠시 뒤 현재 방부터 다시 확인 · " + error.message);
    }
  }
  // 회차 측정에만 쓰는 값이라 응답이 없으면 비워 두고 계속한다.
  async function measuredXp(send) {
    try {
      return experience(
        await send("경험치", /당신의 남은 경험치 *: *\d+\s*\n/),
      );
    } catch (error) {
      if (!(error instanceof MissingReply || error instanceof CommandFailed))
        throw error;
      return null;
    }
  }
  // full이면 마녀촌처럼 정신력이 더 찬 뒤 떠나고, 그만큼 오래(30분) 기다린다.
  async function waitUntilReady(send, known, place, full = false) {
    for (let i = 0; ; i++) {
      const stats = (!i && known) || score(await send("점수", fullScore));
      const gaps = stats ? lapGaps(stats, full) : ["점수 미확인"];
      if (!gaps.length) return { stats };
      // 포만감은 기다려도 오르지 않는다.
      if (i >= (full ? 90 : 30) || stats?.fullness < startFullness) return { gaps };
      status(place + " 출발 전 광장에서 회복 대기 · " + gaps.join(", "));
      await wait(20000);
    }
  }
  // 중앙광장에 멈춘 상태에서 부른다. 회차를 시작하지 않고 보류했으면 false다.
  // 방금 확인한 점수와 경험치는 다시 묻지 않는다.
  async function startLap(gen, kind, { stats: known, xp } = {}) {
    const send = trialSend(gen);
    // 벌레둥지 정식 방문은 회차(hunt)이면서 벌레둥지다. 주 사냥(NEST_MAIN)도 방문처럼 돌되
    // 광장에서 회복을 기다렸다 떠나고, 보류하면 정해진 시간 동안 광장에 머문다.
    const main = kind === "nestMain";
    const visit = kind === "visit" || main;
    const inWitch = /^(?:witch|ruin|cata[12])/.test(kind);
    const west = inWitch ? siteFor(kind) : null;
    const hunt = kind === "hunt" || visit || (inWitch && kind.endsWith("Hunt"));
    const inNest = kind === "nest" || visit;
    // 혼잣말 없이 에이전트가 방마다 직접 도는 곳.
    const driven = inNest || inWitch;
    const site = inWitch ? west : inNest ? nestSite : yardSite;
    const name = site.name + (visit && !main ? " 방문" : hunt ? " 사냥" : " 시험");
    const hold = (reason) =>
      inWitch
        ? holdWitch(reason, west)
        : main
          ? holdNestMain(reason)
          : visit
          ? delete den.visitDue
          : inNest
            ? holdNest(reason)
            : holdLap(reason);
    phase = name + " 준비";
    // 준비하다 멈춰도 곧바로 되풀이하지 않게 먼저 보류로 둔다.
    if (inWitch) holdWitch("준비 중 멈춤", west);
    else if (main) holdNestMain("준비 중 멈춤");
    else if (visit) delete den.visitDue;
    else if (inNest) holdNest("준비 중 멈춤");
    else {
      memory.trialHoldAt = Date.now();
      delete memory.holdReason;
    }
    save(state, memory);
    known ??= score(await send("점수", fullScore));
    if (known?.fullness < startFullness) {
      const eat = (cmd, re, retry) =>
        command(gen, cmd, re, retry, status, memory.agentStop);
      const walk = walker(eat, observe);
      await walk([["봐", square]]);
      await eatAtSquare(eat, walk, observe, startFullness);
      known = undefined;
      phase = name + " 준비";
    }
    // 둥지 방문은 기다리지 않는다. 묘지 출발 기준에 못 미치면 건너뛰고 묘지에서 회복을 기다린다.
    let { stats, gaps } = visit && !main
      ? ((stats) => ({ stats, gaps: stats ? lapGaps(stats) : ["점수 미확인"] }))(known)
      : // 마녀촌은 앞서 읽은 점수를 쓰지 않고 정신력을 다시 본다.
        await waitUntilReady(send, inWitch ? undefined : known, site.name, inWitch);
    if (gaps && !gaps.length) gaps = undefined;
    if (gaps) {
      hold(site.name + " 출발 조건 부족 · " + gaps.join(", "));
      status(name + " 보류 · " + gaps.join(", "));
      return false;
    }
    // 착용 목록에 십이지번이 보이면 입고 있는 것이 확실하다.
    const bannerSeen = await checkWeapon(send);
    if (bannerSeen) delete memory.bannerLost;
    if (inWitch) {
      // 오번은 십이지번을 입어야 쓴다. 소지품에 있으면(다시 접속해 풀렸거나 새로 산 것) 광장을
      // 벗어난 숲속의 공터에서 입는다(광장에서는 "광장에서는 이러지 맙시다."로 거절된다). 입은
      // 십이지번은 소지품에 나오지 않으므로, 소지품에 없으면 입고 있다는 기록으로 판단한다.
      let bag = await send("소지품", /물품의 무게/);
      // 배고프면 정신력이 차지 않으므로 먹을 것을 더블백에만 두지 않고 소지품에 꺼내 간다.
      if (!stockOf(bag)) bag = await unpackFood(send, bag);
      if (stockOf(bag) < foodStock) bag = await restock(gen, bag);
      if (!stockOf(bag)) {
        hold("먹을 것 없음 · 식당가 보충 실패");
        status(name + " 보류 · 먹을 것 없음 · 식당가 보충 실패");
        return false;
      }
      // 전투 중에는 가방을 조회하지 않으므로 여기서 확인한 음식을 기억한다.
      memory.food = foods.find((name) => countOf(bag, name));
      if (west.bakkas) bag = await stockBakkas(gen, bag);
      // 원본 (300)/(340)의 악세사리모드: 가진 사파이어만 십이지번과 같은 곳에서 착용한다.
      west.book.sapphires = sapphires.filter((item) => countOf(bag, item));
      const inBag = hasBanner(bag);
      const wearing =
        !inBag && (bannerSeen || bannerWorn() || (!memory.bannerLost && memory.banner?.state === "착용함"));
      // 구입 응답은 확인했는데 소지품에 보이지 않으면 입어 보고 그 응답으로 확인한다.
      const bought = !inBag && !wearing && !!memory.banner?.bought && bannerReady(memory.banner);
      if (wearing) status(name + " · 소지품에 십이지번 없음 · 착용 중으로 보고 출발");
      else if (!inBag && !bought) {
        // 다음에 광장에서 다시 사거나 확인하도록 준비 기록을 보류로 바꾼다.
        memory.banner = { at: Date.now(), state: "보류", reason: "떠날 때 소지품에 십이지번 없음" };
        hold("십이지번 없음");
        status(name + " 보류 · 소지품에 십이지번 없음");
        return false;
      }
      if (wearing) delete west.book.wearPending;
      else west.book.wearPending = true;
      // 옛 혼잣말처럼 떠날 때 호롱불을 한 번 켠다.
      if (hasLamp(bag)) {
        memory.lamp ??= { tries: 0 };
        memory.lamp.has = true;
        await lightLamp(send);
      }
      memory.banner = {
        at: Date.now(),
        state: wearing ? "착용함" : "준비됨",
        ...(wearing
          ? { worn: true, reason: "소지품에 없음 · 착용 중으로 봄" }
          : { reason: "숲속의 공터에서 착용", ...(bought && { bought: true }) }),
      };
      delete west.book.holdAt;
      delete west.book.holdReason;
      if (!hunt) west.book.no = west.no;
    } else if (main) {
      delete den.mainHoldUntil;
      delete den.mainHoldReason;
    } else if (visit);
    else if (inNest) {
      delete den.holdAt;
      delete den.holdReason;
      den.no = nestNo;
    } else {
      delete memory.trialHoldAt;
      delete memory.prepTries;
    }
    // 첫 이동 전에 저장한다. 이후 어디서 끊겨도 같은 번호의 시험을 다시 시작하지 않는다.
    const trial = (memory.trial = newTrial(
      // 벌레둥지와 마녀촌은 묘지 시험 번호를 건드리지 않는다.
      driven ? memory.trial?.no : trialNo || memory.trial?.no,
      gen,
      stats,
      hunt,
      Date.now(),
      visit ? "방문" : inNest ? nestNo : undefined,
      inWitch ? (hunt ? "회차" : west.no) : undefined,
    ));
    if (west && west.key !== "witch") trial[west.key] = true;
    if (west?.minHpRatio) trial.minHp = Math.ceil(stats.hp.max * west.minHpRatio);
    if (main) trial.main = true;
    // 회차끼리 비교할 수 있게 떠날 때의 무기를 남긴다.
    const { wielded = null, condition = null } = memory.weapon ?? {};
    trial.weapon = { wielded, condition };
    // 묘지 회차 사이에도 시작하므로 왕복 확인 중에는 지금 지정된 혼잣말을 따른다.
    if (driven) trial.script = selected;
    save(state, memory);
    // 마녀촌은 서양에서 광장으로 걸어 돌아오는 길을 몰라 왕복 확인을 하지 않는다. 가는 길의 방은
    // 첫 시험에서 남기고, 그 뒤로는 방마다 그 기록과 대조한다.
    if (!inWitch && (!hunt || site.knownTrail(site.book).length <= site.gate)) {
      xp = undefined;
      phase = site.name + " 경로 확인";
      status("광장에서 " + site.name + " 입구까지 왕복 확인 시작");
      let seen;
      try {
        seen = await survey(trialMover(send), site.script, trialPath());
      } catch (error) {
        trial.reason = "가는 길 확인 실패 · " + error.message;
        trial.fault = true;
        trial.stage = "return";
        save(state, memory);
        status(trial.reason);
        return true;
      }
      phase = name + " 준비";
      status(site.name + " 왕복 확인 완료 · 방 " + seen.length + "개");
      const odd = site.learnRoad(site.book, seen);
      if (odd !== null) {
        endTrial(
          site.name + " 입구가 확인한 기록과 다름 · " + odd + "번 방",
          true,
          true,
        );
        return true;
      }
      ({ gaps } = await waitUntilReady(send, undefined, site.name));
      if (gaps) {
        // 벌레둥지 시험은 이 번호를 이미 썼으므로 보류하지 않는다.
        if (!inNest) holdLap("묘지 출발 조건 부족 · " + gaps.join(", "));
        endTrial("사냥 전 회복 실패 · " + gaps.join(", "), true);
        return true;
      }
    }
    const trail = inWitch ? null : site.knownTrail(site.book);
    trial.xpStart = xp ?? (await measuredXp(send));
    const here = (inWitch ? witchMap.roomKeyOf : roomKey)(await send("봐", square));
    // 왕복 확인을 건너뛴 둥지 방문과 마녀촌은 광장부터 지나온 길을 새로 쓴다.
    if (driven) trial.path ??= { rooms: [{ dir: "", key: here }], pending: null };
    const token = memory.agentStop;
    const { text } = await output();
    const seen = text.slice(0, text.lastIndexOf("\n") + 1);
    readTail = { trial, text: seen.slice(-128_000) };
    Object.assign(trial, {
      stage: "hunt",
      // 벌레둥지와 마녀촌은 혼잣말을 실행하지 않으므로 지금 지정된 혼잣말을 그대로 둔다.
      ...(!driven && { script: site.script }),
      // 왕복 중에 낮아진 체력은 광장에서 회복했다.
      walkHp: undefined,
      huntAt: Date.now(),
      activityAt: Date.now(),
      progressAt: Date.now(),
      tail: seen.slice(-2048),
    });
    save(state, memory);
    phase = hunt ? "사냥 중" : name;
    status(
      main
        ? "벌레둥지 사냥 회차 시작"
        : visit
        ? "벌레둥지 방문 시작"
        : hunt
          ? site.name + " 사냥 회차 시작"
          : site.name + " 한 바퀴 시험 사냥 시작",
    );
    if (driven) return true;
    try {
      await restart(gen, site.script, { trail, minHp: trial.minHp });
    } catch (error) {
      const { character } = await output();
      if (character.scriptState === "stopped" && character.scriptToken === token) {
        memory.agentStop = token;
        endTrial(site.name + " 혼잣말 시작 실패 · " + error.message, true, true);
      } else status(site.name + " 혼잣말 상태 확인 · " + error.message);
    }
    return true;
  }
  async function stepTrial({ character: c, text, lap }) {
    const { trial } = memory;
    const site = siteOf(trial);
    const gen = c.connectionGeneration;
    const now = Date.now();
    const s = c.gameStatus?.latest;
    const running = c.scriptState === "running";
    const { view } = assessment(
      c,
      threshold,
      memory.prices,
      memory.coinShortAt,
      memory.trainingAt,
      memory.coins,
    );
    memory.rates[site.name] = measure(
      memory.rates[site.name],
      s,
      c.connected &&
        (trial.nest || trial.witch
          ? !!trial.enteredAt
          : running && s?.scriptState === "running") &&
        trial.stage === "hunt" &&
        c.gameStatus?.state === "ok" &&
        s?.name === c.name,
    );
    data = {
      ...view,
      ready: trial.hunt && view.ready,
      region: site.name,
      room: trial.nest || trial.witch ? trial.room : roomProgress(text, site.script),
      metrics: memory.rates[site.name],
      rates: memory.rates,
      reason: !trial.hunt
        ? site.name + " 한 바퀴 시험 중 · 마치면 광장으로 복귀"
        : (trial.witch ? site.hunt : huntNo)
          ? view.reason
          : site.name + " 사냥 꺼짐 · 이번 회차를 마치면 광장으로 복귀",
      mountain: {
        ...memory.hit,
        ready: true,
        reason: trial.hunt
          ? site.name + (trial.nest ? " 방문 중" : "에서 사냥 중")
          : site.name + " 시험 중",
      },
      lastTraining: memory.lastTraining,
    };
    phase = !trial.hunt
      ? site.name + " 시험"
      : view.ready && active
        ? "복귀 대기"
        : "사냥 중";
    if (!c.connected) return endTrial("접속 끊김");
    if (gen !== trial.gen || c.loginState !== "ready")
      return endTrial("접속이 바뀌어 위치 기록 무효");
    if (c.secret || c.pendingInput) return endTrial("입력 대기 감지");
    if (c.fileName !== fileOf(selected))
      return endTrial("다른 혼잣말 선택 감지");
    if (!active) return status("관찰 전용 · " + site.name + " 시험 복귀 보류");
    const owned = c.scriptState === "stopped" && ownsStop(c, memory.agentStop);

    if (trial.stage === "survey") {
      if (!owned) return endTrial("수동 조작 감지");
      trial.reason = "가는 길 확인 중 에이전트 중단";
      trial.stage = "return";
      save(state, memory);
    }
    if (trial.stage === "hunt" && trial.nest)
      return owned ? stepNest(c, text) : endTrial("수동 조작 감지");
    if (trial.stage === "hunt" && trial.witch)
      return owned ? stepWitch(c, text) : endTrial("수동 조작 감지");
    if (trial.stage === "hunt") {
      const body = text.slice(0, text.lastIndexOf("\n") + 1);
      const before = readTail.trial === trial ? readTail.text : (trial.tail ?? "");
      let added = "",
        recent;
      try {
        recent = added = delta(before, body);
      } catch {
        trial.missed = true;
        // 새로 온 부분을 가릴 수 없어도 출력이 바뀌었으면 전투가 이어지는지는 본다.
        recent = trial.tail === body.slice(-2048) ? "" : body.slice(-2048);
      }
      readTail = { trial, text: body.slice(-128_000) };
      trial.tail = body.slice(-2048);
      track(trial, added);
      trial.room = roomProgress(text, site.script) ?? trial.room;
      if (lap) {
        trial.enteredAt = lap.rooms[site.gate]?.at;
        trial.endedAt = lap.endedAt;
        trial.complete = lap.done;
        const progress = [lap.rooms.length, trial.kills, trial.downs].join();
        if (progress !== trial.progress) trial.progressAt = trial.activityAt = now;
        else if (huntingActivity(recent)) trial.activityAt = now;
        trial.progress = progress;
        trial.mismatch = site.learn(site.book, lap.rooms);
      }
      if (c.scriptState === "stopped" && !owned)
        return endTrial("수동 정지");
      if (!lap)
        return endTrial(running ? "수동 실행 감지" : "지나온 길 기록 없음");
      if (!owned) {
        const off = !trial.hunt && !trialNo;
        const measured =
          c.gameStatus?.state === "ok" && now - Date.parse(s?.observedAt) < 120000;
        const reason = !running
          ? lap.done || c.scriptState === "completed"
            ? null
            : c.error || "혼잣말 오류"
          : atClinic(text)
            ? "치료소 이동 감지"
            : off
              ? "시험 설정 꺼짐"
              : now - trial.huntAt > lapLimitMs
                ? `총 제한 시간 ${lapLimitMs / 60_000}분 초과`
                : now - trial.activityAt > idleLimitMs
                  ? `${idleLimitMs / 60_000}분간 이동과 전투 없음`
                  : now - trial.progressAt > stallLimitMs
                    ? `${stallLimitMs / 60_000}분간 새 방과 처치 없음`
                    : trial.movement < minMovement
                      ? "이동력 부족 · " + trial.movement
                      : measured && s.fullness !== null && s.fullness < minFullness
                        ? "포만감 부족 · " + s.fullness
                        : undefined;
        if (reason === undefined)
          return status(
            site.name +
              " " +
              (trial.room ?? "가는 길 " + (lap.rooms.length - 1) + "칸") +
              " · 처치 " +
              trial.kills +
              "마리 · 최저 체력 " +
              trial.lowHp,
          );
        if (reason) trial.reason = reason;
        // 오래 싸워도 잡지 못해 멈췄으면 같은 몹과 다시 싸우지 않고 도망간다.
        trial.stalled = now - trial.progressAt > stallLimitMs;
        trial.fault = !!reason && !off;
        save(state, memory);
        await stopForAgent(c);
        status(
          reason
            ? (trial.hunt ? "묘지 회차 중단 · " : "시험 중단 · ") + reason
            : site.name + " 한 바퀴 완료 · 복귀 준비",
        );
        return;
      }
      // 멈춘 순간 보낸 이동의 응답까지 확인해야 현재 방을 알 수 있다.
      if (lap.pending && !lap.lost)
        return status("마지막 이동 응답 확인 중 · " + lap.pending);
      if (!lap.done) trial.reason ??= "에이전트 중단";
      trial.walk = site.Homeward.locate(
        lap.rooms,
        lap.pending && { dir: lap.pending, kind: "go" },
        trial.mismatch,
      );
      trial.stage = "return";
      save(state, memory);
    }
    if (!trial.walk) {
      // 왕복 확인 중에 멈췄다. 되돌아오다 다른 방에 닿았으면 마지막 이동이 원본 길과 다르다.
      const { rooms, pending } = trial.path ?? { rooms: [] };
      if (!rooms.length) rooms.push({ dir: "", key: roomKey(text) });
      const odd = rooms.findIndex(({ dir }, n) => n && dir !== site.route[n - 1]);
      trial.walk = site.Homeward.locate(rooms, pending, odd < 0 ? null : odd);
    }
    // 돌아오는 단계. 확인한 방을 벗어났다고 판단하면 이동 명령을 더 보내지 않는다.
    if (!owned) return endTrial("수동 조작 감지");
    phase = site.name + " 복귀";
    const send = trialSend(gen);
    const clinicRoom = atClinic(text);
    if (!clinicRoom && now < trial.retryAt) return status(snapshot.msg);
    const walk = new site.Homeward(site.book, trial.walk, () => {
      save(state, memory);
      status(snapshot.msg);
    });
    const moved = trial.walk.moves;
    try {
      if (trial.xpStart !== undefined && trial.xpEnd === undefined) {
        // 측정만 실패한 것이면 기록을 비워 두고 바로 돌아간다.
        trial.xpEnd = null;
        trial.xpEnd = await measuredXp(send);
      }
      if (clinicRoom) {
        trial.reason ??= "치료소 이동 감지";
        trial.fault = true;
        status("치료소에서 중앙광장으로 복귀");
        await send("봐", clinic);
        const stats = score(await send("점수", fullScore));
        check(stats, "점수 확인 실패");
        await leaveClinic(send, stats);
        trial.way = "치료소";
        // 2026-12-27: 치료소를 거친 뒤 "착용 중으로 보고" 떠났다가 오번이 거절되어 고립됐다.
        if (trial.witch) dropBanner();
      } else if (trial.witch) trial.way = await witchHome(send, walk);
      else {
        status(site.name + "에서 중앙광장으로 복귀 · 방마다 기록과 대조하며 이동");
        trial.way = await walk.home(trialMover(send));
        check(isSquare(walk.key), "중앙광장 확인 실패");
      }
      await send("봐", square);
      // 켜 두어도 닳으므로 끈다("불꺼", 응답 문구는 확인하지 못했다).
      if (trial.torchLit) {
        await send("불꺼", anyPrompt);
        delete trial.torchLit;
      }
      endTrial(null, true);
    } catch (error) {
      const latest = await output();
      if (atClinic(latest.text) && !clinicRoom) return;
      // 한 칸이라도 나아갔으면 다시 시도할 횟수를 새로 센다.
      trial.tries = trial.walk.moves > moved ? 1 : trial.tries + 1;
      trial.retryAt = Date.now() + returnWaitMs;
      // 마녀촌은 걷다 길을 잃어도 오번으로 다시 돌아올 수 있다.
      if ((trial.walk.lost && !trial.witch) || trial.tries >= maxReturns)
        return endTrial("복귀 중단 · " + error.message, false, true);
      save(state, memory);
      status(
        site.name +
          " 복귀 재시도 대기 " +
          trial.tries +
          "/" +
          maxReturns +
          " · " +
          error.message,
      );
    }
  }
  log(active ? "자동 수련 활성" : "관찰 전용", "기준", threshold);
  if (trialNo) log("묘지 시험 켜짐 · 번호", trialNo);
  if (huntNo) log("묘지 주 사냥터 켜짐 · 번호", huntNo);
  if (nestNo) log("벌레둥지 시험 켜짐 · 번호", nestNo);
  if (nestHunt) log("묘지 회차 사이 벌레둥지 방문 켜짐");
  if (witchNo) log("마녀촌 시험 켜짐 · 번호", witchNo);
  if (witchHunt) log("마녀촌 주 사냥터 켜짐 · 번호", witchHunt);
  if (cata2No) log("카타 2층 시험 켜짐 · 번호", cata2No);
  if (cata2Hunt) log("카타 2층 주 사냥터 켜짐 · 번호", cata2Hunt);
  if (cata1No) log("카타 1층 시험 켜짐 · 번호", cata1No);
  if (cata1Hunt) log("카타 1층 주 사냥터 켜짐 · 번호", cata1Hunt);
  if (ruinNo) log("폐허수도원 시험 켜짐 · 번호", ruinNo);
  if (ruinHunt) log("폐허수도원 주 사냥터 켜짐 · 번호", ruinHunt);
  if (nestMain) log("벌레둥지 주 사냥 켜짐 · 마녀촌 완주 전까지");
  if (autoResume) log("켜거나 다시 접속한 뒤 멈춘 사냥 넘겨받기 켜짐");
  if (!autoTraining) log("자동 수련 꺼짐");
  for (const site of wests)
    if (site.delayMs) log("첫 " + site.name + " 출발 엇갈림 · 분", site.delayMs / 60_000);
  const reportTraining = (label, value, _, xp) => {
    if (typeof value === "number") {
      memory.lastTraining = { at: Date.now(), label, value, xp };
      status(label + " " + value + " 달성 · 잔여 경험치 " + xp);
    } else status(label + " 수련도 확인 완료");
  };
  async function checkMonument(send, name) {
    if (
      Object.keys(memory.missions).length >= 5 &&
      !Object.keys(memory.recheckMissions).length
    )
      return;
    // 지난 조사가 실패했으면 30분 동안 다시 가지 않는다.
    const failed = Date.now() - memory.monumentFailAt;
    if (failed >= 0 && failed < monumentRetryMs) return;
    phase = "임무기념비 조사";
    status("중앙광장 기록실에서 임무 완료 명단 조회");
    try {
      await inspectMonument(
        send,
        name,
        memory.missions,
        () => save(state, memory),
        memory.recheckMissions,
      );
      delete memory.monumentFailAt;
    } catch (error) {
      // 광장으로 돌아왔으면 읽은 결과만 두고 사냥을 잇는다(마녀촌에는 1-4까지만 필요하다).
      memory.monumentFailAt = Date.now();
      save(state, memory);
      if (!square.test(await send("봐", anyRoom))) throw error;
      status("임무기념비 조사 실패 · 광장 복귀 확인 · 30분 뒤 다시 조사 · " + error.message);
    }
    memory.monumentAt = Date.now();
    save(state, memory);
  }
  // 묘지 회차를 마치고 광장에서 자원을 확인한 뒤 부른다. 수련하러 다녀왔으면 null,
  // 아니면 방금 확인한 경험치다.
  // 오행술·십이지신술을 모르면 광장에서 기술 응답으로 먼저 읽어 본다(30분에 한 번). 모르는 채로 두면
  // 마녀촌이 "십이지신술 31" 조건 미달로 남는다. 응답이 없거나 못 읽으면 수련도 확인으로 넘긴다.
  async function askSkills(send) {
    if (!westOn || (memory.prices.오행술 && memory.prices.십이지신술)) return;
    const since = Date.now() - memory.skillAskAt;
    if (since >= 0 && since < trainingRetryMs) return;
    memory.skillAskAt = Date.now();
    try {
      const reply = await send("기술", /당신의 직업은[\s\S]*?\[\d+,\d+,\d+\]/);
      fillSkills(observedSkills("\n> 기술\n" + reply));
    } catch (error) {
      if (!(error instanceof MissingReply || error instanceof CommandFailed)) throw error;
    }
    save(state, memory);
  }
  // 광장에서 수련을 판단할 경험치. 다시 물어도(command가 한 번 재조회) 응답이 없으면 멈추지 않고
  // 웹 모노로그가 따로 읽어 둔 이 캐릭터의 경험치로 판단한다. 경험치는 사냥으로만 늘고 수련으로만
  // 줄며, 수련장에서는 수련도 표의 "당신이 가진 경험치"로 다시 확인하므로 오래된 값이어도 잘못
  // 수련하지 않는다(헛걸음만 할 수 있다). 그것도 없으면 모르는 것으로 두고 이번에는 수련하지 않는다.
  // 묘지 회차 준비는 지금처럼 응답이 없으면 90초 뒤 다시 준비하고 세 번이면 산촌으로 간다(prepareLap).
  async function squareXp(c, send) {
    try {
      const xp = experience(await send("경험치", /당신의 남은 경험치 *: *\d+\s*\n/));
      if (xp !== undefined) return xp;
    } catch (error) {
      if (!(error instanceof MissingReply || error instanceof CommandFailed)) throw error;
      if (!(westHunt || nestMain)) throw error;
    }
    const s = c.gameStatus?.latest;
    const xp = s?.name === name && Number.isSafeInteger(s.experience) ? s.experience : undefined;
    status(
      xp === undefined
        ? "경험치 응답 없음 · 이번에는 수련 판단을 건너뜀"
        : "경험치 응답 없음 · 웹 모노로그 측정값 " + xp + "(" + s.observedAt + ")으로 판단",
    );
    return xp;
  }
  async function assessAfterLap(c, send, ended) {
    const { prices, coinShortAt, trainingAt, coins, soulFailedAt } = memory;
    const current = assessment(c, threshold, prices, coinShortAt, trainingAt, coins);
    if (!ended || !current.view.coinWait || Date.now() - soulFailedAt < coinWaitMs)
      return current;
    // 동전 대기만 풀면 수련할 수 있을 때 회차 끝 소지품을 확인한다.
    const withoutWait = assessment(c, threshold, prices, undefined, trainingAt, coins);
    if (!withoutWait.goal || withoutWait.goal === peekGoal) return current;
    try {
      if (fullPapers(await send("소지품", bagReply))) return withoutWait;
    } catch (error) {
      if (!(error instanceof MissingReply || error instanceof CommandFailed)) throw error;
    }
    return current;
  }
  async function trainAfterLap(c, send, stats) {
    await askSkills(send);
    const ended = !!memory.lapEnd;
    const at = new Date().toISOString();
    const xp = await squareXp(c, send);
    const latest = { ...stats, experience: xp, observedAt: at };
    const { goal } = await assessAfterLap(
      { ...c, gameStatus: { state: "ok", latest } },
      send,
      ended,
    );
    delete memory.lapEnd;
    save(state, memory);
    if (goal === peekGoal) {
      phase = "복귀 중";
      status("자동 수련 꺼짐 · 오행술·십이지신술 수련도만 확인하러 이동");
      const walk = walker(send, observe);
      await walk([["봐", square]]);
      await trainFromSquare(send, walk, goal, reportTraining, observe);
    } else if (goal) {
      phase = "복귀 중";
      status(
        // 회차를 막 마친 것이 아니면(보류·조건 미달로 기다리거나 떠나기 직전) 광장 기준으로 쓴다.
        (!ended && (westHunt || nestMain)
          ? "광장 · 다음 출발 전"
          : memory.trial?.witch
          ? westOf(memory.trial).name + " " + (memory.trial.hunt ? "회차" : "시험") + " 종료"
          : memory.trial?.nest
            ? (memory.trial.hunt ? "벌레둥지 방문" : "벌레둥지 시험") + " 종료"
            : memory.trial
              ? "묘지 회차 종료"
              : "광장 복귀") +
          " · 영기 교환과 수련 시작",
      );
      const walk = walker(send, observe);
      await walk([["봐", square]]);
      await trainFromSquare(send, walk, goal, reportTraining, observe);
    }
    // 벌레둥지 주 사냥 중에는 임무 1-4를 마쳤는지 한 시간마다 다시 본다(마녀촌 조건).
    if (
      nestMain &&
      memory.missions["1-4"] &&
      memory.missions["1-4"] !== "완료" &&
      !(Date.now() - memory.monumentAt < missionRecheckMs)
    )
      memory.recheckMissions["1-4"] = true;
    // 카타 1·2층을 켰으면 임무 1-5도 같은 간격으로 다시 본다. 예전 "명단 검색 결과 없음"에 막히지 않는다.
    if (
      (cata1No || cata1Hunt || cata2No || cata2Hunt) &&
      memory.missions["1-5"] &&
      memory.missions["1-5"] !== "완료" &&
      !(Date.now() - memory.monumentAt < missionRecheckMs)
    )
      memory.recheckMissions["1-5"] = true;
    await checkMonument(send, c.name);
    await refreshBanner(send);
    return goal ? null : xp;
  }
  // 오번에 쓸 십이지번. 처음 한 번 준비하고, 보류(소지품이 가득 참 등)나 도중에 멈춘 "시도 중"이면
  // 마녀촌을 켰을 때 광장에서 다시 본다(trial.mjs의 bannerWait). 소지품에 있으면 사지 않고
  // 착용만 보낸다. 다시 접속하면 착용이 풀리므로 마녀촌으로 떠날 때마다 따로 다시 입는다(startLap).
  // 십이지번을 입고 있다고 볼 근거. 오번이 성공하면 남기고(bannerWornAt), 오번이 십이지번이 없다고
  // 거절하면 지운다. 이 기록이 생기기 전의 상태 파일은 오번으로 돌아온 마녀촌 회차로 본다.
  function dropBanner() {
    memory.bannerLost = Date.now();
    delete memory.bannerWornAt;
    delete memory.banner;
  }
  function bannerWorn() {
    if (memory.bannerLost) return false;
    return !!memory.bannerWornAt || wests.some(({ book }) => book.runs?.some((run) => run.returned === "오번"));
  }
  // 마녀촌 주 사냥을 켜고 완주를 확인했으며 중지되지 않았으면, 차례가 아닐 때 광장에서 기다린다.
  // RUIN_HUNT·CATA1_HUNT·CATA2_HUNT는 완주 전이거나 중지돼도 이전 사냥터로 가지 않고 광장에서 기다린다.
  function squareHold() {
    if (topHunt) return true;
    return !!(witchHunt && coven.proof && coven.stopped !== witchHunt);
  }
  function bannerDue(now = Date.now()) {
    const b = memory.banner;
    if (!b) return true;
    if (bannerReady(b) || !westOn) return false;
    return bannerWait(b, now) === 0;
  }
  async function refreshBanner(send) {
    if (!bannerDue()) return false;
    const tries = memory.banner ? (memory.banner.tries ?? 0) + 1 : 0;
    const recheck = bannerUnchecked(memory.banner) ? memory.banner : null;
    // 도중에 멈춰도 곧바로 다시 사러 가지 않도록 먼저 남긴다.
    memory.banner = { at: Date.now(), state: "시도 중", ...(tries && { tries }) };
    save(state, memory);
    phase = "십이지번 준비";
    status(
      recheck
        ? "십이지번 구입 확인 · 다시 사지 않고 소지품과 구입 응답을 다시 봄"
        : "오번에 쓸 십이지번 확인 · 소지품에 있으면 준비됨, 없으면 3층 성구점에서 구입",
    );
    const result = await equipBanner(send, walker(send, observe), { worn: bannerWorn(), recheck });
    memory.banner = { at: Date.now(), ...result, ...(!bannerReady(result) && tries && { tries }) };
    save(state, memory);
    status(
      "십이지번 " +
        memory.banner.state +
        (memory.banner.reason ? " · " + memory.banner.reason : ""),
    );
    return true;
  }
  // 사냥터로 떠나기 전 광장에서 무기(엑토스탭) 착용과 강도를 본다. 얻지 못해도 사냥은 계속하고
  // 이유를 상태에 남긴다. 착용 목록에서 본 십이지번 여부를 돌려준다(못 봤으면 null).
  async function checkWeapon(send) {
    const book = (memory.weapon ??= {});
    const optional = (error) =>
      error instanceof MissingReply || error instanceof CommandFailed || error instanceof StayedPut;
    const ask = async (cmd, pattern) => {
      try {
        return await send(cmd, pattern);
      } catch (error) {
        if (!optional(error)) throw error;
        return null;
      }
    };
    const walk = walker(send, observe);
    const before = book.reason;
    let banner = null;
    try {
      ({ banner } = await tendWeapon({
        ask,
        square,
        south: () => walk([["남", reception, "접수계 앞"]]),
        north: () => walk([["북", square, "광장"]]),
        book,
      }));
    } catch (error) {
      // 광장을 벗어난 채로는 사냥을 시작하지 않는다.
      const room = await ask("봐", anyPrompt);
      if (room === null || !square.test(room)) throw error;
      Object.assign(book, { at: Date.now(), reason: "확인 실패 · " + error.message });
    }
    save(state, memory);
    if (book.reason) status("무기 확인 · " + book.reason);
    else if (before) status("무기 확인 · " + book.condition);
    return banner;
  }
  async function canRunLap() {
    const { scripts: catalog, singleLap } = await api("scripts");
    lapMissing = !(
      singleLap && catalog.some((x) => x.id === graveyard && !x.error)
    );
    return !lapMissing;
  }
  const coldConnectDelays = [30_000, 30_000, 90_000, 240_000, 480_000, 960_000];
  const coldConnectLimit = coldConnectDelays.length;
  let coldConnectAttempts = 0;
  let lastColdConnectAt = -Infinity;
  let coldConnectRejectedGen;
  async function tryColdConnect(c) {
    if (c.connectionGeneration === 0 && adoptGen > 0) {
      coldConnectAttempts = 0;
      coldConnectRejectedGen = undefined;
    }
    if (c.coldConnectRejected === true && c.connectionGeneration !== coldConnectRejectedGen) {
      coldConnectRejectedGen = c.connectionGeneration;
      log("자동 접속 포기 · 로그인 거부");
    }
    if (c.coldConnectAvailable !== true || c.connected || c.connecting || c.loginState !== "offline") return;
    if (coldConnectAttempts > coldConnectLimit) return;
    if (coldConnectAttempts === coldConnectLimit) {
      coldConnectAttempts++;
      log("자동 접속 포기 · " + coldConnectLimit + "회 시도");
      return;
    }
    const now = Date.now();
    if (now - lastColdConnectAt < coldConnectDelays[coldConnectAttempts]) return;
    lastColdConnectAt = now;
    coldConnectAttempts++;
    const attempt = coldConnectAttempts + "/" + coldConnectLimit;
    try {
      await api(target + "connect-cold", {});
      log("자동 접속 요청 · " + attempt);
    } catch {
      log("자동 접속 요청 실패 · " + attempt);
    }
  }
  for (;;) {
    try {
      const current = await output();
      const { character: c, text } = current;
      check(c.id === id && c.name === name, "대상 불일치");
      if (autoConnect) await tryColdConnect(c);
      const gen = c.connectionGeneration;
      if (adoptGen !== gen) {
        adoptGen = gen;
        adoptable = c.scriptState === "stopped";
      } else if (c.scriptState === "running") adoptable = false;
      const mission = missionForScript(c.fileName);
      if (mission && c.connected && c.loginState === "ready") {
        memory.recheckMissions[mission] = true;
        delete memory.agentStop;
        last = null;
        phase = "임무 " + mission;
        data = {
          ...overview(
            c,
            threshold,
            memory.prices.오행술?.value,
            memory.prices.십이지신술?.value,
            masteredOf(memory.prices),
          ),
          ready: false,
          region: "임무 수행",
        };
        status(
          c.scriptState === "running"
            ? c.fileName + " 진행 중"
            : "스크립트 상태 " +
                c.scriptState +
                " · 사냥 재개 후 다음 광장 복귀 때 기념비 재확인",
        );
        await wait(2000);
        continue;
      }
      if (trialOpen()) {
        if (!(await stepTrial(current))) await wait(2000);
        continue;
      }
      // 시험 뒤에는 실제로 지정된 혼잣말을 따른다. 묘지를 직접 실행하면 조작하지 않는다.
      if (!nestMain && memory.trial && memory.trail && selected !== village)
        selected =
          [summit, graveyard, nest].find((name) => fileOf(name) === c.fileName) ??
          selected;
      if ([graveyard, nest].includes(selected) && c.scriptState === "running") {
        // NEST_MAIN은 혼잣말을 실행하지 않는다. 누가 무엇을 실행하든 끝날 때까지 지켜보기만 한다.
        const region =
          nestMain && c.fileName !== fileOf(nest) ? c.fileName : zone(selected);
        delete memory.agentStop;
        last = null;
        phase = region + " 수동 사냥";
        data = {
          ...overview(
            c,
            threshold,
            memory.prices.오행술?.value,
            memory.prices.십이지신술?.value,
            masteredOf(memory.prices),
          ),
          ready: false,
          region,
        };
        status(region + " 혼잣말 수동 실행 · 관찰만");
        await wait(2000);
        continue;
      }
      if (
        watchedGen !== gen ||
        !c.connected ||
        c.loginState !== "ready" ||
        c.secret ||
        c.pendingInput ||
        c.fileName !== fileOf(selected)
      ) {
        if (watchedGen !== undefined || !ownsStop(c, memory.agentStop))
          delete memory.agentStop;
        watchedGen = gen;
        stoppedSince = undefined;
        nextProbe = 0;
        lastActivity = Date.now();
        last = null;
      }
      let s = c.gameStatus?.latest;
      const same = last?.gen === gen;
      if (
        c.connected &&
        c.loginState === "ready" &&
        !c.secret &&
        (!same || last.text !== text) &&
        text.includes("/로그/임무기념비")
      )
        recordMissions(text, c.name, memory.missions);
      let added = "",
        continuous = false;
      if (same) {
        try {
          added = delta(last.text, text);
          continuous = true;
        } catch {
          spell = memory.hit;
        }
      }
      const fresh =
        continuous &&
        Date.now() - last.time < 4500 &&
        lapComplete(added, selected);
      if (
        !same &&
        c.loginState === "ready" &&
        !c.secret &&
        !memory.hit?.samples
      ) {
        if (!memory.initialized) memory.prices = recoverPrices(text);
        memory.initialized = true;
        // Initial transcript is evidence only. Never replay a historical checkpoint.
        added = text;
      }
      // 기술·능력 응답의 수련도로 모르는 기술을 채운다. 수련도 표보다 높으면 표가 오래된 것이다.
      fillSkills(observedSkills(text));
      const stopBy = (last?.time ?? 0) + 7800;
      if (
        active &&
        fresh &&
        (c.gameStatus?.state !== "ok" ||
          !(Date.now() - Date.parse(s?.observedAt) < 120000))
      ) {
        c.gameStatus = await refreshAtRest(gen, stopBy - 900);
        s = c.gameStatus.latest;
      }
      const { goal, view } = await assessAfterLap(
        c,
        (cmd, pattern) => queryAtRest(gen, stopBy - 900, cmd, (body) =>
          pattern.test(body) ? body : undefined),
        active && fresh && c.scriptState === "running",
      );
      const region = zone(selected);
      const room = roomProgress(text, selected);
      const running =
        c.connected &&
        c.scriptState === "running" &&
        c.fileName === fileOf(selected);
      const valid =
        running &&
        c.gameStatus?.state === "ok" &&
        s?.name === c.name &&
        s.scriptState === "running";
      memory.rates[region] = measure(memory.rates[region], s, valid);
      if (!same) spell = memory.hit;
      spell = mountain(
        spell,
        c.secret ? "" : added,
        view.stats,
        view.skill,
        running && selected === summit,
      );
      const { damage, samples, ready, reason } = spell;
      if (added.includes("> 소지품\n")) {
        const bag = added.split("> 소지품\n").at(-1).split("\n> ")[0];
        if (bag.includes("물품의 무게"))
          memory.missing = ["관솔불", "호롱불"].filter((x) => !bag.includes(x));
      }
      memory.hit = { damage, samples };
      data = {
        ...view,
        region,
        room,
        metrics: memory.rates[region],
        rates: memory.rates,
        mountain: {
          damage,
          samples,
          ready,
          reason:
            region === "산촌"
              ? "검증한 경로로 산촌 사냥 중"
              : !ready
                ? reason
                : memory.missing?.length
                  ? "능력치·피해 충족 · " +
                    memory.missing.join(", ") +
                    " 미확인 · 광장에서 실제 이동 경로 확인"
                  : reason,
        },
        lastTraining: memory.lastTraining,
      };
      const arrived = running ? roomKey(added) : null;
      const witchTurn = witchNext(view);
      // 소유자 규칙(2026-12-19): 마녀촌 주 사냥(WITCH_HUNT)을 켜면 묘지·둥지 회차를 돌지 않고
      // 마녀촌 회차만 돈다. 완주를 확인한 뒤 마녀촌이 보류된 동안은 광장에서 기다린다(squareHold).
      const due =
        witchTurn ??
        (westHunt
          ? squareHold()
            ? "square"
            : null
          : nestDue(nestNo, memory, selected, view)
            ? "nest"
            : lapDue(trialNo, huntNo, memory, selected, view));
      const away = due === "nest" || due === "square" || !!witchTurn;
      const trialReady = active && !!due && !!canReturn(c);
      // 산촌 혼잣말은 시작 신호로만 쓴다. 묘지·마녀촌 등 다음 사냥터가 차례면 산촌 회차를 돌지
      // 않고, 산촌 가는 길의 끝(회차가 끝나는 방과 같은 곳)에 닿는 순간 멈춰 기록한 길로 광장에
      // 돌아간 뒤 바로 그 사냥터로 간다. 처음 읽은 지난 출력은 쓰지 않는다.
      const early =
        trialReady &&
        !fresh &&
        continuous &&
        selected === summit &&
        !!arrived &&
        arrived === memory.trail?.at(-1);
      if (trialReady)
        data.reason =
          due === "hunt"
            ? "회차 완료 후 묘지로 사냥터 전환"
            : witchTurn
              ? "회차 완료 후 " + siteFor(due).name + (due.endsWith("Hunt") ? "으로 사냥터 전환" : " 한 바퀴 시험")
              : due === "square"
                ? mainWest.name + " 보류 · 광장에서 다시 확인"
                  : "회차 완료 후 " +
                  (due === "nest" ? "벌레둥지" : "묘지") +
                  " 왕복 확인과 한 바퀴 시험";
      if (added.includes("무거워서 더이상 들 수가 없습니다"))
        memory.overload = Date.now();
      if (Date.now() - memory.overload < 600000)
        data.metrics.warnings.push("최근 소지 한도 초과 · 전리품 확인");
      if (running) {
        delete memory.agentStop;
        stoppedSince = undefined;
        if (
          !continuous ||
          huntingActivity(added) ||
          (arrived && arrived !== lastRoom) ||
          /당신 : [^\n]*(?:휴식|대기|정비)/.test(added)
        )
          lastActivity = Date.now();
        if (arrived) lastRoom = arrived;
      }
      const clinicRoom = atClinic(text);
      if (!clinicRoom) memory.clinicAttempt = null;
      // 회차 완료를 본 차례에는 광장에 돌아가 먹으므로 건너뛴다.
      if (
        active &&
        running &&
        selected === summit &&
        !fresh &&
        !early &&
        !clinicRoom &&
        !c.secret &&
        !c.pendingInput &&
        c.loginState === "ready" &&
        summitHungry(c, continuous ? added : "")
      ) {
        status("산촌 사냥 중 배고픔 · 혼잣말을 멈추지 않고 식사");
        await eatAtSummit(runningSend(gen, c.scriptToken));
        continue;
      }
      if (memory.summitFood?.noFood && selected === summit)
        data.metrics.warnings.push("먹을 것 없음 · 소지품과 더블백 확인");
      if (
        active &&
        clinicRoom &&
        lowFullness(s?.fullness) &&
        c.gameStatus?.state === "ok" &&
        s.name === c.name &&
        Date.now() - Date.parse(s.observedAt) < 120000 &&
        memory.clinicAttempt !== gen &&
        (running || (c.scriptState === "stopped" && ownsStop(c, memory.agentStop)))
      ) {
        guard(c, gen, c.scriptState);
        memory.clinicAttempt = gen;
        busy = true;
        phase = "치료소 회복";
        status("치료소 식사와 사냥 물품 준비");
        if (running) await stopForAgent(c);
        const final = await prepareAtClinic(
          (cmd, re) => command(gen, cmd, re, false, log, memory.agentStop),
          observe,
        );
        const gaps = resourceGaps(final);
        memory.failure = null;
        phase = "광장 복귀";
        status(
          gaps.length
            ? "광장 회복 대기 · " + gaps.join(", ")
            : "광장 사냥 준비 완료",
        );
        busy = false;
        continue;
      }
      if (active && running && Date.now() - lastActivity >= 300000) {
        if (Date.now() < nextProbe) {
          last = { gen, time: Date.now(), text, running };
          status(snapshot.msg);
          await wait(2000);
          continue;
        }
        nextProbe = Date.now() + 90000;
        const reply = await sendOnce(gen, "봐", roomReply, false, "running");
        if (position(reply)) {
          await stopForAgent(c);
          phase = "복구 대기";
          status("5분간 진행 없음 · 현재 위치 확인 후 사냥 중지");
          continue;
        }
        phase = "위치 확인";
        status("5분간 진행 없음 · 자동 복귀 경로 밖");
        lastRoom = roomKey(reply);
        last = { gen, time: Date.now(), text, running };
        await wait(2000);
        continue;
      }
      if (
        active &&
        ["completed", "error"].includes(c.scriptState) &&
        same &&
        last?.running &&
        !c.secret &&
        !c.pendingInput
      ) {
        guard(c, gen, c.scriptState);
        await stopForAgent(c);
        continue;
      }
      if (active && c.scriptState === "stopped") {
        stoppedSince ??= Date.now();
        const action = stoppedRecovery(
          c,
          gen,
          memory.agentStop,
          stoppedSince,
          nextProbe,
          Date.now(),
        );
        phase = snapshot.phase === "광장 대기" ? "광장 대기" : "복구 대기";
        last = null;
        if (
          action === "manual" &&
          autoResume &&
          adoptable &&
          Date.now() - stoppedSince >= 90000
        ) {
          // 켜거나 다시 접속한 뒤 아직 아무도 실행하지 않은 정지다. 넘겨받고 바로 위치를 본다.
          await stopForAgent(c);
          adoptable = false;
          stoppedSince = Date.now() - 90000;
          nextProbe = 0;
          status("멈춘 사냥 넘겨받음 · 현재 위치 확인");
        } else if (action === "manual") {
          // 수동으로 멈춰 있으면 움직이지 않고, 산촌 혼잣말이 지정된 채 굶을 때 먹이기만 한다.
          if (selected === summit && summitHungry(c, "")) {
            status("산촌 정지 중 배고픔 · 식사");
            await eatAtSummit((cmd, re) => command(gen, cmd, re, false, status, c.scriptToken));
          }
          phase = "사냥 정지";
          status(
            "수동 또는 출처 미확인 정지 · 실행 대기" +
              (autoResume && adoptable ? " · 90초 뒤 넘겨받음" : ""),
          );
        } else {
          if (action === "inspect") {
            nextProbe = Date.now() + 90000;
            const send = (cmd, re, retry) =>
              command(gen, cmd, re, retry, status, memory.agentStop);
            let reply = await send("봐", roomReply);
            memory.position =
              roomKey(reply) ?? (clinic.test(reply) ? "치료소" : "위치 미확인");
            const from = position(reply);
            if (from && from !== "광장" && from !== "산촌") {
              observe({ training: true });
              status(from + "에서 정지 확인 · 광장으로 복귀");
            }
            // 마녀촌에서 광장에 돌아오지 못하고 끝났다(접속이 바뀌는 등). 아는 곳이 아니면
            // 다시 접속하며 풀린 십이지번을 입고 오번으로 돌아온다.
            // 벌레둥지 주 사냥도 십이지번을 마련했으면 같은 방법으로 돌아온다.
            const westStranded = wests.find(({ book }) => book.stranded);
            const nestStranded =
              nestMain && den.stranded && bannerReady(memory.banner);
            if ((westStranded || nestStranded) && !from && !clinic.test(reply)) {
              status(
                (westStranded ? westStranded.name : "벌레둥지") +
                  " 쪽에서 멈춤 · 십이지번을 다시 입고 오번으로 복귀",
              );
              await recallHome(send, c.name, true);
              reply = await send("봐", roomReply);
            }
            // 산촌 안에서 멈췄으면 먼저 먹는다. 굶으면 걷지 못하고 정신력도 차지 않는다.
            // 확인된 복귀 지점이 아니면 회복한 뒤 오번으로 돌아온다(2026-12-23 전산학과).
            if (
              selected === summit &&
              (!from || from === "산촌") &&
              !square.test(reply) &&
              !clinic.test(reply)
            ) {
              if (summitHungry(c, reply, startFullness)) {
                status("산촌 정지 중 배고픔 · 식사");
                await eatAtSummit(send);
              }
              if (!from && canRecall()) {
                status("산촌에서 복귀 경로 미확인 · 회복 뒤 오번으로 광장 복귀");
                memory.summitRecallAt = Date.now();
                save(state, memory);
                await recallHome(send, c.name, true);
                delete memory.summitRecallAt;
                reply = await send("봐", roomReply);
              }
            }
            if (square.test(reply)) {
              delete coven.stranded;
              delete abbey.stranded;
              delete crypt.stranded;
              delete depths.stranded;
              delete den.stranded;
            }
            reply = await returnToSquare(
              send,
              observe,
              reply,
              from,
              memory.trail,
            );
            if (square.test(reply)) {
              const stats = score(await send("점수", fullScore));
              check(stats, "현재 점수 미확인");
              // 사냥을 재개할 수 있는 40보다 낮으면 30까지 줄기를 기다리지 않고 먹는다.
              if (Number.isInteger(stats.fullness) && stats.fullness < 40) {
                const walk = async (path) => {
                  for (const [cmd, re] of path) await send(cmd, re);
                };
                await eatAtSquare(send, walk, observe, 40);
                continue;
              }
              const gaps = resourceGaps(stats);
              if (!gaps.length) {
                busy = true;
                const moved = await prepareLap(async () => {
                  // 벌레둥지·마녀촌 주 사냥은 광장에 올 때마다 임무·십이지번·수련도를 본다.
                  // 마녀촌 보류·조건 미달로 광장에서 기다리는 동안과 마녀촌으로 떠나기 직전에도
                  // 수련할 경험치가 있으면 먼저 수련한다(2026-12-20 전산학과는 체력 저하 보류로
                  // 28분 기다리고 수련 없이 떠났다).
                  const xp =
                    memory.lapEnd || nestMain || westHunt
                      ? await trainAfterLap(c, send, stats)
                      : undefined;
                  if (xp === null) return true;
                  // 마녀촌, 벌레둥지 순으로 차례인지 본다. 준비에 시간을 썼으면 점수를 다시
                  // 확인한다.
                  let known = { stats, xp };
                  for (const away of nestMain
                    ? [tryWitch, tryNestMain]
                    : westHunt
                      ? [tryWitch]
                      : [tryWitch, tryNest]) {
                    const started = await away(gen, view, known);
                    if (started) return true;
                    if (started === false) known = {};
                  }
                  return (
                    !westHunt &&
                    !nestMain &&
                    lapDue(trialNo, huntNo, memory, selected, view) ===
                      "hunt" &&
                    (await canRunLap()) &&
                    (await startLap(gen, "hunt", known))
                  );
                });
                if (moved) {
                  busy = false;
                  nextProbe = 0;
                  continue;
                }
                busy = false;
                // 소유자 규칙: 가장 높은 사냥터만 돈다. 완주를 확인한 마녀촌 주 사냥이 보류되거나
                // 조건 미달(십이지번 보류 등)이면 산촌으로 가지 않고 광장에서 다시 확인한다.
                // 연달아 실패해 중지되면 지금처럼 산촌에서 사냥한다.
                if (nestMain || squareHold()) {
                  // 혼잣말(폐가촌·산촌)로 돌아가지 않고 광장에서 다음 차례를 기다린다.
                  nextProbe = Date.now() + squareWaitMs;
                  phase = "광장 대기";
                  status("광장 대기 · " + squareReason(view));
                  await wait(2000);
                  continue;
                }
                await checkWeapon(send);
                await send("봐", square);
                phase = "사냥 재개 확인";
                status("중앙광장·자원 확인 · 이동 또는 전투 응답 대기");
                await restart(gen);
                phase = "사냥 중";
                status("자동 복구 · 실제 사냥 진행 확인");
              } else status("광장 회복 대기 · " + gaps.join(", "));
            } else status("복귀 경로 미확인 · " + memory.position);
          } else if (phase !== snapshot.phase) status("90초 연속 정지 확인 중");
          else status(snapshot.msg);
        }
        await wait(2000);
        continue;
      }
      guard(c, gen, "running");
      memory.failure = null;
      last = { gen, time: Date.now(), text, running };
      phase = (view.ready || trialReady) && active ? "복귀 대기" : "사냥 중";
      status(
        region +
          " " +
          (room ?? "진행 중") +
          " 경험치 " +
          (s?.experience ?? "미측정") +
          "/" +
          view.threshold,
      );
      if (active && (fresh || early) && (view.ready || trialReady)) {
        const { scripts: catalog } = await api("scripts");
        const available = (name) =>
          catalog.some((x) => x.id === name && !x.error);
        check(available(selected), "스크립트 없음");
        const runTrial =
          trialReady && (away || (await canRunLap()));
        if (trialReady && !runTrial) {
          holdLap("웹 모노로그 업데이트 필요");
          status("묘지 시험 보류 · 웹 모노로그 업데이트 필요");
          if (!view.ready || early) continue;
        }
        const confirm = await output();
        guard(confirm.character, gen, "running");
        const end = lapMark(selected);
        check(
          // 회차 끝에 소지품을 조회하면 긴 응답이 회차 표식을 밀어낸다.
          (early ||
            (room?.endsWith(" " + end) && text.slice(-1800).includes(end))) &&
            Date.now() < stopBy,
          "회차 확인 실패",
        );
        busy = true;
        await stopForAgent(c);
        phase = "복귀 중";
        memory.position = "";
        if (!early) memory.rates[region] = measure(memory.rates[region], s, false);
        status(
          early
            ? "산촌 혼잣말은 시작 신호 · 산촌 회차 없이 " +
                (witchTurn ? siteFor(due).name : due === "square" ? mainWest.name : due === "nest" ? "벌레둥지" : "묘지") +
                "에 가러 복귀"
            : view.meal
            ? "포만감 낮음 · 식사하러 복귀"
            : view.ready
              ? "회차 종료, 복귀 시작"
              : due === "hunt"
                ? "회차 종료, 묘지로 옮기러 복귀"
                : witchTurn
                  ? "회차 종료, " + siteFor(due).name + "에 가러 복귀"
                  : due === "square"
                  ? "회차 종료, " + mainWest.name + " 보류 · 광장에서 다시 확인하러 복귀"
                  : due === "nest"
                  ? "회차 종료, 벌레둥지 시험하러 복귀"
                  : "회차 종료, 묘지 시험하러 복귀",
        );
        const send = (cmd, re, retry) => command(gen, cmd, re, retry, status, memory.agentStop);
        await cycle(
          send,
          goal,
          reportTraining,
          observe,
          selected === summit ? memory.trail : null,
          view.meal,
        );
        let next = selected;
        await checkMonument(send, c.name);
        if (
          runTrial &&
          (await (due === "hunt"
            ? prepareLap(() => startLap(gen, due))
            : witchTurn || due === "square"
              ? tryWitch(gen, view)
              : due === "nest"
                ? tryNest(gen, view)
                : startLap(gen, due)))
        ) {
          busy = false;
          last = null;
          continue;
        }
        if (
          goal &&
          selected === village &&
          mountain(memory.hit, "", view.stats, memory.prices.오행술?.value)
            .ready &&
          available(summit) &&
          process.env.MOUNTAIN_TRIAL === "1"
        ) {
          const supplies = await send("소지품", /물품의 무게/);
          const missing = ["관솔불", "호롱불"].filter(
            (x) => !supplies.includes(x),
          );
          memory.missing = missing;
          // Lighting is optional on a visible route. The manual places
          // the lantern shop much later than the mountain-village stage.
          const current = score(await send("점수", fullScore));
          if (!current || resourceGaps(current).length) {
            status("산촌 시험 보류 · 체력·정신력·포만감·이동력 확인 필요");
          } else {
            phase = "산촌 경로 확인";
            status("광장 왕복 경로 검증 시작");
            memory.trail = await survey(routeMover(send, observe));
            save(state, memory);
            next = summit;
          }
        }
        // 마녀촌 주 사냥이 보류된 동안은 산촌을 다시 돌지 않고 광장에서 다시 확인한다.
        if (squareHold()) {
          busy = false;
          last = null;
          nextProbe = Date.now() + squareWaitMs;
          phase = "광장 대기";
          status("광장 대기 · " + squareReason(view));
          continue;
        }
        await checkWeapon(send);
        await restart(gen, next);
        memory.script = next;
        phase = "사냥 중";
        status(zone(next) + " 사냥 재개");
        busy = false;
        last = null;
      }
    } catch (e) {
      last = null;
      if (busy) {
        memory.failure =
          e.message +
          (memory.position ? " · 마지막 확인 " + memory.position : "");
        busy = false;
      }
      phase = "확인 필요";
      data.ready = false;
      data.reason = memory.failure || e.message;
      status("대기: " + data.reason);
      await wait(5000);
    }
    await wait(2000);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
