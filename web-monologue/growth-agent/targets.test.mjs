import test from "node:test";
import assert from "node:assert/strict";
import {
  assessment,
  builtInStages,
  choose,
  cycle,
  CommandFailed,
  levelPlan,
  masteredOf,
  pickLesson,
  recoverPrices,
  stageOf,
  table,
} from "./growth.mjs";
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
const master =
  "민첩성=340,정확도=300 / 인내=300,다리힘=250 / 지능=440 / 힘=380 / 민첩성=500,정확도=500,지능=500,인내=500,힘=500,다리힘=500";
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


test("영문학과는 마스터까지 다섯 단계를 차례로 수련한다", () => {
  const list = parseTargets(master, builtInStages);
  assert.equal(list.length, 5);
  const now = { 힘: 200, 민첩성: 300, 지능: 303, 인내: 250, 정확도: 260, 다리힘: 173 };
  assert.equal(stageOf(status(now), undefined, undefined, list), list[0]);
  const steps = [
    { 민첩성: 340, 정확도: 300 },
    { 인내: 300, 다리힘: 250 },
    { 지능: 440 },
    { 힘: 380 },
  ];
  steps.forEach((step, i) => {
    Object.assign(now, step);
    assert.equal(stageOf(status(now), undefined, undefined, list), list[i + 1]);
  });
});

test("마스터 능력치는 건너뛰고, 999를 레벨에 넣지 않고, 다 마스터면 수련을 끝낸다", () => {
  const list = parseTargets(master, builtInStages);
  const goal = list.at(-1);
  const t = table(
    "당신이 가진 경험치: 1000000\n 힘 : 380 100 10\n 지능 : 마스터\n 민첩성 : 440 100 10\n",
  );
  assert.deepEqual(t.rows.지능, { value: 999, cost: 0, coins: 0, master: true });
  assert.equal(choose(goal, t, 100000), "힘");
  const stats = { 힘: 380, 민첩성: 500, 지능: 440, 인내: 500, 정확도: 500, 다리힘: 500 };
  const mastered = masteredOf(t.rows);
  assert.deepEqual([...mastered], ["지능"]);
  // 마스터한 지능은 목표 500이 아니라 관측한 440으로 센다.
  assert.deepEqual(levelPlan(stats, list, mastered), {
    now: levelOf(stats),
    goal: levelOf({ ...stats, 힘: 500 }),
  });
  const all = new Set(Object.keys(en));
  const capped = { 힘: 380, 민첩성: 440, 지능: 440, 인내: 400, 정확도: 400, 다리힘: 300 };
  assert.equal(stageOf(status(capped), undefined, undefined, list), goal);
  assert.equal(stageOf(status(capped), undefined, undefined, list, all), undefined);
  assert.equal(levelPlan(capped, list, all).goal, levelOf(capped));
  // 마스터 행은 복귀 기준 계산에서 "재확인 필요"로 남지 않는다.
  const prices = Object.fromEntries(
    Object.keys(en).map((k) => [k, { value: 999, cost: 0, coins: 0, master: true }]),
  );
  const c = {
    gameStatus: { state: "ok", latest: { ...status(capped), name: "전산학과", experience: 100000 } },
  };
  assert.doesNotMatch(assessment(c, 50000, prices).view.reason, /재확인/);
});

test("마지막 수련으로 마스터가 되어도 수련 결과 불일치가 아니다", async () => {
  const world = game({ room: "사냥터" });
  let mastered = false;
  const send = async (cmd, pattern) => {
    let reply = world.reply(cmd);
    if (cmd === "힘 수련") mastered = true;
    if (cmd === "수련도" && mastered)
      reply = reply.replace(/^(\s*힘\s*:\s*)\d+\s+\d+\s+\d+/m, "$1마스터");
    if (!pattern.test(reply)) throw new CommandFailed(cmd + " 응답 확인 실패");
    return reply;
  };
  await cycle(send, { 힘: 500 }, () => {}, () => {}, null, false, async () => {});
  assert.equal(world.sent.filter((x) => x === "힘 수련").length, 1);
  assert.equal(world.room, "광장");
});

