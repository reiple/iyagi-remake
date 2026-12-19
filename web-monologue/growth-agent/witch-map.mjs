import { hasExit, isSquare, reverse, witch, zones } from "./routes.mjs";
import { Homeward as YardHomeward, Links } from "./graveyard-map.mjs";

// 마녀촌도 묘지처럼 광장에서 원본 길로 몇 번 이동했는지(0~250)로 방을 구분한다. 1번이 광장
// 서쪽 방, 2번(west)이 서양이동으로 도착한 방, 24번(gate)이 마녀촌으로 들어간 첫 방이다.
// 원본 한 바퀴는 gate에서 시작해 250번(end)에서 끝나며, 원본 방목록을 격자로 따라가면 끝 방이
// gate와 같은 자리다. 다만 실서버로 확인하지 않아 같은 방으로 보지 않는다.
const { outward, loop, bundles } = zones[witch];
export const route = [...outward, ...loop];
export const gate = outward.length;
export const end = route.length;
export const west = outward.indexOf("서양이동") + 1;

// 원본은 묶음을 다 옮긴 방에서만 몹을 찾는다(한 바퀴 118방). 그 방 번호 → 몇 번째 방인지.
export const stops = {};
for (let n = gate, i = 0; i < bundles.length; i++) stops[(n += bundles[i].length)] = i + 1;
export const lapRooms = bundles.length;
// n번 방까지 지나온 몹 찾는 방의 수. 한 바퀴의 진행으로 보여 준다.
export const reached = (n) => Object.keys(stops).filter((stop) => Number(stop) <= n).length;

// 원본에서 보조기술 삼매신수를 쓰는 몹(보조기술몹목록). 그 밖의 방은 멸겁화를 쓴다.
export const assist = { skill: "삼매신수", mobs: ["좀비", "흑마법사"] };
// 공격하는 몹. 원본 주석에 있는 마녀촌 안의 몹은 위의 둘뿐이다. 이 밖의 이름은 공격하지 않고
// 지나가며 결과의 "모르는 줄"에 남긴다. 실서버 시험 뒤 WITCH_MOBS로 더할 수 있다.
export const mobs = [...assist.mobs];
// 공략(tip.md 8항)에서 지나가라는 북동쪽 하급악마. WITCH_MOBS에 있어도 먼저 치지 않는다.
export const avoid = ["하급악마"];
export function mobList(extra = "") {
  const names = extra
    .split(/[,\s]+/)
    .filter((name) => /^[가-힣]{1,12}$/.test(name) && !avoid.includes(name));
  return [...new Set([...mobs, ...names])];
}
export const skillFor = (found = []) =>
  found.some((name) => assist.mobs.includes(name)) ? assist.skill : "멸겁화";

// 실서버에서 확인할 것. 확인 전에는 비워 두고, 그 구간에서는 걷지 않고 오번으로 돌아온다.
// - links: 확인한 [방 번호, 명령, 방 번호]. 서양에서 광장으로 돌아오는 명령, 샛길·마녀촌으로
//   들어간 방에서 되돌아 나오는 명령을 여기에 넣는다.
// - oneWay: 한 방향 통로를 지나는 이동의 번호(route 색인, 그 이동으로 n+1번 방에 닿는다).
//   null이면 위치를 모르는 것이라 마녀촌과 서양 길을 되짚지 않는다. 배열이면 그 이동만 빼고
//   방향 이동(동서남북)을 되짚는다.
export const confirmed = { links: [], oneWay: null };

const plain = (dir) => ["동", "서", "남", "북"].includes(dir);

// 광장 서쪽 방(1번)에서 광장으로 돌아가는 길은 광장의 서쪽 출구를 되짚는 것이라 쓴다.
// 그 밖에는 confirmed와, 광장까지 맞게 걸어 돌아와 남긴 연결만 쓴다.
export class Chart extends Links {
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
export function learn(learned, rooms) {
  for (const [n, { dir, key }] of rooms.entries()) {
    if (n > end || (n && dir !== route[n - 1])) return n;
    // 광장은 시각이나 다른 사용자에 따라 보이는 것이 달라 이름과 출구로만 대조한다.
    if (n === 0) {
      if (!isSquare(key)) return 0;
      continue;
    }
    const known = learned.keys[n];
    if (known === undefined) learned.keys[n] = key;
    else if (known !== key) return n;
  }
  return null;
}
export function forget(learned, n) {
  for (const id of Object.keys(learned.keys))
    if (Number(id) >= n) delete learned.keys[id];
  learned.links = learned.links.filter(
    ([from, , to]) => !(Number(from) >= n || Number(to) >= n),
  );
}

// 걸어서 돌아갈 확인된 길이 없는 방. 오번으로 돌아온다.
export class NeedRecall extends Error {}

// 확인된 연결로만 광장까지 걷는다. 확인된 길이 없거나 기록과 다른 방이 나오면 NeedRecall이나
// 오류를 던지고, 호출한 쪽이 오번으로 돌아온다. 묘지와 달리 원본 길을 계속 가거나 모르는
// 길을 되짚어 보지 않는다.
export class Homeward extends YardHomeward {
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
}
