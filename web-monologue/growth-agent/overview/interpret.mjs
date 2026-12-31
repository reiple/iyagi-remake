// 통합 대시보드의 해석. 성장 에이전트의 상태 파일(agent.json, growth.json)과 웹 모노로그의
// 캐릭터 목록을 화면에 낼 값으로 바꾼다. 여기서 고른 값만 응답에 나가므로 토큰이나 암호는
// 원본에 있어도 빠진다. 없는 값은 만들지 않고 null로 둔다.
import { keys } from "../targets.mjs";
import { entry } from "../region-advisor.mjs";

export const characters = [
  { key: "computing", name: "전산학과", id: "2a0974e5-28c8-4d74-8ea1-e1e4f9ab8729" },
  { key: "english", name: "영문학과", id: "7ea69777-eb93-4cfb-bab3-d38a88e93b8c" },
  { key: "psychology", name: "심리학과", id: "859ba373-4606-473b-bdfd-7d2c32e8f250" },
];

// 에이전트는 몇 초마다 상태를 쓴다. 컨테이너 상태 확인과 같은 3분을 넘기면 오래된 것으로 본다.
export const staleAgentMs = 3 * 60_000;
export const staleMeasureMs = 10 * 60_000;
export const stuckMs = 5 * 60_000;
// growth.mjs의 coinWaitMs·trainingRetryMs, trial.mjs의 holdMs·failHoldMs와 같다(테스트로 대조).
export const waits = {
  coin: 2 * 60 * 60_000,
  training: 30 * 60_000,
  hold: 30 * 60_000,
  failHold: 60 * 60_000,
};

const num = (v) => (Number.isFinite(v) ? v : null);
const gauge = (v) =>
  Number.isFinite(v?.current) && Number.isFinite(v?.max)
    ? { current: v.current, max: v.max }
    : null;
const time = (v) => {
  const at = typeof v === "number" ? v : Date.parse(v);
  return Number.isFinite(at) ? at : null;
};

export function activityOf(phase, msg = "") {
  if (!phase) return "미확인";
  if (/^(확인 필요|복구 대기|사냥 정지|연결 대기)$/.test(phase)) return "멈춤";
  if (phase === "광장 대기") return "대기";
  if (/사냥 중|복귀 대기|수동 사냥|시험$/.test(phase)) return "사냥";
  if (/수련/.test(msg)) return "수련";
  return "이동·준비";
}

// 지금 같은 멈춤 상태가 언제부터였는지. 활동 기록(최근 50건, 새것부터)에서 이어진 구간을 본다.
export function since(events, kind) {
  let at = null;
  for (const e of events ?? []) {
    if (activityOf(e.phase, e.msg) !== kind) break;
    at = e.at;
  }
  return at;
}

// 웹 모노로그와 에이전트의 측정값 가운데 더 새것을 쓴다.
function measurement(agent, latest) {
  const fromWeb = time(latest?.observedAt);
  const fromAgent = time(agent?.observedAt);
  const web = fromWeb !== null && (fromAgent === null || fromWeb >= fromAgent);
  const s = web ? latest : agent;
  const at = web ? fromWeb : fromAgent;
  if (at === null) return null;
  const stats = Object.fromEntries(
    Object.entries(keys).map(([ko, en]) => [ko, num(web ? s.stats?.[en] : s.stats?.[ko])]),
  );
  return {
    at,
    source: web ? "웹 모노로그" : "성장 에이전트",
    level: num(s.level),
    rank: typeof s.rank === "string" ? s.rank : null,
    xp: num(web ? s.experience : s.xp),
    hp: gauge(s.hp),
    mp: gauge(s.mp),
    movement: gauge(s.movement),
    fullness: num(s.fullness),
    stats,
  };
}

function trainingOf(agent, memory, measured, now) {
  if (!agent) return null;
  const goals = Object.entries(agent.targets ?? {}).map(([name, target]) => {
    const current =
      name === "오행술"
        ? num(agent.skill)
        : name === "십이지신술"
          ? num(agent.zodiac)
          : (measured?.stats[name] ?? null);
    const price = memory?.prices?.[name];
    return {
      name,
      current,
      target,
      left: current === null ? null : Math.max(0, target - current),
      nextCost: current !== null && price?.value === current ? num(price.cost) : null,
    };
  });
  const resume = [
    ["동전 부족 뒤 영기 교환", memory?.coinShortAt, waits.coin],
    ["마치지 못한 수련 다시 시도", memory?.trainingAt, waits.training],
  ]
    .map(([why, at, wait]) => ({ why, at: at + wait }))
    .filter((r) => r.at > now);
  return {
    enabled: agent.training !== false,
    goals,
    threshold: num(agent.threshold),
    reason: typeof agent.reason === "string" ? agent.reason : null,
    resume,
    last: agent.lastTraining
      ? {
          at: num(agent.lastTraining.at),
          label: agent.lastTraining.label,
          value: num(agent.lastTraining.value),
        }
      : null,
  };
}

