// 수련 경로를 흉내 내는 가짜 게임. 실제 서버나 웹 모노로그에는 접속하지 않는다.
// 체질개선소와 지하1층의 제목·출구 형식은 tests/ui-test.mjs와 src/room.ts를 따른다.
// 학원 안쪽 방과 접수계의 제목은 저장소에 기록이 없어 시험용으로 지은 이름이다.
import fs from "node:fs";
import http from "node:http";
import timers from "node:timers/promises";
import { syncBuiltinESMExports } from "node:module";

// 같은 문장이 되풀이돼도 출력 위치를 구분하도록 체력 숫자를 바꾼다.
let hp = 10000;
const prompt = () => `\n[${hp++},7900,773] `;
const titled = (title, exits, ways, extra = "", about = "시험용 설명이다.") =>
  `\t\t${title}\n   ${about}\n` +
  (ways ? `-O- 출구는 ${ways} 쪽으로 길게 이어져 있다.\n` : "") +
  (exits ? `...   갈수 있는 곳은 ${exits} 이다.\n` : "") +
  extra;
const people = { 체질개선소: "구루", 수련장: "준후" };
export const rooms = {
  광장: ["광 장", "놀이터 승강기 시작점 게시판 기록실", "동 서 남 북"],
  "접수계 앞": ["시험 남쪽길", "직업변환실 접수계", "북"],
  접수계: ["시험 접수계", "밖"],
  승강기: ["승강기", "지하1층 1층 2층 3층 4층"],
  지하1층: ["주건물지하1층", "승강기 능력교체소 체질개선소"],
  체질개선소: ["체질개선소", "밖"],
  "4층": ["주건물4층", "승강기 주술학원", "동"],
  주술학원: ["시험 학원", "밖", "북"],
  "수련장 앞": ["시험 복도", "", "남 북", "북쪽으로 수련장이 보인다.\n"],
  수련장: ["시험 수련장", "", "남"],
  낯선방: ["치료실", "밖"],
  // 은행 길의 제목·출구·설명은 2026-12-26 실서버 원문이다.
  "3층": ["3층로비", "승강기 카톨릭학원 불법강론장 초능력학원", "동 서"],
  "3층 서쪽": ["공공건물3층", "승강기 은행 방송실", "동"],
  은행: ["은\t행", "밖", "", "", "은행이다. 돈을 입출금할수 있는 입출금기와 송금할수 있는 송금기가 보인다."],
};
export const moves = {
  광장: { 남: "접수계 앞", 승강기: "승강기" },
  "접수계 앞": { 접수계: "접수계", 북: "광장" },
  접수계: { 밖: "접수계 앞" },
  승강기: { "1층": "광장", 지하1층: "지하1층", "3층": "3층", "4층": "4층" },
  "3층": { 승강기: "승강기", 서: "3층 서쪽" },
  "3층 서쪽": { 동: "3층", 은행: "은행" },
  은행: { 밖: "3층 서쪽" },
  지하1층: { 승강기: "승강기", 체질개선소: "체질개선소" },
  체질개선소: { 밖: "지하1층" },
  "4층": { 승강기: "승강기", 주술학원: "주술학원" },
  주술학원: { 밖: "4층", 북: "수련장 앞" },
  "수련장 앞": { 남: "주술학원", 북: "수련장" },
  수련장: { 남: "수련장 앞" },
  낯선방: { 밖: "광장" },
};
// 폐가촌에서 광장까지의 복귀 길. 명령마다 다음 방의 식별 문구를 돌려준다.
const homeRoute = [
  ["봐", "<< 갈림길 >>\n-O- 출구는 동 서 남 쪽"],
  ["서", "출구는 동 서 북 쪽"],
  ["서", "초가집 입구"],
  ["서", "폐가촌 입구"],
  ["남", "오솔길"],
  ["남", "갈수 있는 곳은 아래"],
  ["아래", "갈수 있는 곳은 위"],
  ["북", "오솔길"],
  ["서", "오솔길"],
  ["북", "갈래길"],
  ["서", "커다란 나무 아래"],
  ["서", "경계선"],
  ["북", "부서진 주택가"],
  ["북", "갈수 있는 곳은 광장"],
  ["광장", "갈수 있는 곳은 나가는길"],
  ["남", null],
];
const full =
  "[ 전산학과 ]\n( 포만감 : 80 )\n| 체 력 | 100 / 100 |\n| 정신력 | 100 / 100 |\n| 이동력 | 100 / 100 |\n" +
  "| 힘 | 20 | 민첩성 | 80 | 인 내 | 60 |\n| 지 능 | 79 | 정확도 | 60 | 다리힘 | 48 |\n| 레 벨 | 39 | 등 급 | 화전자 |\n";

