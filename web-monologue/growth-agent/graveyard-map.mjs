import { graveyard, hasExit, prompt, reverse, StayedPut, zones } from "./routes.mjs";

// 묘지 방은 이름과 출구가 같은 곳이 많다. 그래서 방 이름이 아니라 광장에서 원본 길로
// 몇 번 이동했는지(0~86)로 방을 구분하고, 이름과 출구는 도착을 확인할 때만 쓴다.
const { outward, lap } = zones[graveyard];
export const route = [...outward, ...lap];
export const gate = outward.length;
export const end = route.length;
export const den = "벌레굴 입구";

// 2026-12-16 실서버 시험에서 지나간 방(13~41번)과 광장까지 걸어 나온 길.
const seenKeys = {
  [den]: "잔디밭/동 남 북/벌레굴 땅속",
  ...Object.fromEntries(
    `오솔길/동 서/ 오솔길/동 남/ 오솔길/남 북/ 오솔길/남 북/ 잔디밭/동 서 남 북/
공동묘지/서 남 북/ 잔디밭/서 북/ 공동묘지/동 북/ 잔디밭/동 서 남 북/ 잔디밭/동 서 남/
썩은 나무 숲/동 서 남/ 지하묘지/동 서 북/ 잔디밭/남 북/ 잔디밭/동 남 북/ 잔디밭/서 남/
공동묘지/서 북/ 잔디밭/동 남 북/ 잔디밭/동 남 북/ 지하묘지/동 서 남/ 공동묘지/동 서 남 북/
잔디밭/서 북/ 썩은 나무 숲/동 서 북/ 잔디밭/동 남 북/ 잔디밭/남 북/ 잔디밭/동 북/
잔디밭/동 서 남/ 잔디밭/동 서 북/ 공동묘지/동 남/ 잔디밭/동 서 남 북/`
      .split(/\/\s/)
      .map((key, i, all) => [13 + i, i < all.length - 1 ? key + "/" : key]),
  ),
};
const seenLast = 41;
const seenLinks = [
  // 25번에서 멈출 때까지 되짚은 길. 24 → 25는 한 방향이라 25 → 24는 없다.
  ...Array.from({ length: seenLast - 25 }, (_, i) => [
    26 + i,
    reverse[route[25 + i]],
    25 + i,
  ]),
  [25, "북", den],
  [den, "동", 23],
  [23, "동", 22],
  [22, "동", 17],
];
// 벌레굴 입구의 왕역귀는 멸겁화를 30번 넘게 써야 잡히고 경험치가 없다(5분 이상).
// 확인된 다른 길이 이만큼 더 길어도 그쪽으로 돌아간다.
const denCost = 20;

// 번호를 붙인 방의 이름·출구와, 확인된 방향별 연결.
export class Links {
  constructor(keys = {}) {
    this.keys = keys;
    // 같은 방을 두 번 지나면 번호가 둘이라 한 방향에 이어진 번호도 여럿일 수 있다.
    this.exits = {};
  }
  link(from, dir, to) {
    const ids = ((this.exits[from] ??= {})[dir] ??= []);
    if (!ids.includes(String(to))) ids.push(String(to));
  }
  to(id, dir) {
    return (this.exits[id]?.[dir] ?? []).filter((to) => this.keys[to] !== undefined);
  }
  cost() {
    return 1;
  }
  // 확인된 연결만 써서 광장까지 남은 거리와 다음 이동.
  home() {
    const best = { 0: { cost: 0 } };
    for (let changed = true; changed; ) {
      changed = false;
      for (const [from, exits] of Object.entries(this.exits))
        for (const dir of Object.keys(exits))
          for (const to of this.to(from, dir)) {
            if (!best[to]) continue;
            const cost = best[to].cost + this.cost(to);
            if (best[from] && best[from].cost <= cost) continue;
            best[from] = { cost, dir, to };
            changed = true;
          }
    }
    return best;
  }
}

