// 광장, 산촌 길, 묘지를 흉내 내는 가짜 게임. 실제 서버나 웹 모노로그에는 접속하지 않는다.
// 길은 원본 SCS의 방목록을 따른다. 13~41번 방과 벌레굴 입구는 2026-12-16 실서버 기록과 같고,
// 나머지 방 이름과 무덤귀신은 시험용으로 지었다. 42번부터의 배치는 확인되지 않았다.
import fs from "node:fs";
import http from "node:http";
import timers from "node:timers/promises";
import { syncBuiltinESMExports } from "node:module";
import { cata1, cata2, graveyard, nest, ruin, summit, witch, zones } from "./routes.mjs";
import { Chart, den } from "./graveyard-map.mjs";
import { seen as witchSeen } from "./witch-map.mjs";
import { rooms as town, moves as townMoves } from "./training.fixture.mjs";
import { characterId, characterName as who } from "./character.mjs";

const back = { 북: "남", 남: "북", 서: "동", 동: "서", 나가는길: "광장" };
const order = ["동", "서", "남", "북"];
const lampPitch = "호롱불장수 : 어두운 밤에도 다닐 수 있는 호롱불 안사시려우?\n";
const bundles = (script) =>
  [
    ...fs
      .readFileSync(new URL("../OLD-UTF8/" + script, import.meta.url), "utf8")
      .matchAll(/방목록\[\d+\] = "([^"]+)"/g),
  ].map((m) => m[1].split("|"));
export const lapRoute = bundles(graveyard);
export const nestRoute = bundles(nest);
// 종합매뉴얼.chm의 벌레둥지 지도. 방 이름 뒤는 방향과 이웃이며 화살표가 있는 길은 한쪽에만
// 적었다. 5번의 동쪽과 16번의 서쪽은 지도에 방향 이름이 없어 짐작한 것이다.
const burrow = `1 벌레둥지입구 북2|2 벌레둥지 남1 동3 서14|3 벌레둥지 서2 북4 동13|4 벌레둥지 남3 북5
5 벌레둥지 남4 서6 동11|6 벌레둥지 동5 북7|7 벌레둥지 남6 북8|8 벌레둥지의숨은방 동9 서19
9 벌레둥지의숨은방 서8 동10|10 벌레둥지의안 서9 남11|11 벌레둥지 북10 남12|12 벌레둥지의안 북11 남13
13 벌레둥지의안 서3|14 벌레둥지 동2 북15 서24|15 벌레둥지 남14 북16|16 벌레둥지 남15 동17 서22
17 벌레둥지 서16 북18|18 벌레둥지 남17 북19|19 벌레둥지의숨은방 동8 서20|20 벌레둥지의숨은방 동19 서21
21 벌레둥지의안 동20 남22|22 벌레둥지 북21 남23|23 벌레둥지의안 북22 남24|24 벌레둥지의안 동14`;