const rowOf = (value, cost, coins) => ({ value, cost, coins });
// 2026-12-25 영문학과 실서버 수련도(동전 4,325,405).
const shortRows = {
  힘: rowOf(200, 3602576, 360257),
  지능: rowOf(303, 350000000, 35000000),
  인내: rowOf(250, 36148881, 3614888),
  민첩성: rowOf(305, 350000000, 35000000),
  정확도: rowOf(273, 104418257, 10441825),
  다리힘: rowOf(173, 1037081, 103708),
};

test("현재 단계가 동전 부족이면 남은 단계의 가장 싼 능력치를 수련하고, 모두 부족할 때만 기다린다", () => {
  const list = parseTargets(master, builtInStages);
  const t = { xp: 13927472871, rows: shortRows };
  assert.equal(pickLesson(list[0], t, 4325405, list), "다리힘");
  // 동전이 충분하면 현재 단계를 먼저 한다.
  assert.equal(pickLesson(list[0], t, 100000000, list), "민첩성");
  assert.equal(pickLesson(list[0], t, 100000, list), undefined);
  // 동전이 아니라 경험치가 모자라면 아껴 둔다.
  assert.equal(pickLesson(list[0], { ...t, xp: 2000000 }, 100000000, list), undefined);
  // 레벨 조건을 이미 채운 단계는 뺀다.
  const gated = parseTargets("민첩성=340 / 레벨=100,다리힘=300", []);
  assert.equal(pickLesson(gated[0], t, 4325405, gated), undefined);
});

test("동전 대기 중이어도 싼 능력치를 살 수 있으면 바로 가고, 살 수 없으면 기다린다", () => {
  const stats = Object.fromEntries(Object.entries(shortRows).map(([k, r]) => [en[k], r.value]));
  const c = {
    gameStatus: {
      state: "ok",
      latest: {
        stats,
        name: "전산학과",
        level: 231,
        hp: { current: 100, max: 100 },
        movement: { current: 100 },
        experience: 13927472871,
        observedAt: new Date().toISOString(),
      },
    },
  };
  // 이 테스트 프로세스의 단계는 전산학과 기본 단계라 힘·다리힘 값을 낮춰 목표를 남긴다.
  c.gameStatus.latest.stats = { ...stats, strength: 20 };
  const rows = { ...shortRows, 힘: rowOf(20, 3602576, 360257), 정확도: rowOf(170, 104418257, 10441825), 민첩성: rowOf(200, 350000000, 35000000) };
  Object.assign(c.gameStatus.latest.stats, { accuracy: 170, agility: 200 });
  const prices = { ...rows, 오행술: { value: 200 }, 십이지신술: { value: 100 } };
  const at = (coins) => assessment(c, 50000, prices, Date.now(), undefined, coins).view;
  assert.equal(at(4325405).coinWait, false);
  assert.equal(at(100000).coinWait, true);
  assert.match(at(100000).reason, /동전 부족/);
});

test("체질개선소에서 동전 부족이면 싼 능력치를 이어서 수련한다", async () => {
  const world = game({ room: "사냥터" });
  const send = async (cmd, pattern) => {
    // 첫 단계의 남은 체질개선소 목표(지능 80)만 동전이 모자라게 보인다.
    const reply = world.reply(cmd).replace(/^(\s*지\s*능\s*:\s*\d+\s+\d+\s+)\d+/m, "$199999999");
    if (!pattern.test(reply)) throw new CommandFailed(cmd + " 응답 확인 실패");
    return reply;
  };
  await cycle(send, builtInStages[0], () => {}, () => {}, null, false, async () => {});
  const learned = world.sent.filter((x) => / 수련$/.test(x));
  assert(learned.length > 1, learned.join(","));
  assert(!learned.includes("지능 수련"), learned.join(","));
});

