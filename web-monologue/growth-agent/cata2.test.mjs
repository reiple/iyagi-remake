import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cata1, cata2, ruin, zones } from "./routes.mjs";
import * as map from "./cata2-map.mjs";
import * as cata1Map from "./cata1-map.mjs";
import { readView } from "./nest-lap.mjs";
import { leftForGood, runAgent } from "./agent.fixture.mjs";
import { witchDue, witchView, westMinMovement } from "./trial.mjs";
import { direct } from "./chat.mjs";
import { firstHunger, hungerSign, trainingPlace } from "./growth.mjs";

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

const crowdedRooms = bundles.slice(0, 3).map((_, i) => {
  const [x, y] = walk(bundles.slice(0, i + 1).flat());
  return `지하 ${x},${-y}`;
});
const crowdedLine = "철수가 서 있다.";
const crowdedWorld = { visitors: Object.fromEntries(crowdedRooms.map((room) => [room, crowdedLine])) };

test("카타 2층 시험은 다른 사용자가 있는 세 사냥 방을 연달아 비켜 가도 완주 증거를 남긴다", () => {
  const r = go({ world: crowdedWorld });
  const { result, proof } = r.memory.cata2;
  assert.equal(result.complete, true, result.reason);
  assert.equal(result.home, true);
  assert(result.kills > 0);
  assert.deepEqual(result.users, [crowdedLine]);
  assert(result.dodged >= crowdedRooms.length);
  assert(Number.isFinite(proof?.at));
  assert.equal(proof.no, 1);
  assert.equal(proof.hunt, false);
  assert(!r.timeline.some(([, cmd, room]) => cmd === "귀신 쳐" && crowdedRooms.includes(room)));
});

test("카타 2층 주 사냥은 다른 사용자가 있는 세 사냥 방을 연달아 비켜 간 뒤 다음 회차도 출발한다", () => {
  const memory = structuredClone(proven().memory);
  const r = go({ minutes: 240, world: crowdedWorld }, { cata2: "0", cata2Hunt: "1", memory });
  const { runs, fails, failedAt, stopped } = r.memory.cata2;
  const firstHunt = runs.findLast((run) => run.hunt);
  assert(firstHunt);
  assert.equal(firstHunt.complete, true, firstHunt.reason);
  assert.equal(firstHunt.home, true);
  assert.deepEqual(firstHunt.users, [crowdedLine]);
  assert(firstHunt.dodged >= crowdedRooms.length);
  assert.equal(fails, 0);
  assert.equal(failedAt, undefined);
  assert.equal(stopped, undefined);
  assert(!r.timeline.some(([, cmd, room]) => cmd === "귀신 쳐" && crowdedRooms.includes(room)));
  assert(r.sent.filter((cmd) => cmd === "서양이동").length >= 2, r.out);
});

