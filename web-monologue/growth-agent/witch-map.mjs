import { hasExit, isSquare, prompt, reverse, witch, zones } from "./routes.mjs";
import { Homeward as YardHomeward, Links } from "./graveyard-map.mjs";

// 마녀촌도 묘지처럼 광장에서 원본 길로 몇 번 이동했는지(0~250)로 방을 구분한다. 1번이 광장
// 서쪽 방, 2번(west)이 서양이동으로 도착한 방, 24번(gate)이 마녀촌으로 들어간 첫 방이다.
// 원본 한 바퀴는 gate에서 시작해 250번(end)에서 끝나며, 원본 방목록을 격자로 따라가면 끝 방이
// gate와 같은 자리다. 다만 실서버로 확인하지 않아 같은 방으로 보지 않는다.
// 원본에서 보조기술 삼매신수를 쓰는 몹(보조기술몹목록). 그 밖의 방은 멸겁화를 쓴다.
export const assist = { skill: "삼매신수", mobs: ["좀비", "흑마법사"] };
// 공격하는 몹. 원본 주석에 있는 마녀촌 안의 몹은 위의 둘이고, 비단뱀("징그럽게 또아리를 튼 채
// 비단뱀이 꿈틀거리고 있다.")은 2026-12-19 실서버 시험 3번에서 1~4번 방마다 먼저 덤볐다. 이 밖의
// 이름은 공격하지 않고 지나가며 결과의 "모르는 줄"에 남긴다. WITCH_MOBS로 더할 수 있다.
// 독도마뱀, 흡혈박쥐, 거대쥐, 먹깨비, 검은염소는 시험 4번에서 보였거나 싸운 몹이다. 흡혈늑대부터
// 오크까지는 시험 5번에서 먼저 덤벼 싸운 몹이다. 이름은 띄어쓰기를 무시하고 맞춘다.
export const mobs = [
  ...assist.mobs,
  "비단뱀",
  "독도마뱀",
  "흡혈박쥐",
  "거대쥐",
  "먹깨비",
  "검은염소",
  "흡혈늑대",
  "염소뮤탄트",
  "양뮤탄트",
  "뱀뮤탄트",
  "두꺼비뮤탄트",
  "헤드리스",
  "오크",
];
// 공격하지 않고 지나가지만 사용자도 아닌 이름. 흑이무기, 흑마녀, 왕두꺼비는 시험 5번에서 보고
// 지나간 몹이고, 순돌이와 파랑새는 마녀촌의 NPC다. 흑주술사는 "동양인이면서 초빙되어 온 듯한
// 흑주술사가 서 있다."로 나온다. 이 이름의 줄은 모르는 줄로 남기고 사용자 겹침으로 세지 않는다.
// WITCH_MOBS에 넣으면 공격한다.
// 호롱불장수는 돌아다니는 NPC다(만나면 호롱불을 산다).
export const passBy = ["흑이무기", "흑마녀", "왕두꺼비", "흑주술사", "순돌이", "파랑새", "호롱불장수"];
// 공략(tip.md 8항)에서 지나가라는 북동쪽 하급악마와, 2026-12-19 실서버에서 마녀촌 입구에 서
// 있던 마계의 대장군 숙요마장. WITCH_MOBS에 있어도 먼저 치지 않고, 이 이름이 보이는 방에서는
// 공격 명령을 보내지 않는다.
export const avoid = ["하급악마", "숙요마장"];
export const shunned = (text = "") =>
  avoid.filter((name) => text.replace(/\s+/g, "").includes(name));
export function mobList(extra = "") {
  const names = extra
    .split(/[,\s]+/)
    .filter((name) => /^[가-힣]{1,12}$/.test(name) && !avoid.includes(name));
  return [...new Set([...mobs, ...names])];
}
export const skillFor = (found = []) =>
  found.some((name) => assist.mobs.includes(name)) ? assist.skill : "멸겁화";

