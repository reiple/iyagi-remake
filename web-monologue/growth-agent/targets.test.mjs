import test from "node:test";
import assert from "node:assert/strict";
import { builtInStages, cycle, CommandFailed, levelPlan, stageOf } from "./growth.mjs";
import { levelGate, levelOf, parseTargets } from "./targets.mjs";
import { game } from "./training.fixture.mjs";
import { runAgent } from "./agent.fixture.mjs";
import { village } from "./routes.mjs";

// characters/*.env와 compose.yaml에 넣은 값과 같다.
const strong = "민첩성=300,정확도=260,인내=250,지능=300 / 레벨=200,힘=300,다리힘=300";
const computing =
  "기본 / 민첩성=280,정확도=230,인내=150,지능=260 / 민첩성=300,정확도=260,인내=250,지능=300";
const en = { 힘: "strength", 민첩성: "agility", 지능: "intelligence", 인내: "endurance", 정확도: "accuracy", 다리힘: "legStrength" };
const status = (stats) => ({
  stats: Object.fromEntries(Object.entries(stats).map(([k, v]) => [en[k], v])),
});
// 2026-12-20 소유자가 알려 준 능력치.
const 전산학과 = { 힘: 24, 민첩성: 240, 지능: 220, 인내: 100, 정확도: 180, 다리힘: 130 };
const 영문학과 = { 힘: 200, 민첩성: 280, 지능: 303, 인내: 250, 정확도: 230, 다리힘: 173 };
const 심리학과 = { 힘: 101, 민첩성: 280, 지능: 262, 인내: 234, 정확도: 239, 다리힘: 166 };

test("TRAINING_TARGETS는 /로 단계를, ,로 목표를 나누고 비우면 기본 단계를 쓴다", () => {
  assert.equal(parseTargets("", builtInStages), builtInStages);
  assert.equal(parseTargets(undefined, builtInStages), builtInStages);
  const list = parseTargets(strong, builtInStages);
  assert.deepEqual(list, [
    { 민첩성: 300, 정확도: 260, 인내: 250, 지능: 300 },
    { 힘: 300, 다리힘: 300 },
  ]);
  assert.equal(levelGate(list[0]), undefined);
  assert.equal(levelGate(list[1]), 200);
  const withBase = parseTargets(computing, builtInStages);
  assert.equal(withBase.length, builtInStages.length + 2);
  assert.equal(withBase[builtInStages.length - 1], builtInStages.at(-1));
  assert.deepEqual(parseTargets("민첩=280,정확:230", []), [{ 민첩성: 280, 정확도: 230 }]);
  for (const bad of ["민첩성=", "민첩성=280,,", "체력=100", "민첩성=280 / ", "레벨=200", "민첩성=0"])
    assert.throws(() => parseTargets(bad, builtInStages), /TRAINING_TARGETS/, bad);
});

test("전산학과는 마녀촌 목표를 마쳤으니 폐허수도원, 그다음 카타1층 목표로 넘어간다", () => {
  const list = parseTargets(computing, builtInStages);
  const at = (stats) => stageOf(status(stats), 200, 100, list);
  assert.deepEqual(at(전산학과), { 민첩성: 280, 정확도: 230, 인내: 150, 지능: 260 });
  // 오행술을 모르면 예전처럼 다리힘·오행술 단계에 머물러 주술학원에서 먼저 확인한다.
  assert.equal(stageOf(status(전산학과), undefined, 100, list), builtInStages[3]);
  const ruins = { ...전산학과, 민첩성: 280, 정확도: 230, 인내: 150, 지능: 260 };
  assert.deepEqual(at(ruins), { 민첩성: 300, 정확도: 260, 인내: 250, 지능: 300 });
  assert.equal(at({ ...ruins, 민첩성: 300, 정확도: 260, 인내: 250, 지능: 300 }), undefined);
  // 기본 단계만 쓰는 예전 설정에서는 지금 능력치로 수련 목표를 모두 채웠다.
  assert.equal(stageOf(status(전산학과), 200, 100, builtInStages), undefined);
});

