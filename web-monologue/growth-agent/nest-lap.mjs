// 벌레둥지 한 바퀴에서 방 하나를 판단하고 처리하는 규칙. 이동과 전송은 growth.mjs가 맡는다.
import { characterName } from "./character.mjs";

// 소유자가 함께 운영하는 캐릭터(OWN_CHARACTERS, 쉼표로 구분). 자기 이름은 뺀다. 이 이름의 줄은
// 다른 사용자 겹침으로 세지 않는다. 같은 몹을 나눠 치지 않도록 그 방은 공격하지 않고 지나간다.
export const defaultOwn = "전산학과,영문학과,심리학과,국문학과,전자과";
export function ownList(value = defaultOwn, self = characterName) {
  return value
    .split(/[,\s]+/)
    .map((x) => x.trim())
    .filter((x) => x && x !== self);
}
export const ownNames = ownList(process.env.OWN_CHARACTERS ?? defaultOwn);

// 실서버 시험에서 확인한 몹. 이 밖의 이름은 공격하지 않고 지나가며 결과에 남긴다.
export const mobs = ["거대개미", "거대땅벌", "거대나방", "거대사마귀", "거대풍뎅이", "해골귀신"];
// 이름은 띄어쓰기를 무시하고 맞춘다. 실서버 마녀촌은 "검은 염소가 음산한 모습으로 서 있다."처럼
// 몹 이름 가운데를 띄우기도 한다(시험 5번).
const squeeze = (name) => name.replace(/\s+/g, "");
const loose = (name) =>
  [...squeeze(name)].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(" *");
const pattern = (names) =>
  new RegExp(`^(?:\\d+마리의 +)?(?:[가-힣]+ +)*?(${names.map(loose).join("|")})(?:들)?(?:이|가)? `);
const nestMob = pattern(mobs);
const vitals = /\[\d+,\d+,\d+\]/;
// "… 서 있다."와 "나비가 흑룡을 업고 서 있다."는 실서버에서, "공격하고 있다!"는 옛 혼잣말에서
// 확인했다.
const standing = /서 있다\.?$|공격하고 있다/;
const subject = (line) => /^([가-힣A-Za-z0-9]+?)(?:이|가|은|는) /.exec(line)?.[1];
// 사용자 줄은 이름으로 시작한다("나비가 서 있다."). "동양인이면서 초빙되어 온 듯한 흑주술사가 서
// 있다."나 "검은 염소가 …"처럼 꾸미는 말 뒤에 주어가 오는 줄은 몹 설명이라 이름이 없다.
const nameOf = (line) => {
  const who = subject(line);
  return who && !/^\S+ \S+(?:이|가) /.test(line) ? who : null;
};

// 줄이 몹이면 그 이름이다. 사용자가 몹을 치고 있는 줄처럼 다른 주어가 앞에 있으면 몹으로 보지 않는다.
function mobOf(line, mob = nestMob) {
  const found = mob.exec(line);
  if (!found) return null;
  // 몹 설명 속의 "반점이", "몸이", "수없이", "살이" 같은 말은 다른 주어가 아니다(2026-12-25 실서버).
  const before = line
    .slice(0, found[0].lastIndexOf(found[1]))
    .replace(/(?:반점이|몸이|이빨이|골격이|수없이|살이|기운이|해골이) /g, "");
  if (/(?:이|가) /.test(before)) return null;
  return !/공격하고 있다/.test(line) || line.includes("당신을") ? squeeze(found[1]) : null;
}