// 서양의 숲 방에는 << >> 제목 줄이 없고 설명 한 줄 뒤에 출구가 나온다(2026-12-19 실서버).
// 그래서 마지막 출구 줄에서 위로 올라가며 제목이 있으면 제목을, 없으면 출구 바로 위의 설명
// 줄을 이름으로 쓴다. 상태 줄([체력,정신력,이동력])을 만나면 그 앞은 이전 화면이라 멈춘다.
// 실서버의 광장 서쪽 방 제목은 "광"과 "장" 사이가 탭이다(<< 광\t장 >>). 방 이름의 공백과 탭은
// 이어진 것까지 공백 하나로 맞춘다.
export const tidy = (key) => (typeof key === "string" ? key.replace(/[ \t]+/g, " ").trim() : key);
// 방 화면 없이 한 줄로 답하는 이동. 2026-12-19 실서버의 서양이동 응답은 "특수한 힘에 의하여
// 당신은 서양지역으로 옮겨 집니다."와 상태 줄뿐이었다. 한국이동은 확인하지 못했다. 거절은
// 웹 모노로그 전송 쪽이 먼저 가리므로 상태 줄까지 온 어떤 응답이든 받고 봐로 도착을 확인한다.
export const teleports = ["서양이동", "한국이동"];
export const moved = /옮겨\s*집니다|\[\d+,\d+,\d+\]/;
// 어두운 방. 실서버 문구는 아직 모른다(OLD-UTF8에도 없다). 이런 말이 있고 출구가 없으면 어두운
// 방으로 보고 호롱불을 켠다. 원문은 결과의 모르는 줄에 남긴다.
export const dark = /어둡|어두워|캄캄|깜깜|아무것도 보이지/;
export const arrival = new RegExp(
  `(?:출구는 [가-힣 ]+ 쪽|${dark.source})[\\s\\S]*?\\[\\d+,\\d+,\\d+\\]`,
);
export function roomKeyOf(text = "") {
  const exits = [...text.matchAll(/출구는 ([가-힣 ]+) 쪽/g)].at(-1);
  if (!exits) return null;
  const lines = text.slice(0, exits.index).split("\n").slice(0, -1);
  let title = null;
  for (let i = lines.length - 1; i >= 0 && i >= lines.length - 30; i--) {
    const line = lines[i].trim();
    if (/\[\d+,\d+,\d+\]/.test(line)) break;
    const titled = /<<\s*([^>]+?)\s*>>/.exec(line);
    if (titled) {
      title = titled[1];
      break;
    }
    if (!title && /[가-힣]/.test(line) && !line.startsWith("*")) title = line;
  }
  const rest = text.slice(exits.index).split(/\[\d+,\d+,\d+\]/)[0];
  const extra = /갈수 있는 곳은 ([가-힣0-9 ]+) 이다/.exec(rest)?.[1];
  return title ? [tidy(title), exits[1], extra].join("/") : null;
}

// 2026-12-19 실서버에서 광장부터 마녀촌 안 첫 방(25번)까지 걸어 본 방. 방 번호 → 확인한 값.
// 숲 방(3~22번)은 이름이 설명 줄이라 출구만 대조한다. 출구는 서버가 동 서 남 북 순으로 보인다.
export const seen = {
  1: { title: "광 장", exits: "동 서", extra: "치료소" },
  2: { title: "숲속의 공터", exits: "서" },
  ...Object.fromEntries(
    `동 서 남/동 북/동 남 북/동 서/서 북/동 서 남 북/서 남/남 북/남 북/남 북/남 북/동 남 북/
서 남 북/동 남 북/동 남 북/동 남/서 북/서 남/동 북/동 서 남 북`
      .split(/\/\s*/)
      .map((exits, i) => [3 + i, { exits }]),
  ),
  22: { exits: "동 서 남 북", extra: "샛길" },
  23: { title: "마녀촌 입구", exits: "서 남", extra: "마녀촌" },
  24: { title: "숲으로 가는길", exits: "동 북", extra: "숲" },
  25: { exits: "동 남 북" },
};
const plain = (dir) => ["동", "서", "남", "북"].includes(dir);

// 걸어서 돌아갈 확인된 길이 없는 방. 오번으로 돌아온다.
export class NeedRecall extends Error {}

