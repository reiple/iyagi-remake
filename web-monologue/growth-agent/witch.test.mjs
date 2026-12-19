import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { graveyard, summit, village, witch, zones } from "./routes.mjs";
import * as map from "./witch-map.mjs";
import { readView } from "./nest-lap.mjs";
import { runAgent } from "./agent.fixture.mjs";
import { direct } from "./chat.mjs";
import { recordWitch, witchDue, witchView } from "./trial.mjs";

const source = fs.readFileSync(new URL("../OLD-UTF8/" + witch, import.meta.url), "utf8");
const bundles = [...source.matchAll(/방목록\[\d+\] = "([^"]+)"/g)].map((m) =>
  m[1].split("|").filter((x) => x !== ":"),
);
const isMove = (cmd) => /^(?:동|서|남|북|서양이동|샛길|마녀촌)$/.test(cmd);
const count = (list, cmd) => list.filter((x) => x === cmd).length;

test("마녀촌 길은 원본 방목록과 같고 한 바퀴는 118방에서 몹을 찾는다", () => {
  assert.equal(bundles.length, 130);
  assert.deepEqual(zones[witch].outward, bundles.slice(0, 12).flat());
  assert.deepEqual(zones[witch].bundles, bundles.slice(12));
  // 방목록[24]의 ":" 하나만 이동이 아니어서 뺐다.
  assert.equal(source.match(/\|:"/g).length, 1);
  assert.deepEqual([map.west, map.gate, map.end], [2, 24, 24 + 226]);
  assert.equal(Object.keys(map.stops).length, 118);
  assert.equal(map.stops[map.gate + 2], 1);
  assert.equal(map.stops[map.end], 118);
  assert.deepEqual([map.reached(map.gate), map.reached(map.gate + 2), map.reached(map.end)], [0, 1, 118]);
  // 원본 길을 격자로 따라가면 끝 방이 마녀촌 첫 방 자리다(되돌이방번호 12).
  let x = 0,
    y = 0;
  for (const dir of zones[witch].loop) {
    x += (dir === "동") - (dir === "서");
    y += (dir === "북") - (dir === "남");
  }
  assert.deepEqual([x, y], [0, 0]);
});

test("좀비·흑마법사에는 삼매신수를 쓰고, 모르는 몹과 하급악마는 공격 대상에서 뺀다", () => {
  assert.deepEqual(map.mobList(""), ["좀비", "흑마법사"]);
  assert.deepEqual(map.mobList("마녀, 하급악마 해골병사 bad"), [
    "좀비",
    "흑마법사",
    "마녀",
    "해골병사",
  ]);
  assert.equal(map.skillFor(["마녀", "흑마법사"]), "삼매신수");
  assert.equal(map.skillFor(["마녀"]), "멸겁화");
  const view = readView(
    "<<  마녀촌 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n좀비가 있다.\n하급악마가 있다.\n[1,2,3]",
    map.mobList("하급악마"),
  );
  assert.deepEqual(view.found, ["좀비"]);
  assert.deepEqual(view.strange, ["하급악마가 있다."]);
  // 벌레둥지는 지금처럼 읽는다.
  assert.equal(readView("<<  벌레둥지 >>\n출구는 북 쪽\n거대개미가 있다.\n[1,2,3]").mob, true);
});

const keys = {
  0: "광 장/동 서 남/승강기 게시판",
  1: "서양 가는 곳/동/서양이동",
  2: "서양 들판/서/",
  3: "서양 들판/동 서/",
};
const rooms = [
  { dir: "", key: keys[0] },
  { dir: "서", key: keys[1] },
  { dir: "서양이동", key: keys[2] },
  { dir: "서", key: keys[3] },
];

test("서양에서는 확인된 길이 없으면 걷지 않고, 확인되면 그 길로만 광장에 간다", () => {
  const learned = { keys: { ...keys }, links: [] };
  const best = new map.Chart(learned).home();
  assert.equal(best[1].dir, "동");
  assert.equal(best[2], undefined);
  assert.equal(best[3], undefined);
  // 서양에서 광장으로 가는 명령과 한 방향 통로의 위치를 확인하면 되짚어 간다.
  const ways = { links: [[2, "귀환", 0]], oneWay: [] };
  const known = new map.Chart(learned, {}, ways).home();
  assert.equal(known[2].dir, "귀환");
  assert.deepEqual([known[3].dir, known[3].to], ["동", "2"]);
  // 한 방향 통로(3번 방으로 들어온 route[2])는 되짚지 않는다.
  const oneWay = { links: ways.links, oneWay: [2] };
  assert.equal(new map.Chart(learned, {}, oneWay).home()[3], undefined);
  // 지금 방에 그 출구가 보이지 않으면 쓰지 않는다.
  const blind = { keys: { ...keys, 3: "서양 들판/서/" }, links: [] };
  assert.equal(new map.Chart(blind, {}, ways).home()[3], undefined);
});

test("확인된 길이 없는 방에서는 오번으로 돌아오라고 알리고, 광장 서쪽 방은 걸어 돌아온다", async () => {
  const learned = { keys: {}, links: [] };
  const far = new map.Homeward(learned, map.Homeward.locate(rooms, null, null));
  assert.equal(far.walkable(), false);
  assert.throws(() => far.plan(), map.NeedRecall);
  const near = new map.Homeward(learned, map.Homeward.locate(rooms.slice(0, 2), null, null));
  assert.equal(near.walkable(), true);
  const sent = [];
  const way = await near.home(async (dir) => {
    sent.push(dir);
    return dir === "봐" ? keys[1] : keys[0];
  });
  assert.deepEqual(sent, ["봐", "동"]);
  assert.equal(way, "확인된 길");
});

test("지나온 방을 남기고 기록이나 원본 길과 다르면 그 번호에서 멈춘다", () => {
  const learned = { keys: {}, links: [] };
  assert.equal(map.learn(learned, rooms), null);
  assert.equal(learned.keys[2], keys[2]);
  assert.equal(learned.keys[0], undefined);
  assert.equal(map.learn(learned, [...rooms.slice(0, 2), { dir: "서양이동", key: "다른 곳/동/" }]), 2);
  assert.equal(map.learn(learned, [rooms[0], { dir: "동", key: keys[1] }]), 1);
  assert.equal(map.learn(learned, [{ dir: "", key: "아무 방/동/" }]), 0);
  map.forget(learned, 2);
  assert.deepEqual(Object.keys(learned.keys), ["1"]);
});

const stats = { 민첩성: 240, 정확도: 180, 레벨: 130 };
const ready = {
  missions: { "1-4": "완료" },
  banner: { state: "착용 명령 보냄" },
  prices: { 십이지신술: { value: 31 } },
  witch: {},
};
const view = (no, hunt, memory = ready, s = stats, now) =>
  witchView(no, hunt, memory, summit, s, now);

test("마녀촌은 진입 조건과 오번 준비를 확인하고, 시험은 번호마다 한 번, 주 사냥은 완주 뒤에만 한다", () => {
  assert.equal(view(0, 0).label, "꺼짐");
  assert.equal(witchDue(0, 0, ready, summit, stats), null);
  assert.equal(view(1, 0).label, "대기");
  assert.equal(witchDue(1, 0, ready, summit, stats), "witch");
  assert.equal(view(1, 0, ready, { ...stats, 레벨: 129 }).reason, "레벨 130");
  assert.equal(view(1, 0, ready, { ...stats, 민첩성: 239 }).reason, "민첩성 240");
  assert.match(view(1, 0, { ...ready, missions: {} }).reason, /임무 1-4/);
  assert.match(view(1, 0, { ...ready, banner: { state: "보류" } }).reason, /십이지번/);
  assert.match(view(1, 0, { ...ready, prices: {} }).reason, /십이지신술 31/);
  assert.equal(witchView(1, 0, ready, village, stats).label, "조건 미달");
  const done = { ...ready, witch: { no: 1 } };
  assert.equal(view(1, 0, done).label, "시험 마침");
  assert.equal(view(1, 1, done).label, "시험 필요");
  assert.equal(witchDue(1, 1, done, summit, stats), null);
  const proven = { ...ready, witch: { no: 1, proof: { at: 0 } } };
  assert.equal(witchDue(1, 1, proven, summit, stats), "witchHunt");
  // 새 시험 번호가 먼저다.
  assert.equal(witchDue(2, 1, proven, summit, stats), "witch");
  const held = { ...ready, witch: { holdAt: 1000, holdReason: "십이지번 없음" } };
  assert.match(view(1, 0, held, stats, 2000).reason, /^십이지번 없음 · 30분/);
  assert.equal(witchDue(1, 0, held, summit, stats, 2000), null);
});

test("회차 결과를 쌓고 연달아 두 번 실패하면 번호를 바꿀 때까지 쓰지 않는다", () => {
  const book = {};
  const run = (more = {}, result = {}) => ({
    witch: "회차",
    hunt: true,
    ...more,
    result: {
      complete: true,
      home: true,
      returned: "오번",
      reason: null,
      minutes: 60,
      totalMinutes: 62,
      xp: 1_000_000,
      xpPerHour: 1_000_000,
      kills: 100,
      dodged: 0,
      strange: [],
      lowHp: 2000,
      maxHp: 2860,
      endedAt: 1,
      ...result,
    },
  });
  recordWitch(book, run({ witch: 1, hunt: false }), 0, 10);
  assert.deepEqual(book.proof, { at: 10, no: 1, hunt: false });
  assert.equal(book.result.no, 1);
  recordWitch(book, run({ fault: true }, { complete: false, reason: "체력 저하" }), 1, 20);
  assert.equal(book.fails, 1);
  recordWitch(book, run(), 1, 30);
  assert.deepEqual([book.fails, book.laps], [0, 1]);
  for (const at of [40, 50])
    recordWitch(book, run({ fault: true }, { complete: false, reason: "체력 저하" }), 1, at);
  assert.equal(book.stopped, 1);
  assert.equal(view(0, 1, { ...ready, witch: book }).label, "중지");
  assert.deepEqual(book.total, { runs: 5, xp: 5_000_000, minutes: 300 });
  assert.equal(view(0, 1, { ...ready, witch: book }).rate, 1_000_000);
  assert.equal(book.runs[0].reason, "체력 저하");
});

// 수련 목표를 모두 채우고 십이지번을 가진 캐릭터. 묘지 시험은 하지 않는다.
const go = (scenario = {}, extra = {}) =>
  runAgent(
    {
      minutes: 75,
      ...scenario,
      world: { ...scenario.world, start: { ownBanner: true, ...scenario.world?.start } },
    },
    { trial: "0", witch: "1", ...extra },
  );
// 마녀촌에 다녀온 명령. 십이지번을 입은 뒤부터 첫 오번까지다.
const trip = (r) => {
  const from = r.sent.indexOf("십이지번 착용");
  return r.sent.slice(from, r.sent.indexOf("전산학과 오번", from) + 1);
};

let trialRun;
const proven = () => (trialRun ??= go());

test("시험: 서양이동으로 가서 118방을 돌고 오번으로 광장에 돌아와 결과를 남긴 뒤 하던 사냥을 잇는다", () => {
  const r = proven();
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  assert.equal(result.home, true);
  assert.equal(result.returned, "오번");
  assert.equal(result.kills, 118);
  assert.equal(result.xp, 1_180_000);
  assert(result.minutes > 0 && result.xpPerHour > 0);
  assert.deepEqual(result.mobs.toSorted(), ["좀비", "흑마법사"]);
  // 원본 길을 빠짐없이 그대로 갔다.
  const moves = trip(r).filter(isMove);
  assert.deepEqual(moves, map.route);
  // 원본처럼 118방에서만 몹을 찾고 좀비·흑마법사에는 삼매신수를 썼다.
  assert.equal(count(trip(r), "귀신 쳐"), 118);
  assert.equal(count(trip(r), "삼매신수"), 118);
  assert.equal(count(trip(r), "멸겁화"), 0);
  assert.equal(count(r.sent, "전산학과 오번"), 1);
  // 십이지번을 소지품에서 확인하고 입은 뒤 떠났다.
  const start = r.sent.indexOf("십이지번 착용");
  assert.equal(r.sent[start - 1], "소지품");
  assert(r.sent.indexOf("서양이동") > start);
  // 시험 기록과 주 사냥에 쓸 완주 확인.
  const book = r.memory.witch;
  assert.equal(book.no, 1);
  assert.equal(book.proof.no, 1);
  assert.equal(book.result.complete, true);
  assert.equal(book.runs.length, 1);
  assert.equal(book.keys[map.gate] !== undefined, true);
  assert.equal(book.stranded, undefined);
  assert.match(r.out, /마녀촌 시험 결과 \{/);
  assert.match(r.out, /마녀촌 한 바퀴 완료 · 광장 복귀 확인\(오번\) · 사냥 [\d.]+분 · 경험치 1,180,000/);
  // 끝나면 산촌 사냥으로 돌아간다.
  assert.equal(r.runs.at(-1)[0], summit);
  assert.equal(r.snapshot.witch.label, "시험 마침");
  assert.match(direct(r.snapshot, "마녀촌 결과는?"), /마녀촌 · 시험 마침.*마지막 시험 한 바퀴 완료 · 광장 복귀\(오번\) · 처치 118마리/);
  // 명령은 350ms보다 촘촘하게 나가지 않는다.
  for (let i = 1; i < r.timeline.length; i++)
    assert(r.timeline[i][0] - r.timeline[i - 1][0] >= 350);
});

test("켜지 않으면 지금과 같이 마녀촌에 가지 않는다", () => {
  const r = go({ minutes: 30 }, { witch: "0" });
  assert(!r.sent.includes("서양이동"), r.out);
  assert(!r.sent.includes("십이지번 착용"));
  assert.equal(r.snapshot.witch.label, "꺼짐");
  assert.equal(r.memory.witch.runs, undefined);
  const compose = fs.readFileSync(new URL("./compose.yaml", import.meta.url), "utf8");
  assert.match(compose, /WITCH_TRIAL: "\$\{WITCH_TRIAL:-0\}"/);
  assert.match(compose, /WITCH_HUNT: "\$\{WITCH_HUNT:-0\}"/);
  const docker = fs.readFileSync(new URL("./Dockerfile", import.meta.url), "utf8");
  assert.match(docker, /witch-map\.mjs/);
  // 완주 확인 없이 주 사냥만 켜도 가지 않는다.
  const unproven = go({ minutes: 30 }, { witch: "0", witchHunt: "1" });
  assert(!unproven.sent.includes("서양이동"), unproven.out);
  assert.equal(unproven.snapshot.witch.label, "시험 필요");
});

test("주 사냥: 완주를 확인한 뒤에는 묘지 대신 마녀촌 회차를 반복한다", () => {
  const r = runAgent(
    { minutes: 200, world: { start: { ownBanner: true } } },
    { trial: "0", hunt: "1", witch: "1", witchHunt: "1", memory: proven().memory },
  );
  const book = r.memory.witch;
  assert(book.laps >= 2, r.out);
  assert.equal(book.fails ?? 0, 0);
  assert(book.runs.filter((x) => x.hunt && x.complete && x.home).length >= 2);
  assert(!r.runs.some(([name]) => name === graveyard), r.out);
  assert.match(r.out, /마녀촌 사냥 회차 시작/);
  assert.match(r.out, /마녀촌 회차 결과 \{/);
  assert.equal(r.snapshot.witch.hunt, true);
  assert(r.snapshot.witch.rate > 0);
  // 회차마다 광장에서 다시 십이지번을 입고 떠난다.
  assert(count(r.sent, "십이지번 착용") >= 2);
});

test("모르는 몹과 하급악마는 치지 않고 지나가며, WITCH_MOBS로 더한 몹은 멸겁화로 잡는다", () => {
  const world = { witchMobs: { "마녀촌 1,1": "마녀", "마녀촌 1,2": "하급악마" } };
  const skip = go({ world });
  const result = skip.memory.trial.result;
  assert.equal(result.complete, true, skip.out);
  assert.equal(result.kills, 116);
  assert.equal(result.dodged, 2);
  assert.deepEqual(result.strange, ["마녀가 있다.", "하급악마가 있다."]);
  const added = go({ world }, { witchMobs: "마녀,하급악마" });
  const more = added.memory.trial.result;
  assert.equal(more.kills, 117, added.out);
  assert.equal(more.dodged, 1);
  assert.deepEqual(more.strange, ["하급악마가 있다."]);
  assert(count(trip(added), "멸겁화") >= 1);
});

test("체력이 절반 아래로 떨어지면 새로 공격하지 않고 오번으로 돌아오며 주 사냥이면 실패로 센다", () => {
  const r = runAgent(
    { minutes: 75, world: { witchHurtAt: 30, start: { ownBanner: true } } },
    { trial: "0", witch: "1", witchHunt: "1", memory: proven().memory },
  );
  const run = r.memory.witch.runs[0];
  assert.equal(run.hunt, true, r.out);
  assert.equal(run.complete, false);
  assert.equal(run.home, true);
  assert.equal(run.returned, "오번");
  assert.match(run.reason, /^체력 저하 · 1200 < 1430/);
  assert.equal(r.memory.witch.fails, 1);
  assert(run.kills < 30);
  // 체력이 떨어진 뒤로는 공격하지 않았다.
  const sent = trip(r);
  assert.equal(sent.at(-1), "전산학과 오번");
  // 마녀촌으로 들어간 이동부터 30번째 이동에서 체력이 떨어졌다.
  const moves = sent.filter(isMove).length;
  assert.equal(moves, map.gate - 1 + 30);
  const hurt = sent.findLastIndex(isMove);
  assert(!sent.slice(hurt).includes("귀신 쳐"), sent.slice(hurt).join(","));
});

test("오번이 듣지 않으면 십이지번을 다시 입고 다시 부르며, 삼매신수를 모르면 멸겁화로 잡는다", () => {
  // 멸겁화는 정신력이 더 들어 회복을 더 기다린다.
  const r = go({ minutes: 150, world: { recallFail: 1, noAssist: true } });
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  assert.equal(result.home, true);
  assert.equal(result.kills, 118);
  assert.equal(count(r.sent, "삼매신수"), 1);
  assert(count(r.sent, "멸겁화") >= 118);
  const calls = r.sent.flatMap((cmd, n) => (cmd === "전산학과 오번" ? [n] : []));
  assert.equal(calls.length, 2);
  assert(r.sent.slice(calls[0], calls[1]).includes("십이지번 착용"), r.out);
  assert.match(r.out, /오번 뒤 광장 미확인/);
});

test("원본 길의 출구가 보이지 않으면 거기서 멈추고 오번으로 돌아온다", () => {
  const r = go({ minutes: 40, world: { witchSealed: "5 동" } });
  const result = r.memory.trial.result;
  assert.equal(result.complete, false, r.out);
  assert.match(result.reason, /^동 출구 없음/);
  assert.equal(result.home, true);
  assert.equal(result.returned, "오번");
  assert.equal(result.minutes, null);
  assert.equal(trip(r).filter(isMove).length, 5);
});

test("마녀촌을 먼저 다녀와도 묘지 시험 번호는 그대로라 묘지 시험도 한다", () => {
  const r = go({ minutes: 110 }, { trial: "1" });
  assert.equal(r.memory.witch.result?.complete, true, r.out);
  assert.equal(r.memory.graveyard.proof?.no, 1, r.out);
  assert.equal(r.memory.trial.no, 1);
});
