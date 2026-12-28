import test from "node:test";
import assert from "node:assert/strict";
import {
  guard,
  stoppedRecovery,
  huntingActivity,
  recoveryPosition,
  plan,
  assessment,
  cycle,
  MissingReply,
  delta,
  checkpoint,
  table,
  choose,
  id,
  script,
} from "./growth.mjs";

const c = {
  id,
  name: "전산학과",
  connected: true,
  connectionGeneration: 1,
  scriptState: "running",
  loginState: "ready",
  fileName: script.split("/").at(-1),
};
test("정지 출처·세션·90초·조회 간격을 확인한 뒤에만 복구", () => {
  const stopped = { ...c, scriptState: "stopped", scriptToken: "stop-a" };
  const action = (owner, now, retryAt = 0) =>
    stoppedRecovery(stopped, 1, owner, 1000, retryAt, now);
  assert.equal(action(undefined, 999999), "manual");
  assert.equal(action(3, 999999), "manual");
  assert.equal(action(1, 999999), "manual");
  assert.equal(action("previous-stop", 999999), "manual");
  assert.equal(action("stop-a", 90999), "waiting");
  assert.equal(action("stop-a", 91000), "inspect");
  assert.equal(action("stop-a", 91000, 180000), "waiting");
  assert.throws(() => stoppedRecovery(stopped, 2, 2, 0, 0, 999999));
});
test("모니터 조회와 타인 이동은 사냥 진행 근거에서 제외", () => {
  assert.equal(
    huntingActivity("> 점수\n[1,2,3] 남씨가 북쪽으로 갑니다."),
    false,
  );
  assert.equal(huntingActivity("당신 : 2회차 13/50 사냥중"), true);
  assert.equal(
    recoveryPosition(
      "<< 광장 >>\n갈수 있는 곳은 놀이터 승강기 시작점 게시판",
      null,
      script,
    ),
    "광장",
  );
  assert.equal(
    recoveryPosition("<< 광장 >>\n갈수 있는 곳은 나가는길 이다", null, script),
    null,
  );
});
test("only the assigned character, session and script", () => {
  guard(c, 1, "running");
  for (const patch of [
    { id: "other" },
    { name: "다른캐릭터" },
    { connectionGeneration: 2 },
    { secret: true },
    { loginState: "offline" },
    { pendingInput: {} },
    { scriptState: "stopped" },
    { fileName: "other" },
  ])
    assert.throws(() => guard({ ...c, ...patch }, 1, "running"));
});
test("only fresh lap events survive log rotation", () => {
  const event = "당신 : 평타사냥 v1.0 1회차 완료 2회차 시작 10초간 대기";
  const old = event + "x".repeat(2500) + "end";
  assert(!checkpoint(delta(old, old)));
  assert(checkpoint(delta(old, old.slice(100) + event)));
  // 웹 모노로그는 128,000자를 보관한다.
  const long = "가".repeat(120_000) + event;
  assert.equal(delta(old, old + long), long);
  // 이전 끝 2048자가 되풀이돼도 보존된 앞쪽 출력으로 위치를 가린다.
  const round = "당신이 손을 내밀자 이글거리는 화염이 적을 태웁니다.\n[2400,3481,640] \n".repeat(3);
  const repeated = "이전 방 기록\n" + round.repeat(18);
  assert.equal(delta(repeated, repeated + round), round);
  assert.equal(delta(repeated, (repeated + round).slice(4)), round);
  // 보존된 앞쪽까지 모두 되풀이되어 진짜로 가릴 수 없으면 오류다.
  const plain = round.repeat(18);
  assert.throws(() => delta(plain, plain + round));
  assert.throws(() => delta(repeated.slice(-2048), repeated + round));
  assert.throws(() => delta(old, "reset"));
});
const latest = {
  name: c.name,
  observedAt: new Date().toISOString(),
  experience: 50000,
  level: 35,
  hp: { current: 1100, max: 1168 },
  movement: { current: 234 },
  stats: {
    agility: 70,
    intelligence: 69,
    endurance: 60,
    accuracy: 60,
    legStrength: 48,
  },
};
test("threshold, snapshot freshness, health and targets", () => {
  const goal = (patch) =>
    plan(
      { gameStatus: { state: "ok", latest: { ...latest, ...patch } } },
      50000,
    );
  assert.equal(goal({}).지능, 80);
  for (const patch of [
    { experience: 49999 },
    { observedAt: "2000-01-01" },
    { hp: { current: 10, max: 100 } },
  ])
    assert(!goal(patch));
  assert.equal(
    goal({ stats: { ...latest.stats, agility: 80, intelligence: 80 } }).민첩성,
    120,
  );
});
test("honor actual prices and reserve", () => {
  const data = table(
    "당신이 가진 경험치: 5000\n 지  능 : 69 4810 481\n 민첩성 : 70 5175 517",
  );
  const goal = { 지능: 80, 민첩성: 80 };
  assert.equal(choose(goal, data, 1481), "지능");
  assert.equal(choose(goal, data, 1480), undefined);
  assert.equal(choose(goal, { ...data, xp: 4809 }, 5000), undefined);
});
const route = [
  "<< 갈림길 >>\n-O- 출구는 동 서 남 쪽",
  "출구는 동 서 북 쪽",
  "초가집 입구",
  "폐가촌 입구",
  "오솔길",
  "갈수 있는 곳은 아래",
  "갈수 있는 곳은 위",
  "오솔길",
  "오솔길",
  "갈래길",
  "커다란 나무 아래",
  "경계선",
  "부서진 주택가",
  "갈수 있는 곳은 광장",
  "갈수 있는 곳은 나가는길",
];
const square = "갈수 있는 곳은 놀이터 승강기 시작점 게시판";
test("식사 복귀는 수련 경험치와 독립적이며 안전 조건을 지킨다", () => {
  const decide = (patch) =>
    assessment(
      {
        gameStatus: {
          state: "ok",
          latest: { ...latest, experience: 1, fullness: 30, ...patch },
        },
      },
      50000,
      {},
    );
  assert.equal(decide({}).goal, undefined);
  assert.equal(decide({}).view.ready, true);
  assert.equal(decide({ experience: 50000 }).view.meal, true);
  for (const patch of [
    { fullness: null },
    { fullness: 31 },
    { hp: { current: 1, max: 100 } },
    { observedAt: "2000-01-01" },
  ])
    assert.equal(decide(patch).view.ready, false);
});

