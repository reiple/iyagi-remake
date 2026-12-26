import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cata1, cata2, ruin, zones } from "./routes.mjs";
import * as map from "./cata2-map.mjs";
import * as cata1Map from "./cata1-map.mjs";
import { readView } from "./nest-lap.mjs";
import { runAgent } from "./agent.fixture.mjs";
import { witchDue, witchView, westMinMovement } from "./trial.mjs";
import { direct } from "./chat.mjs";

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), "utf8");
const source = read("../OLD-UTF8/" + cata2);
const bundles = [...source.matchAll(/방목록\[\d+\] = "([^"]+)"/g)].map((m) =>
  m[1].split("|").filter((d) => /^[동서남북]$/.test(d)),
);
const walk = (dirs, from = [0, 0]) =>
  dirs.reduce(([x, y], d) => [x + (d === "동") - (d === "서"), y + (d === "남") - (d === "북")], from);
const isMove = (cmd) => /^(?:동|서|남|북|서양이동|토굴|폐허수도원|돌문|아래)$/.test(cmd);

test("2층 순환은 원본 80묶음 178칸이고 입구에서 시작해 입구로 끝난다", () => {
  assert.equal(bundles.length, 80);
  assert.deepEqual(zones[cata2].bundles, bundles);
  assert.equal(zones[cata2].loop.length, 178);
  assert.deepEqual(walk(zones[cata2].loop), [0, 0]);
  assert.equal(map.lapRooms, 80);
});

test("가는 길은 1층 입구에서 임무 혼잣말과 같은 25칸 뒤 아래다", () => {
  const head = zones[cata1].outward;
  assert.deepEqual(zones[cata2].outward.slice(0, head.length), head);
  const inner = zones[cata2].outward.slice(head.length);
  assert.equal(inner.length, 26);
  assert.equal(inner.at(-1), "아래");
  assert.equal(map.gate, 94);
  for (const name of ["2-1", "2-3"]) {
    const old = read("../OLD-UTF8/MUD/MUD/퇴마요새/혼잣말/퇴마 임무/" + name + ".scs");
    const steps = [...old.matchAll(/이동길\[\d+\]="([^"]*)"/g)].map((m) => m[1]);
    const door = steps.indexOf("돌문");
    assert.deepEqual(steps.slice(door + 1, door + 27), inner, name);
  }
});

test("죽음의신과 1층 제외 몹은 CATA2_MOBS에 넣어도 치지 않고, NPC는 사용자가 아니다", () => {
  assert.deepEqual(map.avoid, ["죽음의신", ...cata1Map.avoid]);
  assert.deepEqual(map.mobList("죽음의신,가디너,해골병사"), [...map.mobs, "해골병사"]);
  const room = (line) => "<<  카타콤프 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n" + line + "\n[1,2,3]";
  const view = (line) => readView(room(line), map.mobList(), [...map.passBy, ...map.avoid]);
  for (const name of [...map.avoid, ...map.passBy]) assert.deepEqual(view(name + "가 서 있다.").users, [], name);
  assert.deepEqual(map.shunned(room("죽음의 신이 서 있다.")), ["죽음의신"]);
  assert.deepEqual(view("살아있는 석상 리빙스태튜가 꼼짝도 않고 서 있다.").found, ["리빙스태튜"]);
});

const stats = { 민첩성: 340, 정확도: 300, 인내: 250, 지능: 300, 힘: 200, 다리힘: 200 };
const known = { prices: { 십이지신술: { value: 31 } }, missions: { "1-5": "완료" } };
test("CATA2 진입 조건: 민첩성 340, 정확도 300, 임무 1-5", () => {
  const due = (s = stats, memory = known) =>
    witchDue(1, 0, memory, "x", s, Date.now(), "cata2");
  assert.equal(due(), "cata2");
  for (const name of ["민첩성", "정확도"]) assert.equal(due({ ...stats, [name]: stats[name] - 1 }), null, name);
  assert.equal(due(stats, { ...known, missions: {} }), null);
  const open = { ...known, trial: { witch: 1, cata2: true } };
  assert.equal(witchView(1, 0, open, "x", stats, Date.now(), "cata2").label, "진행 중");
  assert.notEqual(witchView(1, 0, open, "x", stats, Date.now(), "cata1").label, "진행 중");
});

const go = (scenario = {}, extra = {}) =>
  runAgent(
    {
      minutes: 180,
      ...scenario,
      world: { stats, ...scenario.world, start: { ownBanner: true, ...scenario.world?.start } },
    },
    { trial: "0", cata2: "1", ...extra },
  );
const trip = (r) => {
  const from = r.sent.lastIndexOf("소지품", r.sent.indexOf("서양이동"));
  return r.sent.slice(from, r.sent.indexOf("전산학과 오번", from) + 1);
};
let first;
const proven = () => (first ??= go());
const [sx, sy] = walk(bundles[0]);
const firstStop = `지하 ${sx},${-sy}`;
const at = zones[cata2].outward.length - zones[ruin].outward.length + bundles[0].length + 1;