// 사냥터 계획. 에이전트가 남긴 판단 문구와 상태 파일의 보류 시각만 옮긴다.
function huntPlan(agent, memory, now) {
  if (!agent) return null;
  const plans = [];
  const witch = agent.witch;
  const ruin = agent.ruin;
  const cata1 = agent.cata1;
  const cata2 = agent.cata2;
  for (const [key, site, view] of [["witch", "마녀촌", witch], ["ruin", "폐허수도원", ruin], ["cata1", "카타 1층", cata1], ["cata2", "카타 2층", cata2]]) {
    if (!view?.on) continue;
    const book = memory?.[key] ?? {};
    let at = null;
    if (view.label === "보류")
      at = view.retryAt !== undefined
        ? (view.retryAt > now ? view.retryAt : null)
        : [book.holdAt + waits.hold, book.failedAt + waits.failHold].find((t) => t > now) ?? null;
    // 진행 중인 방은 서쪽 사냥터 중 그 회차를 도는 곳에만 붙는다.
    plans.push({
      site,
      label: view.label,
      reason: view.reason,
      at,
      room: view.label === "진행 중" ? (agent.room ?? null) : null,
    });
  }
  // 마녀촌·폐허수도원·카타 1·2층 주 사냥을 켜면 묘지와 벌레둥지 회차는 돌지 않는다.
  if (!witch?.hunt && !ruin?.hunt && !cata1?.hunt && !cata2?.hunt) {
    if (agent.graveyard?.on)
      plans.push({ site: "묘지", label: agent.graveyard.label, reason: agent.graveyard.reason });
    if (agent.nest?.on) {
      const until = memory?.nest?.mainHoldUntil;
      plans.push({
        site: "벌레둥지",
        label: agent.nest.label,
        reason: agent.nest.reason,
        at: until > now ? until : null,
      });
    }
  }
  return plans;
}

// 마녀촌 다음 단계의 공략 진입 기준. 에이전트가 그곳으로 가지는 않는다.
function nextRegion(agent, measured) {
  if (agent?.region !== "마녀촌" || !measured) return null;
  const values = { ...measured.stats, 레벨: measured.level };
  return {
    name: "폐허수도원",
    requirements: Object.entries(entry("폐허수도원")).map(([name, target]) => ({
      name,
      target,
      current: values[name] ?? null,
    })),
  };
}

function runsOf(memory) {
  const lap = (site) => (r) => ({
    site,
    at: num(r.at),
    complete: !!r.complete,
    reason: r.reason ?? null,
    minutes: num(r.minutes ?? r.totalMinutes),
    kills: num(r.kills),
    xp: num(r.xp),
    xpPerHour: num(r.xpPerHour),
  });
  return [
    ...(memory?.witch?.runs ?? []).map(lap("마녀촌")),
    ...(memory?.ruin?.runs ?? []).map(lap("폐허수도원")),
    ...(memory?.cata1?.runs ?? []).map(lap("카타 1층")),
    ...(memory?.cata2?.runs ?? []).map(lap("카타 2층")),
    ...(memory?.nest?.visits ?? []).map(lap("벌레둥지")),
  ]
    .filter((r) => r.at !== null)
    .sort((a, b) => b.at - a.at)
    .slice(0, 20);
}