// absent: 안내 NPC가 처음 몇 번의 방 출력에서 보이지 않는지.
// train: 능력치 수련 명령에 대한 응답을 바꾼다.
export function game({ room = "광장", absent = {}, train, combat } = {}) {
  const left = { ...absent };
  const state = { room, sent: [], step: room === "사냥터" ? 0 : -1 };
  const stats = { 힘: 20, 민첩성: 80, 지능: 79, 인내: 60, 정확도: 60, 다리힘: 48 };
  let skill = 39,
    xp = 100000,
    spirit = 1200;
  const look = () => {
    const npc = people[state.room];
    const here = npc && !(left[npc]-- > 0);
    return (
      titled(...rooms[state.room]) + (here ? `${npc}가 서 있다.\n` : "") + prompt()
    );
  };
  state.show = look;
  state.reply = (cmd) => {
    state.sent.push(cmd);
    if (state.step >= 0) {
      const [expected, text] = homeRoute[state.step++] ?? [];
      if (cmd !== expected) throw Error(`복귀 길 오류 ${cmd}`);
      if (text) return text + prompt();
      state.step = -1;
      state.room = "광장";
      return look();
    }
    if (cmd === "봐") return look();
    if (cmd === "점수") return full + prompt();
    // 완전한 엑토스탭을 들고 있다.
    if (cmd === "나 봐")
      return "당신이 사용하고 있는 물품:\n[오른손] : 축복받은 엑토스탭.\n" + prompt();
    if (cmd === "엑토스탭 봐") return "현재  강도 : 엑토스탭은 완전한 상태입니다." + prompt();
    if (cmd === "소지품")
      return `영 기 : ${spirit}\n500000개의 동전\n물품의 무게${prompt()}`;
    if (cmd === "접수" && state.room === "접수계") {
      spirit = 0;
      return "동전으로 보상" + prompt();
    }
    if (cmd === "수련도" && people[state.room]) {
      const rows =
        state.room === "체질개선소"
          ? Object.entries(stats)
          : [["오행술", skill], ["부적술", 0]];
      return (
        `당신이 가진 경험치 : ${xp}\n` +
        rows.map(([k, v]) => `${k} : ${v} 1000 100\n`).join("") +
        prompt()
      );
    }
    if (cmd === "잔고" && state.room === "은행")
      return "당신의 잔고 :\n        현금 : 0원\n        CD (5억원짜리) : 0구좌\n        에너지볼 : 0개\n        " + prompt();
    const name = cmd.replace(/ 수련$/, "");
    if (name !== cmd && people[state.room]) {
      if (train !== undefined) return train;
      if (name === "오행술") skill++;
      else stats[name]++;
      xp -= 1000;
      return `${name}을 수련하였습니다.${prompt()}`;
    }
    const next = moves[state.room]?.[cmd];
    if (next && combat)
      return `전투중엔 움직일수 없습니다!${prompt()}당신을 공격한다`;
    if (!next) return "모르는 명령" + prompt();
    state.room = next;
    return look();
  };
  return state;
}