test("2층에서 멈춘 기록(stranded)이 있으면 다시 켠 뒤 오번으로 돌아온다", () => {
  const memory = structuredClone(proven().memory);
  memory.cata2.stranded = true;
  const r = go({ minutes: 20, idle: {}, world: { start: { at: "지하 1,-2" } }, disk: true }, { memory, env: { AUTO_RESUME: "1" } });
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

test("1차 시험의 몹 줄은 제 이름으로 읽는다(레드리치·블랙리치가 리치로 잘리지 않는다)", () => {
  const room = (line) => "<<  카타콤프 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n" + line + "\n[1,2,3]";
  const view = (line) => readView(room(line), map.mobList(), [...map.passBy, ...map.avoid]);
  for (const [name, line] of [
    ["리치", "마법의 기운이 넘쳐흐르는 사악한 리치가 불길 위로 떠있다."],
    ["레드리치", "엄청난 마력을 뿜어내며 강력한 레드리치가 떠있다."],
    ["블랙리치", "무시무시한 마력을 뿜어내며 가장 강력한 블랙리치가 떠있다."],
    ["스컬번", "수천개의 해골이 뭉쳐진 괴물 스컬번이 마구 굴러다니고 있다."],
    ["강철가고일", "거대한 강철 가고일이 서 있다."],
  ]) {
    const got = view(line);
    assert.deepEqual([got.found, got.users, got.strange], [[name], [], []], line);
  }
  const silvia = view("죽고서도 안식을 얻지 못한 실비아가 서 있다.");
  assert.deepEqual([silvia.mob, silvia.users], [false, []]);
});

test("이동 중 전투에서 체력이 기준 아래면 끝까지 싸우지 않고 도망간 뒤 돌아온다", () => {
  const r = go({ world: { grabOnLeave: { "지하 0,0": "리치" }, grabDrain: 1500, bakkasPoor: true } });
  assert(r.sent.includes("남 도망"), r.out);
  const result = r.memory.trial.result;
  assert.match(result.reason, /체력 저하 · 1500 < 1716/, r.out);
  assert.equal(result.returned, "오번", r.out);
});

test("출발 전에 음식이 모자라면 식당가에서 채우고, 못 사면 떠나지 않는다", () => {
  const r = go({ minutes: 30 });
  const before = r.sent.slice(0, r.sent.indexOf("서양이동"));
  assert.equal(before.filter((cmd) => cmd === "불갈비 구입").length, 25, r.out);
  const poor = go({ minutes: 20, world: { shopPoor: true } });
  assert(!poor.sent.includes("서양이동"), poor.out);
  assert.match(poor.out, /먹을 것 없음 · 식당가 보충 실패/);
});

test("식당 앞에서 다시 켜면 걸어서 광장으로 돌아온다", () => {
  const screen = "<< 광\t장 >>\n출구는 동 서 쪽\n갈수 있는 곳은 식당가 이다\n[1,2,3]";
  assert.equal(trainingPlace(screen), "식당 앞");
  const memory = structuredClone(proven().memory);
  const r = go({ minutes: 20, idle: {}, world: { start: { at: "식당 앞" } }, disk: true }, { memory, env: { AUTO_RESUME: "1" } });
  assert.doesNotMatch(r.out, /복귀 경로 미확인/, r.out);
});

test("포만감 0이고 먹을 것이 없으면 정신력을 끝없이 기다리지 않고 알린다", () => {
  const memory = structuredClone(proven().memory);
  memory.cata2.stranded = true;
  const r = go(
    { minutes: 20, idle: {}, world: { start: { at: "지하 1,-2", fullness: 0, mp: 0, starving: true } }, disk: true },
    { memory, env: { AUTO_RESUME: "1" } },
  );
  assert.match(r.out, /포만감 0 · 먹을 것 없음/, r.out);
});

test("십이지번을 잃었다는 기록이 있으면 착용함 기록만 믿고 떠나지 않는다", () => {
  const memory = structuredClone(proven().memory);
  Object.assign(memory, { banner: { state: "착용함", at: Date.now() - 1000 }, bannerLost: Date.now() });
  const r = go({ minutes: 20, world: { start: { ownBanner: false } } }, { memory, cata2: "2" });
  assert(!r.sent.includes("서양이동"), r.out);
  assert.match(r.out, /소지품에 십이지번 없음|십이지번 (보류|시도)/, r.out);
});

const hurt = (world, extra) => go({ world: { witchHurtAt: at, ...world } }, extra);
const count2 = (sent, cmd) => sent.filter((x) => x === cmd).length;

test("체력이 75% 이하면 박카스를 마시고 이어 간다", () => {
  const r = hurt({ witchHurtHp: 1800 });
  assert.equal(count2(r.sent, "박카스 100"), 1, r.out);
  assert(r.sent.includes("박카스 마셔"), r.out);
  assert.equal(r.memory.trial.result.complete, true, r.out);
});

test("60% 아래면 마시지 않고 끝내고, 박카스를 못 사도 사냥은 떠난다", () => {
  const weak = hurt({ witchHurtHp: 300, bakkasHeal: 50, start: { bakkas: 20 } });
  assert.equal(count2(weak.sent, "박카스 마셔"), 0, weak.out);
  assert.match(weak.memory.trial.result.reason, /체력 저하/, weak.out);
  assert.equal(weak.memory.trial.result.returned, "오번", weak.out);
  const none = hurt({ witchHurtHp: 1000, bakkasPoor: true });
  assert(none.sent.includes("서양이동"), none.out);
  assert.match(none.out, /박카스 구입 실패/);
  assert.match(none.memory.trial.result.reason, /체력 저하/, none.out);
});

test("사파이어는 가진 것만 착용한다", () => {
  const r = go({ world: { start: { sapphires: ["사파이어핀", "사파이어반지"] } } });
  const worn = r.sent.filter((cmd) => /^사파이어.* 착용$/.test(cmd));
  assert.deepEqual(worn, ["사파이어핀 착용", "사파이어반지 착용"], r.out);
  assert.equal(r.memory.trial.result.complete, true, r.out);
});

test("허기 1단계 문구를 알아보고, 카페에서 멈추면 걸어 돌아오는 자리를 안다", () => {
  assert(firstHunger.test("당신은 조금씩 허기가 느껴집니다. ( 포만감 : 39 )"));
  assert(!firstHunger.test("당신은 이제 뿌듯한 포만감을 느낍니다."));
  const screen = (title, ways) => "<< " + title + " >>\n출구는 서 쪽\n갈수 있는 곳은 " + ways + " 이다\n[1,2,3]";
  assert.equal(trainingPlace(screen("상가", "승강기 클래식카페")), "상가");
});

test("전투 중이라 박카스를 거절하면 이어서 또 마시지 않고, 60% 아래면 마시지 않고 오번에 닿는다", () => {
  const refused = hurt({ witchHurtHp: 1800, bakkasReply: "전투중엔 마실 수 없습니다!" });
  assert(!refused.sent.some((cmd, i) => cmd === "박카스 마셔" && refused.sent[i + 1] === cmd), refused.sent.join(","));
  assert.match(refused.out, /박카스 전투 중 거절/);
  const r = hurt({ witchHurtHp: 1000, bakkasReply: "전투중엔 마실 수 없습니다!" });
  assert.equal(count2(r.sent, "박카스 마셔"), 0, r.out);
  assert.match(r.memory.trial.result?.reason ?? "", /체력 저하/, r.out);
  assert.equal(r.memory.trial.result.returned, "오번", r.out);
});

test("75~80%에서도 칠 방에서는 마시고, 80%가 될 때까지 마셔 몹을 치운다", () => {
  const gap = hurt({ witchHurtHp: 2200 });
  assert(gap.sent.includes("박카스 마셔"), gap.out);
  assert.doesNotMatch(gap.out, /새로 공격하지 않고 지나가기/);
  // 1800에서 30씩: 2288(80%)까지 17병.
  const slow = hurt({ witchHurtHp: 1800, bakkasHeal: 30 });
  assert.equal(count2(slow.sent, "박카스 마셔"), 17, slow.out);
});

const once = (world) => {
  const r = hurt({ witchHurtHp: 1800, ...world });
  assert.equal(count2(r.sent, "박카스 마셔"), 1, r.out);
};
test("소진 문구가 없습니다 계열이면 다시 보내지 않는다", () => once({ bakkasReply: "박카스가 없습니다." }));
test("마셔도 연달아 세 번 오르지 않으면 그 회차에는 더 마시지 않는다", () => {
  const r = hurt({ witchHurtHp: 1800, bakkasHeal: 0 });
  assert.equal(count2(r.sent, "박카스 마셔"), 3, r.out);
});

// 화면 뒤에 덤빈 몹: 전투 중 한 번 실패해도 싸움 뒤에는 다시 마시고 몹을 친다.
for (const [name, lateMob, extra] of [
  ["전투중에는 …없습니다 거절", { reply: "전투중에는 사용할 수 없습니다." }],
  ["싸우고 이짜 거절", { reply: "지금 싸우고 이짜나요~!" }],
  ["회복보다 큰 피해", { hit: 150 }, { bakkasHeal: 100 }],
])
  test(`전투 중 박카스 실패(${name}) 뒤에도 그 회차에 다시 마신다`, () => {
    const r = hurt({ witchHurtHp: 2000, lateMob, ...extra });
    assert(r.memory.trial.result.kills > 50, r.memory.trial.result.kills + " " + r.out);
    assert.doesNotMatch(r.out, /박카스 없음|이번 회차는 그만/);
  });

test("싸우고 이짜 거절이 이어져도 60% 중단과 오번에 닿는다", () => {
  const r = hurt({ witchHurtHp: 1000, bakkasReply: "지금 싸우고 이짜나요~!" });
  assert(count2(r.sent, "박카스 마셔") <= 3, String(count2(r.sent, "박카스 마셔")));
  assert.match(r.memory.trial.result?.reason ?? "", /체력 저하/, r.out);
  assert.equal(r.memory.trial.result.returned, "오번", r.out);
});

test("처치 0마리 완주는 증거로 남기지 않는다", () => {
  const r = hurt({ witchHurtHp: 2200, bakkasPoor: true });
  assert.equal(r.memory.trial.result.complete, true, r.out);
  assert.equal(r.memory.trial.result.kills, 0, r.out);
  assert.equal(r.memory.cata2.proof, undefined);
  assert.match(r.snapshot.cata2.reason, /처치 0마리/);
});

const longFight = (world = {}) => go({
  minutes: 40,
  world: { witchHit: { at, hp: 2145, casts: 8 }, ...world },
});
const combatCommands = ({ sent }) => {
  const start = sent.indexOf("귀신 쳐");
  return sent.slice(start, sent.indexOf("봐", start));
};

test("카타 2층 연속 교전에서는 체력 75%부터 멸겁화 응답 사이에 마신다", () => {
  const r = longFight();
  assert.deepEqual(combatCommands(r).slice(0, 4), ["귀신 쳐", "멸겁화", "박카스 마셔", "멸겁화"]);
  assert.match(r.out, /박카스 · 체력 2145 → 2645/);
});

test("카타 2층에서 정신력 부족 응답을 한 번 받으면 회복을 확인한 뒤 공격한다", () => {
  // 실서버처럼 회복 때 상태 줄이 없어도 5초쯤 뒤 다시 쳐 보고 이어 간다.
  const r = longFight({ fightMp: 4000, fightMpQuiet: true, witchHit: { at, hp: 2400, casts: 2 } });
  assert.match(r.out, /멸겁화 3회 .*부족 응답 1회 · 회복 대기 5000ms/);
});

for (const reply of ["전투중엔 마실 수 없습니다!", "전투중에는 사용할 수 없습니다.", "지금 싸우고 이짜나요~!"]) {
  test(`카타 2층 전투 중 거절 뒤에는 싸움이 끝날 때까지 기다린다 (${reply})`, () => {
    const r = longFight({ bakkasCombat: { reply } });
    const commands = combatCommands(r);
    assert.equal(count2(commands, "박카스 마셔"), 2, commands.join(", "));
    assert.equal(commands[2], "박카스 마셔");
    assert.equal(commands.at(-1), "박카스 마셔");
    assert.match(r.out, /박카스 전투 중 거절 · 체력 2145 → 2145/);
    assert(r.out.includes(reply));
    assert.match(r.out, /박카스 · 체력 2145 → 2645/);
  });
}

test("카타 2층 전투 중 무회복이 세 번을 넘어도 싸움 뒤에 다시 마신다", () => {
  const r = longFight({ bakkasCombat: { heal: 100, hit: 110 } });
  const commands = combatCommands(r);
  assert.equal(count2(commands, "박카스 마셔"), 8, commands.join(", "));
  assert.match(r.out, /박카스 · 체력 2145 → 2135/);
  assert.match(r.out, /박카스 · 체력 2075 → 2575/);
  assert.doesNotMatch(r.out, /이번 회차는 그만 마심/);
});

test("카타 2층 전투 중 소진을 확인하면 회차에서 마시기를 끝낸다", () => {
  const r = longFight({ bakkasReply: "박카스가 없습니다." });
  assert.equal(count2(r.sent, "박카스 마셔"), 1);
  assert.equal(combatCommands(r)[2], "박카스 마셔");
  assert.match(r.out, /박카스 없음 · 체력 2145 → 2145 · 박카스가 없습니다\./);
});

test("카타 2층 전투에서 60% 미만이면 박카스보다 도망이 먼저다", () => {
  const r = longFight({ witchHit: { at, hp: 2200, hit: 500, casts: 8 } });
  assert.match(r.out, /체력 저하 · 1700 < 1716 · 지나온 방으로 도망/);
  const cast = r.sent.indexOf("멸겁화");
  assert.match(r.sent[cast + 1], / 도망$/);
});

test("카타 2층에서 한 병을 마시는 사이에 60% 아래로 떨어지면 바로 도망간다", () => {
  const r = longFight({ bakkasCombat: { heal: 100, hit: 550 } });
  const drink = r.sent.indexOf("박카스 마셔");
  assert(drink > 0);
  assert.match(r.sent[drink + 1], / 도망$/);
  assert.match(r.out, /체력 저하 · 1695 < 1716 · 지나온 방으로 도망/);
});

test("카타 2층 이동을 막는 연속 전투에서도 공격 사이에 박카스를 마신다", () => {
  const r = go({
    minutes: 40,
    world: { grabOnLeave: { [firstStop]: "레드리치" }, grabDrain: 2100 },
  });
  const cast = r.sent.findIndex((cmd, i) => cmd === "멸겁화" && r.sent[i - 1] === "봐" && r.sent[i - 2] !== "귀신 쳐");
  assert(cast > 0, r.sent.join(", "));
  assert.deepEqual(r.sent.slice(cast, cast + 3), ["멸겁화", "박카스 마셔", "멸겁화"]);
});

const hungryFight = (world) => longFight({ fightHunger: true, witchHit: { at, hp: 2400, casts: 8 }, ...world });
const meal = "불갈비 먹어";

test("카타 2층 전투 중 허기가 나오면 정신력 부족 전에 공격 사이에 한 번 먹는다", () => {
  const commands = combatCommands(hungryFight());
  assert.deepEqual(commands.slice(0, 4), ["귀신 쳐", "멸겁화", meal, "멸겁화"], commands.join(", "));
  assert.equal(count2(commands, meal), 1, commands.join(", "));
  assert.equal(count2(commands, "멸겁화"), 8, commands.join(", "));
  for (const query of ["점수", "소지품", "더블백 속봐"])
    assert.equal(count2(commands, query), 0, commands.join(", "));
});

test("카타 2층 전투 중 식사는 배부르다는 응답이 없어도 세 개에서 멈춘다", () => {
  const commands = combatCommands(hungryFight({ mealCombat: { reply: "당신은 불갈비를 먹습니다." } }));
  assert.equal(count2(commands, meal), 3, commands.join(", "));
});

// 60% 아래로 떨어진 상태 줄이 온 때부터 도망까지. 응답을 확인하는 간격(350ms)보다 늦으면 안 된다.
const attack = /^(?:멸겁화|귀신 쳐)$/;
function fled(r) {
  const cross = r.damage.find(([, hp]) => hp < 1716)?.[0];
  assert(cross, "피해 없음 " + r.sent.join(","));
  const after = r.timeline.filter(([time]) => time >= cross);
  const flee = after.findIndex(([, cmd]) => / 도망$/.test(cmd));
  const sent = after.map(([time, cmd]) => time - cross + " " + cmd).slice(0, 20).join(" | ");
  assert(flee >= 0, "도망 없음 " + sent);
  assert.deepEqual(after.slice(0, flee).filter(([, cmd]) => attack.test(cmd)), [], sent);
  const delay = after[flee][0] - cross;
  assert(delay <= 350, sent);
  return { delay, after: after.slice(flee).map(([, cmd]) => cmd), sent };
}
// 도망으로 끝난 회차. 더 마시거나 싸우지 않고 사유를 남긴 채 오번으로 돌아온다.
function wentHome(r, { after, sent }) {
  const way = after.slice(0, after.indexOf("전산학과 오번") + 1);
  assert(way.length, sent);
  assert.deepEqual(way.filter((cmd) => attack.test(cmd) || cmd === "박카스 마셔"), [], sent);
  const { result } = r.memory.trial;
  assert.match(result.reason, /^체력 저하 · \d+ < 1716$/, r.out);
  assert.equal(result.returned, "오번", r.out);
  assert(r.timeline.every(([time], i) => !i || time - r.timeline[i - 1][0] >= 150), "전송 간격 0.15초 미만");
}
const spell = "멸겁화";
const lostMeal = { mealCombat: { silent: true } };
const late = (ms, nth = 2) => ({ cmd: spell, nth, ms });
const gone = (nth = 2) => ({ cmd: spell, nth });
// 첫 멸겁화의 허기 문구 뒤 350ms에 불갈비를 먹고, 응답이 없으면 6,650ms 뒤 1초 쉬고 두 번째 멸겁화를 친다.
for (const [name, world] of [
  ["식사 응답 직후", { fightHits: [{ cmd: meal, ms: 1 }] }],
  ["식사 뒤 대기 중", { fightHits: [{ cmd: meal, ms: 351 }] }],
  ["공격 사이 대기 중", { fightHits: [{ cmd: spell, nth: 3, ms: 351 }] }],
  ["공격 사이 대기가 끝나기 직전", { fightHits: [{ cmd: spell, nth: 3, ms: 1349 }] }],
  ["나눠 맞은 피해", { fightNoScore: true, fightHits: [1000, 2000, 14000].map((ms) => ({ cmd: spell, ms, hit: 400 })) }],
  ["음식 무응답을 기다리는 중", { ...lostMeal, fightHits: [{ cmd: meal, ms: 1 }] }],
  ["음식 무응답이 끝날 때", { ...lostMeal, fightHits: [{ cmd: meal, ms: 6649 }] }],
  ["음식 무응답 뒤 대기 중", { ...lostMeal, fightHits: [{ cmd: meal, ms: 6651 }] }],
  ["공격 응답 누락을 기다리는 중", { fightReply: [gone()], fightHits: [{ cmd: spell, nth: 2, ms: 10 }] }],
  ["공격 응답 누락 뒤 대기 중", { fightReply: [gone()], fightHits: [{ cmd: spell, nth: 2, ms: 6651 }] }],
  ["공격이 실행되지 않고 응답도 없음", { fightReply: [{ ...gone(), executed: false }], fightHits: [{ cmd: spell, nth: 2, ms: 3000 }] }],
  ["공격 응답 3.8초 지연", { fightReply: [late(3800)], fightHits: [{ cmd: spell, nth: 2, ms: 10 }] }],
  ["공격 응답 6.5초 지연", { fightReply: [late(6500)], fightHits: [{ cmd: spell, nth: 2, ms: 10 }] }],
  ["공격 응답 6.5초 지연 뒤 대기 중", { fightReply: [late(6500)], fightHits: [{ cmd: spell, nth: 2, ms: 6651 }] }],
  ...[["누락", gone()], ["3.8초 지연", late(3800)], ["6.5초 지연", late(6500)]].flatMap(([label, reply]) => [
    [`음식 무응답 뒤 대기 중 피해, 공격 응답 ${label}`, { ...lostMeal, fightReply: [reply], fightHits: [1, 4500, 9600].map((ms) => ({ cmd: meal, ms: 6650 + ms })) }],
    [`음식 무응답, 공격 응답 ${label} 중 피해`, { ...lostMeal, fightReply: [reply], fightHits: [{ cmd: spell, nth: 2, ms: 100 }, { cmd: spell, nth: 2, ms: 5000 }] }],
    [`음식 무응답, 공격 응답 ${label} 뒤 대기 중 피해`, { ...lostMeal, fightReply: [reply], fightHits: [{ cmd: spell, nth: 2, ms: 6651 }] }],
  ]),
])
  test(`카타 2층 전투에서 60% 아래가 되면 공격 없이 곧바로 도망가 회차를 끝낸다 (${name})`, () => {
    const r = hungryFight({ witchHit: { at, hp: 2400, casts: 30 }, ...world });
    const run = fled(r);
    wentHome(r, run);
  });

test("카타 2층에서 첫 공격 응답이 없어도 60% 아래면 더 치지 않고 도망간다", () => {
  const r = longFight({
    witchHit: { at, hp: 2400, casts: 30 },
    fightReply: [{ cmd: "귀신 쳐" }],
    fightHits: [{ cmd: "귀신 쳐", ms: 500 }],
  });
  wentHome(r, fled(r));
});

test("카타 2층 이동을 막은 싸움에서 방 확인 응답이 없어도 60% 아래면 곧바로 도망간다", () => {
  const r = go({
    minutes: 40,
    world: {
      grabOnLeave: { [firstStop]: "레드리치" }, grabDrain: 2400,
      fightReply: [{ cmd: "봐" }], fightHits: [{ cmd: "봐", ms: 500 }],
    },
  });
  wentHome(r, fled(r));
});

for (const executed of [true, false])
  test(`카타 2층에서 도망 응답을 놓치면 방을 보고 벗어날 때까지 다시 도망간다 (${executed ? "도망함" : "도망하지 못함"})`, () => {
    const r = longFight({
      witchHit: { at, hp: 2400, casts: 30 },
      fightReply: [{ cmd: " 도망", executed }],
      fightHits: [{ cmd: spell, ms: 100 }],
    });
    const run = fled(r);
    wentHome(r, run);
    assert.equal(run.after.slice(0, run.after.indexOf("경험치")).filter((cmd) => / 도망$/.test(cmd)).length, executed ? 1 : 2, run.sent);
  });

for (const [kind, name, min, step] of [["witch", "마녀촌", 1430, 30], ["ruin", "폐허수도원", 1430, 30], ["cata1", "카타 1층", 1430, 30], ["cata2", "카타 2층", 1716, at]])
  for (const fleeFail of [0, 1])
    test(`${name}에서 도망 직후 체력이 회복해도 더 싸우거나 마시거나 되돌아가지 않는다 (${fleeFail ? "첫 도망 실패" : "도망 성공"})`, () => {
      const r = go(
        { minutes: 40, world: { heal: true, fleeFail, witchHit: { at: step, hp: min + 10, casts: 30 }, fightHits: [{ cmd: "귀신 쳐", ms: 100, hit: 11 }] } },
        { cata2: "0", [kind]: "1" },
      );
      const { way, sent } = leftForGood(r);
      assert.equal(way.filter(([, cmd]) => / 도망$/.test(cmd)).length, 1 + fleeFail, sent);
      assert.match(r.memory.trial.result.reason, new RegExp(`^체력 저하 · \\d+ < ${min}$`), r.out);
      assert.equal(r.memory.trial.result.returned, "오번", r.out);
    });

// 도망 응답이 없을 때 새 피해 상태 줄부터 다음 도망까지. 출력 확인 350ms, 봐 응답 350ms, 도망 사이 1초이고,
// 봐 응답을 한 번 놓칠 때마다 2.1초가 더해진다.
const flight = { cmd: " 도망", executed: false };
const [noBag, noLook] = [{ cmd: "소지품" }, { cmd: "봐" }];
const more = [100, 4500, 9000, 13500, 18000].map((ms, i) => ({ cmd: spell, ms, hit: i ? 300 : 700 }));
for (const [name, fightReply, limit] of [
  ["도망", [flight], 1700],
  ["도망과 소지품", [flight, noBag], 1700],
  ["도망과 봐", [flight, noLook], 3800],
  ["도망과 소지품과 봐", [flight, noBag, { ...noBag, nth: 2 }, noLook], 3800],
  ["도망과 소지품과 봐 두 번", [flight, noBag, { ...noBag, nth: 2 }, noLook, { ...noLook, nth: 2 }], 5900],
  ["도망 두 번과 봐", [flight, { ...flight, nth: 2 }, noLook], 3800],
])
  test(`카타 2층에서 ${name} 응답이 유실된 채 더 맞으면 위치를 보고 곧 다시 도망간다`, () => {
    const r = longFight({ witchHit: { at, hp: 2400, casts: 60 }, fightReply, fightHits: more });
    fled(r);
    const { way, sent } = leftForGood(r);
    const tries = way.filter(([, cmd]) => / 도망$/.test(cmd)).map(([time]) => time);
    assert.equal(tries.length, fightReply.filter(({ cmd }) => cmd === flight.cmd).length + 1, sent);
    for (const [i, time] of tries.slice(1).entries()) {
      const hit = r.damage.find(([when]) => when > tries[i])[0];
      assert(time - hit <= limit, time - hit + "ms " + sent);
      // 다시 도망가기 전에는 언제나 봐로 위치를 확인한다.
      assert(way.some(([when, cmd]) => cmd === "봐" && when > tries[i] && when < time), sent);
    }
  });

for (const [name, fightReply] of [
  ["봐가 먼저 답함", [{ cmd: " 도망", ms: 7150 }]],
  ["봐 확인보다 먼저 실행됨", [{ cmd: " 도망", ms: 5000 }, noLook]],
  ["실행됐지만 응답 유실", [{ cmd: " 도망" }]],
])
  test(`카타 2층에서 도망이 늦게 실행되거나 응답만 없어도 한 칸만 옮긴다 (${name})`, () => {
    const r = longFight({ witchHit: { at, hp: 2400, casts: 60 }, fightReply, fightHits: more });
    leftForGood(r);
    assert.equal(r.memory.trial.result.returned, "오번", r.out);
  });

test("카타 2층에서 도망 응답을 기다리다 죽으면 방 확인을 되풀이하지 않고 치료소에서 돌아온다", () => {
  const r = longFight({
    witchHit: { at, hp: 2400, casts: 60 }, fightReply: [flight],
    fightHits: [{ cmd: spell, ms: 100 }, { cmd: spell, ms: 3000, hit: 5000 }],
  });
  const died = r.damage[1][0];
  const looks = r.timeline.filter(([time, cmd]) => time > died && time < died + 60_000 && cmd === "봐").length;
  assert(looks <= 6, looks + " " + r.sent.slice(-40).join(","));
  assert.equal(r.memory.trial.result.reason, "치료소 이동 감지", r.out);
  assert.equal(r.memory.trial.result.returned, "치료소", r.out);
});

test("공격 금지 대상에게서 도망간 회차도 뒤에 체력이 낮아지면 도망가 끝낸다", () => {
  const r = go(
    { minutes: 60, world: { grabOnLeave: { "카타 0,0": "가디너" }, visitors: { "카타 0,0": "가디너가 서 있다." }, fightHits: [{ cmd: "귀신 쳐", ms: 100, hit: 1500 }] } },
    { cata2: "0", cata1: "1" },
  );
  const flees = r.timeline.filter(([, cmd]) => / 도망$/.test(cmd));
  assert.equal(flees.length, 2, flees.join(" | ") + r.out);
  assert(flees[1][0] >= r.damage[0][0] && flees[1][0] - r.damage[0][0] <= 350, r.out);
  assert.match(r.memory.trial.result.reason, /^체력 저하 · \d+ < 1430$/, r.out);
});

test("카타 2층에서 먼저 덤빈 몹이 있는 방에 60% 아래로 닿으면 싸우지 않고 도망가 회차를 끝낸다", () => {
  const r = hurt({ witchHurtHp: 1700, ambush: [firstStop] });
  const flee = r.sent.findIndex((cmd) => / 도망$/.test(cmd));
  assert(flee > 0, r.out);
  assert(isMove(r.sent[flee - 1]), r.sent.slice(flee - 5, flee + 1).join(","));
  const way = r.sent.slice(flee, r.sent.indexOf("전산학과 오번", flee));
  assert.deepEqual(way.filter((cmd) => attack.test(cmd) || cmd === "박카스 마셔"), [], way.join(","));
  assert.match(r.memory.trial.result.reason, /^체력 저하 · 1700 < 1716$/, r.out);
});

test("카타 2층에서 체력 저하로 도망가면 박카스를 마시고 되돌아가지 않고 회차를 끝낸다", () => {
  const r = longFight({ witchHit: { at, hp: 1700, casts: 8 } });
  const from = r.sent.indexOf("귀신 쳐");
  assert.match(r.sent[from + 1], / 도망$/, r.sent.slice(from, from + 8).join(","));
  const way = r.sent.slice(from + 1, r.sent.indexOf("전산학과 오번", from));
  assert.deepEqual(way.filter((cmd) => attack.test(cmd) || cmd === "박카스 마셔"), []);
  assert.match(r.memory.trial.result.reason, /^체력 저하 · 1700 < 1716$/, r.out);
  assert.equal(r.memory.trial.result.returned, "오번", r.out);
});

test("카타 2층 전투 중 음식이 가방에만 남아도 회차를 접지 않고 싸움 뒤에 꺼내 먹는다", () => {
  const r = hungryFight({ fightBagEmpty: true, doubleBag: { 닭고기: 30 }, foodSize: 30 });
  const commands = combatCommands(r);
  assert.equal(count2(commands, meal), 1, commands.join(", "));
  assert.equal(count2(commands, "더블백 속봐"), 0, commands.join(", "));
  assert(r.sent.indexOf("더블백 닭고기 10 꺼내", r.sent.indexOf(meal)) > 0, r.out);
  assert.doesNotMatch(r.out, /먹을 것 없음 · (포만감|소지품과)/);
  assert.doesNotMatch(r.out, /시험 중단/);
  assert.equal(r.memory.trial.reason, undefined, r.out);
});

test("카타 2층 전투 중 식사하다 60% 아래로 떨어지면 남은 식사를 두고 바로 도망간다", () => {
  const r = hungryFight({ mealCombat: { hit: 700 } });
  assert.match(r.sent[r.sent.indexOf(meal) + 1], / 도망$/, r.out);
  assert.match(r.out, /체력 저하 · 1700 < 1716 · 지나온 방으로 도망/);
});

for (const [name, mealCombat] of [
  ["싸우고 이짜", { reply: "지금 싸우고 이짜나요~!" }],
  ["전투중엔", { reply: "전투중엔 먹을 수 없습니다!" }],
  ["전투중에는", { reply: "전투중에는 먹을 수 없습니다." }],
  ["모르는 문구", { reply: "지금은 입맛이 없다." }],
  ["무응답", { silent: true }],
]) {
  test(`카타 2층 전투 중 식사가 거절되면 그 싸움에서는 다시 먹지 않는다 (${name})`, () => {
    const r = hungryFight({ mealCombat });
    const commands = combatCommands(r);
    assert.equal(count2(commands, meal), 1, commands.join(", "));
    assert.equal(count2(commands, "멸겁화"), 8, commands.join(", "));
    assert.match(r.out, /전투 중 식사 중단/);
    assert.doesNotMatch(r.out, /먹을 것 없음 · (포만감|소지품과)/);
  });
}

test("카타 2층 한 싸움의 박카스는 15병까지이고 싸움 뒤에는 다시 마신다", () => {
  const r = longFight({ bakkasCombat: { heal: 0 }, witchHit: { at, hp: 2145, casts: 30 } });
  const commands = combatCommands(r);
  assert.equal(count2(commands, "박카스 마셔"), 16, commands.join(", "));
  assert.equal(commands.at(-1), "박카스 마셔");
});

test("카타 2층 전투 중 음용에 응답이 없으면 그 싸움에서는 더 마시지 않고, 싸움 뒤에는 마신다", () => {
  const r = longFight({ bakkasCombat: { silent: true, heal: 0 } });
  const commands = combatCommands(r);
  assert.equal(count2(commands, "박카스 마셔"), 2, commands.join(", "));
  assert.equal(commands.at(-1), "박카스 마셔");
  assert.match(r.out, /박카스 응답 미확인/);
});
