import test from "node:test";
import assert from "node:assert/strict";
import { runAgent } from "./agent.fixture.mjs";
import { score } from "./rest.mjs";
import { holdMs, nestMainDue, nestMainRest, nestMainView, recordNestMain } from "./trial.mjs";

// 강한 캐릭터(심리학과·영문학과)를 컨테이너마다 맡는 설정. 전산학과 기본값은 다른 시험이 그대로 본다.
const psychology = "859ba373-4606-473b-bdfd-7d2c32e8f250";
const env = {
  CHARACTER_NAME: "심리학과",
  CHARACTER_ID: psychology,
  NEST_MAIN: "1",
  AUTO_TRAINING: "0",
  AUTO_RESUME: "1",
};
const known = {
  오행술: { value: 120, cost: 1000, coins: 100 },
  십이지신술: { value: 31, cost: 4100, coins: 410 },
};
const missions = (done14) => ({
  "1-1": "완료",
  "1-2": "완료",
  "1-3": "완료",
  "1-4": done14 ? "완료" : "명단 검색 결과 없음",
  "1-5": "명단 검색 결과 없음",
});
const memoryOf = (extra = {}) => ({
  id: psychology,
  initialized: true,
  prices: known,
  missions: missions(false),
  // 방금 기념비를 봤다. 시험 시간 안에는 1-4를 다시 보러 가지 않는다.
  monumentAt: Date.now(),
  banner: { at: 0, state: "착용 명령 보냄" },
  ...extra,
});
const go = (scenario, { memory, ...rest } = {}) =>
  runAgent(
    { minutes: 60, idle: {}, ...scenario },
    { trial: "0", witch: "1", witchHunt: "1", memory: memoryOf(memory), env, ...rest },
  );
const trips = (r) =>
  [...r.out.matchAll(/벌레둥지 사냥 회차 시작|마녀촌 한 바퀴 시험 사냥 시작|마녀촌 사냥 회차 시작/g)].map(
    ([x]) => (x.startsWith("벌레둥지") ? "둥지" : x.includes("시험") ? "마녀촌 시험" : "마녀촌"),
  );
// 강한 캐릭터는 수련장에서 능력치를 올리지 않는다.
const trained = (r) => r.sent.filter((cmd) => / 수련$/.test(cmd));

test("점수는 맡은 캐릭터 이름의 표만 읽는다", () => {
  const table = (name) =>
    `[ ${name} ]\n( 포만감 : 80 )\n| 체 력 | 18000 / 18000 |\n| 정신력 | 9000 / 9000 |\n| 이동력 | 700 / 700 |\n` +
    "| 힘 | 100 | 민첩성 | 280 | 인 내 | 200 |\n| 지 능 | 250 | 정확도 | 230 | 다리힘 | 150 |\n| 레 벨 | 194 | 등 급 | 도사 |\n";
  assert.equal(score(table("심리학과"), "심리학과").name, "심리학과");
  assert.equal(score(table("심리학과"), "심리학과").stats.agility, 280);
  assert.equal(score(table("심리학과")), undefined);
  assert.equal(score(table("전산학과")).name, "전산학과");
});

test("벌레둥지 주 사냥은 마녀촌 완주를 확인하기 전까지만 하고, 일찍 돌아오면 쉬었다 간다", () => {
  const stats = { 민첩성: 280, 정확도: 230, 지능: 250, 인내: 200, 힘: 100, 다리힘: 100 };
  const now = 1_000_000;
  assert.equal(nestMainView(false, {}, stats, now).label, "꺼짐");
  // 다리힘·오행술(전산학과 수련 순서)은 보지 않는다.
  assert.equal(nestMainView(true, {}, stats, now).label, "대기");
  assert.equal(nestMainDue(true, {}, stats, now), true);
  assert.match(nestMainView(true, {}, { ...stats, 지능: 200 }, now).reason, /지능 220/);
  assert.equal(nestMainView(true, { witch: { proof: { at: 1 } } }, stats, now).label, "마녀촌으로 넘어감");
  const book = {};
  recordNestMain(book, { result: { reason: "다른 사용자와 3칸 연속 겹침", home: true, dodged: 3 } }, now);
  assert.equal(book.mainHoldUntil, now + nestMainRest.crowded);
  assert.equal(nestMainView(true, { nest: book }, stats, now + 60_000).label, "보류");
  assert.equal(nestMainView(true, { nest: book }, stats, now + nestMainRest.crowded).label, "대기");
  recordNestMain(book, { result: { reason: "체력 저하", home: true, dodged: 0 } }, now);
  assert.equal(book.mainHoldUntil, now + holdMs);
  recordNestMain(book, { result: { reason: null, home: true, dodged: 0 } }, now);
  assert.equal(book.mainHoldUntil, undefined);
});

