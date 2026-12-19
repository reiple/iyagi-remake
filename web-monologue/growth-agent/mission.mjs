const prompt = /[^\s][\s\S]*\n\s*\[\d+,\d+,\d+\]/;
const square = /갈수 있는 곳은 [^\n]*승강기[^\n]*게시판/;
const room = /<<[^>]+>>[\s\S]*?\[\d+,\d+,\d+\]/;
export const missionGuide = {
  "1-1":
    "목의축복 · 연희에게 임무를 받아 크레파스로 시작합니다. 서당 곳간에서 목의구슬을 얻은 뒤 연희에게 목의축복을 말하고 곱돌을 받습니다.",
  "1-2":
    "토의축복 · 곱돌을 가지고 새끼호랑이를 찾아갑니다. 모래밭에서 토의구슬을 얻은 뒤 연희에게 토의축복을 말하고 붓을 받습니다.",
  "1-3":
    "금의축복 · 주희에게 붓을 보여 주고 다섯 색을 채웁니다. 화폭을 수리하고 강철도깨비에게서 구슬을 얻은 뒤 연희에게 금의축복과 보상을 말해 핀셋을 받습니다.",
  "1-4":
    "수의축복 · 핀셋으로 해태비늘을 얻어 물의도인을 찾아갑니다. 너구리영을 거쳐 연희에게 수의구슬과 화의축복을 말합니다. 서양 마녀촌 진입 전에 완료를 확인합니다.",
  "1-5":
    "화의축복 · 모종삽으로 나무뿌리 열 곳을 자릅니다. 측백요진을 통과해 측백옥상을 등록한 뒤 산장에서 흑암성제를 잡고 연희에게 화의구슬을 전달합니다. 카타 1층 진입 전에 완료를 확인합니다.",
};

const blessings = ["목", "토", "금", "수", "화"];
const pager = /--계속-- \[\d+%\]/;
const end = /\[\d+,\d+,\d+\]/;

function hasEntry(text, mission, name) {
  const blessing = blessings[Number(mission.at(-1)) - 1];
  return text
    .split("\n")
    .some(
      (line) =>
        line.trim() ===
        "->" + name + "님께서 " + blessing + "의축복을 얻으셨습니다.",
    );
}

// Replay only framed register replies, including interactive searches made by the user.
export function recordMissions(text, name, records) {
  let mission,
    searching = false,
    awaitingName = false;
  for (const block of text.split("\n> ").slice(1)) {
    const split = block.indexOf("\n");
    if (split < 0) break;
    const command = block.slice(0, split).trim();
    const reply = block.slice(split + 1);
    const open = /^임무(1-[1-5])$/.exec(command);
    if (open) {
      mission = reply
        .split("\n")
        .some((line) => line.trim() === "/로그/임무기념비" + open[1])
        ? open[1]
        : null;
      searching = false;
      awaitingName = false;
    } else if (mission && command === "/" && /^\s*\/\s*$/.test(reply)) {
      awaitingName = true;
      continue;
    } else if (mission && awaitingName && command === name) {
      searching = true;
      awaitingName = false;
    } else {
      mission = null;
    }
    if (!mission) continue;
    if (hasEntry(reply, mission, name)) records[mission] = "완료";
    else if (
      searching &&
      /^Pattern not found\s*$/m.test(reply) &&
      records[mission] !== "완료"
    )
      records[mission] = "명단 검색 결과 없음";
  }
}

// 전산학과용 사본(1-1_멸겁화, 1-4_퇴마행이후 등)도 같은 임무다.
export function missionForScript(fileName) {
  return /^(1-[1-4](?:_(?:멸겁화|퇴마행이후))?|1-5_(?:나무뿌리잘라|측백산장))\.scs$/
    .exec(fileName)?.[1]
    .slice(0, 3);
}