// options
//   brokenRoad: 가는 길의 이 칸 다음에 이어지는 출구가 없다.
//   roadFight: 가는 길의 이 칸에 처음 도착하면 전투가 걸려 이동이 거절된다.
//   strangeEnd: 회차 마지막 방이 가는 길의 끝이나 1번 방과 다르다. endAtGate: 묘지 입구다.
//   oneWay: 이 번호의 방에는 온 방향으로 돌아가는 출구가 없다.
//   echo: 같은 응답이 되풀이되면 출력이 똑같아 새로 온 부분을 가릴 수 없다.
//   denMob: 벌레굴 입구에 왕역귀가 있다. tough: { at, casts } 그 번호의 방 몹은 오래 걸린다.
//     tough의 at 대신 room으로 방 이름을 지정할 수 있다.
//   fleeFail: 처음 n번의 도망은 덜미를 잡혀 실패한다. fleeDown이 false면 땅속 도망을 모른다.
//   sealed: "방 방향" 벌레둥지의 이 출구가 보이지 않는다. burrowTitles: { 방: 이름 } 이름을 바꾼다.
//   visitors: { 방: 줄 } 그 방에 다른 사용자나 물건 등이 보인다. follow: 들어가는 둥지 방마다 있다.
//   joins: 둥지의 이 방에서 공격을 시작하면 다른 사용자가 들어와 같은 몹을 친다. joinsLine이면
//     그 줄이 보인다.
//   fleeAmbush: 도망가서 닿은 방이 이 중 하나면 몹이 먼저 덤빈다.
//   ambush: 둥지의 이 방들에서는 몹이 먼저 덤빈다. empty: 둥지에 몹이 없다.
//   regen: 이동력이 11초마다 차는 양. stepCost: 둥지 안에서 한 칸에 드는 이동력(에이전트 시험은 50).
//   hurtAt: 회차의 이 이동 뒤부터 체력이 낮다. hurtOnce면 한 번만 낮아진다. heal이면 사냥을 멈춘 동안 회복한다.
//   absent: { 구루: n } 처음 n번은 안내 NPC가 보이지 않는다. lessonReply: 수련 명령의 응답.
//   start: 처음 상태에서 바꿀 값. realCost: 수련 비용을 실측값에 맞춘다.
//   wearDrain: 광장에서 처음 소지품을 볼 때 정신력이 이 값이 된다. wearStarve면 그 뒤 정신력이 차지 않는다.
//   master: 주술학원 수련도에 기술이 "마스터"로 나온다. skillList: 기술 명령에 기술 수련도를 보인다.
//   respawn: 광장에 돌아오면 둥지 몹이 다시 난다(혼잣말 없이 둥지만 도는 NEST_MAIN 시험).
//   deathAt: 이 이동에서 치료소로 옮겨진다. needTraining: 이 이동부터 지능이 하나 모자라다.
//   마녀촌: witchMobs { 방: 몹 } 그 방의 몹을 바꾼다(기본은 좀비와 흑마법사가 번갈아). noAssist면
//     삼매신수를 모른다. recallFail: 처음 n번의 오번은 아무 일도 없다. unwear: 오번 한 번 뒤
//     십이지번이 풀린다. witchSealed: "방 방향" 마녀촌 길의 이 출구가 보이지 않는다.
//     witchHit { at, hp, casts }: 마녀촌 안 이 이동 뒤 처음 친 몹에게 맞아 체력이 hp가 되고 casts번 버틴다.
//     witchHurtAt: 마녀촌 안의 이 이동 뒤 체력이 낮다(witchHurtHp, 기본 1200). koreaView: 한국이동 응답에 방 화면이 온다(기본은
//     서양이동처럼 한 줄뿐). koreaTo: 숲속의 공터에서 한국이동으로
//     가는 방(기본 광장 서쪽). forestBite: 마녀촌 길의 이 번호 방에 처음 들어가면 흡혈박쥐가 덤빈다.
//     roadHurtAt: 마녀촌 길의 이 번호 방에 들어가면 체력이 낮다. grabOnLeave { 방: 몹 } 그 방을
//     처음 떠나려 하면 그 몹이 덤빈다. lampSeller: 이 방에 호롱불장수가 있다. lampPoor면 돈이 모자란다.
//     lampSellerChatter면 장수의 외침이 소지품과 더블백 응답에도 섞인다. lampItemLine은 소지품의 호롱불 줄을 바꾼다.
//     lampSellerChatter가 "afterPrompt"면 상태 표시 바로 뒤 같은 줄에 외침이 붙는다.
//     darkRoom: 이 방(또는 방 목록)은 불을 켜기 전까지 어둡다. darkAlways면 켜도 어둡다. start.lamp: 호롱불을 갖고 시작한다.
//     start.torch: 관솔불을 갖고 시작하며 값은 남은 횟수다. torchBurnAt: 마녀촌 안 이 이동에서 관솔불이 다 탄다. torchOutAt이면 꺼지기만 한다.
//     start.fullness가 0이고 weak면 먹기 전까지 "굶주린 나머지"로 이동이 거절된다.
//   배고픔: starve { at } 둥지 안 이 이동에서 포만감 0, 정신력 100이 되고 먹기 전까지 정신력이
//     차지 않으며 멸겁화는 "정신력이 모자라"로 거절된다. doubleBag { 음식: 개수 } 더블백에 든 음식.
//     foodSize: 닭고기·개떡 하나의 포만감(기본 10).
//   오래 버티는 싸움(witchHit)이나 붙잡힌 싸움(grabOnLeave)이 시작된 뒤의 피해와 응답. cmd는 명령의 끝부분, nth는 그 뒤 몇 번째 전송인지다(기본 1).
//     fightHits [{ cmd, nth, ms, hit, query }]: 그 전송 ms 뒤에 싸우는 중이면 hit만큼 맞고 상태 줄이 온다.
//     query면 바로 뒤에 웹 모노로그의 점수·경험치 조회가 이어진다.
//     bakkasHit { ms, hit }: 첫 박카스를 마시고 ms 뒤에 몹이 덤벼 hit만큼 맞는다.
//     squareLine: 사냥을 떠나기 전 광장의 모든 응답 앞에 이 줄이 온다.
//     squareTrim: 서쪽 회차가 광장을 떠나기 직전, 보관한 출력이 끝의 이 글자 수만 남는다.
//     inject [{ cmd, nth, ms, text, hp, keep }]: 그 전송 ms 뒤에 text가 그대로 온다. hp면 체력이 그 값이 되고,
//     keep이면 그 전에 보관한 출력이 끝의 이 글자 수만 남는다.
//       타이머로 예약하며 실제로 맞은 시각과 체력을 결과의 damage에 남긴다. 체력이 다하면 치료소로 간다.
//     fightReply [{ cmd, nth, ms, executed }]: 그 전송의 응답이 ms 뒤에 온다. ms가 없으면 오지 않고,
//       executed가 false면 실행도 되지 않는다.
export function build({
  brokenRoad,
  strangeEnd,
  endAtGate,
  oneWay = [],
  sealed,
  burrowTitles = {},
  witchSealed,
  koreaTo,
  koreaView,
} = {}) {
  const rooms = {
    광장: {
      title: "광 장",
      exits: { 동: "식당 앞", 남: "접수계 앞" },
      extra: ["승강기", "게시판"],
      go: townMoves.광장,
    },
    "식당 앞": {
      title: "식당 앞",
      exits: { 서: "광장", 동: "상가" },
      extra: ["식당가"],
      go: { 식당가: "식당가" },
    },
    상가: { title: "상가", exits: { 서: "식당 앞" }, extra: ["승강기", "클래식카페"], go: { 클래식카페: "클래식카페" } },
    클래식카페: { title: "클래식카페", exits: {}, extra: ["밖"], go: { 밖: "상가" } },
    식당가: {
      title: "식당가",
      exits: { 북: "식당 앞" },
      extra: ["한식집"],
      go: { 한식집: "한식집" },
    },
    한식집: { title: "한식집", exits: {}, extra: ["밖"], go: { 밖: "식당가" } },
    시작점: { title: "시작점", exits: { 남: "시작점" }, extra: ["광장"] },
    치료소: { title: "치료소", clinic: true, exits: {}, extra: ["밖"] },
    "치료소 앞": { title: "병원 앞", exits: { 동: "광장" }, extra: ["치료소"] },
  };
  for (const [name, [title, extra, ways, note]] of Object.entries(town)) {
    if (name === "광장" || name === "낯선방") continue;
    rooms[name] = {
      title,
      note,
      exits: Object.fromEntries(
        (ways ?? "").split(" ").filter(Boolean).map((dir) => [dir, name]),
      ),
      extra: extra.split(" ").filter(Boolean),
      go: townMoves[name],
    };
  }
  // 이 가짜 게임은 방 설명을 내지 않아, 은행을 알아보는 "입출금기"를 제목에 둔다.
  rooms["은행"].title = "입출금기";
  const join = (from, dir, to) => {
    rooms[from].exits[dir] = to;
    rooms[to].exits[back[dir]] = from;
  };
  const road = (name, dirs) => {
    let at = "광장";
    const nodes = [at];
    for (const [i, dir] of dirs.entries()) {
      let to = rooms[at].exits[dir];
      if (!to) {
        to = `${name} ${i + 1}`;
        rooms[to] = { title: name + "길", exits: {}, extra: [] };
        join(at, dir, to);
      }
      nodes.push((at = to));
    }
    return nodes;
  };
  const summitRoad = road("산촌", zones[summit].outward);
  const graveRoad = road("묘지", lapRoute[0]);
  const { keys } = new Chart();
  for (let n = 13; n < 17; n++) rooms[graveRoad[n]].title = keys[n].split("/")[0];
  const moves = lapRoute.slice(1).flat();
  const gate = graveRoad.at(-1);
  const at = { "0,0": gate };
  const lapRooms = [...graveRoad];
  const recorded = { [gate]: [keys[17], 0, 0] };
  let x = 0,
    y = 0,
    here = gate;
  for (const [i, dir] of moves.entries()) {
    x += (dir === "동") - (dir === "서");
    y += (dir === "북") - (dir === "남");
    let to = at[x + "," + y];
    if (i === moves.length - 1 && (strangeEnd || endAtGate)) {
      to = endAtGate ? gate : "외딴 봉분";
      rooms[to] ??= { title: to, exits: {}, extra: [] };
    } else if (!to) {
      to = at[x + "," + y] = `봉분 ${x},${y}`;
      rooms[to] = { title: "공동묘지", exits: {}, extra: [] };
    }
    if (keys[18 + i]) recorded[to] = [keys[18 + i], x, y];
    join(here, dir, to);
    lapRooms.push(to);
    here = to;
  }
  rooms[den] = { title: "", exits: {}, extra: [] };
  at["-3,0"] = den;
  recorded[den] = [keys[den], -3, 0];
  // 기록된 방은 출구까지 똑같이 맞춘다. 가 보지 않은 출구는 빈터로 이어진다.
  for (const [name, [key, x, y]] of Object.entries(recorded)) {
    const [title, ways, extra] = key.split("/");
    const exits = {};
    for (const dir of ways.split(" ")) {
      const spot = `${x + (dir === "동") - (dir === "서")},${y + (dir === "북") - (dir === "남")}`;
      exits[dir] = rooms[name].exits[dir] ?? at[spot];
      if (!exits[dir]) {
        exits[dir] = at[spot] = "빈터 " + spot;
        rooms[exits[dir]] = { title: "빈터", exits: {}, extra: [] };
      }
      if (exits[dir].startsWith("빈터")) rooms[exits[dir]].exits[back[dir]] = name;
    }
    rooms[name] = { title, exits, extra: extra ? extra.split(" ") : [] };
  }
  // 마녀촌 가는 길(1~25번 방)은 2026-12-19 실서버 기록(witch-map.mjs의 seen)과 같다. 광장 서쪽
  // 방(광 장)에서 서양이동으로 숲속의 공터에 가고, 제목 줄 없이 설명만 있는 숲 방 20곳을 지나
  // 샛길로 마녀촌 입구, 마녀촌으로 숲으로 가는길에 닿는다. 원본 길에 없는 출구는 숲 속 막다른
  // 방으로 이어진다. 마녀촌 안의 배치와 이름은 시험용으로 지었고, 원본 방목록을 격자로 따라
  // 만든다. 한 바퀴의 끝은 원본처럼 숲으로 가는길로 돌아온다.
  const woods = {
    침엽수림: "하늘을 찌를 듯 빽빽하게 솟아있는 침엽수림이다.",
    바위언덕: "나지막한 동산 같은 바위언덕이다.",
    숲속: "울창하게 우거져 햇빛마저 들어오지 않는 숲 속이다.",
  };
  // 실서버 제목은 "광"과 "장" 사이가 탭이다.
  rooms["광장 서쪽"] = { title: "광\t장", exits: {}, extra: ["치료소"], note: "*서양전송기\n" };
  join("광장", "서", "광장 서쪽");
  const witchRooms = ["광장", "광장 서쪽"];
  const { outward: westward, loop: witchLoop } = zones[witch];
  let dead = 0;
  // 실서버의 출구에 맞게 원본 길에 없는 출구를 막다른 숲 방으로 잇는다.
  const fill = (name, ways) => {
    for (const dir of ways.split(" "))
      if (!rooms[name].exits[dir]) {
        const end = "숲 끝 " + ++dead;
        rooms[end] = { title: woods.숲속, untitled: true, exits: {}, extra: [] };
        join(name, dir, end);
      }
  };
  const place = (name, room) => {
    rooms[name] ??= { exits: {}, extra: [], ...room };
    witchRooms.push(name);
    return name;
  };
  place("숲속의 공터", {
    title: "숲속의 공터",
    note: "*한국전송기 *안내판\n이반교수가 서 있다.\n순돌이가 서 있다.\n",
  });
  rooms["광장 서쪽"].go = { 서양이동: "숲속의 공터" };
  rooms["광장 서쪽"].say = { 서양이동: "특수한 힘에 의하여 당신은 서양지역으로 옮겨 집니다.\n" };
  rooms["숲속의 공터"].go = { 한국이동: koreaTo ?? "광장 서쪽" };
  // 실서버의 서양이동은 방 화면 없이 이 한 줄과 상태 줄만 온다. 한국이동은 확인하지 못해
  // 기본은 같은 모양으로 두고, koreaView면 도착한 방 화면까지 보인다.
  rooms["숲속의 공터"].say = { 한국이동: "특수한 힘에 의하여 당신은 한국지역으로 옮겨 집니다.\n" };
  rooms["광장 서쪽"].quiet = ["서양이동"];
  if (!koreaView) rooms["숲속의 공터"].quiet = ["한국이동"];
  fill("광장 서쪽", witchSeen[1].exits);
  const forward = westward.slice(2, -2);
  for (const [i, dir] of forward.entries()) {
    const n = 3 + i;
    const to = place("숲 " + n, {
      title: n === 12 ? woods.바위언덕 : n % 2 ? woods.침엽수림 : woods.숲속,
      untitled: true,
    });
    join(witchRooms.at(-2), dir, to);
  }
  for (let n = 3; n <= 22; n++) {
    const ways = witchSeen[n].exits;
    for (const dir of Object.keys(rooms["숲 " + n].exits))
      if (!ways.split(" ").includes(dir)) throw Error("실서버 출구와 다른 길 · " + n + " " + dir);
    fill("숲 " + n, ways);
  }
  place("마녀촌 입구", {
    title: "마녀촌 입구",
    extra: ["마녀촌"],
    note: "마계의 대장군 숙요마장이 서 있다.\n",
  });
  rooms["숲 22"].extra.push("샛길");
  rooms["숲 22"].go = { 샛길: "마녀촌 입구" };
  fill("마녀촌 입구", witchSeen[23].exits);
  rooms["마녀촌 0,0"] = {
    title: "숲으로 가는길",
    exits: {},
    extra: ["숲"],
    note: "*숫돌\n",
    go: { 숲: "마녀촌 입구" },
  };
  rooms["마녀촌 입구"].go = { 마녀촌: "마녀촌 0,0" };
  witchRooms.push("마녀촌 0,0");
  let wx = 0,
    wy = 0;
  for (const dir of witchLoop) {
    const from = witchRooms.at(-1);
    wx += (dir === "동") - (dir === "서");
    wy += (dir === "북") - (dir === "남");
    const to = place("마녀촌 " + wx + "," + wy, { title: "마녀촌" });
    join(from, dir, to);
  }
  for (const n of [24, 25]) fill(witchRooms[n], witchSeen[n].exits);
  // 폐허수도원 길은 마녀촌 길의 15칸(숲 16까지)을 같이 쓰고, 동 → 토굴 → 폐허수도원으로 갈라진다.
  // 그 뒤의 이름과 배치는 시험용으로 지었다.
  delete rooms[rooms["숲 16"].exits.동];
  delete rooms["숲 16"].exits.동;
  rooms["폐허 길"] = { title: "어두운 오솔길", exits: {}, extra: [] };
  join("숲 16", "동", "폐허 길");
  rooms["토굴 입구"] = { title: "토굴", exits: {}, extra: ["폐허수도원"], go: { 폐허수도원: "폐허 0,0" } };
  rooms["폐허 길"].extra.push("토굴");
  rooms["폐허 길"].go = { 토굴: "토굴 입구" };
  // 도착은 출구 줄로 확인하므로 출구를 하나 둔다.
  fill("토굴 입구", "남");
  rooms["폐허 0,0"] = { title: "폐허수도원", exits: {}, extra: [] };
  const ruinRooms = [...witchRooms.slice(0, 17), "폐허 길", "토굴 입구", "폐허 0,0"];
  let rx = 0,
    ry = 0;
  for (const dir of zones[ruin].loop) {
    const from = ruinRooms.at(-1);
    rx += (dir === "동") - (dir === "서");
    ry += (dir === "북") - (dir === "남");
    const name = "폐허 " + rx + "," + ry;
    rooms[name] ??= { title: "폐허수도원", exits: {}, extra: [] };
    ruinRooms.push(name);
    join(from, dir, name);
  }
  // 카타 1층: 폐허수도원 입구에서 48칸을 걸은 뒤 "돌문"으로 들어간다. 배치는 시험용이다.
  const cataRooms = ruinRooms.slice(0, zones[ruin].outward.length + 1);
  const cataOut = zones[cata1].outward;
  let cx = 0,
    cy = 0;
  for (const dir of cataOut.slice(zones[ruin].outward.length, -1)) {
    const from = cataRooms.at(-1);
    cx += (dir === "동") - (dir === "서");
    cy += (dir === "북") - (dir === "남");
    const name = "폐허 " + cx + "," + cy;
    rooms[name] ??= { title: "폐허수도원", exits: {}, extra: [] };
    cataRooms.push(name);
    join(from, dir, name);
  }
  const door = rooms[cataRooms.at(-1)];
  door.extra.push("돌문");
  door.go = { 돌문: "카타 0,0" };
  rooms["카타 0,0"] = { title: "카타콤프", exits: {}, extra: [] };
  cataRooms.push("카타 0,0");
  cx = cy = 0;
  for (const dir of zones[cata1].loop) {
    const from = cataRooms.at(-1);
    cx += (dir === "동") - (dir === "서");
    cy += (dir === "북") - (dir === "남");
    const name = "카타 " + cx + "," + cy;
    rooms[name] ??= { title: "카타콤프", exits: {}, extra: [] };
    cataRooms.push(name);
    join(from, dir, name);
  }
  // 카타 2층: 1층 입구에서 25칸을 걸은 뒤 "아래"로 내려간다. 2층 방 이름은 "지하"로 가른다.
  const deepRooms = cataRooms.slice(0, zones[cata1].outward.length + 1);
  cx = cy = 0;
  for (const dir of zones[cata2].outward.slice(zones[cata1].outward.length, -1)) {
    const from = deepRooms.at(-1);
    cx += (dir === "동") - (dir === "서");
    cy += (dir === "북") - (dir === "남");
    const name = "카타 " + cx + "," + cy;
    rooms[name] ??= { title: "카타콤프", exits: {}, extra: [] };
    deepRooms.push(name);
    join(from, dir, name);
  }
  const stair = rooms[deepRooms.at(-1)];
  stair.extra.push("아래");
  stair.go = { ...stair.go, 아래: "지하 0,0" };
  rooms["지하 0,0"] = { title: "카타콤프 2층", exits: {}, extra: [] };
  deepRooms.push("지하 0,0");
  cx = cy = 0;
  for (const dir of zones[cata2].loop) {
    const from = deepRooms.at(-1);
    cx += (dir === "동") - (dir === "서");
    cy += (dir === "북") - (dir === "남");
    const name = "지하 " + cx + "," + cy;
    rooms[name] ??= { title: "카타콤프 2층", exits: {}, extra: [] };
    deepRooms.push(name);
    join(from, dir, name);
  }
  if (witchSealed) {
    const [n, dir] = witchSealed.split(" ");
    delete rooms[witchRooms[n]].exits[dir];
  }
  rooms[den].go = { 땅속: "둥지 1" };
  for (const line of burrow.split(/[|\n]/)) {
    const [n, title, ...ways] = line.split(" ");
    const exits = ways
      .filter((way) => `${n} ${way[0]}` !== sealed)
      .map((way) => [way[0], "둥지 " + way.slice(1)]);
    rooms["둥지 " + n] = {
      title: burrowTitles[n] ?? title,
      exits: Object.fromEntries(exits),
      extra: n === "1" ? ["위"] : [],
      go: n === "1" ? { 위: den } : undefined,
    };
  }
  const nestRooms = ["광장"];
  for (const dir of nestRoute.flat()) {
    const room = rooms[nestRooms.at(-1)];
    nestRooms.push(room?.go?.[dir] ?? room?.exits[dir]);
  }
  const route = lapRoute.flat();
  for (const n of oneWay) delete rooms[lapRooms[n]].exits[back[route[n - 1]]];
  if (brokenRoad) delete rooms[graveRoad[brokenRoad]].exits[lapRoute[0][brokenRoad]];
  return { rooms, summitRoad, graveRoad, lapRooms, nestRooms, witchRooms };
}