async function mealReplay(replies, sent) {
  const answers = [...route, square, ...replies];
  await cycle(
    async (cmd, re) => {
      const reply = answers.shift();
      sent.push(cmd);
      if (reply === null) throw new MissingReply(cmd);
      assert.match(reply, re);
      return reply;
    },
    undefined,
    () => {},
    () => {},
    null,
    true,
  );
  assert.equal(answers.length, 0);
}
const hungry = "포만감 : 29 )";
const full = "포만감 : 58 )";
const food = "불갈비 물품의 무게";
const store = "갈수 있는 곳은 식당가";
const dining = "갈수 있는 곳은 한식집";
const buy = [
  hungry,
  "물품의 무게",
  store,
  dining,
  "<< 한 식 집 >> 갈수 있는 곳은 밖",
  null,
];
test("식사만 복귀해 구입·섭취 무응답을 확인하고 광장으로 돌아온다", async () => {
  const sent = [];
  await mealReplay([...buy, food, null, full, dining, store, square], sent);
  assert.deepEqual(sent.slice(route.length + 1), [
    "점수",
    "소지품",
    "동",
    "식당가",
    "한식집",
    "불갈비 구입",
    "소지품",
    "불갈비 먹어",
    "점수",
    "밖",
    "북",
    "서",
  ]);
});
test("포만감 회복 시 생략하고 가진 음식은 구입 없이 한 번만 먹는다", async () => {
  await mealReplay([full], []);
  await mealReplay([hungry, food, "[1,2,3]", full], []);
  await assert.rejects(mealReplay([...buy, "물품의 무게"], []), /구입 미확인/);
  await assert.rejects(
    mealReplay([hungry, food, null, hungry], []),
    /증가 미확인/,
  );
  await assert.rejects(
    mealReplay([hungry, food, null, "포만감 : 30 )"], []),
    /여전히|식사 후에도/,
  );
});
const reception = "갈수 있는 곳은 직업변환실 접수계";
const lift = "갈수 있는 곳은 2층 지하1층 1층 4층";
const hall = "갈수 있는 곳은 승강기 체질개선소";
const lobby = "갈수 있는 곳은 승강기 주술학원";
const out = "갈수 있는 곳은 밖";
const stat = (v, x) =>
  "당신이 가진 경험치: " +
  x +
  "\n힘 : 20 37 3\n민첩성 : 80 100 10\n지  능 : " +
  v +
  " 4810 481\n인  내 : 60 100 10\n정확도 : 60 100 10\n다리힘 : 48 100 10\n";
