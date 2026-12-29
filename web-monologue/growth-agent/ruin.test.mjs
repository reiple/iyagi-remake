import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ruin, witch, zones } from "./routes.mjs";
import * as map from "./ruin-map.mjs";
import * as witchMap from "./witch-map.mjs";
import { readView } from "./nest-lap.mjs";
import { runAgent } from "./agent.fixture.mjs";
import { witchDue, witchView } from "./trial.mjs";

const source = fs.readFileSync(new URL("../OLD-UTF8/" + ruin, import.meta.url), "utf8");
const bundles = [...source.matchAll(/방목록\[\d+\] = "([^"]+)"/g)].map((m) => m[1].split("|"));
const isMove = (cmd) => /^(?:동|서|남|북|서양이동|토굴|폐허수도원)$/.test(cmd);
const count = (list, cmd) => list.filter((x) => x === cmd).length;

test("폐허수도원 길은 원본 방목록과 같고 한 바퀴는 132방에서 몹을 찾는다", () => {
  assert.equal(bundles.length, 141);
  assert.deepEqual(zones[ruin].outward, bundles.slice(0, 9).flat());
  assert.deepEqual(zones[ruin].bundles, bundles.slice(9));
  assert.deepEqual([map.west, map.gate, map.lapRooms], [2, 19, 132]);
  assert.equal(Object.keys(map.stops).length, 132);
  // 첫 15칸은 마녀촌과 같아 실서버에서 본 1~16번 방을 함께 쓴다.
  assert.deepEqual(map.route.slice(0, 16), witchMap.route.slice(0, 16));
  assert.deepEqual(Object.keys(map.seen).map(Number), Array.from({ length: 16 }, (_, i) => i + 1));
  assert.deepEqual(map.confirmed.links.at(-1), [16, "북" === map.route[15] ? "남" : "서", 15]);
  assert.equal(zones[witch].outward.length, 24);
});

test("악마·듈라한에는 삼매신수를 쓰고 가스트는 RUIN_MOBS에 넣어도 치지 않는다", () => {
  assert.equal(map.skillFor(["악마"]), "삼매신수");
  assert.equal(map.skillFor(["듈라한"]), "삼매신수");
  assert.equal(map.skillFor(["거대쥐"]), "멸겁화");
  assert.deepEqual(map.mobList("가스트,해골병사"), [...map.mobs, "해골병사"]);
  const reply =
    "<<  폐허수도원 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n악마가 있다.\n얼굴만 보아도 무척 위협적인 가스트가 서 있다.\n[1,2,3]";
  assert.deepEqual(map.shunned(reply), ["가스트"]);
  const view = readView(reply, map.mobList());
  assert.deepEqual(view.found, ["악마"]);
  assert.deepEqual([view.users, view.strange.length], [[], 1]);
});

test("RUIN_TRIAL·RUIN_HUNT: 조건과 시험 번호, 완주 뒤 주 사냥", () => {
  const stats = { 민첩성: 280, 정확도: 230, 레벨: 179 };
  const memory = { prices: { 십이지신술: { value: 31 } }, missions: { "1-4": "완료" } };
  const due = (no, hunt, extra = {}, s = stats) =>
    witchDue(no, hunt, { ...memory, ...extra }, "x", s, Date.now(), "ruin");
  assert.equal(due(1, 0), "ruin");
  assert.equal(due(1, 0, {}, { ...stats, 민첩성: 279 }), null);
  assert.equal(due(0, 1), null); // 완주 전에는 주 사냥을 하지 않는다.
  assert.equal(due(0, 1, { ruin: { proof: { at: 0 } } }), "ruinHunt");
  // 마녀촌의 완주 기록은 폐허수도원에 쓰지 않는다.
  assert.equal(due(0, 1, { witch: { proof: { at: 0 } } }), null);
  const open = { ...memory, trial: { witch: 1, ruin: true } };
  assert.equal(witchView(1, 0, open, "x", stats, Date.now(), "ruin").label, "진행 중");
  assert.notEqual(witchView(1, 0, open, "x", stats).label, "진행 중");
});