// learned = { keys: { 방 번호: 이름과 출구 }, links: [[방, 방향, 방]] }
// 원본 길의 다음 방은 keys에 있으면 확인된 연결이다. 돌아오는 연결은 links에만 있다.
export class Chart extends Links {
  constructor(learned = {}, overlay = {}) {
    super({ ...learned.keys, ...seenKeys, ...overlay.keys });
    const barred = overlay.barred ?? [];
    const link = (from, dir, to) => {
      if (!barred.includes([from, dir, to].join())) this.link(from, dir, to);
    };
    for (const [from, dir, to] of learned.links ?? []) link(from, dir, to);
    for (const [from, dir, to] of seenLinks) link(from, dir, to);
    for (let n = 0; n < end; n++) {
      link(n, route[n], n + 1);
      // 광장과 입구 사이는 왕복을 마쳐야 사냥을 시작한다.
      if (n < gate) link(n + 1, reverse[route[n]], n);
    }
    for (const [from, dir, to] of overlay.walked ?? []) link(from, dir, to);
  }
  cost(to) {
    return 1 + (to === den ? denCost : 0);
  }
}

// 사냥 중 지나온 방을 남긴다. 기록과 다른 방이 나오면 그 번호를 돌려주고 거기서 멈춘다.
export function learn(learned, rooms) {
  const { keys } = new Chart(learned);
  for (const [n, { dir, key }] of rooms.entries()) {
    if (n > end || (n && dir !== route[n - 1])) return n;
    if (keys[n] === undefined) learned.keys[n] = key;
    else if (keys[n] !== key) return n;
  }
  return null;
}
// 왕복을 마친 광장~입구 길을 남긴다. 실서버 기록과 다른 방이 있으면 그 번호를 돌려준다.
export function learnRoad(learned, trail) {
  const odd = trail.findIndex((key, n) => (seenKeys[n] ?? key) !== key);
  for (const [n, key] of trail.entries())
    if (!(n in seenKeys)) learned.keys[n] = key;
  return odd < 0 ? null : odd;
}
// n번부터 다시 확인하게 한다. 위의 실서버 기록은 지우지 않는다.
export function forget(learned, n) {
  for (const id of Object.keys(learned.keys))
    if (Number(id) >= n) delete learned.keys[id];
  learned.links = learned.links.filter(
    ([from, , to]) => !(Number(from) >= n || Number(to) >= n),
  );
}
// 광장부터 빠짐없이 아는 방. 실행기가 이 방들을 이동할 때마다 대조한다.
export function knownTrail(learned) {
  const { keys } = new Chart(learned);
  const trail = [];
  while (trail.length <= end && keys[trail.length] !== undefined)
    trail.push(keys[trail.length]);
  return trail;
}