const people = { 체질개선소: "구루", 수련장: "준후" };
export function world(options = {}, saved) {
  const { rooms, summitRoad, graveRoad, lapRooms, nestRooms, witchRooms } = build(options);
  const state = saved ?? {
    at: "광장",
    hp: 2860,
    mp: 3950,
    movement: 640,
    xp: 1_000_000,
    fullness: 80,
    bag: 0,
    spirit: 1000,
    coins: 500_000,
    skill: 120,
    zodiac: 31,
    stats: { 힘: 24, 민첩성: 240, 지능: 220, 인내: 100, 정확도: 180, 다리힘: 130, ...options.stats },
    fighting: null,
    need: 1,
    cleared: [],
    steps: -1,
    sent: [],
    ...options.start,
  };
  // 무기. 기본은 완전한 엑토스탭을 들고 있다.
  state.weapon ??= { hand: true, bag: 0, condition: "완전한 상태", bird: false, ...options.weapon };
  // 예전 시나리오는 start.stats에 힘을 넣지 않는다. 이미 맞춘 힘 24로 둔다.
  state.stats.힘 ??= 24;
  const prompt = () => `\n[${state.hp},${state.mp},${state.movement}] `;
  const show = () => {
    // 어두운 방. 문구는 실서버에서 확인하지 못해 지었다.
    if ([options.darkRoom].flat().includes(state.at) && (!state.lit || options.darkAlways))
      return "너무 어두워서 아무것도 보이지 않습니다.\n";
    const room = rooms[state.at];
    const ways = order.filter((dir) => room.exits[dir]);
    const extra = [
      ...room.extra,
      ...["나가는길", "광장"].filter((dir) => room.exits[dir]),
    ];
    return (
      (room.clinic || room.untitled ? `${room.title}\n` : `<<  ${room.title} >>\n`) +
      (ways.length ? `-O- 출구는 ${ways.join(" ")} 쪽으로 길게 이어져 있다.\n` : "") +
      (extra.length ? `... 갈수 있는 곳은 ${extra.join(" ")} 이다.\n` : "") +
      (room.note ?? "") +
      (people[state.at] && !absent() ? `${people[state.at]}가 서 있다.\n` : "") +
      (state.at.startsWith("둥지") && mobHere()
        ? (state.fighting ?? nestMob()) + "가 있다.\n *티셔츠\n"
        : "") +
      (inWitch() && mobHere() ? (state.fighting ?? witchMob()) + "가 있다.\n" : "") +
      (state.fighting === "흡혈박쥐" ? "흡혈박쥐가 있다.\n" : "") +
      (state.at === "광장" && state.weapon.bird ? "파랑새가 있다.\n" : "") +
      (visitor() ? visitor() + "\n" : "")
    );
  };
  // 방을 볼 때마다 남은 횟수를 줄인다.
  const absent = () => {
    const left = (state.absent ??= { ...options.absent });
    return left[people[state.at]]-- > 0;
  };
  // 수련 비용. 2026-12-17 실서버의 정확도 150(359,030), 민첩성 180(1,432,255),
  // 지능 220(9,061,620)은 능력치와 관계없이 한 단계에 약 4.7%씩 늘어나는 한 곡선에 놓인다.
  const price = (name, value) => {
    const xp =
      options.realCost && name !== "오행술"
        ? Math.round(359_030 * (1_432_255 / 359_030) ** ((value - 150) / 30))
        : 1000;
    return [xp, Math.floor(xp / 10)];
  };
  const inWitch = (at = state.at) => /^(?:마녀촌|폐허|카타|지하) -?\d/.test(at);
  const field = () => /^(?:봉분|외딴|둥지)/.test(state.at) || inWitch();
  const witchMob = () => {
    if (options.witchMobs?.[state.at]) return options.witchMobs[state.at];
    const [x, y] = state.at.split(" ")[1].split(",").map(Number);
    if (state.at.startsWith("폐허")) return (x + y) % 2 ? "듈라한" : "악마";
    if (state.at.startsWith("지하")) return "리빙스태튜";
    if (state.at.startsWith("카타")) return (x + y) % 2 ? "셰도우" : "오우거";
    return (x + y) % 2 ? "흑마법사" : "좀비";
  };
  const mobHere = () =>
    field() &&
    !state.cleared.includes(state.at) &&
    !(options.empty && state.at.startsWith("둥지"));
  const nestMob = () =>
    toughHere()
      ? "해골귀신"
      : /^둥지 (?:10|21)$/.test(state.at)
        ? "거대풍뎅이"
        : "거대개미";
  const visitor = () =>
    state.joined === state.at
      ? (options.joinsLine ?? "나비가 거대개미를 공격하고 있다!")
      : (options.visitors?.[state.at] ??
        (options.follow && state.at.startsWith("둥지") ? "나비가 서 있다." : ""));
  const toughHere = () =>
    options.tough &&
    state.at === (options.tough.room ?? lapRooms[options.tough.at]);
  const cast = () => {
    const mob = state.fighting;
    const won = --state.need <= 0;
    if (won) {
      state.cleared.push(state.at);
      if (mob !== "왕역귀") state.xp += 10_000;
      state.fighting = null;
      state.need = 1;
    }
    return (
      "- 당신은 주위의 자연에서 강한 주술의 기운을 모아 들입니다.\n" +
      "- 당신이 오행의 방위를 밟으면서 주문을 외우자\n" +
      "불의 기운이 서서히 고개를 들기 시작합니다.\n" +
      "- 당신의 등뒤에 부동명왕의 환영이 맺혀갑니다.\n" +
      "- 당신이 손을 내밀자 이글거리는 불줄기가 쏘아져 나가\n" +
      `  ${mob}을 까맣게 탈 정도로 태워버립니다. [9000]\n` +
      (won
        ? `${mob}의 혼이 쓰러졌다.\n당신은 ${mob}의 혼을 흡수 합니다.\n싸움이 끝났습니다.\n`
        : `${mob}의 공격이 빗나갔다.\n당신은 심호흡을 합니다.\n`)
    );
  };
  function act(cmd) {
    if (cmd === "봐") return show();
    if (cmd === "점수")
      return (
        `[ ${who} ]\n당신은 이제 뿌듯한 포만감을 느낍니다.( 포만감 : ${state.fullness} )\n| 체 력 | ${state.hp} / 2860 |\n` +
        `| 정신력 | ${state.mp} / 3950 |\n| 이동력 | ${state.movement} / 640 |\n` +
        `| 힘 | ${state.stats.힘} | 민첩성 | ${state.stats.민첩성} | 인 내 | ${state.stats.인내} |\n` +
        `| 지 능 | ${state.stats.지능} | 정확도 | ${state.stats.정확도} | 다리힘 | ${state.stats.다리힘} |\n` +
        "| 레 벨 | 101 | 등 급 | 화전자 |\n"
      );
    if (cmd === "경험치") return `당신의 남은 경험치 : ${state.xp}\n`;
    // 무기 응답은 2026-12-23 실서버 문구다. 재활용 응답은 확인되지 않아 지었다.
    const weapon = state.weapon;
    if (cmd === "나 봐")
      return (
        "당신이 사용하고 있는 물품:\n" +
        (state.banner ? "[상  체] : 십이지번.\n" : "") +
        (weapon.hand ? "[오른손] : 축복받은 엑토스탭.\n" : "")
      );
    if (cmd === "엑토스탭 봐")
      return weapon.hand || weapon.bag
        ? `현재  강도 : 엑토스탭은 ${weapon.condition}입니다.\n`
        : "그런 것은 보이지 않는다.\n";
    if (cmd === "엑토스탭 무장") {
      if (options.weapon?.wieldRefuse) return options.weapon.wieldRefuse + "\n";
      if (!weapon.bag) return "당신은 엑토스탭을 갖고 있지 않습니다.\n";
      weapon.bag--;
      weapon.hand = true;
      return "당신은 축복받은 엑토스탭을 무장했습니다.\n당신은 허리에 차고 있던 엑토스탭을 손에 쥡니다.\n";
    }
    if (cmd === "엑토스탭주세요") {
      if (!(state.at === "광장" && weapon.bird)) return "아무 일도 일어나지 않았습니다.\n";
      weapon.bird = false;
      weapon.bag++;
      weapon.condition = "완전한 상태";
      return "당신은 파랑새에게 소원을 빕니다.\n파랑새가 당신에게 엑토스탭을 선물하고 돌아갑니다.\n";
    }
    if (cmd === "엑토스탭 재활용") {
      weapon.recycledAt = state.at;
      if (options.weapon?.recycleRefuse) return options.weapon.recycleRefuse + "\n";
      if (weapon.bag) weapon.bag--;
      else weapon.hand = false;
      // birdGone: 재활용하는 사이에 파랑새가 떠난다.
      if (options.weapon?.birdGone) weapon.bird = false;
      return "당신은 엑토스탭을 재활용합니다.\n";
    }
    // wearDrain: 광장에서 처음 소지품을 볼 때(떠나기 직전 준비) 정신력이 이만큼으로 떨어진다(출발 직전
    // 정신력 확인 시험). wearStarve면 그 뒤 정신력이 차지 않는다.
    if (cmd === "소지품" && state.at === "광장" && options.wearDrain !== undefined && !state.drained) {
      state.drained = true;
      state.mp = options.wearDrain;
      if (options.wearStarve) state.starving = true;
    }
    if (cmd === "소지품") {
      const inventory = `${state.bakkas ? `${state.bakkas}개의 박카스\n` : ""}${(state.sapphires ?? []).map((x) => `1개의 ${x}\n`).join("")}${state.bag ? `${state.bag}개의 불갈비\n` : ""}${state.lamp ? (options.lampItemLine ?? "1개의 호롱불\n") : ""}${state.torch !== undefined ? "1개의 관솔불\n" : ""}${state.ownBanner && !state.banner ? "1개의 십이지번\n" : ""}${state.weapon.bag ? `${state.weapon.bag}개의 엑토스탭\n` : ""}${Object.entries(
        state.food ?? {},
      )
        .filter(([, n]) => n)
        .map(([name, n]) => `${n}개의 ${name}\n`)
        .join("")} 흡령부 ( 영  기 : ${state.spirit} )\n${state.fullPaperLine ?? ""} ${state.coins}개의 동전\n`;
      const weight = "물품의 무게 : 10\n";
      const extra = options.inventoryLength - inventory.length - weight.length;
      const item = " 1개의 잡화\n";
      const padding = extra > 0
        ? item.repeat(Math.floor((extra - 1) / item.length)).padEnd(extra - 1) + "\n"
        : "";
      return inventory + padding + weight;
    }
    // 더블백. 속봐의 모양은 실서버에서 확인하지 못해 소지품처럼 지었다.
    if (cmd === "더블백 속봐")
      return options.doubleBag
        ? "[ 더블백 ]\n" +
            Object.entries(options.doubleBag)
              .map(([name, n]) => `${n - (state.taken?.[name] ?? 0)}개의 ${name}\n`)
              .join("")
        : "더블백이 없습니다.\n";
    // 호롱불 켜기와 버렸다 다시 줍기. 응답 문구는 지었다.
    if (cmd === "호롱불켜") {
      if (!state.lamp) return "그런 물건이 없습니다.\n";
      state.lit = true;
      return "호롱불을 켰습니다.\n";
    }
    if (cmd === "호롱불 버려" && state.lamp) {
      state.lamp = false;
      return "호롱불을 버렸습니다.\n";
    }
    if (cmd === "호롱불 가져" && !state.lamp) {
      state.lamp = true;
      return "호롱불을 가졌습니다.\n";
    }
    // 관솔불. "불켜"와 "관솔불 봐"의 응답은 2026-12-23 실서버 문구다. 켜져 있거나 다 썼을 때와
    // "불꺼"의 응답은 지었다.
    if (cmd === "관솔불 봐")
      return state.torch === undefined
        ? "그런 것은 보이지 않는다.\n"
        : `'불켜'로 켜고 '불꺼'로 끈다.\n불을 켤 수 있는 횟수 : ${state.torch} 번\n`;
    if (cmd === "불켜") {
      if (!state.torch) return "켤 것이 없습니다.\n";
      state.torch--;
      state.lit = true;
      return "당신은 관솔불에 불을 붙입니다.\n관솔불로 인해 주위가 밝아지는 것을 느낄수 있습니다.\n";
    }
    if (cmd === "불꺼") {
      state.lit = false;
      return "불을 껐습니다.\n";
    }
    // 호롱불장수. 응답 문구는 실서버에서 확인하지 못해 지었다.
    if (cmd === "호롱불 사") {
      state.lampTries = (state.lampTries ?? 0) + 1;
      if (state.at !== options.lampSeller) return "그런 물건을 파는 사람이 없습니다.\n";
      if (options.lampPoor) return "호롱불장수 : 돈이 모자라는구려.\n";
      state.lamp = true;
      return "호롱불장수에게서 호롱불을 샀습니다.\n";
    }
    const take = /^더블백 (\S+) (\d+) 꺼내$/.exec(cmd);
    if (take && options.doubleBag?.[take[1]]) {
      const [, name, n] = take;
      (state.taken ??= {})[name] = (state.taken[name] ?? 0) + Number(n);
      (state.food ??= {})[name] = (state.food[name] ?? 0) + Number(n);
      return `더블백에서 ${name} ${n}개를 꺼냈습니다.\n`;
    }
    const meal = /^(닭고기|개떡) 먹어$/.exec(cmd)?.[1];
    if (meal && state.food?.[meal]) {
      state.food[meal]--;
      state.fullness = Math.min(100, state.fullness + (options.foodSize ?? 10));
      state.starving = false;
      return `${meal}을 맛있게 먹었습니다.\n`;
    }
    // 2026-12-19 실서버: 광장에서는 착용이 거절된다. 입은 십이지번은 소지품에 나오지 않는다.
    if (cmd === "십이지번 착용" && /^광장$|^시작점$/.test(state.at)) return "광장에서는 이러지 맙시다.\n";
    // wearRefuse: 광장 밖에서도 착용이 이 문구로 거절된다.
    if (cmd === "십이지번 착용" && options.wearRefuse) return options.wearRefuse + "\n";
    if (cmd === "십이지번 착용" && !state.ownBanner) return "그런 물건을 가지고 있지 않습니다.\n";
    if (cmd === "십이지번 착용" && state.banner) return "이미 착용하고 있습니다.\n";
    if (cmd === "십이지번 착용" && state.ownBanner) {
      state.banner = true;
      return "당신은 십이지번을 착용합니다.\n";
    }
    if (cmd === who + " 오번") {
      state.recalls = (state.recalls ?? 0) + 1;
      // recallShort: 처음 n번의 오번은 자원이 모자라 쓰지 못한다(2026-12-19 실서버 문구).
      if (state.recalls <= (options.recallShort ?? 0))
        return "당신은 정신력이 부족하여 이 기술을 사용할 수 없습니다.\n";
      if (state.recalls <= (options.recallFail ?? 0)) return "아무 일도 일어나지 않았다.\n";
      if (!state.banner) return "십이지번이 없어 부를 수 없습니다.\n";
      if (state.fighting) return "전투중에는 사용할 수 없습니다.\n";
      if (state.mp < 1160) return "정신력이 모자랍니다.\n";
      state.mp -= 1160;
      if (options.unwear) state.banner = false;
      state.at = "광장";
      state.cleared = state.cleared.filter((x) => !/^(?:마녀촌|폐허|카타|지하)/.test(x));
      // 2026-12-19 실서버의 문구. 실제로는 약 7초 걸린다.
      return (
        "- 당신은 오번을 꺼내어 하늘높이 던지며 소리칩니다.\n" +
        who + "의 말의 기운이 당신을 태우고 광장으로 왔습니다.\n" +
        show()
      );
    }
    if (cmd === "삼매신수") {
      if (options.noAssist) return typeof options.noAssist === "string" ? options.noAssist : "모르는 명령입니다.\n";
      if (!state.fighting) return "누구를 공격하나요?\n";
      state.mp -= 300;
      state.assisted = (state.assisted ?? 0) + 1;
      // 2026-12-19 실서버: "…를 적시듯이 찌릅니다. [피해]".
      return cast().replace(
        /- 당신이 손을 내밀자[^\n]*\n[^\n]*\[9000\]/,
        `물의 기운이 ${state.fighting ?? "귀신"}를 적시듯이 찌릅니다. [9000]`,
      ).replace("당신은 심호흡을 합니다.\n", "");
    }
    if (cmd === "박카스 100" && state.at === "클래식카페") {
      if (options.bakkasPoor) return "돈이 모자랍니다.\n";
      state.bakkas = (state.bakkas ?? 0) + 100;
      return "박카스 100개를 주었습니다\n";
    }
    if (cmd === "박카스 마셔") {
      // lateMob: 방 화면 뒤에 덤빈 몹. 첫 박카스 때 싸움이 시작된다. 싸우는 동안 reply가 있으면
      // 그 응답으로 거절하고, hit가 있으면 마시는 사이에 그만큼 맞는다.
      let attack = "";
      if (options.lateMob && !state.lateMob) {
        state.lateMob = true;
        state.fighting = "흡혈박쥐";
        attack = "당신을 보자, 흡혈박쥐가 갑자기 당신을 사정없이 공격한다!\n";
      }
      const combat = state.fighting && (options.bakkasCombat ?? options.lateMob);
      if (combat?.reply) return combat.reply + "\n";
      if (combat) state.hp -= combat.hit ?? 0;
      // bakkasReply: 마시지 못할 때의 응답. 병과 체력은 그대로다.
      if (options.bakkasReply) return options.bakkasReply + "\n";
      if (!state.bakkas) return "그런 물건을 가지고 있지 않습니다.\n";
      state.bakkas--;
      state.hp += combat?.heal ?? options.bakkasHeal ?? 500;
      return attack + "박카스를 마십니다.\n";
    }
    if (state.sapphires?.some((x) => cmd === x + " 착용")) {
      state.sapphires = state.sapphires.filter((x) => cmd !== x + " 착용");
      return "착용합니다.\n";
    }
    if (cmd === "불갈비 구입" && state.at === "한식집") {
      if (!options.shopPoor) state.bag++;
      return "";
    }
    // mealCombat: 싸우는 중의 식사. reply가 있으면 거절하고, hit가 있으면 먹는 사이에 그만큼 맞는다.
    if (cmd === "불갈비 먹어" && state.fighting && options.mealCombat) {
      if (options.mealCombat.silent) return "";
      if (options.mealCombat.reply) return options.mealCombat.reply + "\n";
      state.hp -= options.mealCombat.hit ?? 0;
    }
    if (cmd === "불갈비 먹어" && state.bag) {
      state.bag--;
      state.fullness = Math.min(100, state.fullness + (options.mealSize ?? 40));
      // 2026-12-27 실서버 원문.
      return "당신은 불갈비를 먹습니다.\n당신은 남은 갈비뼈까지 뜯습니다.. 뿌듯~ !\n";
    }
    if (cmd === "불갈비 먹어" && state.fightHungry) return "그런 음식이 없습니다.\n";
    if (cmd === "잔고" && state.at === "은행") return "현금 : 0원\n CD (5억원짜리) : 0구좌\n[1,2,3]\n";
    if (cmd === "접수" && state.at === "접수계") {
      state.coins += state.spirit;
      state.spirit = 0;
      return "동전으로 보상\n";
    }
    if (cmd === "흡령부교환" && state.at === "접수계") {
      if (options.paperReply !== undefined) return options.paperReply;
      delete state.fullPaperLine;
      state.coins += options.paperCoins;
      return "교환 뒤의 모의 응답\n";
    }
    // master: 주술학원 수련도가 실서버(2026-12-19 영문학과)처럼 기술을 "마스터"로 보인다.
    if (cmd === "수련도" && people[state.at] === "준후" && options.master)
      return (
        `당신이 가진 경험치: ${state.xp}\n------------------------------------------\n` +
        "  특성치    수련도  필요경험치  필요동전수\n------------------------------------------\n" +
        " 오  행  술 : 마스터\n 십이지신술 : 마스터\n 부  적  술 : 마스터\n"
      );
    // skillList: 기술 명령에 주술사 기술 수련도를 보인다(master면 마스터로).
    if (cmd === "기술" && options.skillList)
      return (
        "당신의 직업은 주술사 입니다.\n===\n사용할 수 있는 기술들\n---\n" +
        `  오  행  술 : ${options.master ? "마스터" : state.skill}\n` +
        ` 십이지신술 : ${options.master ? "마스터" : state.zodiac}\n`
      );
    if (cmd === "수련도" && people[state.at])
      return (
        `당신이 가진 경험치 : ${state.xp}\n` +
        (people[state.at] === "구루"
          ? Object.entries(state.stats)
          : [["오행술", state.skill], ["십이지신술", state.zodiac], ["부적술", 0]]
        )
          .map(([k, v]) => `${k} : ${v} ${price(k, v).join(" ")}\n`)
          .join("")
      );
    const lesson = cmd.replace(/ 수련$/, "");
    if (lesson !== cmd && people[state.at]) {
      if (options.lessonReply) return options.lessonReply;
      const [xp, coins] = price(lesson, state.stats[lesson]);
      if (lesson === "오행술") state.skill++;
      else if (lesson === "십이지신술") state.zodiac++;
      else state.stats[lesson]++;
      state.xp -= xp;
      state.coins -= coins;
      return `${lesson}을 수련하였습니다.\n`;
    }
    if (cmd === "응급조치") {
      state.hp = 300;
      return "";
    }
    if (cmd === "귀신 쳐") {
      if (!mobHere()) return "여기에는 귀신이 없습니다.\n";
      if (state.fighting) return "지금 싸우고 이짜나요~!\n";
      if (options.joins === state.at) state.joined = state.at;
      state.fighting = state.at.startsWith("둥지")
        ? nestMob()
        : inWitch()
          ? witchMob()
          : toughHere()
          ? "왕역귀"
          : "무덤귀신";
      (state.struck ??= []).push(state.at);
      state.need = toughHere() ? options.tough.casts : 1;
      // witchHit: 마녀촌 안 이 이동 뒤 처음 친 몹이 세게 때려 체력이 떨어지고 오래 버틴다.
      if (inWitch() && options.witchHit && state.witchSteps >= options.witchHit.at && !state.witchHitDone) {
        state.witchHitDone = true;
        state.need = options.witchHit.casts ?? 8;
        state.hp = options.witchHit.hp ?? 1000;
      }
      return `당신은 ${state.fighting}을 주먹으로 조금 아프게 때렸습니다. [12]\n`;
    }
    if (cmd === "멸겁화") {
      if (!state.fighting) return "누구를 공격하나요?\n";
      if (options.fightMp && state.witchHitDone && !state.fightMpRecovered) {
        if (!state.fightMpAt) {
          state.fightMpAt = Date.now();
          state.mp = 1300;
        }
        return "당신은 정신력이 모자라 이 기술을 사용할 수 없습니다.\n";
      }
      if (options.starve && !options.starve.line && state.mp < 469)
        return "당신은 정신력이 모자라 이 기술을 사용할 수 없습니다.\n";
      state.mp -= 469;
      if ((!options.starve || options.starve.line) && state.mp < 469) state.mp = 3950;
      if (state.witchHitDone && state.need > 1) state.hp -= options.witchHit.hit ?? 0;
      // fightHunger: 오래 버티는 싸움의 첫 멸겁화에서 허기 문구가 나오고 포만감이 30이 된다.
      if (options.fightHunger && state.witchHitDone && !state.fightHungry) {
        state.fightHungry = true;
        state.fullness = 30;
        // fightBagEmpty: 싸우는 사이에 소지품의 음식이 떨어져 더블백에만 남는다.
        if (options.fightBagEmpty) Object.assign(state, { bag: 0, food: {} });
        return cast() + "당신은 배가 고파 힘이 나지 않습니다.\n";
      }
      return cast();
    }
    if (cmd === "시작점" || (cmd === "광장" && state.at === "시작점")) {
      state.at = cmd;
      return show();
    }
    let fled = "";
    if (cmd.endsWith(" 도망")) {
      if (!state.fighting) return "뭐가 무서워서 도망을 가요?\n";
      cmd = cmd.slice(0, -3);
      if (cmd === "땅속" && options.fleeDown === false) return "그 방향은 없습니다.\n";
      const left = (state.fleeFail ??= options.fleeFail ?? 0);
      if (left > 0) {
        state.fleeFail--;
        return `${state.fighting} : 흐흐~ 가긴 어딜가..\n\n당신은 도망가다가 덜미를 잡혔습니다.\n`;
      }
      state.fighting = null;
      fled = `당신은 ${cmd}쪽으로 도망갑니다!\n`;
    }
    const clinicStep = { 밖: ["치료소", "치료소 앞"] }[cmd];
    const next =
      clinicStep?.[0] === state.at
        ? clinicStep[1]
        : (rooms[state.at].go?.[cmd] ?? rooms[state.at].exits[cmd]);
    if (!/^(?:동|서|남|북|나가는길|광장|밖)$/.test(cmd) && !next) return "";
    // 사용자처럼 보이던 몹이 처음 떠날 때 덤벼든다.
    if (options.grabOnLeave?.[state.at] && !state.grabbed?.includes(state.at)) {
      (state.grabbed ??= []).push(state.at);
      state.fighting = options.grabOnLeave[state.at];
      // grabDrain: 붙잡힌 뒤 체력이 이 값이고 오래 버틴다.
      if (options.grabDrain) Object.assign(state, { hp: options.grabDrain, need: 8 });
    }
    if (state.fighting) return "전투중엔 움직일수 없습니다!\n";
    if (options.weak && state.fullness === 0) return "굶주린 나머지 걸음 옮기기도 어렵습니다.\n";
    const said = rooms[state.at].say?.[cmd] ?? "";
    const quiet = !!rooms[state.at].quiet?.includes(cmd);
    if (!next) return "그 방향은 없습니다.\n";
    const burrow = [state.at, next].some((name) => name.startsWith("둥지"));
    const cost = burrow ? (options.stepCost ?? 0) : 0;
    if (state.movement < cost) return "당신은 이동력이 없어 움직일수가 없습니다.\n";
    state.movement -= cost;
    let pang = "";
    if (burrow && state.at.startsWith("둥지") && next !== den) {
      state.lapSteps = (state.lapSteps ?? 0) + 1;
      // 배고파 현기증이 나면 정신력이 차지 않는다(2026-12-19 실서버).
      if (state.lapSteps === options.starve?.at) {
        // starve.line: 정신력은 그대로이고 이 문구와 포만감만 바뀐다(허기 1단계).
        Object.assign(state, options.starve.line ? { fullness: options.starve.fullness } : { fullness: 0, mp: 100, starving: true });
        pang = (options.starve.line ?? "배가 너무 고파서 현기증이 납니다.") + "\n";
      }
      if (state.lapSteps === options.hurtAt && !(options.hurtOnce && state.hurt)) {
        state.hp = 1200;
        state.hurt = true;
      }
    }
    state.at = next;
    // respawn: 혼잣말 없이 둥지만 도는 시험에서는 광장에 돌아올 때 둥지 몹이 다시 난다.
    if (options.respawn && next === "광장")
      state.cleared = state.cleared.filter((x) => !/^(?:벌레굴|둥지)/.test(x));
    if (next === witchRooms[options.roadHurtAt]) state.hp = 1200;
    if (inWitch(next)) {
      state.witchSteps = (state.witchSteps ?? 0) + 1;
      // witchDrainAt { at, movement }: 마녀촌 안 이 이동 뒤 이동력이 이 값이 된다.
      if (state.witchSteps === options.witchDrainAt?.at) state.movement = options.witchDrainAt.movement;
      if (state.witchSteps === options.torchOutAt) state.lit = false;
      if (state.witchSteps === options.torchBurnAt) {
        delete state.torch;
        state.lit = false;
      }
      if (state.witchSteps === options.witchHurtAt) {
        state.hp = options.witchHurtHp ?? 1200;
        // witchHurtLine: 그 방에 닿기 전에 이 줄이 먼저 온다(이동 중에 맞음).
        if (options.witchHurtLine) pang = options.witchHurtLine + "\n";
      }
    }
    const ambush =
      (options.ambush?.includes(next) && mobHere()) ||
      (!!fled && !!options.fleeAmbush?.includes(next)) ||
      (next === witchRooms[options.forestBite] && !state.cleared.includes(next));
    if (ambush) state.fighting = mobHere() && !fled ? nestMob() : "흡혈박쥐";
    if (state.hunting) {
      state.steps++;
      if (state.steps === options.hurtAt && !(options.hurtOnce && state.hurt)) {
        state.hp = 1200;
        state.hurt = true;
      }
      if (state.steps === options.needTraining) state.stats.지능 = 219;
      if (state.steps === options.deathAt) {
        state.at = "치료소";
        state.hp = 1;
      }
    }
    if (
      options.roadFight &&
      state.at === graveRoad[options.roadFight] &&
      !state.cleared.includes(state.at)
    )
      state.fighting = "길귀신";
    if (options.denMob && state.at === den && !state.cleared.includes(den)) {
      state.fighting = "왕역귀";
      state.need = options.denMob;
    }
    const seller = next === options.lampSeller ? lampPitch : "";
    return (
      fled +
      said +
      pang +
      seller +
      (quiet
        ? ""
        : (ambush
        ? `당신을 보자, ${state.fighting}가 갑자기 당신을 사정없이 공격한다!\n`
        : "") +
      show()) +
      (state.fighting && !ambush
        ? prompt() + state.fighting + "이 당신을 사정없이 공격한다!\n"
        : "")
    );
  }
  let replies = state.sent.length;
  return {
    state,
    rooms,
    summitRoad,
    graveRoad,
    lapRooms,
    nestRooms,
    witchRooms,
    key: (name) => {
      const at = state.at;
      state.at = name;
      const text = show();
      state.at = at;
      return text;
    },
    reply(cmd) {
      state.sent.push(cmd);
      // witchLost { at, executed, mode }: 마녀촌 안 at번째 이동의 응답이 사라지거나(drop) 방 화면
      // 없이 엉뚱하게 온다(garble). executed가 false면 이동도 하지 않는다.
      const lost = options.witchLost;
      if (lost && !state.lostDone && /^(?:동|서|남|북)$/.test(cmd) && inWitch() &&
        (state.witchSteps ?? 0) + 1 === lost.at) {
        state.lostDone = true;
        if (lost.executed !== false) act(cmd);
        return lost.mode === "garble" ? "알 수 없는 소리가 들립니다.\n" + prompt() : "";
      }
      // 같은 응답이 되풀이돼도 출력 위치를 구분하도록 줄마다 번호를 붙인다.
      const reply = act(cmd);
      if (cmd === "흡령부교환" && options.paperReply === "") return "";
      if (options.mealCombat?.silent && /먹어$/.test(cmd) && state.fighting) return "";
      // fightNoScore: 싸우는 중의 점수에 응답이 없다.
      if (options.fightNoScore && cmd === "점수" && state.fighting) return "";
      // bakkasCombat.silent: 싸우는 중의 음용에 아무 응답이 없다.
      if (cmd === "박카스 마셔" && state.fighting && options.bakkasCombat?.silent) return "";
      if (cmd === "박카스 마셔" && state.fighting && options.bakkasCombat?.reply === reply.trim())
        return reply;
      const noise = options.echo ? "" : `바람 소리 ${++replies}\n`;
      const chatter = options.lampSellerChatter && state.at === options.lampSeller &&
        ["소지품", "더블백 속봐"].includes(cmd) ? lampPitch : "";
      // 방 화면 안에는 사람과 몹, 물건 줄만 있다. 제목 없는 숲 방도 출구 줄로 화면을 알아본다.
      const body = (/^<<|출구는 /.test(reply) ? noise + reply : reply + noise) + prompt();
      return options.lampSellerChatter === "afterPrompt" ? body + chatter : chatter + body;
    },
  };
}