test("영문학과·심리학과는 카타1층 목표를 채우고, 레벨 200이 넘으면 힘·다리힘은 올리지 않는다", () => {
  const list = parseTargets(strong, builtInStages);
  for (const now of [영문학과, 심리학과]) {
    // 오행술·십이지신술을 몰라도 능력치 목표만 본다.
    assert.equal(stageOf(status(now), undefined, undefined, list), list[0]);
    const kata = { ...now, 민첩성: 300, 정확도: 260, 인내: 250, 지능: Math.max(now.지능, 300) };
    assert(levelOf(kata) >= 200);
    assert.equal(stageOf(status(kata), undefined, undefined, list), undefined);
  }
  // 힘·다리힘을 수련하지 않아 레벨 200이 안 되면 레벨 200까지 힘·다리힘을 올린다.
  const weak = { 힘: 24, 민첩성: 300, 지능: 300, 인내: 250, 정확도: 260, 다리힘: 100 };
  assert.equal(levelOf(weak), 186);
  assert.equal(stageOf(status(weak), undefined, undefined, list), list[1]);
  assert.deepEqual(levelPlan(weak, list), { now: 186, goal: 200 });
  assert.deepEqual(levelPlan(심리학과, list), { now: 194, goal: 210 });
});

test("레벨 조건 단계는 한 번 방문에서도 그 레벨에 닿으면 수련을 멈춘다", async () => {
  // 수련 fixture의 처음 능력치 합은 347, 레벨 38이다. 레벨 40에는 7번이 더 필요하다.
  const [goal] = parseTargets("레벨=40,힘=100,다리힘=100", []);
  const world = game({ room: "사냥터" });
  const send = async (cmd, pattern) => {
    const reply = world.reply(cmd);
    if (!pattern.test(reply)) throw new CommandFailed(cmd + " 응답 확인 실패");
    return reply;
  };
  await cycle(send, goal, () => {}, () => {}, null, false, async () => {});
  const learned = world.sent.filter((x) => x.endsWith(" 수련"));
  assert.equal(learned.length, 7, learned.join(","));
  assert(learned.every((x) => x === "힘 수련" || x === "다리힘 수련"), learned.join(","));
  assert.equal(world.room, "광장");
});

test("심리학과 자동 수련: 마녀촌 회차를 끊지 않고 회차 사이 광장에서 카타1층 목표만 올린다", () => {
  const psychology = "859ba373-4606-473b-bdfd-7d2c32e8f250";
  const r = runAgent(
    { minutes: 150, idle: {}, world: { start: { ownBanner: true }, stats: 심리학과 } },
    {
      trial: "0",
      witch: "1",
      witchHunt: "1",
      env: {
        CHARACTER_NAME: "심리학과",
        CHARACTER_ID: psychology,
        NEST_MAIN: "1",
        AUTO_TRAINING: "1",
        AUTO_RESUME: "1",
        TRAINING_TARGETS: strong,
      },
      memory: {
        id: psychology,
        initialized: true,
        prices: {
          오행술: { value: 120, cost: 1000, coins: 100 },
          십이지신술: { value: 31, cost: 4100, coins: 410 },
        },
        missions: Object.fromEntries([1, 2, 3, 4, 5].map((n) => ["1-" + n, "완료"])),
        monumentAt: Date.now(),
        banner: { at: 0, state: "착용 명령 보냄" },
        witch: { no: 1, proof: { at: 1, no: 1 } },
      },
    },
  );
  const lessons = r.sent.filter((x) => / 수련$/.test(x));
  assert(lessons.length > 0, r.out);
  assert(
    lessons.every((x) => ["민첩성 수련", "정확도 수련", "인내 수련", "지능 수련"].includes(x)),
    lessons.join(","),
  );
  // 넘겨받은 광장에서 40번씩 세 번에 나눠 카타1층 목표를 채운다. 경험치는 기준 규칙대로 남는다.
  assert.deepEqual(
    { ...r.saved.game.stats },
    { ...심리학과, 민첩성: 300, 정확도: 260, 인내: 250, 지능: 300 },
  );
  assert.equal(r.saved.game.xp >= 50000, true);
  // 수련은 광장에서만 시작하고, 마녀촌 회차를 끊고 수련하러 돌아오지 않는다.
  assert.match(r.out, /광장 · 다음 출발 전 · 영기 교환과 수련 시작/);
  assert.doesNotMatch(r.out, /회차 종료, 복귀 시작/);
  const laps = [...r.out.matchAll(/마녀촌 사냥 회차 시작/g)].length;
  assert(laps >= 2, r.out);
  // 목표를 채운 뒤 레벨이 210이라 힘·다리힘 단계는 건너뛰고 수련하러 가지 않는다.
  assert.equal(lessons.length, 20 + 21 + 16 + 38);
});