// 묘지 어느 방에서든 광장까지 돌아온다. 확인된 연결을 먼저 쓰고, 없으면 온 방향을
// 되짚거나 원본 길을 계속 간다. 도착한 방이 예상과 다르면 직전 방으로 물러나고,
// 그것도 확인되지 않으면 더 움직이지 않는다. 이동 전마다 상태를 저장한다.
export class Homeward {
  constructor(learned, state, save = () => {}) {
    this.learned = learned;
    this.state = state;
    this.save = () => save(state);
  }
  // rooms는 광장부터 지나온 방, pending은 결과를 모르는 마지막 이동이다.
  static locate(rooms, pending, mismatch) {
    const last = rooms.length - 1;
    const strayed = mismatch !== null && mismatch === last && last > 0;
    const known = strayed ? rooms.slice(0, -1) : rooms;
    const at = known.length - 1;
    const step = pending && {
      dir: pending.dir,
      ...(pending.kind === "back"
        ? { to: String(at - 1), kind: "known" }
        : { to: String(at + 1), kind: "on" }),
    };
    return {
      at: [String(at)],
      pending: step ?? null,
      keys: Object.fromEntries(known.map(({ key }, i) => [i, key])),
      walked: [],
      barred: [],
      // 예상과 다른 방이면 직전 방(anchor)부터 쌓은 이동을 거꾸로 되돌린다.
      anchor: strayed
        ? { id: String(at), walked: 0, option: [at, rooms[last].dir, last].join() }
        : null,
      stack: strayed ? [{ dir: rooms[last].dir, key: rooms[last].key }] : [],
      strayed,
      moves: 0,
      guessed: false,
      lost:
        mismatch !== null && !strayed ? "기록과 다른 길 · " + mismatch + "번" : null,
    };
  }
  chart(overlay = this.state) {
    return new Chart(this.learned, overlay);
  }
  // 처음 가는 방이라 대조할 기록이 없을 때, 지금 방이 이동한 뒤의 방("there")인지
  // 이동하기 전의 방("here")인지 가린다. 가릴 수 없으면 null이다.
  unseen(pending, key, here) {
    return key === here || !hasExit(key, reverse[pending.dir]) ? null : "there";
  }
  get key() {
    const { strayed, stack, at } = this.state;
    return strayed ? stack.at(-1).key : this.chart().keys[at[0]];
  }
  lose(reason) {
    this.state.lost = reason;
    this.save();
    throw Error(reason);
  }
  usable(dir) {
    return hasExit(this.key, dir);
  }
  async step(move, plan) {
    if (!this.usable(plan.dir))
      this.lose("되돌아갈 출구 없음 · " + this.key);
    this.state.pending = plan;
    this.save();
    let key;
    try {
      key = await move(plan.dir, prompt, this.key);
    } catch (error) {
      if (error instanceof StayedPut) {
        this.state.pending = null;
        this.save();
      }
      throw error;
    }
    if (!key) this.lose(plan.dir + " 도착 방 미확인");
    this.arrive(plan, key);
  }
  arrive(plan, key) {
    const { state } = this;
    const chart = this.chart();
    const from = state.at[0];
    state.pending = null;
    state.moves++;
    if (plan.kind === "rewind") {
      if (key !== this.behind()) this.lose("기록과 다른 방 · " + key);
      state.stack.pop();
      if (!state.stack.length) {
        const { id, walked, option } = state.anchor;
        state.at = [id];
        state.walked.length = walked;
        state.barred.push(option);
        state.anchor = null;
        state.strayed = false;
      }
      return this.save();
    }
    if (plan.kind === "sort") {
      state.at = this.reach(state.at, plan.dir).filter((id) => chart.keys[id] === key);
      if (!state.at.length) this.lose("기록과 다른 방 · " + key);
      return this.save();
    }
    const guess = plan.kind !== "known";
    const fresh = !chart.to(from, plan.dir).includes(plan.to);
    if (plan.kind === "on" && chart.keys[plan.to] === undefined)
      state.keys[plan.to] = chart.keys[plan.to] = key;
    const matches = chart.keys[plan.to] === key;
    if (!matches && !guess && !state.anchor)
      this.lose("기록과 다른 방 · " + key);
    if (!state.anchor && (plan.kind === "loop" || !matches))
      state.anchor = {
        id: from,
        walked: state.walked.length,
        option: [from, plan.dir, plan.to].join(),
      };
    if (state.anchor) state.stack.push({ dir: plan.dir, key });
    if (matches) {
      if (fresh) {
        state.walked.push([from, plan.dir, plan.to]);
        state.guessed = true;
      }
      state.at = [plan.to];
    } else state.strayed = true;
    this.save();
  }
  // 되돌아가는 중에 다음으로 나와야 할 방.
  behind() {
    const { stack, anchor } = this.state;
    return stack.at(-2)?.key ?? this.chart().keys[anchor.id];
  }
  reach(ids, dir) {
    const chart = this.chart();
    return [...new Set(ids.flatMap((id) => chart.to(id, dir).slice(0, 1)))];
  }
  // 현재 방을 다시 보고 결과를 모르는 마지막 이동을 정리한다.
  async settle(move) {
    const { state } = this;
    if (state.lost) throw Error(state.lost);
    const key = await move("봐", prompt, null);
    if (!key) throw Error("현재 방 미확인");
    const { pending } = state;
    const here = this.key;
    if (!pending) {
      if (key !== here) this.lose("기록과 다른 방 · " + key);
      return;
    }
    const unclear = () =>
      this.lose("마지막 이동 " + pending.dir + " 결과 불명 · " + key);
    const chart = this.chart();
    if (pending.kind === "sort") {
      state.at = [...new Set([...state.at, ...this.reach(state.at, pending.dir)])].filter(
        (id) => chart.keys[id] === key,
      );
      if (!state.at.length) unclear();
    } else {
      const there = pending.kind === "rewind" ? this.behind() : chart.keys[pending.to];
      if (there === undefined) {
        const side = this.unseen(pending, key, here);
        if (side === "there") return this.arrive(pending, key);
        if (!side) unclear();
      } else if (key !== here && key !== there) unclear();
      else if (key === there && key === here) {
        if (state.anchor) unclear();
        // 두 방의 이름과 출구가 같다. 갈림길이 다르면 다음 이동에서 가려진다.
        state.at = [...state.at, pending.to];
      } else if (key === there) return this.arrive(pending, key);
    }
    state.pending = null;
    this.save();
  }
  // 후보 방마다 확인된 같은 방향으로 가서 도착한 방으로 가린다.
  sort() {
    const { at } = this.state;
    const chart = this.chart();
    const options = Object.keys(chart.exits[at[0]] ?? {})
      .filter((dir) => at.every((id) => chart.to(id, dir).length))
      .map((dir) => {
        const next = this.reach(at, dir);
        return { dir, left: next.length - new Set(next.map((id) => chart.keys[id])).size };
      })
      .sort((a, b) => a.left - b.left);
    if (!options.length || options[0].left)
      this.lose("위치를 가릴 수 없음 · " + at.join(", ") + "번 방");
    return { dir: options[0].dir, kind: "sort" };
  }
  plan() {
    const { at, barred } = this.state;
    if (at.length > 1) return this.sort();
    const chart = this.chart();
    const best = chart.home();
    const id = at[0];
    if (best[id]) return { dir: best[id].dir, to: best[id].to, kind: "known" };
    const n = Number(id);
    const options = [];
    if (n === end) {
      // 원본은 마지막 방에서 바로 다음 회차를 시작한다. 입구나 1번 방과 같아 보이면
      // 그 방에서 확인된 길을, 아니면 다음 회차의 첫 이동을 해 보고 1번 방인지 대조한다.
      for (const twin of [gate, gate + 1])
        if (chart.keys[twin] === this.key && best[twin])
          options.push({ dir: best[twin].dir, to: best[twin].to, kind: "loop" });
      options.push({ dir: route[gate], to: String(gate + 1), kind: "loop" });
    }
    for (let k = n; k > 0; k--) {
      if (best[k]) {
        options.push({ dir: reverse[route[n - 1]], to: String(n - 1), kind: "back" });
        break;
      }
      const dir = reverse[route[k - 1]];
      if (!hasExit(chart.keys[k], dir) || barred.includes([k, dir, k - 1].join())) break;
    }
    if (n < end) options.push({ dir: route[n], to: String(n + 1), kind: "on" });
    const plan = options.find(
      ({ dir, to }) =>
        hasExit(this.key, dir) && !barred.includes([id, dir, to].join()),
    );
    return plan ?? this.lose("광장으로 가는 길 없음 · " + this.key);
  }
  async home(move) {
    const { state } = this;
    await this.settle(move);
    while (state.strayed || state.at.join() !== "0") {
      // 한 바퀴를 앞으로 돌고 되짚어도 넘지 않는 횟수.
      if (state.moves > 4 * end) this.lose("복귀 이동이 너무 많음");
      await this.step(
        move,
        state.strayed
          ? { dir: reverse[state.stack.at(-1).dir], kind: "rewind" }
          : this.plan(),
      );
    }
    // 광장까지 모두 맞았을 때만 새로 쓴 연결을 다음 복귀에 남긴다.
    const { keys } = this.chart({});
    for (const [from, dir, to] of state.walked) {
      keys[to] ?? (this.learned.keys[to] = state.keys[to]);
      if (Number(to) !== Number(from) + 1) this.learned.links.push([from, dir, to]);
    }
    return state.guessed ? "새로 확인한 길" : "확인된 길";
  }
}