// 수련 목표를 모두 채우고 십이지번을 가진 캐릭터. 점수는 민첩성 280, 정확도 230 이상이어야 한다.
const stats = { 민첩성: 290, 정확도: 240 };
const go = (scenario = {}, extra = {}) =>
  runAgent(
    {
      minutes: 90,
      ...scenario,
      world: { stats, ...scenario.world, start: { ownBanner: true, ...scenario.world?.start } },
    },
    { trial: "0", ruin: "1", ...extra },
  );
const trip = (r) => {
  const from = r.sent.lastIndexOf("소지품", r.sent.indexOf("서양이동"));
  return r.sent.slice(from, r.sent.indexOf("전산학과 오번", from) + 1);
};
let first;
const proven = () => (first ??= go());

test("시험: 토굴을 지나 132방을 돌고 오번으로 돌아와 memory.ruin에 남긴다", () => {
  const r = proven();
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  assert.equal(result.home, true);
  assert.equal(result.returned, "오번");
  assert.deepEqual(trip(r).filter(isMove), map.route);
  // 원본 길은 한 방을 두 번 지나, 다시 온 방에는 잡을 몹이 없다.
  assert.equal(count(trip(r), "삼매신수"), 131);
  assert.equal(r.memory.ruin.no, 1);
  assert.equal(r.memory.ruin.proof.no, 1);
  assert.equal(r.memory.witch.proof, undefined);
  assert.equal(r.snapshot.ruin.label, "시험 마침");
});

test("RUIN_HUNT를 켜면 WITCH 설정이 켜져 있어도 폐허수도원만 돌고, 다시 켜도 같다", () => {
  const r = go(
    { minutes: 150, disk: true },
    { ruin: "1", ruinHunt: "1", witch: "1", witchHunt: "1", memory: proven().memory },
  );
  assert.equal(r.snapshot.witch.on, false, r.out);
  assert(r.memory.ruin.runs.some((run) => run.hunt), r.out);
  assert.equal(r.memory.witch.runs, undefined);
  assert(!r.sent.includes("마녀촌"), r.out);
});

test("RUIN_HUNT만 켜고 완주 기록이 없으면 마녀촌이나 산촌으로 가지 않고 광장에서 기다린다", () => {
  const r = go({ minutes: 30 }, { ruin: "0", ruinHunt: "1", witch: "1", witchHunt: "1" });
  assert(!r.sent.includes("서양이동"), r.out);
  assert.match(r.snapshot.msg, /광장 대기 · 폐허수도원 시험 필요/, r.out);
});

test("삼매신수를 못 배웠으면 멸겁화로 바꿔 끝까지 돈다", () => {
  const r = go({ minutes: 200, world: { noAssist: true } });
  assert.equal(r.memory.trial.result.complete, true, r.out);
  assert.equal(count(r.sent, "삼매신수"), 1);
  assert.equal(count(r.sent, "멸겁화"), 131);
});

test("삼매신수에 알 수 없는 응답만 와도 두 번 뒤 멸겁화로 바꾼다", () => {
  const r = go({ minutes: 200, world: { noAssist: "그런 기술은 쓸 수가 없구나.\n" } });
  assert.equal(r.memory.trial.result.complete, true, r.out);
  assert(count(r.sent, "삼매신수") <= 4, String(count(r.sent, "삼매신수")));
});

test("가스트가 있는 방은 치지 않고 지나간다", () => {
  const spot = "폐허 " + (zones[ruin].bundles[0].filter((d) => d === "동").length) + "," +
    -zones[ruin].bundles[0].filter((d) => d === "남").length;
  const r = go({ world: { witchMobs: { [spot]: "얼굴만 보아도 무척 위협적인 가스트" } } });
  assert.equal(r.memory.trial.result.complete, true, r.out);
  assert(r.memory.trial.result.dodged >= 1, r.out);
  assert(count(r.sent, "귀신 쳐") < 132, r.out);
});

test("시험을 마치면 마녀촌 주 사냥을 그대로 잇는다", () => {
  const r = go(
    { minutes: 160 },
    { witch: "1", witchHunt: "1", memory: { ...proven().memory, ruin: {}, witch: { no: 1, keys: {}, links: [], proof: { at: 0 } }, trial: undefined } },
  );
  assert.equal(r.memory.ruin.proof?.no, 1, r.out);
  assert(r.memory.witch.runs.some((run) => run.hunt), r.out);
});