// 광장 서쪽에서 서양이동으로 건너가는 사냥터 하나의 길과 지도. 마녀촌과 폐허수도원(ruin-map.mjs)이
// 쓴다. seen은 실서버에서 본 방, links는 걸어서 돌아올 수 있는 [방 번호, 명령, 방 번호]다.
export function westMap(script, seen, links) {
  const { outward, loop, bundles } = zones[script];
  const route = [...outward, ...loop];
  const gate = outward.length;
  const end = route.length;
  const west = outward.indexOf("서양이동") + 1;

  // 원본은 묶음을 다 옮긴 방에서만 몹을 찾는다. 그 방 번호 → 몇 번째 방인지.
  const stops = {};
  for (let n = gate, i = 0; i < bundles.length; i++) stops[(n += bundles[i].length)] = i + 1;
  const lapRooms = bundles.length;
  // n번 방까지 지나온 몹 찾는 방의 수. 한 바퀴의 진행으로 보여 준다.
  const reached = (n) => Object.keys(stops).filter((stop) => Number(stop) <= n).length;

  // 방이 실서버 기록과 맞는지. 기록이 없는 방은 맞는 것으로 본다.
  function matchesSeen(n, key) {
    const known = seen[n];
    if (!known) return true;
    const [title, exits, extra = ""] = tidy(key).split("/");
    return (
      exits === known.exits &&
      (known.title === undefined || title === known.title) &&
      (known.extra === undefined || extra.split(" ").includes(known.extra))
    );
  }
  const confirmed = { links, oneWay: null };

  // 광장 서쪽 방(1번)에서 광장으로 돌아가는 길은 광장의 서쪽 출구를 되짚는 것이라 쓴다.
  // 그 밖에는 confirmed와, 광장까지 맞게 걸어 돌아와 남긴 연결만 쓴다.
  class Chart extends Links {
    constructor(learned = {}, overlay = {}, ways = confirmed) {
      super({ ...learned.keys, ...overlay.keys });
      const barred = overlay.barred ?? [];
      const link = (from, dir, to) => {
        if (!barred.includes([from, dir, to].join())) this.link(from, dir, to);
      };
      for (let n = 0; n < end; n++) link(n, route[n], n + 1);
      link(1, reverse[route[0]], 0);
      if (Array.isArray(ways.oneWay))
        for (let n = 1; n < end; n++)
          if (plain(route[n]) && !ways.oneWay.includes(n)) link(n + 1, reverse[route[n]], n);
      for (const [from, dir, to] of ways.links ?? []) link(from, dir, to);
      for (const [from, dir, to] of learned.links ?? []) link(from, dir, to);
      for (const [from, dir, to] of overlay.walked ?? []) link(from, dir, to);
    }
    // 방향 이동은 지금 방에 그 출구가 보일 때만 쓴다. 서양이동 같은 명령은 출구 목록에
    // 나오지 않을 수 있어 확인하지 않는다.
    to(id, dir) {
      const key = this.keys[id];
      if (!key || (plain(dir) && !hasExit(key, dir))) return [];
      return super.to(id, dir);
    }
  }

  // 지나온 방을 남긴다. 원본 길과 다른 이동이나 기록과 다른 방이 나오면 그 번호를 돌려준다.
  function learn(learned, rooms) {
    for (const [n, { dir, key }] of rooms.entries()) {
      if (n > end || (n && dir !== route[n - 1])) return n;
      // 광장은 시각이나 다른 사용자에 따라 보이는 것이 달라 이름과 출구로만 대조한다.
      if (n === 0) {
        if (!isSquare(key)) return 0;
        continue;
      }
      if (!matchesSeen(n, key)) return n;
      const known = learned.keys[n];
      if (known === undefined) learned.keys[n] = key;
      else if (known !== key) return n;
    }
    return null;
  }
  function forget(learned, n) {
    for (const id of Object.keys(learned.keys))
      if (Number(id) >= n) delete learned.keys[id];
    learned.links = learned.links.filter(
      ([from, , to]) => !(Number(from) >= n || Number(to) >= n),
    );
  }

  // 확인된 연결로만 광장까지 걷는다. 확인된 길이 없거나 기록과 다른 방이 나오면 NeedRecall이나
  // 오류를 던지고, 호출한 쪽이 오번으로 돌아온다. 묘지와 달리 원본 길을 계속 가거나 모르는
  // 길을 되짚어 보지 않는다.
  class Homeward extends YardHomeward {
    constructor(learned, state, save, ways = confirmed) {
      super(learned, state, save);
      this.ways = ways;
    }
    chart(overlay = this.state) {
      return new Chart(this.learned, overlay, this.ways);
    }
    // 지금 방에서 광장까지 확인된 길이 있는지.
    walkable() {
      const { at, strayed, lost } = this.state;
      return !lost && !strayed && at.length === 1 && !!this.chart().home()[at[0]];
    }
    plan() {
      const { at } = this.state;
      if (at.length > 1) return this.sort();
      const best = this.chart().home()[at[0]];
      if (!best) throw new NeedRecall("걸어서 돌아갈 확인된 길 없음 · " + at[0] + "번 방");
      return { dir: best.dir, to: best.to, kind: "known" };
    }
    // 한국이동처럼 출구 목록에 나오지 않는 명령은 출구를 확인하지 않는다.
    usable(dir) {
      return !plain(dir) || super.usable(dir);
    }
    // 한국이동의 도착 방은 확인하지 못했다. 광장이 보이면 광장에 온 것으로 본다.
    arrive(plan, key) {
      // 광장으로 가는 이동은 광장이 보이면 도착으로 본다. 광장 제목은 시각과 공백에 따라 다를 수 있다.
      if ((plan.dir === "한국이동" || plan.to === "0") && isSquare(key)) {
        Object.assign(this.state, { pending: null, at: ["0"] });
        this.state.moves++;
        return this.save();
      }
      return super.arrive(plan, key);
    }
    async settle(move) {
      const { state } = this;
      if (state.pending?.dir === "한국이동" && !state.lost) {
        const key = await move("봐", prompt, null);
        if (isSquare(key)) {
          Object.assign(state, { pending: null, at: ["0"] });
          return this.save();
        }
      }
      return super.settle(move);
    }
  }

  return {
    route, gate, end, west, stops, lapRooms, reached, seen, matchesSeen, confirmed,
    Chart, Homeward, learn, forget,
  };
}
// 숲속의 공터(2번)의 한국이동과, 3번 방부터 last번 방까지 온 방향으로 되짚는 길.
export const backLinks = (script, last) => [
  [2, "한국이동", 1],
  ...Array.from({ length: last - 2 }, (_, i) => [3 + i, reverse[zones[script].outward[2 + i]], 2 + i]),
];

