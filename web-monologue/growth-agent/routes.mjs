export const village = "평타사냥V1.0/평타사냥/(50)폐가촌_구리마녀제외.scs";
export const summit = "스킬사냥V1.1/(80)산촌_멸겁화.scs";
export const graveyard = "스킬사냥V1.1/(150)묘지_멸겁화.scs";
const skillLap = /당신 : 스킬사냥 v1\.1 \d+회차 완료 \d+회차 시작/;

// 구역마다 다른 값. last는 회차 마지막 방 번호, outward는 원본 SCS의 방목록[0]이다.
export const zones = {
  [village]: {
    name: "폐가촌",
    last: 122,
    lap: /당신 : 평타사냥 v1\.0 \d+회차 완료 \d+회차 시작 10초간 대기/,
  },
  [summit]: {
    name: "산촌",
    last: 50,
    lap: skillLap,
    outward: [
      "북",
      "나가는길",
      "북",
      "서",
      "북",
      "서",
      ...Array(8).fill("북"),
      "서",
    ],
    // The last lap can stop one room south of the recorded trail endpoint.
    overrun: { room: "좁은 산길/서 남 북/아래", dir: "북", end: "좁은 산길/동 남/" },
  },
  [graveyard]: {
    name: "묘지",
    last: 40,
    lap: skillLap,
    outward: [
      "북",
      "나가는길",
      "북",
      "서",
      "북",
      "서",
      "북",
      ...Array(7).fill("서"),
      ...Array(3).fill("남"),
    ],
  },
};
export const outward = zones[summit].outward;
export const zone = (script = village) => zones[script].name;
export const fileOf = (script) => script.split("/").at(-1);
export const lapMark = (script) =>
  zones[script].last + "/" + zones[script].last;
export function roomProgress(text, script = village) {
  return [
    ...text
      .slice(-24000)
      .matchAll(
        new RegExp("당신 : (\\d+회차 \\d+/" + zones[script].last + ") ", "g"),
      ),
  ].at(-1)?.[1];
}
export function lapComplete(text, script = village) {
  return zones[script].lap.test(text);
}

const reverse = {
  북: "남",
  남: "북",
  서: "동",
  동: "서",
  나가는길: "광장",
};
const prompt = /<<[^>]+>>[\s\S]*?출구는 [가-힣 ]+ 쪽[\s\S]*?\[\d+,\d+,\d+\]/;
const hasExit = (key, dir) => key.split(/[ /]/).includes(dir);
export const isSquare = (key) =>
  !!key?.includes("승강기") && key.includes("게시판");

// Record the actual room signatures, then traverse the inverse path before
// allowing a trial. A missing or changed signature stops all further moves.
export async function survey(move, script = summit, path = new Path()) {
  const { name, outward } = zones[script];
  const start = await move("봐", prompt, null);
  if (!isSquare(start)) throw Error("중앙광장 확인 실패");
  path.start(start);
  for (const dir of outward) {
    if (!hasExit(path.key, dir)) throw Error(name + " 출구 불일치 " + dir);
    await path.go(move, dir);
    if (!path.canGoBack) throw Error(name + " 역방향 출구 미확인");
  }
  const trail = path.rooms.map((room) => room.key);
  await backtrack(move, trail, script, path);
  return trail;
}
// True at the recorded trail end, or in the one room known to come just after it.
export function atTrailEnd(key, trail, script) {
  const { overrun } = zones[script];
  return (
    !!key &&
    (key === trail?.at(-1) ||
      (key === overrun?.room && trail?.at(-1) === overrun.end))
  );
}
export async function backtrack(move, trail, script = summit, path) {
  const { name, outward, overrun } = zones[script];
  if (trail?.length !== outward.length + 1) throw Error(name + " 경로 미확인");
  let current = await move("봐", prompt, null);
  if (atTrailEnd(current, trail, script) && current !== trail.at(-1))
    current = await move(overrun.dir, prompt, current);
  if (!current || current !== trail.at(-1))
    throw Error(name + " 출발 위치 불일치");
  path ??= Path.from(trail, outward);
  while (path.rooms.length > 1) {
    const step = path.rooms.length - 2;
    // survey가 이미 역방향 출구를 확인한 길이다.
    if (!(await path.back(move, false)))
      throw Error(name + " 복귀 위치 불일치 " + step);
  }
}

// 명령이 거절된 것을 응답으로 확인했다. 캐릭터는 원래 방에 그대로 있다.
export class StayedPut extends Error {}

