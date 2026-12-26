export const village = "평타사냥V1.0/평타사냥/(50)폐가촌_구리마녀제외.scs";
export const summit = "스킬사냥V1.1/(80)산촌_멸겁화.scs";
export const graveyard = "스킬사냥V1.1/(150)묘지_멸겁화.scs";
// 지능 220 이상이라 거대풍뎅이도 잡는 판을 쓴다.
export const nest = "스킬사냥V1.1/(180)벌레_풍뎅이포함_멸겁화.scs";
// 마녀촌은 혼잣말을 실행하지 않고 에이전트가 이 원본의 길을 따라 직접 돈다(witch-map.mjs).
export const witch = "스킬사냥V1.1/(240)마녀촌_멸겁화.scs";
// 폐허수도원도 마녀촌처럼 에이전트가 직접 돈다(ruin-map.mjs).
export const ruin = "스킬사냥V1.1/(280)폐허수도원_멸겁화.scs";
// 카타 1층도 같다(cata1-map.mjs).
export const cata1 = "스킬사냥V1.1/(300)카타1층_멸겁화.scs";
// 카타 2층도 같다(cata2-map.mjs).
export const cata2 = "스킬사냥V1.1/(340)카타2층_멸겁화.scs";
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
    // 원본 방목록[1]~[40]을 이동 하나씩 이은 것.
    lap: [
      ..."남남서북북서남서남동남서남동동남서서남남동동북동북동남남동동동동동북서동북" +
        "서북서남서서동북북서동남동동동북서동북서북서남남서북북서남북서서",
    ],
  },
};
zones[nest] = {
  name: "벌레둥지",
  last: 23,
  lap: skillLap,
  // 원본 방목록[0]~[2]. 묘지 입구에서 벌레굴 입구로 가서 땅속으로 내려간다.
  outward: [...zones[graveyard].outward, "서", "서", "서", "땅속"],
  // 원본 방목록[3]~[23]을 이동 하나씩 이은 것.
  loop: [..."북동북북서북북동동남남남서서서북북동북북서서남남남동동남"],
};
// 원본 방목록[0]~[11]. 광장 서쪽 방에서 서양이동으로 서양에 간 뒤 샛길을 지나 마녀촌으로 들어간다.
// 방목록[12]~[129]가 한 바퀴(118방)이고 마지막 방에서 다시 방목록[12]로 이어진다(되돌이방번호 12).
// 원본은 묶음을 다 옮긴 방에서만 몹을 찾으므로 묶음을 그대로 둔다. 방목록[24]의 마지막 ":"는
// 이동이 아니어서 뺐다.
zones[witch] = {
  name: "마녀촌",
  last: 129,
  lap: skillLap,
  outward: "서 서양이동 서 서 북 동 동 북 동 남 남 남 남 남 동 북 북 북 동 북 서 북 샛길 마녀촌".split(" "),
  bundles: (
    "북동 북 서북 동동 북서 서 북북북 동남 동남 동북 북 서 서북북 동동 남서서서북북 동동 동동동 북 " +
    "서 서 서서서북 북동남동 북동동남 동 북 동동남 동 동 동동 북서서 서북 북 서서 남 서북 북서서 서 " +
    "남 동남 서 서 서 북북 북동 동동 북서 서서북 동 북 북 서 북 동 동 남동 동북 동남 남 동동 북 북 " +
    "동동동남서 서 남동 동 동남서남 서 서서 서서남 동 동동 동남동동남 서서 남동 동동 남남 남 서서 " +
    "서서 서서 남 동 남동 동 동동 남동 남서 서 남 동남 동 동남 동남동 동남 동남남 서서북 북서서남 " +
    "동 남서서 북북 동북서서 서서남 동 동남 남 서서서 북 북 서서 서 북 서남남 동남 서서 북북 서남 " +
    "남서 서"
  )
    .split(" ")
    .map((bundle) => [...bundle]),
};
zones[witch].loop = zones[witch].bundles.flat();
// 원본 방목록[0]~[8]이 가는 길, [9]~[140]이 한 바퀴다(되돌이방번호 9). 첫 15칸은 마녀촌 길과 같다.
zones[ruin] = {
  name: "폐허수도원",
  last: 140,
  lap: skillLap,
  outward: "서 서양이동 서 서 북 동 동 북 동 남 남 남 남 남 동 북 동 토굴 폐허수도원".split(" "),
  bundles: (
    "남남동 동 서남서 남동 동남남 서남 동동북북 북동 남남 남동 동북북 동 동 동북동 동남 동북 남동 남동 " +
    "남서서 남서 북 서 남서북 서 남서서서북 서남 서서 서서 남 남 동남 서남남남 동북 동북 북동북 남동 " +
    "남남 남동 북북 동북 남남 남남동 북 북북 북북 북 동동 남서 남동 남서남 동북동 남 동동 북북북 서 " +
    "북동동 남남동 서남 동동남 서남 북서남서남 서서서남동남서남 서서 북서 서북 서남 서 북북 서 남서 " +
    "서남남 남동남 북동 남남 남 동북동 북서 북북동 동남남 동남동동 남 동북북동 북북 동남 남남동동 " +
    "북북동 동남남 북동 서북동북 동동 북동동 북동북북동 북북서 서남서 서남서서 북동북 북 북동 동동남 " +
    "동동 북 서북 서 서서서북 동 동북 서북서 동동동북동동동 북 동남 북북북 남서 서북서서서남 북서남 " +
    "북북 북 서 남서 남남 서북 남서북 서남 서서북 동북동북 서서남 서서남 남서서 북북 남서남서 북북북서 " +
    "서서 서서"
  )
    .split(" ")
    .map((bundle) => [...bundle]),
};
zones[ruin].loop = zones[ruin].bundles.flat();
// 원본 SCS는 카타콤프1층 입구에서 시작해 입구로 돌아오는 방목록[0]~[105]뿐이다(광장 출발 아님).
// 입구까지는 임무 매뉴얼(요새임무 2-1~2-3)의 "폐허수도원-남2-동7-남-동7-남2-서-남13-동-남-동-남3-동9"
// 끝에서 "돌문"이다. 옛 혼잣말(2-1.scs 이동길)이 같은 48걸음 뒤 "돌문"을 보낸다("아래"는 1층에서
// 2층으로 가는 명령). 실서버에서는 확인 전이다.
const walk = (path) =>
  path.split(" ").flatMap((step) => Array(Number(step.slice(1)) || 1).fill(step[0]));