test("임무 1-4 전: 멈춘 벌레둥지 혼잣말을 넘겨받아 산촌·묘지 없이 광장에서 바로 벌레둥지를 돈다", () => {
  const r = go({ minutes: 90, world: { respawn: true } });
  // 혼잣말(폐가촌·산촌·묘지)은 한 번도 실행하지 않는다.
  assert.deepEqual(r.runs, [], r.out);
  assert.match(r.out, /멈춘 사냥 넘겨받음/);
  const seq = trips(r);
  assert(seq.length >= 2, r.out);
  assert(seq.every((x) => x === "둥지"), seq.join(" "));
  const { nest: den } = r.memory;
  assert.equal(den.visits[0].complete, true, r.out);
  assert.equal(den.visits[0].kills, 24);
  assert.equal(r.snapshot.nest.main, true);
  assert.equal(r.snapshot.name, "심리학과");
  assert.equal(r.snapshot.training, false);
  // 로그 접두어와 대상 확인도 맡은 캐릭터 이름을 쓴다.
  assert.match(r.out, /Z 심리학과 /);
  assert.doesNotMatch(r.out, /전산학과/);
  // 수련 목표가 꺼져 있어 수련장에 가지 않는다.
  assert.deepEqual(trained(r), []);
  assert(!r.sent.includes("접수계"), r.out);
  // 마녀촌 조건(임무 1-4)이 모자라 마녀촌에는 가지 않는다.
  assert.match(r.snapshot.witch.reason, /임무 1-4/);
  // 전송 속도: 명령 사이는 350ms보다 촘촘하지 않다.
  for (let i = 1; i < r.timeline.length; i++)
    assert(r.timeline[i][0] - r.timeline[i - 1][0] >= 350);
});

test("임무 1-4 뒤: 묘지 회차 없이 바로 마녀촌을 시험하고, 완주하면 마녀촌만 돈다", () => {
  const r = go(
    { minutes: 150, world: { start: { ownBanner: true } } },
    { memory: { missions: missions(true) } },
  );
  assert.deepEqual(r.runs, [], r.out);
  const seq = trips(r);
  assert.equal(seq[0], "마녀촌 시험", seq.join(" ") + r.out);
  assert(seq.length >= 2, r.out);
  assert(seq.slice(1).every((x) => x === "마녀촌"), seq.join(" "));
  assert.ok(r.memory.witch.proof);
  // 벌레둥지로 들어가는 땅속 이동은 한 번도 없다.
  assert(!r.sent.includes("땅속"), r.out);
  assert.equal(r.snapshot.nest.label, "마녀촌으로 넘어감");
  assert.deepEqual(trained(r), []);
});

test("재개: 마녀촌 완주를 확인한 캐릭터는 다시 켜도 벌레둥지를 거치지 않고 마녀촌으로 간다", () => {
  const r = go(
    { minutes: 60, world: { start: { ownBanner: true } }, disk: true },
    { memory: { missions: missions(true), witch: { no: 1, proof: { at: 1, no: 1 } } } },
  );
  const seq = trips(r);
  assert.equal(seq[0], "마녀촌", seq.join(" ") + r.out);
  assert(!r.sent.includes("땅속"), r.out);
});

test("자동 수련을 끄면 모르는 오행술·십이지신술 수련도만 읽고 수련은 하지 않는다", () => {
  const r = go(
    { minutes: 60, world: { start: { ownBanner: true } } },
    { memory: { missions: missions(true), prices: {} }, prices: {} },
  );
  assert.equal(r.memory.prices.십이지신술?.value, 31, r.out);
  assert.equal(r.memory.prices.오행술?.value, 120);
  assert(r.sent.includes("수련도"), r.out);
  assert.deepEqual(trained(r), []);
  // 수련도를 읽은 뒤 마녀촌 조건이 채워져 시험한다.
  assert.equal(trips(r)[0], "마녀촌 시험", r.out);
});

test("넘겨받기를 켜지 않으면 멈춘 사냥에 명령을 보내지 않는다", () => {
  const r = go({ minutes: 10 }, { env: { ...env, AUTO_RESUME: "0" } });
  assert.deepEqual(r.runs, []);
  assert.deepEqual(r.sent, []);
  assert.match(r.snapshot.msg, /수동 또는 출처 미확인 정지/);
});

