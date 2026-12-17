import { hasExit, nest, reverse, zones } from "./routes.mjs";
import { Chart as Yard, den, Homeward as YardHomeward, Links } from "./graveyard-map.mjs";

// 벌레둥지도 이름과 출구가 같은 방이 많아 광장에서 원본 길로 몇 번 이동했는지(0~49)로
// 방을 구분한다. 0~17번은 묘지로 가는 길과 같고 20번이 벌레굴 입구, 21번이 땅속 첫 방이다.
const { outward, loop } = zones[nest];
export const route = [...outward, ...loop];
export const gate = outward.length;
export const end = route.length;
export const denAt = gate - 1;

// 종합매뉴얼.chm의 벌레둥지 지도. "방: 방향+이웃 ..."이고 1번이 땅속 첫 방이다.
// 원본 방목록을 이 지도에서 따라가면 모든 이동이 맞고 1번으로 돌아온다.
// 7→8, 12→13, 18→19, 23→24는 한 방향이라 반대쪽을 적지 않았다. 지도에만 있고 원본이
// 쓰지 않는 5→11, 16→22(방향 모름)와 8↔19는 확인할 근거가 하나뿐이라 뺐다.
const manual = Object.fromEntries(
  `1: 북2 | 2: 남1 동3 서14 | 3: 서2 북4 동13 | 4: 남3 북5 | 5: 남4 서6 | 6: 동5 북7
7: 남6 북8 | 8: 동9 | 9: 서8 동10 | 10: 서9 남11 | 11: 북10 남12 | 12: 북11 남13
13: 서3 | 14: 동2 북15 서24 | 15: 남14 북16 | 16: 남15 동17 | 17: 서16 북18
18: 남17 북19 | 19: 서20 | 20: 동19 서21 | 21: 동20 남22 | 22: 북21 남23
23: 북22 남24 | 24: 동14`
    .split(/ \| |\n/)
    .map((line) => {
      const [room, ways] = line.split(": ");
      return [room, ways.split(" ").map((way) => [way[0], way.slice(1)])];
    }),
);
// 길 번호 → 지도의 방 번호.
export const roomAt = {};
for (let n = gate, room = "1"; ; n++) {
  roomAt[n] = room;
  if (n === end) break;
  room = manual[room].find(([dir]) => dir === route[n])?.[1];
  if (!room) throw Error("벌레둥지 지도와 원본 길이 다름 · " + n);
}
const numbers = Object.keys(roomAt);
const twins = (n) => numbers.filter((id) => roomAt[id] === roomAt[n]);

// 묘지에서 벌레굴 입구를 지나 나오면서 실서버로 확인한 방.
const { keys: yardKeys } = new Yard();
const seenKeys = {
  ...Object.fromEntries([13, 14, 15, 16, 17].map((n) => [n, yardKeys[n]])),
  18: yardKeys[22],
  19: yardKeys[23],
  [denAt]: yardKeys[den],
};
export const denKey = seenKeys[denAt];

// 매뉴얼 지도에 있는 출구가 모두 보이는지. 땅속 첫 방을 확인하거나, 응답을 놓친 이동이
// 되었는지 가릴 때만 쓴다. 지도의 출구 하나가 실제와 달라도 아는 길로는 돌아가야 한다.
export function expected(n, key) {
  return (
    !!key &&
    manual[roomAt[n]].every(([dir]) => hasExit(key, dir)) &&
    (roomAt[n] !== "1" || hasExit(key, "위"))
  );
}

// 한 번 지나간 방은 같은 방을 가리키는 다른 번호에서도 아는 방이다.
function fill(keys) {
  for (const n of numbers)
    if (keys[n] === undefined) {
      const twin = twins(n).find((id) => keys[id] !== undefined);
      if (twin) keys[n] = keys[twin];
    }
  return keys;
}

// 광장과 땅속 첫 방 사이는 왕복을 마친 길이다. 안에서는 지나가 본 방끼리만 잇는다.
// 되짚는 연결은 매뉴얼 지도에 양방향이고 지금 방에 그 출구가 보일 때만 쓴다.
export class Chart extends Links {
  constructor(learned = {}, overlay = {}) {
    super(fill({ ...learned.keys, ...seenKeys, ...overlay.keys }));
    const barred = overlay.barred ?? [];
    const link = (from, dir, to) => {
      if (!barred.includes([from, dir, to].join())) this.link(from, dir, to);
    };
    for (let n = 0; n < gate; n++) {
      link(n, route[n], n + 1);
      link(n + 1, reverse[route[n]], n);
    }
    for (const n of numbers)
      for (const [dir, room] of manual[roomAt[n]])
        for (const to of numbers) if (roomAt[to] === room) link(n, dir, to);
  }
  to(id, dir) {
    return this.keys[id] && hasExit(this.keys[id], dir) ? super.to(id, dir) : [];
  }
}