// 방 화면에서 출구 안내와 상태 줄 사이의 사람·몹·물건 줄을 가린다. 물건 줄은 *로 시작한다.
// users와 strange가 모두 비어 있을 때만 공격해도 된다. names는 공격할 몹 이름이고 기본은 벌레둥지다.
// 마녀촌처럼 몹 종류에 따라 기술을 바꾸는 곳을 위해 본 몹 이름을 found에 남긴다.
// known은 그 회차에 이미 싸운 몹 이름이다. 공격 목록이나 known의 이름이 주어인 줄은 사용자로
// 세지 않는다. 사용자로 본 줄 원문은 userLines에 남긴다.
export function readView(reply, names, known = [], own = ownNames) {
  const mob = names ? pattern(names) : nestMob;
  const isMob = (line) => !!mobOf(line, mob);
  const roster = [...(names ?? mobs), ...known];
  const byMob = (line) =>
    roster.some((name) => new RegExp(`(?:^| )${loose(name)}(?:들)?(?:이|가) `).test(line));
  // 이름으로 시작하는 줄만 사용자로 센다. 그렇지 않으면 false다.
  const user = (line) => {
    const who = nameOf(line);
    if (!who) return false;
    // 우리 캐릭터는 사용자 겹침에 세지 않고 따로 남긴다.
    if (own.includes(who)) {
      if (!view.own.includes(who)) view.own.push(who);
      view.ownLines.push(line.slice(0, 120));
      return true;
    }
    view.users.push(who);
    view.userLines.push(line.slice(0, 120));
    return true;
  };
  // 화면은 마지막 제목(<<)부터다. 마녀촌 가는 숲 방처럼 제목이 없으면 마지막 출구 줄 앞의
  // 상태 줄 뒤부터 본다.
  const exit = reply.lastIndexOf("출구는 ");
  const before = exit < 0 ? -1 : [...reply.slice(0, exit).matchAll(/\[\d+,\d+,\d+\]/g)].at(-1);
  const from = Math.max(
    0,
    reply.lastIndexOf("<<"),
    before && before !== -1 ? before.index + before[0].length : 0,
  );
  const block = reply.slice(from);
  // 상태 줄 뒤에는 다음 출력이 줄을 바꾸지 않고 이어지기도 한다.
  const end = vitals.exec(block)?.index ?? block.length;
  const lines = block.slice(0, end).split("\n");
  const last = lines.findLastIndex((line) => /출구는 |갈수 있는 곳은 /.test(line));
  const ownLine = (line) => {
    const who = own.find((name) => new RegExp(`^${name}(?:이|가|은|는|의|을|를|도)? `).test(line));
    if (!who) return false;
    if (!view.own.includes(who)) view.own.push(who);
    view.ownLines.push(line.slice(0, 120));
    return true;
  };
  const view = {
    users: [],
    userLines: [],
    own: [],
    ownLines: [],
    strange: [],
    mob: false,
    attacked: false,
    ...(names && { found: [] }),
  };
  for (const raw of last < 0 ? [] : lines.slice(last + 1)) {
    const line = raw.trim();
    // 출구 옆의 나침반 그림(".|.", "...")처럼 글자가 없는 줄은 건너뛴다.
    if (!/[가-힣A-Za-z0-9]/.test(line) || line.startsWith("*")) continue;
    // "8개의 천공의방열쇠", "구멍"처럼 문장이 아닌 줄은 물건이나 출구라 무시한다(2026-12-19
    // 실서버 마녀촌). 사람과 몹의 줄은 "…다."로 끝난다.
    if (!/[다요][.!]?$/.test(line)) continue;
    // 우리 캐릭터(OWN_CHARACTERS)의 줄은 몹이나 모르는 대상이 아니다. "영문학과가 헤드리스를
    // 공격하고 있다!"도 몹 줄로 읽지 않는다. "당신"이 들어간 줄은 내 상태나 싸움 줄이다.
    if (ownLine(line)) continue;
    // "…이 당신을 공격하고 있다"는 먼저 덤빈 몹이라 아래에서 따로 본다.
    if (line.includes("당신") && !/당신을 [^\n]*공격/.test(line)) continue;
    const name = mobOf(line, mob);
    if (name) {
      view.mob = true;
      if (view.found && !view.found.includes(name)) view.found.push(name);
    } else if (!(standing.test(line) && !line.includes("당신을") && !byMob(line) && user(line))) {
      // "…이 당신을 공격하고 있다"는 사용자가 아니라 먼저 덤빈 모르는 몹이다.
      if (/당신을 [^\n]*공격하고 있다/.test(line)) view.attacked = true;
      view.strange.push(line.slice(0, 120));
    }
  }
  // 화면을 그린 뒤 들어온 사용자.
  for (const raw of block.slice(end).split("\n")) {
    const line = raw.replace(/\[\d+,\d+,\d+\]/g, "").trim();
    if (!/도착\s*했습니다/.test(line)) continue;
    if (ownLine(line)) continue;
    if (isMob(line)) continue;
    // 방 화면에 몹 설명으로 나온 모르는 이름이 다시 들어온 것이면 사용자로 세지 않는다.
    const who = subject(line);
    if (who && view.strange.some((seen) => new RegExp(`(?:^| )${loose(who)}(?:이|가) `).test(seen)))
      continue;
    // 돌아다니는 몹이 들어온 줄도 사용자가 아니다.
    if (byMob(line)) continue;
    user(line);
  }
  // 먼저 덤빈 몹의 문구는 방 이름보다 앞에 나오기도 한다.
  view.attacked ||= attackedBy(reply, [...view.users, ...view.own]);
  if (view.attacked) view.strange = view.strange.filter((line) => !/당신을 .*공격한다/.test(line));
  return view;
}
export function attackedBy(text, users = []) {
  return text
    .split("\n")
    .some(
      (line) =>
        /당신을 [^\n]*공격한다/.test(line) && !users.some((name) => line.includes(name)),
    );
}