test("레벨 게이트 단계는 그 단계에 없는 능력치가 마스터여도 레벨에서 수련을 멈춘다", async () => {
  // fixture의 여섯 합은 347(레벨 38). 지능(79)을 마스터로 보이면 0으로 낮춰 세어 268(레벨 25)이다.
  const [goal] = parseTargets("레벨=27,힘=100", []);
  const world = game({ room: "사냥터" });
  const logs = [];
  const send = async (cmd, pattern) => {
    const reply = world.reply(cmd).replace(/^(\s*지\s*능\s*:\s*)\d+\s+\d+\s+\d+/m, "$1마스터");
    if (!pattern.test(reply)) throw new CommandFailed(cmd + " 응답 확인 실패");
    return reply;
  };
  await cycle(send, goal, (...a) => logs.push(a), () => {}, null, false, async () => {});
  // 레벨 27(합 276)까지 힘 8번이면 멈춘다.
  assert.equal(world.sent.filter((x) => x === "힘 수련").length, 8);
  const table = logs.find(([name]) => name === "체질개선소")[1];
  assert.equal(table.지능, "마스터");
});

test("폴백 수련의 복귀 기준은 싼 능력치의 경험치를 따른다", () => {
  const c = {
    gameStatus: {
      state: "ok",
      latest: {
        name: "전산학과",
        stats: { strength: 20, agility: 80, intelligence: 79, endurance: 60, accuracy: 60, legStrength: 48 },
      },
    },
  };
  const prices = {
    지능: rowOf(79, 400000000, 40000000),
    다리힘: rowOf(48, 1037081, 103708),
    오행술: { value: 40 },
  };
  assert.equal(assessment(c, 50000, prices, undefined, undefined, 1000000).view.threshold, 1037081);
  assert.equal(assessment(c, 50000, prices, undefined, undefined, 100000000).view.threshold, 400000000);
});