test("시험: 아래로 내려가 80방을 돌고 오번으로 돌아와 memory.cata2와 상태에 남긴다", () => {
  const r = proven();
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  assert.equal(result.returned, "오번");
  assert.deepEqual(trip(r).filter(isMove), map.route);
  assert.equal(r.memory.cata2.proof.no, 1);
  assert.equal(r.memory.cata1.proof, undefined);
  assert.equal(r.snapshot.cata2.label, "시험 마침");
  assert(result.mobs.includes("리빙스태튜"), r.out);
  assert(r.snapshot.rates["카타 2층"], r.out);
  assert.match(direct(r.snapshot, "카타 2층 결과는?"), /카타 2층 · 시험 마침/);
});

test("CATA2_TRIAL을 마치면 주 사냥터인 카타 1층으로 돌아간다", () => {
  const memory = structuredClone(proven().memory);
  memory.cata1 = { keys: {}, links: [], proof: { at: 0, no: 1 } };
  delete memory.cata2;
  delete memory.trial;
  const r = go({ minutes: 300 }, { cata1Hunt: "1", memory });
  assert.equal(r.memory.cata2.runs.length, 1, r.out);
  assert.equal(r.memory.cata2.runs[0].hunt, false);
  assert(r.memory.cata1.runs.some((run) => run.hunt), r.out);
});

test("CATA2_HUNT를 켜면 이전 사냥터 설정이 모두 켜져 있어도 카타 2층만 돈다", () => {
  const all = {
    cata2Hunt: "1", cata1: "1", cata1Hunt: "1", ruin: "1", ruinHunt: "1",
    witch: "1", witchHunt: "1", nest: "1", nestHunt: "1", hunt: "1", trial: "1",
  };
  const r = go({ minutes: 240 }, { ...all, memory: structuredClone(proven().memory) });
  assert(r.memory.cata2.runs.some((run) => run.hunt), r.out);
  for (const name of ["witch", "ruin", "cata1"]) {
    assert.equal(r.snapshot[name].on, false, r.out);
    assert.equal(r.memory[name].runs, undefined, name);
  }
  assert.equal(r.snapshot.graveyard.on, false, r.out);
  assert.equal(r.snapshot.nest.on, false, r.out);
  assert.equal(r.snapshot.region, "카타 2층", r.out);
  assert(!r.sent.includes("마녀촌"), r.out);
});

test("CATA2_HUNT만 켜고 완주 기록이 없으면 광장에서 기다린다", () => {
  const r = go({ minutes: 30 }, { cata2: "0", cata2Hunt: "1", cata1Hunt: "1" });
  assert(!r.sent.includes("서양이동"), r.out);
  assert.match(r.snapshot.msg, /광장 대기 · 카타 2층 시험 필요/, r.out);
});

test("2층에서 멈춘 기록(stranded)이 있으면 다시 켠 뒤 오번으로 돌아온다", () => {
  const memory = structuredClone(proven().memory);
  memory.cata2.stranded = true;
  const r = go({ minutes: 20, idle: {}, world: { start: { at: "지하 1,-2" } } }, { memory, env: { AUTO_RESUME: "1" } });
  assert.match(r.out, /카타 2층 쪽에서 멈춤/, r.out);
  assert(r.sent.includes("전산학과 오번"), r.out);
  assert.equal(r.memory.cata2.stranded, undefined);
});

test("안전 방은 westMinMovement 아래에서 먼저 쉬고, 죽음의신 방에서는 빠져나간 뒤 쉰다", () => {
  for (const visitor of [undefined, "죽음의신이 서 있다."]) {
    const movement = westMinMovement(640) - 10;
    const r = go({
      world: {
        ...(visitor && { visitors: { [firstStop]: visitor } }),
        witchDrainAt: { at, movement },
      },
    });
    assert.equal(r.memory.trial.result.complete, true, r.out);
    assert.match(r.out, new RegExp(`이동력 낮음 · ${movement} · 제자리에서 회복 뒤 계속`));
    if (!visitor) continue;
    const when = (text) => Date.parse(r.out.split("\n").find((x) => x.includes(text))?.slice(0, 24));
    assert(when("이동력 낮음") > when("죽음의신 · 공격 금지"), r.out);
  }
});

test("설정과 이미지에 CATA2 기본값과 지도가 들어 있다", () => {
  for (const file of ["./compose.yaml", "./compose.character.yaml"])
    for (const [name, value] of [["TRIAL", "0"], ["HUNT", "0"], ["MOBS", ""], ["START_DELAY", "0"]])
      assert(read(file).includes(`CATA2_${name}: "\${CATA2_${name}:-${value}}"`), file + name);
  assert.match(read("./Dockerfile"), /cata2-map\.mjs/);
});
