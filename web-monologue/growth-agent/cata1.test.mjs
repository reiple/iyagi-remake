import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cata1, ruin, zones } from "./routes.mjs";
import * as map from "./cata1-map.mjs";
import * as ruinMap from "./ruin-map.mjs";
import { readView } from "./nest-lap.mjs";
import { runAgent } from "./agent.fixture.mjs";
import { witchDue, witchView, westMinMovement } from "./trial.mjs";

const source = fs.readFileSync(new URL("../OLD-UTF8/" + cata1, import.meta.url), "utf8");
const bundles = [...source.matchAll(/방목록\[\d+\] = "([^"]+)"/g)].map((m) =>
  m[1].split("|").filter((d) => /^[동서남북]$/.test(d)),
);
const isMove = (cmd) => /^(?:동|서|남|북|서양이동|토굴|폐허수도원|돌문)$/.test(cmd);
const count = (list, cmd) => list.filter((x) => x === cmd).length;
const walk = (dirs, from = [0, 0]) =>
  dirs.reduce(([x, y], d) => [x + (d === "동") - (d === "서"), y + (d === "남") - (d === "북")], from);
const abbeySteps = zones[cata1].outward.slice(zones[ruin].outward.length, -1);

test("카타 1층 순환은 원본 106묶음과 같고 입구에서 시작해 20×20 안을 돌아 입구에서 끝난다", () => {
  assert.equal(bundles.length, 106);
  assert.deepEqual(zones[cata1].bundles, bundles);
  assert.equal(map.lapRooms, 106);
  assert.equal(Object.keys(map.stops).length, 106);
  const rooms = zones[cata1].loop.reduce((at, d) => [...at, walk([d], at.at(-1))], [[0, 0]]);
  for (const axis of [0, 1]) {
    const values = rooms.map((room) => room[axis]);
    assert.deepEqual([Math.min(...values), Math.max(...values)], [0, 19]);
  }
  assert.deepEqual(rooms.at(-1), [0, 0]);
});

test("가는 길은 폐허수도원 입구에서 매뉴얼의 48걸음 뒤 돌문이다", () => {
  assert.deepEqual(zones[cata1].outward.slice(0, 19), zones[ruin].outward);
  assert.equal(abbeySteps.length, 48);
  // 종합매뉴얼 지도: 폐허수도원 입구(왼쪽 위)에서 돌문은 동쪽 24칸, 남쪽 22칸이다.
  assert.deepEqual(walk(abbeySteps), [24, 22]);
  assert.equal(zones[cata1].outward.at(-1), "돌문");
  assert.equal(map.gate, 68);
  assert.deepEqual(Object.keys(map.seen), Object.keys(ruinMap.seen));
});

test("가디너는 CATA1_MOBS에 넣어도 치지 않고, 몹·NPC 줄은 사용자가 아니다", () => {
  assert.deepEqual(map.mobList("가디너,해골병사"), [...map.mobs, "해골병사"]);
  assert.equal(map.skillFor(["악마"]), "멸겁화");
  const room = (line) => "<<  카타콤프 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n" + line + "\n[1,2,3]";
  const read = (line) => readView(room(line), map.mobList(), [...map.passBy, ...map.avoid]);
  for (const name of [...map.avoid, ...map.passBy]) {
    const view = read(name + "가 서 있다.");
    assert.deepEqual(view.users, [], name);
  }
  assert.deepEqual(map.shunned(room("가디너가 서 있다.")), ["가디너"]);
  assert.deepEqual(read("셰도우가 서 있다.").found, ["셰도우"]);
  assert.deepEqual(read("나비가 서 있다.").users, ["나비"]);
});

const stats = { 민첩성: 300, 정확도: 260, 인내: 250, 레벨: 200 };
const known = { prices: { 십이지신술: { value: 31 } }, missions: { "1-4": "완료", "1-5": "완료" } };
test("CATA1 진입 조건: 능력치 넷과 임무 1-5", () => {
  const due = (memory, s = stats, no = 1, hunt = 0) =>
    witchDue(no, hunt, memory, "x", s, Date.now(), "cata1");
  assert.equal(due(known), "cata1");
  for (const name of Object.keys(stats))
    assert.equal(due(known, { ...stats, [name]: stats[name] - 1 }), null, name);
  assert.equal(due({ ...known, missions: { "1-4": "완료" } }), null);
  assert.equal(due(known, stats, 0, 1), null); // 완주 전에는 주 사냥을 하지 않는다.
  assert.equal(due({ ...known, ruin: { proof: { at: 0 } } }, stats, 0, 1), null);
  assert.equal(due({ ...known, cata1: { proof: { at: 0 } } }, stats, 0, 1), "cata1Hunt");
  const open = { ...known, trial: { witch: 1, cata1: true } };
  assert.equal(witchView(1, 0, open, "x", stats, Date.now(), "cata1").label, "진행 중");
  assert.notEqual(witchView(1, 0, open, "x", stats, Date.now(), "ruin").label, "진행 중");
});