// 한 바퀴의 첫 몹 찾는 방.
const firstStop = () =>
  "폐허 " +
  zones[ruin].bundles[0]
    .reduce(([a, b], d) => [a + (d === "동") - (d === "서"), b + (d === "북") - (d === "남")], [0, 0])
    .join(",");

test("싸우는 중 들어온 '가스트가 서 있다.'는 다른 사용자가 아니다", () => {
  const r = go({ world: { joins: firstStop(), joinsLine: "가스트가 서 있다." } });
  assert.equal(r.memory.trial.result.complete, true, r.out);
  assert.deepEqual(r.memory.trial.result.users, [], r.out);
  assert(!r.out.includes("다른 사용자 확인"), r.out);
});

test("가스트가 있는 방에서는 이동력이 낮아도 쉬지 않고 다음 방에서 쉰다", () => {
  // 첫 몹 찾는 방에 닿는 이동(폐허수도원 진입 1 + 첫 묶음) 뒤 이동력이 50이 된다.
  const r = go({
    world: {
      visitors: { [firstStop()]: "가스트가 서 있다." },
      witchDrainAt: { at: 1 + zones[ruin].bundles[0].length, movement: 50 },
    },
  });
  const rest = r.out.indexOf("이동력 낮음");
  assert(rest > 0, r.out);
  assert(rest > r.out.indexOf("2/132방"), r.out.slice(rest - 2000, rest + 200));
});

test("가스트에게 붙잡히면 치지 않고 가려던 쪽으로 도망간다", () => {
  const [x, y] = zones[ruin].bundles[0].reduce(
    ([a, b], d) => [a + (d === "동") - (d === "서"), b + (d === "북") - (d === "남")],
    [0, 0],
  );
  const spot = "폐허 " + x + "," + y;
  const r = go({
    world: { witchMobs: { [spot]: "가스트" }, grabOnLeave: { [spot]: "가스트" } },
  });
  assert.equal(r.memory.trial.result.complete, true, r.out);
  const flee = r.sent.findIndex((cmd) => / 도망$/.test(cmd));
  assert(flee > 0, r.out);
  // 거절된 이동과 도망 사이에는 방을 다시 보기만 하고 공격하지 않는다.
  const dir = r.sent[flee].split(" ")[0];
  assert.deepEqual(r.sent.slice(flee - 2, flee), [dir, "봐"]);
});

test("첫 완주에서 본 원문: 몹은 사냥하고 권법신인은 치지 않는다", () => {
  const room = (line) => "<<  폐허수도원 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n" + line + "\n[1,2,3]";
  const read = (line) => readView(room(line), map.mobList(), [...map.passBy, ...map.avoid]);
  for (const [name, line] of [
    ["한철요괴", "한철용두장을 지닌 한철요괴가 웅크리고 있다."],
    ["가고일", "돌로 만들어져 튼튼하게 생긴 거대한 가고일이 웅크리고 있다."],
    ["흑마녀", "사악한 주문을 외우면서 흑마녀가 싸늘하게 웃고 있다."],
    ["왕두꺼비", "사람만큼이나 큰 징그러운 왕두꺼비가 기어다니고 있다."],
    ["스켈레톤", "골격이 있는 스켈레톤이 휘청거리며 서 있다."],
    ["오크", "뚱뚱하고 더러운 오크가 코를 실룩거리며 두리번거리고 있다."],
    ["암흑기사", "온몸에 녹슨 철갑을 두르고 암흑기사가 차분히 서 있다."],
    ["트롤", "검은 털로 몸이 뒤덮이고 이빨이 솟아나온 트롤이 서 있다."],
    ["리빙데드", "거의 썩어가는 시체괴물 리빙데드가 흐느적거리며 걷고 있다."],
    ["독도마뱀", "징글맞은 붉은 반점이 수없이 찍힌 독도마뱀이 기어다닌다."],
  ]) {
    const view = read(line);
    assert.deepEqual([view.found, view.users, view.strange], [[name], [], []], line);
  }
  const npc = read("권법무기 제작에 일생을 바친 권법신인이 조용히 서 있다.");
  assert.deepEqual([npc.mob, npc.users], [false, []]);
  assert.ok(map.passBy.includes("권법신인") && !map.passBy.includes("흑마녀"));
  // 사용자가 주어인 줄은 여전히 몹이 아니다.
  assert.equal(read("나비가 트롤이 있는 곳에 서 있다.").mob, false);
});