// `node --import training.fixture.mjs growth.mjs`로 본체 반복문을 시험한다.
// fetch를 통째로 바꾸고 대기는 시계만 앞으로 돌린다.
if (process.env.TRAINING_SCENARIO) {
  // process.exit 전에 결과가 다 나가도록 동기로 쓴다. Linux의 stdout 파이프는 비동기라 잘린다.
  process.stdout._handle?.setBlocking(true);
  let { world, laps = 0, minutes } = JSON.parse(process.env.TRAINING_SCENARIO);
  const state = game(world);
  const began = Date.now();
  let skipped = 0,
    token = "stop-1",
    runs = 0,
    lap = 1,
    scriptState = laps ? "running" : "stopped",
    text = "x".repeat(2100) + "\n이전 기록\n";
  const now = () => began + skipped;
  Date.now = now;
  const finish = () => {
    console.log(
      "RESULT " + JSON.stringify({ sent: state.sent, room: state.room, runs }),
    );
    process.exit(0);
  };
  const lapEnd = () => {
    text +=
      `\n당신 : ${lap}회차 122/122 사냥중\n당신 : 평타사냥 v1.0 ${lap}회차 완료 ${++lap}회차 시작 10초간 대기\n`;
    laps--;
  };
  let lapAt = now() + 8000;
  timers.setTimeout = async (ms) => {
    skipped += ms;
    if (scriptState === "running" && now() >= lapAt) {
      if (laps > 0) lapEnd();
      else text += "\n싸움이 끝났습니다.\n";
      lapAt = now() + 60000;
    }
    if (skipped > minutes * 60000) finish();
    await new Promise(setImmediate);
  };
  const chat = { on: () => chat, listen: () => chat };
  http.createServer = () => chat;
  const write = fs.writeFileSync;
  fs.writeFileSync = (path, ...rest) => {
    if (path !== "/tmp/status.json") write(path, ...rest);
  };
  syncBuiltinESMExports();
  const character = () => ({
    id: "2a0974e5-28c8-4d74-8ea1-e1e4f9ab8729",
    name: "전산학과",
    connected: true,
    loginState: "ready",
    connectionGeneration: 1,
    fileName: "(50)폐가촌_구리마녀제외.scs",
    scriptState,
    scriptToken: token,
    gameStatus: {
      state: "ok",
      latest: {
        name: "전산학과",
        scriptState: "running",
        observedAt: new Date(now()).toISOString(),
        experience: 100000,
        level: 39,
        fullness: 80,
        hp: { current: 100, max: 100 },
        mp: { current: 100, max: 100 },
        movement: { current: 100, max: 100 },
        stats: {
          agility: 80,
          intelligence: 79,
          endurance: 60,
          accuracy: 60,
          legStrength: 48,
          strength: 20,
        },
      },
    },
  });
  globalThis.fetch = async (url, options) => {
    const body = options?.body && JSON.parse(options.body);
    const action = url.split("/").at(-1);
    if (body?.scriptToken && body.scriptToken !== token)
      return new Response("{}", { status: 409 });
    if (action === "output") return Response.json({ character: character(), text });
    if (action === "scripts")
      return Response.json({
        scripts: [
          { id: "평타사냥V1.0/평타사냥/(50)폐가촌_구리마녀제외.scs" },
        ],
      });
    if (action === "stop") {
      scriptState = "stopped";
      token = "stop-" + (runs + 2);
      if (state.step < 0) {
        state.step = 0;
        state.room = "사냥터";
      }
      return Response.json({ scriptToken: token });
    }
    if (action === "run") {
      if (state.room !== "광장") throw Error("광장 밖에서 사냥 시작");
      runs++;
      token = "run-" + runs;
      scriptState = "running";
      lapAt = now() + 1000;
      state.sent.push("사냥 시작");
      return Response.json({});
    }
    if (action !== "send") throw Error("예상하지 못한 요청 " + url);
    text += `\n> ${body.text}\n${state.reply(body.text)}`;
    return Response.json({ ok: true });
  };
}