// `node --import graveyard.fixture.mjs growth.mjs`로 본체 반복문을 시험한다.
// fetch를 통째로 바꾸고 대기는 시계만 앞으로 돌린다. 묘지 혼잣말은 실제 기록기(LapTrail)에
// 회차 이동을 차례로 보내 흉내 낸다. 원본 SCS 실행은 web-monologue/tests에서 따로 확인한다.
if (process.env.GRAVEYARD_SCENARIO_FILE) {
  // process.exit 전에 결과가 다 나가도록 동기로 쓴다. Linux의 stdout 파이프는 비동기라 잘린다.
  process.stdout._handle?.setBlocking(true);
  const { LapTrail, roomKey } = await import("../../src/script/single-lap.ts");
  const scenario = JSON.parse(fs.readFileSync(process.env.GRAVEYARD_SCENARIO_FILE, "utf8"));
  const growthFile = process.env.STATUS_DIR + "/growth.json";
  const snapshotFile = process.env.STATUS_DIR + "/agent.json";
  // 저장된 회차로 재시작하거나 중간에 끊는 시나리오는 실제 파일을 쓴다.
  const disk = scenario.disk || scenario.saved || scenario.stopAt !== undefined;
  const { readFileSync: read, writeFileSync: write, renameSync: rename } = fs;
  const files = [growthFile, snapshotFile];
  const stateWrites = new Map();
  const statePaths = new Set(files.flatMap((file) => [file, file + ".tmp"]));
  const { saved } = scenario;
  // 에이전트 시험에서는 실서버처럼 둥지 안 한 칸에 이동력 50이 든다.
  const game = world({ stepCost: 50, ...scenario.world }, saved?.game);
  const { state } = game;
  const began = scenario.resumeAt ?? Date.now();
  let skipped = 0;
  const now = () => began + skipped;
  Date.now = now;
  // 인자 없는 new Date()도 같은 시계를 쓴다.
  globalThis.Date = class extends Date {
    constructor(...args) {
      super(...(args.length ? args : [now()]));
    }
  };
  let queue = [];
  globalThis.setTimeout = (run, ms) => {
    const timer = { at: now() + ms, run, unref() {} };
    queue.push(timer);
    return timer;
  };
  globalThis.clearTimeout = (timer) => {
    queue = queue.filter((x) => x !== timer);
  };
  let { file, scriptState, token, runs, text, batch, error } = saved ?? {
    file: summit,
    scriptState: "running",
    token: "run-0",
    runs: [],
    text: "x".repeat(2100) + "\n이전 기록\n",
    batch: -1,
  };
  let lap;
  if (saved?.lap)
    lap = Object.assign(new LapTrail(saved.lapOptions), saved.lap);
  let lapOptions = saved?.lapOptions;
  let connected = true,
    summitLap = 1;
  // idle: 광장에서 지정만 해 두고 멈춘 혼잣말(기본 벌레둥지)로 시작한다. 정지 출처는 에이전트가 아니다.
  if (scenario.idle && !saved) {
    file = scenario.idle.file ?? nest;
    scriptState = "stopped";
    token = "manual-0";
  } else if (!saved) state.at = game.summitRoad.at(-1);
  // 웹 모노로그가 내보내는 세션 출력과 같은 길이의 꼬리만 보관한다.
  const outputLimit = 128_000;
  text = text.slice(-outputLimit);
  const appendText = (chunk) => {
    text = (text + chunk).slice(-outputLimit);
  };
  const add = (chunk) => {
    appendText(chunk);
    lap?.feed(chunk);
  };
  const finish = () => {
    for (const file of files)
      if (stateWrites.has(file)) write(file, stateWrites.get(file));
    const result = {
      sent: state.sent,
      room: state.at,
      runs,
      timeline,
      damage,
      saved: {
        game: state,
        file,
        scriptState,
        token,
        runs,
        text,
        batch,
        error,
        lapOptions,
        lap: lap && { ...lap.view() },
      },
    };
    fs.writeSync(1, "RESULT " + JSON.stringify(result) + "\n");
    process.exit(0);
  };
  const settleScript = (to, message = "") => {
    scriptState = to;
    error = message;
    state.hunting = false;
    if (lap) {
      lap.done = to === "completed";
      lap.endedAt = now();
    }
  };
  // 방목록 한 묶음을 옮기고 몹을 잡은 뒤 원본과 같은 방 안내를 남긴다.
  async function huntTick() {
    const ongoing = state.fighting;
    const n = ongoing ? batch : ++batch;
    const dirs = lapRoute[n];
    for (const dir of ongoing ? [] : dirs) {
      let result = "slip";
      for (let cmd = dir; result === "slip"; cmd = dir + " 도망") {
        result = undefined;
        const current = lap;
        const fail = (e) => {
          result = e;
          if (lap === current && scriptState === "running")
            settleScript("error", e.message);
        };
        try {
          current
            .move(cmd)
            .then((value) => (result = value === "slip" ? value : "도착"), fail);
        } catch (e) {
          fail(e);
          return;
        }
        const reply = "\n" + game.reply(cmd);
        // 이동은 됐지만 응답이 오지 않는 상황.
        if (scenario.loseReplyAt !== state.steps) add(reply);
        await new Promise(setImmediate);
      }
      if (n === 0) state.steps = -1;
      // 응답이 없으면 실제 실행기처럼 제한 시간 뒤에 오류로 끝난다.
      if (!result) scenario.frozen = true;
      if (result !== "도착") return;
    }
    if (n === 0) state.steps = 0;
    if (n === scenario.stuckAt) return void (scenario.frozen = true);
    if (state.at !== "치료소") {
      if (!ongoing) {
        game.reply("귀신 쳐");
        state.sent.pop();
      }
      if (state.fighting) {
        add(game.reply("멸겁화"));
        state.sent.pop();
      }
      // 오래 걸리는 몹은 다음 차례에도 같은 방에서 계속 싸운다.
      if (state.fighting) return;
    }
    const kills = state.cleared.filter((x) => /^(?:봉분|외딴|둥지)/.test(x)).length;
    const last = lapRoute.length - 1;
    add(`\n당신 : 1회차 ${n}/${last} [${kills}]마리 총[${kills}]마리 잡음. `);
    if (n === last) {
      add("\n당신 : 스킬사냥 v1.1 1회차 완료 2회차 시작 \n");
      settleScript("completed");
    }
  }
  // 보낸 명령과 시각. 전송 간격을 확인할 때 쓴다.
  const timeline = [];
  // 싸움 중 피해가 실제로 들어온 시각과 남은 체력.
  const damage = [];
  const fightSends = [];
  const nthSend = ({ cmd, nth = 1 }) =>
    fightSends.at(-1).endsWith(cmd) && fightSends.filter((x) => x.endsWith(cmd)).length === nth;
  function fightSend(cmd) {
    const opening = cmd === "귀신 쳐" && state.witchSteps >= scenario.world?.witchHit?.at;
    if (!state.witchHitDone && !state.grabbed && !opening) return;
    fightSends.push(cmd);
    for (const { ms, hit = 700, query } of (scenario.world?.fightHits ?? []).filter(nthSend))
      setTimeout(() => {
        if (!state.fighting) return;
        state.hp -= hit;
        damage.push([now(), state.hp]);
        // 체력이 다하면 치료소에서 깨어난다.
        if (state.hp <= 0) Object.assign(state, { hp: 1, at: "치료소", fighting: null });
        add(`\n리치의 공격!\n${state.at === "치료소" ? game.key("치료소") : ""}[${state.hp},${state.mp},${state.movement}] \n`);
        if (query) monitor();
      }, ms);
    for (const { ms, text: chunk, hp, keep } of (scenario.world?.inject ?? []).filter(nthSend))
      setTimeout(() => {
        if (keep) text = text.slice(-keep);
        if (hp) state.hp = hp;
        add(chunk);
        damage.push([now(), state.hp]);
      }, ms);
    return (scenario.world?.fightReply ?? []).find(nthSend);
  }
  let visit = 0,
    missed = false,
    muted = 0,
    asks = [],
    held = [],
    late = null,
    regenAt = now(),
    lastCheckedAt = null,
    nextCheck = now() + 1000;
  // 2026-12-17 실서버처럼 7초 안에 들어온 세 번째 점수에는 답하지 않는다.
  // 답을 기다리는 동안 광장의 다른 출력이 섞일 수 있다.
  function ignored(cmd) {
    if (
      scenario.mute?.cmd === cmd &&
      (file === graveyard || scenario.mute.anywhere) &&
      state.at === "광장" &&
      muted < scenario.mute.count
    ) {
      muted++;
      return true;
    }
    if (!scenario.monitor || cmd !== "점수") return false;
    asks = [...asks.filter((at) => now() - at < 7000), now()];
    return asks.length > 2;
  }
  // late: { at, ms } 둥지에서 at번째 이동부터 ms 동안 온 응답이 한꺼번에 늦게 온다.
  // 명령은 순서대로 실행된다.
  function answer(reply) {
    if (late && now() < late) held.push(reply);
    else add(reply);
  }
  // 웹 모노로그가 같은 접속으로 1분마다 보내는 조회.
  function monitor() {
    nextCheck = now() + 60_000;
    lastCheckedAt = new Date(now()).toISOString();
    for (const cmd of ["점수", "경험치"]) {
      add(`\n> ${cmd}\n`);
      const reply = game.reply(cmd);
      state.sent.pop();
      if (!ignored(cmd)) answer(reply);
    }
  }
  // startSignal: 누군가 막 산촌 혼잣말을 실행했다. 3초 뒤 가는 길 끝 방이 출력되고 첫 회차는
  // 8분 30초 뒤에 끝난다. 없으면 8초 뒤 회차가 끝나는 지금까지의 시험과 같다.
  let signaled = !scenario.startSignal;
  let nextSummit = now() + (scenario.startSignal ? 510_000 : 8000),
    nextMinute = nextSummit,
    nextTick = 0,
    hungry = now();
  timers.setTimeout = async (ms) => {
    const until = skipped + ms;
    while (true) {
      const timer = queue.filter((x) => x.at <= began + until).sort((a, b) => a.at - b.at)[0];
      if (!timer) break;
      queue = queue.filter((x) => x !== timer);
      skipped = Math.max(skipped, timer.at - began);
      timer.run();
    }
    skipped = until;
    if (held.length && now() >= late) add(held.splice(0).join(""));
    for (; now() - regenAt >= 11_000; regenAt += 11_000)
      state.movement = Math.min(640, state.movement + (scenario.world?.regen ?? 21));
    if (scenario.monitor && connected && now() >= nextCheck) monitor();
    // 포만감은 실측(40분에 약 6)처럼 줄어든다.
    const hunger = 400_000 / (scenario.hunger ?? 1);
    for (; now() - hungry >= hunger; hungry += hunger)
      state.fullness = Math.max(0, state.fullness - 1);
    if (state.fightMpAt && !state.fightMpRecovered) {
      if (now() - state.fightMpAt >= scenario.world.fightMp) {
        state.fightMpRecovered = true;
        state.mp = 3950;
        // fightMpQuiet: 실서버처럼 회복 때 상태 줄을 따로 보내지 않는다.
        if (!scenario.world.fightMpQuiet) add(`\n[${state.hp},${state.mp},${state.movement}] \n`);
      }
    } else if (!state.starving) state.mp = Math.min(3950, state.mp + Math.round(ms / 100));
    if (scenario.world?.heal && !state.hunting)
      state.hp = Math.min(2860, state.hp + Math.round(ms / 100));
    if (
      scriptState === "running" &&
      file !== summit &&
      ms >= 1000 &&
      !scenario.frozen &&
      now() >= nextTick
    ) {
      nextTick = now() + (scenario.slow ?? 0);
      if (batch + 1 === scenario.stopAt) return finish();
      if (batch + 1 === scenario.manualStopAt) {
        settleScript("stopped");
        token = "manual";
      } else if (batch + 1 === scenario.disconnectAt) {
        settleScript("stopped");
        lap = undefined;
        connected = false;
      } else await huntTick();
    }
    if (!signaled && scriptState === "running" && file === summit && now() - began >= 3000) {
      signaled = true;
      add(`\n${game.key(game.summitRoad.at(-1))}[${state.hp},${state.mp},${state.movement}] `);
    }
    if (scriptState === "running" && file === summit && now() >= nextMinute) {
      appendText(`\n싸움이 끝났습니다. 산촌 ${now()}\n`);
      nextMinute = now() + 60_000;
    }
    if (scriptState === "running" && file === summit && now() >= nextSummit) {
      if (summitLap === scenario.paperAtSummitLap) state.fullPaperLine = " 꽉 찬 흡령부\n";
      appendText(
        `\n당신 : ${summitLap}회차 50/50 [9]마리 총[9]마리 잡음. ` +
        `\n당신 : 스킬사냥 v1.1 ${summitLap}회차 완료 ${++summitLap}회차 시작 \n`,
      );
      nextSummit = now() + 510_000;
    }
    if (skipped > scenario.minutes * 60_000) return finish();
    await new Promise(setImmediate);
  };
  const chat = { on: () => chat, listen: () => chat };
  http.createServer = () => chat;
  fs.writeFileSync = (path, data, ...options) => {
    if (path === "/tmp/status.json") return;
    if (!disk && statePaths.has(path)) stateWrites.set(path, data);
    else write(path, data, ...options);
  };
  if (!disk) {
    // 임시 상태 파일은 rename 뒤에만 읽기에 반영하고, 종료 때 부모에게 전달한다.
    fs.readFileSync = (path, ...options) =>
      stateWrites.has(path) ? stateWrites.get(path) : read(path, ...options);
    fs.renameSync = (from, to) => {
      if (!stateWrites.has(from) || !statePaths.has(to)) return rename(from, to);
      stateWrites.set(to, stateWrites.get(from));
      stateWrites.delete(from);
    };
  }
  syncBuiltinESMExports();
  const character = () => ({
    id: characterId,
    name: who,
    connected,
    loginState: connected ? "ready" : "offline",
    connectionGeneration: connected ? 1 : 2,
    fileName: file.split("/").at(-1),
    scriptState,
    scriptToken: token,
    error: error ?? "",
    gameStatus: {
      state: "ok",
      lastCheckedAt,
      latest: {
        name: who,
        scriptState: "running",
        observedAt: new Date(now()).toISOString(),
        experience: state.xp,
        level: 101,
        fullness: state.fullness,
        hp: { current: state.hp, max: 2860 },
        mp: { current: 3950, max: 3950 },
        movement: { current: state.movement, max: 640 },
        stats: {
          strength: state.stats.힘,
          agility: state.stats.민첩성,
          intelligence: state.stats.지능,
          endurance: state.stats.인내,
          accuracy: state.stats.정확도,
          legStrength: state.stats.다리힘,
        },
      },
    },
  });
  globalThis.fetch = async (url, options) => {
    const body = options?.body && JSON.parse(options.body);
    const action = url.split("/").at(-1);
    if (body?.scriptToken && body.scriptToken !== token)
      return new Response("{}", { status: 409 });
    const { squareTrim } = scenario.world ?? {};
    if (action === "output" && squareTrim && state.at === "광장" && !state.trimmed) {
      const { trial } = JSON.parse(fs.readFileSync(growthFile, "utf8"));
      if (trial?.departReady && trial.stage === "hunt") {
        state.trimmed = true;
        text = text.slice(-squareTrim);
      }
    }
    if (action === "output")
      return Response.json({
        character: character(),
        text,
        ...(lap && { lap: lap.view() }),
      });
    if (action === "scripts")
      return Response.json({
        scripts: [{ id: summit }, { id: graveyard }, { id: nest }],
        singleLap: scenario.singleLap ?? true,
      });
    if (action === "stop") {
      if (scriptState === "running") settleScript("stopped");
      scriptState = "stopped";
      token = "stop-" + now();
      return Response.json({ scriptToken: token });
    }
    if (action === "run") {
      if (state.at !== "광장") throw Error("광장 밖에서 사냥 시작");
      runs.push([body.catalogId, !!body.lap]);
      state.sent.push("시작 " + zones[body.catalogId].name);
      file = body.catalogId;
      token = "run-" + runs.length;
      scriptState = "running";
      lap = undefined;
      lapOptions = body.lap;
      if (body.lap) {
        lap = new LapTrail(body.lap);
        batch = -1;
        state.spirit += scenario.income ?? 0;
        state.cleared = state.cleared.filter((x) => !/^(?:봉분|외딴|벌레굴|둥지)/.test(x));
        state.hunting = true;
      }
      else state.at = game.summitRoad.at(-1);
      appendText("\n싸움이 끝났습니다.\n");
      nextSummit = now() + 510_000;
      return Response.json({});
    }
    if (action !== "send") throw Error("예상하지 못한 요청 " + url);
    const cut = scenario.cut;
    if (cut && body.text === cut.cmd && (state.lapSteps ?? 0) === cut.steps) return finish();
    timeline.push([now(), body.text, state.at]);
    add(`\n> ${body.text}\n`);
    if (ignored(body.text)) {
      state.sent.push(body.text);
      add(scenario.chatter ?? "");
      return Response.json({ ok: true });
    }
    const fault = fightSend(body.text);
    if (fault) {
      // 늦은 응답은 그때의 체력으로 온다. 그사이 싸움에서 벗어났으면 오지 않는다.
      if (fault.ms !== undefined)
        setTimeout(() => {
          if (!state.fighting) return;
          add(game.reply(body.text));
          state.sent.pop();
        }, fault.ms);
      else if (fault.executed !== false) {
        game.reply(body.text);
        state.sent.pop();
      }
      state.sent.push(body.text);
      return Response.json({ ok: true });
    }
    let reply = game.reply(body.text);
    const { squareLine, bakkasHit } = scenario.world ?? {};
    if (squareLine && state.at === "광장" && !state.witchSteps) reply = squareLine + "\n" + reply;
    if (bakkasHit && body.text === "박카스 마셔" && !state.bakkasHit) {
      state.bakkasHit = true;
      setTimeout(() => {
        state.hp -= bakkasHit.hit;
        state.fighting = "흡혈박쥐";
        add(`\n당신을 보자, 흡혈박쥐가 갑자기 당신을 사정없이 공격한다!\n[${state.hp},${state.mp},${state.movement}] \n`);
      }, bakkasHit.ms);
    }
    // 명령은 실행됐지만 loseVisit번째 수련 방문에서 응답이 한 번 사라진 상황.
    if (body.text === "접수계") visit++;
    if (body.text === scenario.loseCommand && visit === scenario.loseVisit && !missed)
      missed = true;
    else {
      if (scenario.late && state.lapSteps === scenario.late.at) late ??= now() + scenario.late.ms;
      answer(reply);
    }
    return Response.json({ ok: true });
  };
  // 산촌 길의 방 기록은 시나리오가 직접 만들지 않고 가짜 지도에서 가져온다.
  const memory = JSON.parse(fs.readFileSync(growthFile, "utf8"));
  if (!scenario.idle || scenario.idle.trail) memory.trail ??= game.summitRoad.map((name) => roomKey(game.key(name)));
  fs.writeFileSync(growthFile, JSON.stringify(memory));
}