test("실행 중인 혼잣말은 넘겨받지 않고 명령을 보내지 않는다", () => {
  // idle이 없으면 가짜 게임은 혼잣말이 실행 중인 상태로 시작한다.
  const r = go({ minutes: 10, idle: undefined });
  assert.deepEqual(r.runs, []);
  assert.deepEqual(r.sent, [], r.out);
  assert.doesNotMatch(r.out, /넘겨받음/);
  assert.match(r.snapshot.msg, /\(80\)산촌_멸겁화\.scs 혼잣말 수동 실행 · 관찰만/);
});

test("명령은 하나씩 보내고, 묶어 보내더라도 10개까지만 센다", async () => {
  const { commandCount, commandGapMs, maxBundle } = await import("./growth.mjs");
  assert.equal(commandGapMs, 150);
  assert.equal(maxBundle, 10);
  assert.equal(commandCount("봐"), 1);
  assert.equal(commandCount("북\n동\n남"), 3);
  assert.equal(commandCount("북;동"), 2);
});

test("수련도 표와 기술 응답의 \"마스터\"를 그 기술의 최고 수련도로 읽어 마녀촌 조건을 채운다", async () => {
  const { table } = await import("./growth.mjs");
  const { observedSkills } = await import("./rest.mjs");
  const { witchGaps } = await import("./trial.mjs");
  // 2026-12-19 영문학과 실서버 원문.
  const raw =
    "당신이 가진 경험치: 1568402572\n------------------------------------------\n  특성치    수련도  필요경험치  필요동전수\n------------------------------------------\n 오  행  술 : 마스터\n 십이지신술 : 마스터\n 부  적  술 : 마스터\n\n[22223,9950,1906]";
  const { xp, rows } = table(raw);
  assert.equal(xp, 1568402572);
  assert.equal(rows.오행술.value, 200);
  assert.equal(rows.십이지신술.value, 100);
  assert.equal(rows.부적술.master, true);
  // 다 배운 기술은 수련하지 않는다(필요경험치 0).
  assert.equal(rows.오행술.cost, 0);
  const stats = { 민첩성: 280, 정확도: 230, 레벨: 194 };
  const memory = { missions: { "1-4": "완료" }, banner: { state: "착용 명령 보냄" } };
  assert.deepEqual(witchGaps({ ...memory, prices: {} }, stats), ["십이지신술 31(미확인 · 기술·수련도로 확인)"]);
  assert.deepEqual(witchGaps({ ...memory, prices: rows }, stats), []);
  // 기술(능력) 응답의 숫자와 마스터 표기.
  const list = (cmd, a, b) =>
    `\n> ${cmd}\n\n당신의 직업은 주술사 입니다.\n===\n사용할 수 있는 기술들\n---\n  오  행  술 : ${a}\n 십이지신술 : ${b}\n[1,2,3]`;
  assert.deepEqual(observedSkills(list("능력", 200, 100)), { 오행술: 200, 십이지신술: 100 });
  assert.deepEqual(observedSkills(list("기술", "마스터", 31)), { 오행술: 200, 십이지신술: 31 });
  assert.deepEqual(observedSkills(list("봐", 200, 100)), {});
});

test("수련도가 마스터로 나와도 읽고 마녀촌 시험으로 넘어간다", () => {
  const r = go(
    { minutes: 60, world: { master: true, start: { ownBanner: true } } },
    { memory: { missions: missions(true), prices: {} }, prices: {} },
  );
  assert.equal(r.memory.prices.십이지신술?.value, 100, r.out);
  assert.equal(r.memory.prices.오행술?.value, 200);
  assert.doesNotMatch(r.out, /수련도 응답 없음/);
  assert.deepEqual(trained(r), []);
  assert.equal(trips(r)[0], "마녀촌 시험", r.out);
});

test("기술 응답으로 수련도를 채우면 수련장에 가지 않고 마녀촌 시험으로 넘어간다", () => {
  const r = go(
    { minutes: 60, world: { master: true, skillList: true, start: { ownBanner: true } } },
    { memory: { missions: missions(true), prices: {} }, prices: {} },
  );
  assert(r.sent.includes("기술"), r.out);
  assert(!r.sent.includes("수련도"), r.out);
  assert.equal(r.memory.prices.십이지신술?.value, 100, r.out);
  assert.equal(trips(r)[0], "마녀촌 시험", r.out);
});