// 지나온 방을 남긴다. 기록과 다른 방이 나오면 그 번호를 돌려준다. 매뉴얼 지도에서 같은
// 방인데 이름이나 출구가 다른 것도 포함한다.
export function learn(learned, rooms) {
  for (const [n, { dir, key }] of rooms.entries()) {
    if (n > end || (n && dir !== route[n - 1])) return n;
    const known = new Chart(learned).keys[n];
    if (known === undefined) learned.keys[n] = key;
    else if (known !== key) return n;
  }
  return null;
}
// 왕복을 마친 광장~땅속 길을 남긴다. 확인한 기록과 다른 방이 있으면 그 번호를 돌려준다.
export function learnRoad(learned, trail) {
  const odd = trail.findIndex((key, n) =>
    n === gate ? !expected(n, key) : (seenKeys[n] ?? key) !== key,
  );
  for (const [n, key] of trail.entries())
    if (!(n in seenKeys)) learned.keys[n] = key;
  return odd < 0 ? null : odd;
}
export function forget(learned, n) {
  for (const id of Object.keys(learned.keys))
    if (Number(id) >= n) delete learned.keys[id];
}
// 실행기가 대조할 길. 광장부터 빠짐없이 아는 방이다.
export function knownTrail(learned) {
  const { keys } = new Chart(learned);
  const trail = [];
  while (trail.length <= end && keys[trail.length] !== undefined)
    trail.push(keys[trail.length]);
  return trail;
}

// 땅속에서 n번 방부터 벌레굴 입구까지 나가는 칸 수. 되짚는 길을 모르면 원본 길을 잇는다.
export function exitSteps(learned, n) {
  const best = new Chart(learned).home();
  let steps = 0;
  for (let at = Number(n); at >= gate && steps <= route.length; steps++)
    at = Number(best[at]?.to ?? at + 1);
  return steps;
}

// 벌레둥지 어느 방에서든 땅속 첫 방을 거쳐 광장까지 돌아온다. 지나온 방으로 되짚는 길이
// 없으면(지도에서 한 방향으로 들어온 8~12번과 19~23번 방) 원본 길을 이어 간다. 도착한
// 방이 기록과 다르거나 다음 출구가 없으면 다른 길을 찾아보지 않고 멈춘다.
export class Homeward extends YardHomeward {
  static locate(rooms, pending, mismatch) {
    const last = rooms.length - 1;
    // 땅속 첫 방은 위로 나가는 출구가 있는 하나뿐인 방이라 앞의 기록과 관계없이 알아본다.
    if (last > gate && !pending && rooms[last].key === rooms[gate].key)
      return super.locate(rooms.slice(0, gate + 1), null, null);
    if (mismatch === null || mismatch <= gate)
      return super.locate(rooms, pending, mismatch);
    return {
      ...super.locate(rooms, pending, null),
      lost: "기록과 다른 방 · " + mismatch + "번 " + rooms[mismatch].key,
    };
  }
  chart(overlay = this.state) {
    return new Chart(this.learned, overlay);
  }
  unseen(pending, key, here) {
    if (pending.to <= denAt) return super.unseen(pending, key, here);
    const there = expected(pending.to, key);
    if (key !== here) return there ? "there" : null;
    return there ? null : "here";
  }
  arrive(plan, key) {
    const known = this.chart().keys[plan.to];
    if (["known", "on"].includes(plan.kind) && known !== undefined && known !== key)
      this.lose("기록과 다른 방 · " + key);
    super.arrive(plan, key);
  }
  plan() {
    const { at } = this.state;
    if (at.length > 1) return this.sort();
    const id = at[0];
    const best = this.chart().home()[id];
    if (best) return { dir: best.dir, to: best.to, kind: "known" };
    const n = Number(id);
    if (n < gate || n >= end || !hasExit(this.key, route[n]))
      this.lose("광장으로 가는 길 없음 · " + this.key);
    return { dir: route[n], to: String(n + 1), kind: "on" };
  }
}