test("설정 파일의 목표는 위 값과 같고, 이미지에 targets.mjs를 넣는다", async () => {
  const fs = await import("node:fs");
  const read = (f) => fs.readFileSync(new URL(f, import.meta.url), "utf8");
  for (const [f, targets] of [
    ["./characters/english.env", master],
    ["./characters/psychology.env", strong],
  ]) {
    const env = read(f);
    assert.match(env, /^AUTO_TRAINING=1\r?$/m, f);
    assert.equal(/^TRAINING_TARGETS=(.*?)\r?$/m.exec(env)?.[1], targets, f);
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

// 2026-12-31 01:11 영문학과 실서버 "수련도" 응답 원문. 지능 380은 숫자 대신 "인간의 한계"로 나온다.
const limitReply =
  "\n> 수련도\n\r\n 당신이 가진 경험치: 12285606122\r\n\r\n ------------------------------------------\r\n 특성치  수련도    필요경험치    필요동전수\r\n ------------------------------------------\r\n   힘   :   246      30059125      3005912\r\n 지  능 : 인간의 한계\r\n 인  내 :   300     350000000     35000000\r\n 민첩성 :   340     350000000     35000000\r\n 정확도 :   300     350000000     35000000\r\n 다리힘 :   250      36148881      3614888\r\n ------------------------------------------\r\n\r\n\r\n[40974,13800,4006] ";
// growth.mjs의 output()처럼 \r을 걷어 낸 본문.
const limitBody = limitReply.replaceAll("\r", "").slice("\n> 수련도\n".length);

// 체질개선소의 "수련도"만 주어진 표로 바꿔 광장에서 수련을 다녀온다.
async function visitClinic(goal, board) {
  const world = game({ room: "사냥터" });
  const events = [],
    logs = [];
  const send = async (cmd, pattern) => {
    let reply = world.reply(cmd);
    if (cmd === "소지품") reply = reply.replace("500000개의 동전", "940000000개의 동전");
    if (world.room === "체질개선소" && (cmd === "수련도" || cmd.endsWith(" 수련")))
      reply = board(cmd, reply);
    if (!pattern.test(reply)) throw new CommandFailed(cmd + " 응답 확인 실패");
    return reply;
  };
  await cycle(send, goal, (...a) => logs.push(a), (e) => events.push(e), null, false, async () => {});
  return {
    learned: world.sent.filter((x) => x.endsWith(" 수련")),
    skipped: events.flatMap((e) => e.skipped ?? []),
    table: logs.find(([name]) => name === "체질개선소")?.[1],
    room: world.room,
  };
}

test("\"인간의 한계\" 줄은 마스터처럼 읽고, 그 밖의 줄은 그대로 읽는다", () => {
  const { xp, rows } = table(limitBody);
  assert.equal(xp, 12285606122);
  assert.deepEqual(rows, {
    힘: rowOf(246, 30059125, 3005912),
    지능: { value: 999, cost: 0, coins: 0, master: true },
    인내: rowOf(300, 350000000, 35000000),
    민첩성: rowOf(340, 350000000, 35000000),
    정확도: rowOf(300, 350000000, 35000000),
    다리힘: rowOf(250, 36148881, 3614888),
  });
});

test("지능이 인간의 한계여도 남은 능력치를 수련하고, 마지막 줄 다리힘이 한계에 닿아도 결과를 확인한다", async () => {
  let board = limitBody;
  const r = await visitClinic({ 지능: 440, 다리힘: 500 }, (cmd) => {
    if (cmd === "수련도") return board;
    board = board
      .replace("12285606122", String(12285606122 - 36148881))
      .replace(/다리힘 :.*/, "다리힘 : 인간의 한계");
    return "다리힘을 수련 하였습니다";
  });
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(r.learned, ["다리힘 수련"]);
  assert.equal(r.table.지능, "마스터");
  assert.equal(r.table.다리힘, "마스터");
  assert.equal(r.room, "광장");
});

test("표에 능력치 줄이 정말 없으면 수련하지 않고, 읽지 못한 이름을 남긴다", async () => {
  const board = limitBody.replace(/^ 지 +능 :.*\n/m, "").replace(/^ 인 +내 :.*\n/m, "");
  const r = await visitClinic({ 힘: 500 }, () => board);
  assert.deepEqual(r.skipped, ["불완전한 수련도 · 지능, 인내"]);
  assert.deepEqual(r.learned, []);
  assert.equal(r.room, "광장");
});

const wholeReply = limitReply.replaceAll("\r", "");
// 마지막 다리힘 줄이 도착하다 만 출력.
const cutAt = (end) => wholeReply.split("다리힘 :")[0] + "다리힘 :" + end;

// 667f0ed는 "인간의 한계" 줄을 읽지 못해 이런 표를 복원하지 않았다. 가격은 다음 수련 방문에서 읽는다.
test("시작 가격 복원은 숫자만 있는 표와 기술 표를 읽고, 온전한 한계 표는 버린다", () => {
  const numbers = wholeReply.replace("지  능 : 인간의 한계", "지  능 :   380     350000000     35000000");
  assert.deepEqual(recoverPrices(numbers), {
    힘: rowOf(246, 30059125, 3005912),
    지능: rowOf(380, 350000000, 35000000),
    인내: rowOf(300, 350000000, 35000000),
    민첩성: rowOf(340, 350000000, 35000000),
    정확도: rowOf(300, 350000000, 35000000),
    다리힘: rowOf(250, 36148881, 3614888),
  });
  const arts =
    "\n> 수련도\n당신이 가진 경험치: 1568402572\n  특성치    수련도  필요경험치  필요동전수\n 오  행  술 : 마스터\n 십이지신술 : 마스터\n 부  적  술 : 마스터\n\n[22223,9950,1906]";
  const master = (value) => ({ value, cost: 0, coins: 0, master: true });
  assert.deepEqual(recoverPrices(arts), { 오행술: master(200), 십이지신술: master(100), 부적술: master(999) });
  assert.deepEqual(recoverPrices(wholeReply), {});
});

for (const [label, end] of [
  ["동전 숫자", "   250      36148881      3"],
  ["\"인간의 한계\"", " 인간의"],
])
  test("시작 가격 복원은 한계 표가 " + label + " 중간에서 끊기고 다른 출력이 붙어도 버린다", () => {
    for (const after of ["", "\n> 점수\n", "\n[퇴마요새에 접속합니다.]\n"])
      assert.deepEqual(recoverPrices(cutAt(end + after)), {}, JSON.stringify(after));
  });