// 걸어서 돌아오는 연결. 확인 전인 구간에서는 걷지 않고 오번으로 돌아온다.
// - links: [방 번호, 명령, 방 번호].
//   · 숲속의 공터(2번)의 한국이동. 실서버에서 명령이 있는 것만 확인했고 도착 방은 모른다.
//     광장이나 광장 서쪽 방(1번)에 닿으면 맞은 것으로 보고, 다른 방이면 오번으로 돌아온다.
//   · 숲 방(3~22번)을 온 방향으로 되짚는 길. 방마다 그 출구가 있는 것을 확인했고(seen),
//     되짚어 걸어 본 적은 없어 도착한 방을 기록과 대조한다.
//   · 숲으로 가는길(24번)의 숲 → 마녀촌 입구(23번). 실서버에서 확인했다. 다만 마녀촌 입구의
//     남쪽은 22번이 아닌 다른 숲 속이라 23번에서 광장까지는 걸어갈 길이 없다.
// - oneWay: 한 방향 통로를 지나는 이동의 번호(route 색인, 그 이동으로 n+1번 방에 닿는다).
//   null이면 위치를 모르는 것이라 마녀촌 안을 되짚지 않는다. 입구까지는 찾지 못했다.
export const {
  route, gate, end, west, stops, lapRooms, reached, matchesSeen, confirmed,
  Chart, Homeward, learn, forget,
} = westMap(witch, seen, [...backLinks(witch, 22), [24, "숲", 23]]);