zones[cata1] = {
  name: "카타 1층",
  last: 105,
  lap: skillLap,
  outward: [
    ...zones[ruin].outward,
    ...walk("남2 동7 남 동7 남2 서 남13 동 남 동 남3 동9"),
    "돌문",
  ],
  // 방목록[0]~[105] 그대로. 이동이 아닌 ":"와 빈 칸은 뺐다.
  bundles: (
    "남남 동동동북 서 서북 동동동 남서 남남 서서 남동 남남남 서남 남 동동북 북서 북동 동동남서남남 동동 북서 " +
    "북북북서 북 북동 남동 북동동 남서남 동북동 남동 동동 북서 서북 동동 남동 남 동 북북 동남 남 서 남남 " +
    "서남 동남 동북 북서 북북 동 동 북북 동남 남남남서 남남 동동북 북 서북동동 남남남 남남 남서 서 서서 " +
    "서서 서 서서 서서서서 서서 서 서서 서남 남남동 북동 동 북동남 남동 동 북서북 동동 동남 남 동동 북서 " +
    "북 동동 남 남동 동 북북 동동남남 동북 동 동남 동남남 남 남서 서 서서 서 서서서 서서 서서 서서서 서 " +
    "서서 서북 북북 북북북 북북북북북북 북북북 북북 북북"
  )
    .split(" ")
    .map((bundle) => [...bundle]),
};
zones[cata1].loop = zones[cata1].bundles.flat();
// 카타 1층 입구에서 25칸 뒤 "아래"로 2층에 내려간다(2-1.scs·2-3.scs). 원본 SCS는 2층 입구에서
// 시작해 입구로 돌아오는 방목록[0]~[79]뿐이다. 실서버에서는 확인 전이다.
zones[cata2] = {
  name: "카타 2층",
  last: 79,
  lap: skillLap,
  outward: [...zones[cata1].outward, ...walk("남12 동9 북 동 북2"), "아래"],
  // 방목록[0]~[79] 그대로. 이동이 아닌 ":"와 빈 칸은 뺐다.
  bundles: (
    "남남동동동 동동 동동 서남 남서남 서서남 동남동 북동북 북동 동북 동남 동동 북서 동동 동동 동동 남남 북서 남서 북서 서남 서서 서서 남서 동동 동 남 남 서남 " +
    "서북 북동 서서서 동동남 남동 동 동 북 북 북 동 동 남서 남 남 동북 남남 서 남 서서 북 서서 남 남동 동동 동동 동북 북동 남남 동북 남동 북북 동동동남 " +
    "남남남남서서 동북북서서서 서서 남서 남서남 북북서 북동 서서 서남 북서 서서 서남 북서서서 동북서북동 북북북북서북북 북동 북북 서서서북북"
  )
    .split(" ")
    .map((bundle) => [...bundle]),
};
zones[cata2].loop = zones[cata2].bundles.flat();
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

export const reverse = {
  북: "남",
  남: "북",
  서: "동",
  동: "서",
  나가는길: "광장",
  땅속: "위",
};
export const prompt = /<<[^>]+>>[\s\S]*?출구는 [가-힣 ]+ 쪽[\s\S]*?\[\d+,\d+,\d+\]/;
export const hasExit = (key, dir) => key.split(/[ /]/).includes(dir);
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
    if (!(await path.back(move)))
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
    this.save = () => save({ rooms: this.rooms, pending: this.pending });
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
  async step(move, dir, kind) {
    this.pending = { dir, kind };
    this.save();
    try {
      return await move(dir, prompt, this.key);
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
    if (!key) throw Error(dir + " 도착 방 미확인");
    this.pending = null;
    this.rooms.push({ dir, key });
    this.save();
    return key;
  }
  // Returns false when the room behind is not the recorded one. 다른 방도 길에 남겨
  // 복귀할 때 원본 길에서 벗어난 것을 알 수 있게 한다.
  async back(move) {
    const before = this.rooms.at(-2).key;
    const dir = reverse[this.rooms.at(-1).dir];
    const key = await this.step(move, dir, "back");
    if (!key) return false;
    this.pending = null;
    if (key === before) this.rooms.pop();
    else this.rooms.push({ dir, key });
    this.save();
    return key === before;
  }
}