// 한 방에서 이어서 잡는 횟수. 몹이 계속 다시 나와도 한 방에 머물지 않는다.
const maxFights = 10;
// 공격할 때마다 방을 다시 보고, 사용자나 모르는 줄이 있으면 새로 공격하지 않는다.
// 비켜 간 이유가 된 화면을 돌려주며, 비키지 않았으면 null이다.
// read는 다시 본 방 화면을 읽는다. 마녀촌처럼 몹 이름이 다른 곳이 넘긴다.
export async function clearRoom({ look, strike, fight, stop, read = readView }, view) {
  let unclear = 0;
  for (let n = 0; n < maxFights && !stop(); n++) {
    if (view.attacked) await fight(view);
    // 우리 캐릭터만 있는 방은 그냥 사냥한다.
    else if (view.users.length || view.strange.length) return view;
    else if (!view.mob) return null;
    else {
      const reply = await strike();
      if (/귀신이 없습니|공격할수 없습니/.test(reply)) return null;
      if (reply) await fight(view);
      else if (++unclear === 2) return null;
    }
    if (stop()) return null;
    view = read(await look());
  }
  return null;
}

// 실서버에서 땅속은 한 칸에 이동력 50이 들었다.
export const stepCost = 50;
// 이만큼 연달아 사용자를 만나면 같은 방향으로 도는 것으로 보고 일찍 돌아온다.
export const maxCrowded = 3;
// 실서버에서 90초에 24→216(최대치의 30%)이었다. 바닥에서 80%까지 약 4분이다.
export const restLimitMs = 8 * 60_000;
export const restTotalMs = 40 * 60_000;
const restTarget = 0.8;
// 웹 모노로그가 1분마다 조회하므로 보통은 명령 없이 이동력을 알 수 있다. 조회가 없을 때만
// 이 간격으로 한 번 확인한다.
const quietMs = 90_000;

// 다음 칸과 땅속 첫 방까지 빠져나올 몫. 먼 방에서도 최대치의 절반이면 떠난다.
export const movementNeed = (steps, max) =>
  Math.min(stepCost * (1 + steps), Math.floor(max / 2));

// 이동력이 찰 때까지 같은 방에서 기다린다. read는 새 출력에서 이동력과 공격 여부를 읽는다.
// 공격받으면 "attacked", 제한 시간을 넘기면 "limit", 다 쉬었으면 "ready"다.
export async function rest({ read, ask, tell, pause }, trial, limit) {
  const began = Date.now();
  const target = Math.floor(trial.maxMovement * restTarget);
  let heard = began;
  try {
    while (trial.movement < target) {
      if (Date.now() - began >= limit) return "limit";
      tell(`이동력 회복 대기 · ${trial.movement}/${target}`);
      await pause(3000);
      const now = await read();
      if (now.attacked) return "attacked";
      if (now.heard) heard = Date.now();
      else if (Date.now() - heard >= quietMs) {
        await ask();
        heard = Date.now();
      }
    }
    return "ready";
  } finally {
    trial.restMs = (trial.restMs ?? 0) + Date.now() - began;
  }
}