// 페이저가 아직 열려 있는지. 검색에 실패해도(Pattern not found) 페이저는 열린 채로 남고, 그 사이
// 서버가 상태 줄([체력,정신력,이동력])을 보낼 수 있어 상태 줄로는 닫혔다고 보지 않는다.
const pagerOpen = /--계속-- \[\d+%\]|Pattern not found|다음페이지는 Enter, 중단은 q/;
const stuck = /다음페이지는 Enter, 중단은 q/;
const afterQ = /\[\d+,\d+,\d+\]|다음페이지는 Enter, 중단은 q/;
const leave = /<<[^>]+>>[\s\S]*?\[\d+,\d+,\d+\]|다음페이지는 Enter, 중단은 q/;
// q로 페이저를 닫는다. "모르는 명령입니다. 다음페이지는 Enter, 중단은 q"가 다시 오면 한 번 더 보낸다.
async function closePager(send) {
  for (let i = 0; i < 2; i++) {
    const reply = await send("q", afterQ);
    if (!stuck.test(reply)) return;
  }
  throw Error("임무기념비 페이저를 닫지 못함");
}
// 기록실에서 밖으로 나와 광장을 확인한다. 페이저에 갇혀 있으면 q로 닫고 다시 나온다.
async function leaveArchive(send) {
  for (let i = 0; i < 2; i++) {
    const reply = await send("밖", leave);
    if (square.test(reply)) return;
    if (!stuck.test(reply)) break;
    await closePager(send);
  }
  throw Error("기록실에서 중앙광장 복귀 미확인");
}

export async function inspectMonument(
  send,
  name,
  records,
  record,
  recheck = {},
) {
  const plaza = await send("봐", room);
  if (!square.test(plaza) || !/갈수 있는 곳은 [^\n]*기록실/.test(plaza))
    throw Error("기록실 출발 위치 미확인");
  const inside = await send("기록실", prompt);
  if (!inside.includes("*임무기념비") || !/갈수 있는 곳은 밖 이다/.test(inside))
    throw Error("기록실 기념비 또는 복귀 출구 미확인");
  // 어디서 멈추든 페이저를 닫고 광장으로 나온다. 임무 하나를 못 읽어도 나머지 결과는 남긴다.
  let open = false,
    failure;
  try {
    for (const mission of Object.keys(missionGuide)) {
      if (records[mission] && !recheck[mission]) continue;
      const first = await send(
        "임무" + mission,
        /--계속-- \[\d+%\]|\[\d+,\d+,\d+\]/,
      );
      open = pager.test(first);
      if (
        !first
          .split("\n")
          .some((line) => line.trim() === "/로그/임무기념비" + mission)
      )
        throw Error("임무기념비 명단 제목 불일치");
      let found = hasEntry(first, mission, name);
      if (open && !found) {
        await send("/", /^\s*\/\s*$/);
        const result = await send(
          name,
          /Pattern not found|--계속-- \[\d+%\]|\[\d+,\d+,\d+\]/,
        );
        found = hasEntry(result, mission, name);
        // 찾았어도 남은 페이지가 있으면, 못 찾았으면 언제나 페이저가 열려 있다.
        open = pagerOpen.test(result) || !end.test(result);
        if (open) {
          await closePager(send);
          open = false;
        }
        if (!found && !result.includes("Pattern not found"))
          throw Error("임무기념비 검색 응답 미확인");
      } else if (open) {
        await closePager(send);
        open = false;
      }
      if (records[mission] !== "완료")
        records[mission] = found ? "완료" : "명단 검색 결과 없음";
      delete recheck[mission];
      record();
    }
  } catch (error) {
    failure = error;
  }
  // 오류로 빠져나와도 페이저와 기록실에 남지 않는다. 페이저가 열렸는지 모르면 밖의 응답으로 알아본다.
  // 정리 실패는 원래 오류를 가리지 않는다.
  try {
    if (open) await closePager(send);
    await leaveArchive(send);
  } catch (error) {
    failure ??= error;
  }
  if (failure) throw failure;
}