test("설정 파일의 목표는 위 값과 같고, 이미지에 targets.mjs를 넣는다", async () => {
  const fs = await import("node:fs");
  const read = (f) => fs.readFileSync(new URL(f, import.meta.url), "utf8");
  for (const f of ["./characters/english.env", "./characters/psychology.env"]) {
    const env = read(f);
    assert.match(env, /^AUTO_TRAINING=1\r?$/m, f);
    assert.equal(/^TRAINING_TARGETS=(.*?)\r?$/m.exec(env)?.[1], strong, f);
  }
  assert.equal(/TRAINING_TARGETS:-([^}]*)\}/.exec(read("./compose.yaml"))?.[1], computing);
  assert.match(read("./compose.character.yaml"), /TRAINING_TARGETS: "\$\{TRAINING_TARGETS:-\}"/);
  assert.match(read("./Dockerfile"), /targets\.mjs/);
});

// 2026-12-20 07:27 교체 뒤 전산학과는 마녀촌 보류(체력 저하 1309 < 1430)로 광장에서 28분 기다리며
// 수련하지 않았고, 보류가 끝나자 수련 없이 떠났다.
const heldComputing = (scenario = {}) =>
  runAgent(
    // 실서버처럼 광장에 멈춘 채로 넘겨받는다(산촌 회차 끝의 수련 경로를 거치지 않는다).
    { minutes: 40, idle: { file: village }, world: { start: { ownBanner: true } }, ...scenario },
    {
      trial: "0",
      witch: "1",
      witchHunt: "1",
      env: { TRAINING_TARGETS: computing, AUTO_RESUME: "1" },
      memory: {
        id: "2a0974e5-28c8-4d74-8ea1-e1e4f9ab8729",
        initialized: true,
        prices: {
          오행술: { value: 120, cost: 1000, coins: 100 },
          십이지신술: { value: 31, cost: 4100, coins: 410 },
        },
        missions: Object.fromEntries([1, 2, 3, 4, 5].map((n) => ["1-" + n, "완료"])),
        banner: { at: 0, state: "착용 명령 보냄" },
        witch: {
          no: 1,
          proof: { at: 1, no: 1 },
          fails: 1,
          failedAt: Date.now(),
          runs: [{ at: Date.now(), complete: false, reason: "체력 저하 · 1309 < 1430" }],
        },
      },
    },
  );
test("전산학과: 마녀촌 보류로 광장에서 기다리는 동안 수련하고, 체력 저하 뒤라 인내부터 올린다", () => {
  const r = heldComputing();
  // 보류(지난 회차 실패)든 조건 미달이든 광장에서 기다리며 수련한다.
  assert.match(r.out, /광장 대기 · 마녀촌 (보류|조건 미달)/, r.out);
  assert(!r.sent.includes("서양이동"), r.out);
  const lessons = r.sent.filter((x) => / 수련$/.test(x));
  assert(lessons.length > 0, r.out);
  // 목표 대비 가장 낮은 인내(100/150)부터 올린다.
  assert.equal(lessons[0], "인내 수련");
  assert.match(r.out, /광장 · 다음 출발 전 · 영기 교환과 수련 시작/);
  assert.deepEqual(
    { ...r.saved.game.stats },
    // 폐허수도원 단계를 채운 뒤 카타1층 단계까지 잇는다.
    { 힘: 24, 민첩성: 300, 지능: 300, 인내: 250, 정확도: 260, 다리힘: 130 },
  );
});

test("광장에서 경험치 응답을 다시 물어도 놓치면 웹 모노로그가 읽은 경험치로 판단해 수련한다", () => {
  const r = heldComputing({ mute: { cmd: "경험치", count: 999, anywhere: true } });
  assert.match(r.out, /경험치 응답 없음 · 웹 모노로그 측정값 \d+/, r.out);
  assert.equal(r.sent.filter((x) => / 수련$/.test(x))[0], "인내 수련", r.out);
  assert(!r.sent.includes("서양이동"), r.out);
});