// 광장에서 현재 방까지 지나온 길. 이동을 보내기 전에 저장해, 중간에 끊겨도
// 어느 방에 있는지 다시 확인할 수 있을 때만 이어서 움직인다.
export class Path {
  constructor(saved = {}, save = () => {}) {
    this.rooms = saved.rooms ?? [];
    this.pending = saved.pending ?? null;
    this.lost = saved.lost ?? null;
    this.save = () =>
      save({ rooms: this.rooms, pending: this.pending, lost: this.lost });
  }
  static from(trail, dirs) {
    return new Path({
      rooms: trail.map((key, i) => ({ dir: i ? dirs[i - 1] : "", key })),
    });
  }
  start(key) {
    this.rooms = [{ dir: "", key }];
    this.save();
  }
  get key() {
    return this.rooms.at(-1)?.key;
  }
  get canGoBack() {
    return hasExit(this.key, reverse[this.rooms.at(-1).dir]);
  }
  lose(reason) {
    this.lost = reason;
    this.save();
    throw Error(reason);
  }
  async step(move, dir, kind) {
    this.pending = { dir, kind };
    this.save();
    try {
      const key = await move(dir, prompt, this.key);
      this.pending = null;
      return key;
    } catch (error) {
      if (error instanceof StayedPut) {
        this.pending = null;
        this.save();
      }
      throw error;
    }
  }
  async go(move, dir) {
    const key = await this.step(move, dir, "go");
    if (!key) this.lose(dir + " 도착 방 미확인");
    this.rooms.push({ dir, key });
    this.save();
    return key;
  }
  // Returns false after recording that the room behind is not the recorded one.
  async back(move, checkExit = true) {
    if (checkExit && !this.canGoBack) this.lose("되돌아갈 출구 없음 · " + this.key);
    const before = this.rooms.at(-2).key;
    const key = await this.step(move, reverse[this.rooms.at(-1).dir], "back");
    if (key !== before) {
      this.lost = "기록과 다른 방 · " + (key ?? "미확인");
      this.save();
      return false;
    }
    this.rooms.pop();
    this.save();
    return true;
  }
  // 현재 방을 확인하고, 결과를 모르는 마지막 이동을 정리한다. 이름과 출구가 같은
  // 방이 이어져 이동 여부를 가릴 수 없으면 더 움직이지 않는다.
  async settle(move) {
    if (this.lost) throw Error(this.lost);
    const key = await move("봐", prompt, null);
    if (!key) throw Error("현재 방 미확인");
    const { pending } = this;
    if (pending) {
      const moved =
        pending.kind === "back"
          ? key === this.rooms.at(-2).key && key !== this.key
          : key !== this.key && hasExit(key, reverse[pending.dir]);
      const stayed =
        pending.kind === "back" &&
        key === this.key &&
        key !== this.rooms.at(-2).key;
      if (!moved && !stayed)
        this.lose("마지막 이동 " + pending.dir + " 결과 불명 · " + key);
      if (moved && pending.kind === "back") this.rooms.pop();
      if (moved && pending.kind === "go")
        this.rooms.push({ dir: pending.dir, key });
      this.pending = null;
      this.save();
    } else if (key !== this.key) this.lose("기록과 다른 방 · " + key);
    return key;
  }
  // 회차를 마친 방이 검증한 길의 끝이나 그 다음 방과 같아 보이면 검증한 길로 돌아간다.
  // 한 방이라도 다르면 온 만큼 되짚고, 회차 중 지나온 길 전체를 거꾸로 따라간다.
  async home(move, shortcut = 0) {
    await this.settle(move);
    const end = this.rooms.length;
    for (const at of shortcut ? [shortcut + 1, shortcut] : []) {
      if (at >= end - 1 || this.rooms[at].key !== this.key) continue;
      if (await this.follow(move, at)) {
        this.rooms = [this.rooms[0]];
        this.save();
        return "검증한 길";
      }
      while (this.rooms.length > end)
        if (!(await this.back(move))) throw Error(this.lost);
    }
    while (this.rooms.length > 1)
      if (!(await this.back(move))) throw Error(this.lost);
    return "지나온 길";
  }
  async follow(move, at) {
    const known = this.rooms.slice(0, at + 1);
    for (let i = at; i > 0; i--) {
      const dir = reverse[known[i].dir];
      if (!hasExit(this.key, dir)) return false;
      await this.go(move, dir);
      if (this.key !== known[i - 1].key) return false;
    }
    return true;
  }
}