function alertsOf({ agent, connection, measured, activity, stuckSince, runs, now }) {
  const alerts = [];
  const add = (level, text, at = null) => alerts.push({ level, text, at });
  if (!agent) add("critical", "성장 에이전트 상태를 읽지 못했습니다");
  else if (now - agent.at > staleAgentMs)
    add("critical", "성장 에이전트 상태가 갱신되지 않습니다. 마지막 기록", agent.at);
  if (connection.state === "끊김") add("critical", "게임 접속이 끊겼습니다");
  else if (connection.state === "미확인") add("warning", "게임 접속 상태를 확인하지 못했습니다");
  if (activity.kind === "멈춤")
    add(
      stuckSince !== null && now - stuckSince >= stuckMs ? "critical" : "warning",
      "멈춤: " + activity.message + ". 시작",
      stuckSince,
    );
  if (!measured) add("warning", "측정값이 없습니다");
  else {
    if (now - measured.at > staleMeasureMs)
      add("warning", "오래된 측정값입니다. 마지막 측정", measured.at);
    if (measured.hp && measured.hp.current < measured.hp.max / 2)
      add("critical", `체력 ${measured.hp.current} / ${measured.hp.max}`);
    if (measured.fullness !== null && measured.fullness <= 30)
      add("warning", `포만감 ${measured.fullness} / 100`);
  }
  const weapon = agent?.weapon;
  if (weapon?.wielded === false)
    add(
      "warning",
      "무기 없음: 엑토스탭을 들고 있지 않습니다. " + (weapon.reason ?? ""),
      weapon.at,
    );
  else if (weapon?.stage && weapon.stage !== "완전")
    add(
      "warning",
      "무기 낡음: " + weapon.condition + (weapon.reason ? " " + weapon.reason : ""),
      weapon.at,
    );
  for (const [view, site] of [[agent?.witch, "마녀촌"], [agent?.ruin, "폐허수도원"], [agent?.cata1, "카타 1층"], [agent?.cata2, "카타 2층"]]) {
    if (view?.label === "중지") add("critical", site + " 사냥 중지: " + view.reason);
    const laps = runs.filter((r) => r.site === site);
    if (view?.label !== "중지" && laps[0]?.reason && laps[0].reason === laps[1]?.reason)
      add("warning", "최근 두 회차가 같은 이유로 끝났습니다: " + laps[0].reason);
  }
  return alerts.sort((a, b) => (a.level === b.level ? 0 : a.level === "critical" ? -1 : 1));
}

// 오류 문구에는 게임 서버 주소나 파일 경로가 섞일 수 있다. 대시보드는 로그인 없이
// 다른 기기에도 보이므로 URL, IP, 호스트명, 절대 경로를 가린다.
const addresses = [
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s)"']+/gi,
  /\[[0-9a-f]*:[0-9a-f:.]+\](:\d+)?/gi,
  /(?<![\d.])(\d{1,3}\.){3}\d{1,3}(:\d+)?(?!\d|\.\d)/g,
  /\b([a-z0-9-]+\.)+(com|net|org|kr|io|local|lan|internal)\b(:\d+)?/gi,
  /\blocalhost\b(:\d+)?/gi,
];
export function scrub(value) {
  if (typeof value === "string")
    return addresses
      .reduce((text, pattern) => text.replace(pattern, "(주소 가림)"), value)
      .replace(/(^|[\s('"])(\/[\w.-]+){2,}(:\d+)*/g, "$1(경로 가림)");
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v)]));
  return value;
}

// agent·memory는 파일을 못 읽으면 null, web은 웹 모노로그에 닿지 못하면 null이다.
export function summarize({ key, name, id }, { agent, memory, web }, now = Date.now()) {
  // 다른 캐릭터의 파일을 잘못 연결했으면 쓰지 않는다.
  if (agent && agent.name !== name) agent = null;
  if (memory && memory.id !== id) memory = null;
  const character = web?.find((c) => c.id === id && c.name === name) ?? null;
  const connection = !character
    ? { state: "미확인", error: null }
    : {
        state: character.connected && character.loginState === "ready" ? "연결됨" : "끊김",
        // 서버 파일 경로는 빼고 오류 내용만 남긴다.
        error: character.error ? String(character.error).replace(/^\/\S+?:\d+:\s*/, "") : null,
      };
  const measured = measurement(agent, character?.gameStatus?.latest);
  const activity = {
    kind: activityOf(agent?.phase, agent?.msg),
    phase: agent?.phase ?? null,
    message: agent?.msg ?? null,
    at: num(agent?.at),
  };
  // 상태가 오래되면 지금 무엇을 하는지 모른다.
  if (agent && now - agent.at > staleAgentMs) activity.kind = "미확인";
  const stuckSince = activity.kind === "멈춤" ? since(agent.events, "멈춤") : null;
  const runs = runsOf(memory);
  return scrub({
    key,
    name,
    agentAt: num(agent?.at),
    connection,
    activity,
    measured,
    levelGoal: num(agent?.levels?.goal),
    region: agent?.region ?? null,
    training: trainingOf(agent, memory, measured, now),
    hunt: huntPlan(agent, memory, now),
    nextRegion: nextRegion(agent, measured),
    missions: memory?.missions ?? agent?.missions ?? null,
    runs,
    rates: Object.entries(agent?.rates ?? {})
      .filter(([, r]) => Number.isFinite(r?.xpPerHour))
      .map(([site, r]) => ({ site, xpPerHour: r.xpPerHour, minutes: num(r.minutes) })),
    alerts: alertsOf({ agent, connection, measured, activity, stuckSince, runs, now }),
  });
}