const go = (scenario = {}, extra = {}) =>
  runAgent(
    {
      minutes: 120,
      ...scenario,
      world: {
        stats: { 민첩성: 300, 정확도: 260, 인내: 250, 지능: 300, 힘: 200, 다리힘: 200 },
        ...scenario.world,
        start: { ownBanner: true, ...scenario.world?.start },
      },
    },
    { trial: "0", cata1: "1", ...extra },
  );
const trip = (r) => {
  const from = r.sent.lastIndexOf("소지품", r.sent.indexOf("서양이동"));
  return r.sent.slice(from, r.sent.indexOf("전산학과 오번", from) + 1);
};
let first;
const proven = () => (first ??= go());
// 순환의 첫 몹 찾는 방.
const [sx, sy] = walk(bundles[0]);
const firstStop = `카타 ${sx},${-sy}`;

test("시험: 돌문으로 들어가 106방을 돌고 오번으로 돌아와 memory.cata1에 남긴다", () => {
  const r = proven();
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  assert.equal(result.returned, "오번");
  assert.deepEqual(trip(r).filter(isMove), map.route);
  assert(!r.sent.includes("삼매신수"), r.out);
  assert.equal(r.memory.cata1.proof.no, 1);
  assert.equal(r.memory.ruin.proof, undefined);
  assert.equal(r.snapshot.cata1.label, "시험 마침");
});

test("CATA1_HUNT를 켜면 RUIN·WITCH 설정이 켜져 있어도 카타 1층만 돌고, 다시 켜도 같다", () => {
  const all = { cata1Hunt: "1", ruin: "1", ruinHunt: "1", witch: "1", witchHunt: "1" };
  const r = go({ minutes: 180, disk: true }, { ...all, memory: proven().memory });
  assert.equal(r.snapshot.witch.on, false, r.out);
  assert.equal(r.snapshot.ruin.on, false, r.out);
  assert(r.memory.cata1.runs.some((run) => run.hunt), r.out);
  assert.equal(r.memory.ruin.runs, undefined);
  assert.equal(r.memory.witch.runs, undefined);
  assert(!r.sent.includes("마녀촌"), r.out);
});

test("CATA1_HUNT만 켜고 완주 기록이 없으면 이전 사냥터로 가지 않고 광장에서 기다린다", () => {
  const r = go(
    { minutes: 30 },
    { cata1: "0", cata1Hunt: "1", ruin: "1", ruinHunt: "1", witch: "1", witchHunt: "1" },
  );
  assert(!r.sent.includes("서양이동"), r.out);
  assert.match(r.snapshot.msg, /광장 대기 · 카타 1층 시험 필요/, r.out);
});

test("가디너에게 붙잡히면 치지 않고 가려던 쪽으로 도망간다", () => {
  const r = go({
    world: { witchMobs: { [firstStop]: "가디너" }, grabOnLeave: { [firstStop]: "가디너" } },
  });
  assert.equal(r.memory.trial.result.complete, true, r.out);
  const flee = r.sent.findIndex((cmd) => / 도망$/.test(cmd));
  assert(flee > 0, r.out);
  const dir = r.sent[flee].split(" ")[0];
  assert.deepEqual(r.sent.slice(flee - 2, flee), [dir, "봐"]);
  assert(r.memory.trial.result.dodged >= 1, r.out);
});

test("가디너가 있는 방에서는 이동력이 낮아도 쉬지 않는다", () => {
  const at = zones[cata1].outward.length - zones[ruin].outward.length + bundles[0].length + 1;
  const r = go({
    world: {
      visitors: { [firstStop]: "가디너가 서 있다." },
      witchDrainAt: { at, movement: 50 },
    },
  });
  // 가디너 방에서 한 칸 옮긴 뒤(이동 명령 하나의 시간 뒤)에야 쉰다.
  const when = (text) => Date.parse(r.out.split("\n").find((x) => x.includes(text))?.slice(0, 24));
  assert(when("이동력 낮음") > when("치지 않고 지나가기"), r.out);
  assert.deepEqual(r.memory.trial.result.users, [], r.out);
});