const skill = (v, x) =>
  "당신이 가진 경험치: " +
  x +
  "\n오  행  술 : " +
  v +
  " 4778 477\n부  적  술 : 0 1000 100\n";
async function replay(bad = false, silent = false) {
  const responses = [
    ...route,
    square,
    reception,
    out,
    "영  기 : 1200 물품의 무게",
    "동전으로 보상",
    "5000개의 동전 물품의 무게",
    reception,
    square,
    lift,
    hall,
    "\t\t체질개선소\n... 갈수 있는 곳은 밖 이다.\n구루가 서\n[1,2,3]",
    stat(79, 10000),
    "지능을 수련하였습니다.",
    stat(bad ? 79 : 80, 5190),
    hall,
    lift,
    lobby,
    out,
    "수련장이 보인다",
    "출구는 남 쪽으로 길게 이어져 있다.\n준후가 서\n[1,2,3]",
    skill(39, 5190),
    "오행술을 수련 했습니다.",
    skill(40, 412),
    "수련장이 보인다",
    out,
    lobby,
    lift,
    square,
  ];
  const sent = [];
  await cycle(
    async (cmd, re) => {
      const reply = responses.shift();
      sent.push(cmd);
      if (silent && cmd.endsWith(" 수련")) throw new MissingReply(cmd);
      assert.match(reply, re);
      return reply;
    },
    { 민첩성: 80, 지능: 80, 오행술: 40 },
    () => {},
  );
  assert.equal(responses.length, 0);
  assert.deepEqual(
    sent.filter((x) => x.endsWith(" 수련")),
    ["지능 수련", "오행술 수련"],
  );
  assert.equal(sent.at(-1), "1층");
}
test("full return, exchange, training and square", () => replay());
test("수련 응답 누락 시 수련도 증가와 경험치 차감으로만 확인", async () => {
  await replay(false, true);
  await assert.rejects(replay(true, true), /결과 불일치/);
});
test("이동 무응답 시 한 번만 이동하고 봐로 목적지를 확인", async () => {
  const start = route[0] + "\n[1,2,3]";
  const destination = "<< 길 >>\n출구는 동 서 북 쪽\n[1,2,3]";
  for (const room of [start, destination, start + destination]) {
    const sent = [];
    await assert.rejects(
      cycle(async (cmd) => {
        sent.push(cmd);
        if (sent.length === 1) return start;
        if (sent.length === 2) throw new MissingReply(cmd);
        if (sent.length === 3) return room;
        throw Error("다음 단계");
      }, {}),
      room === destination ? /다음 단계/ : /목적지 미확인/,
    );
    assert.deepEqual(
      sent,
      room === destination ? ["봐", "서", "봐", "서"] : ["봐", "서", "봐"],
    );
  }
});
test("stop immediately on mismatched gain", () =>
  assert.rejects(replay(true), /결과 불일치/));