test("임무 1-5가 '명단 검색 결과 없음'이면 출발하지 않는다", () => {
  const memory = structuredClone(proven().memory);
  delete memory.cata1;
  delete memory.trial;
  memory.missions["1-5"] = "명단 검색 결과 없음";
  memory.monumentAt = Date.now() + 24 * 3600_000; // 방금 조사한 것으로 둔다.
  const r = go({ minutes: 20 }, { memory });
  assert(!r.sent.includes("서양이동"), r.out);
  assert.match(r.snapshot.cata1.reason, /임무 1-5/, r.out);
});

test("실측 5개 몹 원문을 공격 대상으로 인식하고, 제외 몹 4종은 공격하지 않는다", () => {
  const room = (line) => "<<  카타콤프 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n" + line + "\n[1,2,3]";
  const read = (line) => readView(room(line), map.mobList(), [...map.passBy, ...map.avoid]);
  for (const [name, line] of [
    ["오우거", "거대하고 살이 디룩디룩 찐 괴물 오우거가 서 있다."],
    ["버서커", "잔인한 미친 전사 버서커가 울부짖고 있다."],
    ["땅의정령", "흙과 돌로 온몸을 둘러싸고 있는 땅의 정령이 서 있다."],
    ["바람의정령", "바람의 소용돌이를 일으키면서 바람의 정령이 날아다닌다."],
    ["뱀파이어", "창백한 얼굴에 야릇한 냄새를 뿜고 있는 뱀파이어가 서 있다."],
  ]) {
    const view = read(line);
    assert.deepEqual([view.mob, view.found, view.users, view.strange], [true, [name], [], []], line);
  }
  assert.deepEqual(map.avoid, ["가디너", "가스트", "하급악마", "숙요마장"]);
  assert.deepEqual(map.mobList("가스트,가디너,하급악마,숙요마장"), map.mobs);
  // 사용자가 오우거와 같은 방에 있는 줄은 여전히 몹으로 보지 않는다.
  assert.equal(read("나비가 오우거가 있는 곳에 서 있다.").mob, false);
});

test("안전 방은 westMinMovement 아래에서 먼저 쉬고, 제외 몹 방에서는 한 칸 빠져나간 뒤 안전 방에서 쉰다", () => {
  assert.equal(westMinMovement(0), 100);
  assert.equal(westMinMovement(640), 192);
  assert.equal(westMinMovement(1910), 573);
  const at = zones[cata1].outward.length - zones[ruin].outward.length + bundles[0].length + 1;
  // 안전 방에서는 기존 minMovement(100)보다 높은 westMinMovement(192) 아래(150)에서 선제 휴식한다.
  const safe = go({ world: { witchDrainAt: { at, movement: 150 } } });
  assert.equal(safe.memory.trial.result.complete, true, safe.out);
  assert.match(safe.out, /이동력 낮음 · 150 · 제자리에서 회복 뒤 계속/, safe.out);

  // 가스트·가디너 방에서는 150이나 50이어도 조기 귀환하지 않고 다음 안전 방으로 나와 쉰 뒤 완주한다.
  for (const [visitor, movement] of [
    ["가스트가 서 있다.", 150],
    ["가디너가 서 있다.", 50],
  ]) {
    const r = go({
      world: {
        visitors: { [firstStop]: visitor },
        witchDrainAt: { at, movement },
      },
    });
    const result = r.memory.trial.result;
    assert.equal(result.complete, true, visitor + "\n" + r.out);
    assert.equal(result.returned, "오번", visitor);
    assert.doesNotMatch(r.out, /이동력 부족 · 공격 금지 대상이 있는 방이라 쉬지 않음/, visitor);
    assert.match(r.out, new RegExp(`이동력 낮음 · ${movement} · 제자리에서 회복 뒤 계속`), visitor);
    const when = (text) => Date.parse(r.out.split("\n").find((x) => x.includes(text))?.slice(0, 24));
    assert(when("이동력 낮음") > when("치지 않고 지나가기"), visitor);
  }
});
