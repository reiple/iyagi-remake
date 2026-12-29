import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { slipAway } from "./growth.mjs";
import { graveyard, nest, summit, zones } from "./routes.mjs";
import { nestRoute } from "./graveyard.fixture.mjs";
import { den as denRoom } from "./graveyard-map.mjs";
import { end, gate, roomAt } from "./nest-map.mjs";
import { movementNeed, readView } from "./nest-lap.mjs";
import { runAgent } from "./agent.fixture.mjs";
import { direct } from "./chat.mjs";
import { lapDue, nestDue, nestView } from "./trial.mjs";

const there = zones[nest].outward;
const opposite = { 북: "남", 남: "북", 서: "동", 동: "서", 나가는길: "광장", 땅속: "위" };
const back = there.toReversed().map((dir) => opposite[dir]);
const isMove = (cmd) =>
  /^(?:(?:동|서|남|북|나가는길|광장|땅속|위|밖)(?: 도망)?|시작 .*)$/.test(cmd);
const loop = nestRoute.slice(3).flat();
const runs = (r, name) => r.runs.filter(([x]) => x === name).length;
// 벌레둥지는 혼잣말 없이 에이전트가 직접 돈다.
const laps = (r) => r.out.split("한 바퀴 시험 사냥 시작").length - 1;
// 왕복 확인을 마치고 다시 땅속으로 들어간 뒤의 명령.
const inNest = (r) => {
  const downs = r.sent.flatMap((cmd, n) => (/^땅속(?: 도망)?$/.test(cmd) ? [n] : []));
  const stop = r.sent.indexOf("시작 묘지");
  return r.sent.slice(downs.at(-1) + 1, stop < 0 ? undefined : stop);
};
const after = (r) => inNest(r).filter(isMove);
const count = (list, cmd) => list.filter((x) => x === cmd).length;

// 묘지 완주와 복귀를 확인한 상태. 여러 시험이 함께 쓴다.
let provenMemory;
function proven() {
  if (!provenMemory) {
    const r = runAgent({ minutes: 12 });
    assert.equal(r.memory.graveyard.proof?.no, 1, r.out);
    provenMemory = r.memory;
  }
  return structuredClone(provenMemory);
}
// 묘지 주 사냥을 켠 채 벌레둥지 시험을 켠다.
const run = (scenario, extra = {}) =>
  runAgent({ minutes: 40, ...scenario }, {
    trial: "1",
    hunt: "1",
    nest: "1",
    memory: proven(),
    ...extra,
  });
// 시험이 끝난 뒤 묘지 주 사냥이 실패 기록 없이 이어지는지 본다.
function backToYard(r) {
  assert.equal(runs(r, nest), 0, r.out);
  assert(laps(r) <= 1, r.out);
  assert(runs(r, graveyard) >= 1, r.out);
  assert.equal(runs(r, summit), 0, r.out);
  const yard = r.memory.graveyard;
  assert.equal(yard.fails ?? 0, 0, r.out);
  assert.equal(yard.failedAt, undefined);
  assert.equal(yard.stopped, undefined);
  assert.equal(yard.proof.no, 1);
  assert.equal(r.memory.trial.no, 1);
}

test("왕복을 확인하고 한 바퀴만 돈 뒤 광장으로 돌아와 묘지 사냥을 잇는다", () => {
  const r = run();
  backToYard(r);
  assert.deepEqual(
    r.sent
      .slice(1 + zones[summit].outward.length)
      .filter(isMove)
      .slice(0, there.length * 2 + nestRoute.flat().length + back.length + 1),
    [
      ...there,
      ...back,
      ...nestRoute.flat(),
      ...back,
      "시작 묘지",
    ],
    r.out,
  );
  const { result } = r.memory.nest;
  assert.equal(result.no, 1);
  assert.equal(result.complete, true);
  assert.equal(result.home, true);
  assert.equal(result.returned, "확인된 길");
  assert.equal(result.room, "28/28칸");
  assert.equal(result.kills, new Set(Object.values(roomAt)).size);
  assert.equal(result.dodged, 0);
  assert.deepEqual(result.strange, []);
  // 쉰 시간은 사냥 시간에 들어간다.
  assert(result.restMinutes > 3 && result.restMinutes < result.minutes);
  // 쉬는 동안 웹 모노로그의 조회가 없으면 90초에 한 번만 방을 본다.
  for (let i = 1; i < r.timeline.length; i++) {
    const gap = r.timeline[i][0] - r.timeline[i - 1][0];
    assert(gap >= 350, JSON.stringify(r.timeline.slice(i - 1, i + 1)));
  }
  assert.equal(result.xp, result.kills * 10_000);
  assert(result.xpPerHour > 0 && result.yardXpPerHour > 0);
  assert.deepEqual(result.mobs.toSorted(), ["거대개미", "거대풍뎅이"]);
  assert.equal(result.damage.average, 9000);
  assert.equal(result.lowHp, 2860);
  assert(result.lowMp < 3950);
  assert(result.minutes > 0 && result.minutes < result.totalMinutes);
  assert.match(r.out, /벌레둥지 시험 결과 \{/);
  assert.match(r.out, /벌레둥지 한 바퀴 완료 · 광장 복귀 확인.*\(묘지 [\d,]+\)/);
  // 묘지 회차가 이어져도 시험 결과는 남고, 채팅으로 볼 수 있다.
  assert.equal(r.snapshot.trial.hunt, true);
  assert.deepEqual(r.snapshot.nest.result, result);
  assert.equal(r.snapshot.nest.label, "시험 마침");
  assert.match(direct(r.snapshot, "벌레둥지 시험 결과는?"), /벌레둥지 한 바퀴 완료/);
});

test("묘지 회차 사이 광장에서 시작하고 같은 번호는 다시 하지 않는다", () => {
  const first = runAgent(
    { minutes: 30, disk: true },
    { trial: "1", hunt: "1", memory: proven() },
  );
  assert(runs(first, graveyard) >= 1, first.out);
  const r = runAgent(
    { minutes: 60, saved: first.saved },
    { trial: "1", hunt: "1", nest: "3", memory: first.memory },
  );
  const order = r.runs.slice(first.runs.length).map(([name]) => zones[name].name);
  assert.equal(laps(r), 1, r.out);
  assert(order.includes("묘지") && !order.includes("산촌"), r.out);
  assert.equal(r.memory.nest.result.no, 3);
  // 묘지 회차에서 곧바로 이어지며 산촌에 들르지 않는다.
  const again = runAgent(
    { minutes: 40, saved: r.saved },
    { trial: "1", hunt: "1", nest: "3", memory: r.memory },
  );
  assert.equal(laps(again), 0, again.out);
});

test("설정하지 않으면 묘지 주 사냥도 산촌 사냥도 그대로다", () => {
  const off = run({}, { nest: "0" });
  assert.equal(laps(off), 0);
  assert(!off.sent.includes("땅속"));
  assert.equal(off.snapshot.nest.label, "꺼짐");
  const compose = fs.readFileSync(new URL("./compose.yaml", import.meta.url), "utf8");
  assert.match(compose, /NEST_TRIAL:-0/);
  const dockerfile = fs.readFileSync(new URL("./Dockerfile", import.meta.url), "utf8");
  assert.match(dockerfile, /nest-map\.mjs nest-lap\.mjs/);
  // 묘지 설정이 모두 꺼져 있으면 산촌 회차를 마치고 시험한 뒤 산촌으로 돌아간다.
  const alone = run({}, { trial: "0", hunt: "0" });
  assert.equal(alone.memory.nest.result.home, true, alone.out);
  assert.deepEqual(alone.runs.map(([name]) => name), [summit]);
});

test("왕역귀가 덤비면 싸우지 않고 도망가며 오가는 길을 잇는다", () => {
  const r = run({ world: { denMob: 35, fleeFail: 3 } });
  backToYard(r);
  assert.equal(r.memory.nest.result.complete, true, r.out);
  // 만난 몹에는 남지만 공격하지는 않는다.
  assert(r.memory.nest.result.mobs.includes("왕역귀"), r.out);
  const before = r.sent.slice(0, r.sent.indexOf("시작 묘지"));
  const den = r.timeline.filter(([, cmd, at]) => at === denRoom && cmd === "멸겁화");
  assert.deepEqual(den, []);
  // 세 번 덜미를 잡힌 뒤 벗어난다. 이후 들어가고 나올 때마다 도망으로 지나간다.
  assert.equal(before.filter((cmd) => cmd === "땅속 도망").length, 3 + 2);
  assert.equal(before.filter((cmd) => cmd === "동 도망").length, 2);
});

test("땅속으로 도망갈 수 없으면 사냥하지 않고 돌아온다", () => {
  const r = run({ world: { denMob: 35, fleeDown: false } });
  backToYard(r);
  assert.equal(laps(r), 0);
  const { result } = r.memory.nest;
  assert.match(result.reason, /가는 길 확인 실패/);
  assert.equal(result.complete, false);
  assert.equal(result.home, true);
  assert(!r.sent.slice(0, r.sent.indexOf("시작 묘지")).includes("멸겁화"));
  // 나오는 길에서 끝내 벗어나지 못하면 잡고 나온다.
  const held = run({ world: { denMob: 35, fleeFail: 45 } });
  backToYard(held);
  assert.match(held.memory.nest.result.reason, /땅속쪽으로 도망 실패/);
  assert.equal(held.sent.filter((cmd) => cmd === "멸겁화").length, 35);
});

test("땅속 입구까지 확인하지 못하면 사냥하지 않고 돌아온다", () => {
  // 묘지와 같은 길을 쓰므로 묘지 사냥은 끄고 본다.
  const r = run({ world: { brokenRoad: 10 } }, { trial: "0", hunt: "0" });
  assert.equal(laps(r), 0, r.out);
  const { result } = r.memory.nest;
  assert.match(result.reason, /출구 불일치/);
  assert.equal(result.home, true);
  assert.equal(r.memory.graveyard.fails ?? 0, 0);
});

test("체력이 절반보다 낮아지면 멈추고 아는 길로 돌아온다", () => {
  // 벌레둥지에서 다섯 칸 간 뒤다. 온 길로 되짚는다.
  const r = run({ world: { hurtAt: 5, hurtOnce: true, heal: true } });
  backToYard(r);
  const { result } = r.memory.nest;
  assert.match(result.reason, /체력 저하 · 1200 < 1430/);
  assert.equal(result.home, true);
  assert.equal(result.lowHp, 1200);
  // 한 방향 길 너머에서 멈추면 원본 길을 이어 가서 나온다.
  const far = run({ world: { hurtAt: 8, hurtOnce: true, heal: true } });
  backToYard(far);
  assert.equal(far.memory.nest.result.home, true);
  assert.equal(far.memory.nest.result.returned, "새로 확인한 길");
  const moves = after(far);
  assert(!moves.join(" ").includes("북 남"), moves.join(" "));
});

test("잡히지 않는 몹과 오래 싸우면 20분 뒤 도망 나온다", () => {
  const r = run({
    minutes: 80,
    world: { tough: { room: "둥지 4", casts: 10_000 } },
  });
  const { result } = r.memory.nest;
  assert.equal(result.reason, "20분간 새 방과 처치 없음", r.out);
  assert.equal(result.home, true);
  assert.equal(r.memory.graveyard.fails ?? 0, 0);
  // 같은 몹과 다시 싸우지 않고 바로 벗어난다.
  const sent = inNest(r);
  assert(sent.includes("남 도망"), sent.join(" "));
  assert(sent.lastIndexOf("멸겁화") < sent.indexOf("남 도망"));
});

test("돌아갈 길을 모르면 움직이지 않고 이유를 남긴다", () => {
  const r = run({ world: { sealed: "8 동" } });
  const { result } = r.memory.nest;
  assert.equal(result.home, false, r.out);
  assert.match(result.returned, /광장으로 가는 길 없음/);
  assert.equal(r.room, "둥지 8");
  assert.deepEqual(after(r), loop.slice(0, 7), r.out);
  assert.equal(r.memory.graveyard.fails ?? 0, 0);
});

test("회차 중 다시 시작해도 이어서 지켜보고, 설정을 끄면 멈추고 돌아온다", () => {
  const cut = run({ cut: { cmd: "귀신 쳐", steps: 12 }, disk: true });
  assert.equal(cut.memory.trial.stage, "hunt", cut.out);
  const settings = { trial: "1", hunt: "1", memory: cut.memory };
  const on = runAgent({ minutes: 20, saved: cut.saved }, { ...settings, nest: "1" });
  assert.equal(on.memory.nest.result.complete, true, on.out);
  // 사냥을 두 번 시작하거나 지나온 방을 다시 돌지 않는다.
  assert.equal(laps(on), 0);
  assert.deepEqual(after({ sent: [...on.sent] }).slice(0, 28), loop);
  // 이동을 보내는 순간 끊겼으면 이동을 되풀이하지 않고 현재 방을 확인해 돌아온다.
  const moving = run({ cut: { cmd: "북", steps: 3 }, disk: true });
  assert.equal(moving.memory.trial.path.pending.dir, "북", moving.out);
  const back = runAgent(
    { minutes: 20, saved: moving.saved },
    { ...settings, nest: "1", memory: structuredClone(moving.memory) },
  );
  assert.equal(back.memory.nest.result.reason, "에이전트 중단", back.out);
  assert.equal(back.memory.nest.result.home, true);
  const off = runAgent(
    { minutes: 20, saved: cut.saved },
    { ...settings, nest: "0", memory: structuredClone(cut.memory) },
  );
  assert.equal(off.memory.nest.result.reason, "시험 설정 꺼짐", off.out);
  assert.equal(off.memory.nest.result.home, true);
  // 시험이 끝난 직후 다시 시작해도 묘지나 산촌 사냥을 잇는다.
  assert(runs(on, graveyard) >= 1, on.out);
});

test("능력치나 오행술이 모자라거나 확인되지 않으면 시험하지 않고 묘지로 간다", () => {
  const weak = run({ world: { start: { stats: { 민첩성: 205, 지능: 219, 인내: 100, 정확도: 155, 다리힘: 130 }, xp: 0 } } });
  // 지능이 하나 모자라면 묘지부터 가고, 회차 사이에 수련해 채운 뒤에 시험한다.
  assert.equal(weak.runs[0][0], graveyard, weak.out);
  const stats = { 민첩성: 180, 지능: 220, 정확도: 150, 다리힘: 130 };
  const memory = { trail: ["길"], nest: {}, prices: { 오행술: { value: 120 } } };
  assert(nestDue(1, memory, graveyard, { stats }));
  assert(!nestDue(0, memory, graveyard, { stats }));
  for (const name of Object.keys(stats))
    assert(!nestDue(1, memory, graveyard, { stats: { ...stats, [name]: stats[name] - 1 } }));
  for (const prices of [{ 오행술: { value: 119 } }, {}, undefined]) {
    const short = nestView(1, { ...memory, prices }, graveyard, stats);
    assert.deepEqual([short.label, short.reason], ["조건 미달", "오행술 120"]);
  }
  assert.equal(nestView(1, { ...memory, nest: { no: 1 } }, graveyard, stats).label, "시험 마침");
  // 벌레둥지 시험을 해도 아직 하지 않은 묘지 시험 번호는 남는다.
  assert.equal(
    lapDue(2, 0, { trail: ["길"], graveyard: {}, trial: { no: 1, nest: 1 } }, summit, { stats }),
    "trial",
  );
});

test("광장에서 점수를 놓쳐 시험을 준비하지 못해도 묘지 준비 실패로 세지 않는다", () => {
  const mute = { cmd: "점수", count: 2, anywhere: true };
  const r = run({ minutes: 20, mute });
  assert.match(r.out, /벌레둥지 시험 보류 · 점수 응답 없음/);
  backToYard(r);
  assert.equal(laps(r), 0);
  assert.equal(r.memory.nest.no, undefined);
  assert.equal(r.snapshot.nest.label, "보류");
  assert.equal(r.memory.prepTries, undefined);
  assert.equal(r.memory.trialHoldAt, undefined);
  // 30분이 지나면 묘지 회차 사이에 다시 준비한다.
  const later = run({ minutes: 50, mute });
  assert.equal(later.memory.nest.result?.home, true, later.out);
  assert.equal(later.runs[0][0], graveyard);
});

test("다른 사용자나 모르는 대상이 있는 방은 공격하지 않고 지나가며 기록한다", () => {
  const r = run({
    world: {
      visitors: {
        "둥지 4": "나비가 서 있다.",
        "둥지 8": "수상한 상자가 놓여 있다.",
        "둥지 16": " *사과",
      },
      joins: "둥지 6",
      ambush: ["둥지 4", "둥지 11"],
    },
  });
  const { result } = r.memory.nest;
  assert.equal(result.complete, true, r.out);
  const struck = r.saved.game.struck;
  // 4번은 먼저 덤벼서 잡기만 했고, 8번은 치지 않았다. 물건만 있는 16번은 잡는다.
  for (const n of [4, 8, 11]) assert(!struck.includes("둥지 " + n), struck.join());
  for (const n of [5, 6, 16]) assert(struck.includes("둥지 " + n), struck.join());
  const casts = r.timeline.filter(([, cmd]) => cmd === "멸겁화").map(([, , at]) => at);
  assert(casts.includes("둥지 4") && casts.includes("둥지 11"));
  assert(!casts.includes("둥지 8"));
  // 6번은 싸우는 동안 사용자가 들어왔다. 붙은 싸움만 끝내고 떠난다.
  assert.equal(struck.filter((at) => at === "둥지 6").length, 1);
  assert.equal(result.dodged, 3);
  assert.deepEqual(result.strange, ["수상한 상자가 놓여 있다."]);
  assert.match(r.out, /비켜 간 방 3곳\(묘지와 비교할 때 감안\)/);
  assert.match(
    direct(r.snapshot, "벌레둥지 시험 결과는?"),
    /비켜 간 방 3곳.*모르는 줄 “수상한 상자가 놓여 있다\.”/,
  );
  assert(!inNest(r).some((cmd) => / 가져$/.test(cmd)));
});

test("다른 사용자와 세 칸 연속 겹치면 공격하지 않고 일찍 돌아온다", () => {
  const r = run({ world: { follow: true } });
  backToYard(r);
  const { result } = r.memory.nest;
  assert.equal(result.reason, "다른 사용자와 3칸 연속 겹침", r.out);
  assert.equal(result.home, true);
  assert.equal(result.dodged, 3);
  assert.equal(result.kills, 0);
  assert.equal(count(inNest(r), "귀신 쳐") + count(inNest(r), "멸겁화"), 0);
});

test("이동력이 모자라면 명령을 되풀이하지 않고 쉰 뒤 잇는다", () => {
  // 몹이 없어 이동력을 회복할 틈이 없던 시험과 같은 상황. 웹 모노로그가 1분마다 조회한다.
  const r = run({ monitor: true, world: { empty: true } });
  const { result } = r.memory.nest;
  assert.equal(result.complete, true, r.out);
  assert(result.restMinutes > 3);
  assert(!r.out.includes("이동력 부족"), r.out);
  const sent = r.timeline.filter(([, , at]) => at.startsWith("둥지"));
  const rests = sent.flatMap(([at], i) => (i && at - sent[i - 1][0] > 30_000 ? [at] : []));
  assert(rests.length >= 2, r.out);
  // 쉬는 사이에 보낸 명령은 없고, 첫 확인과 경험치 조회를 빼면 이동뿐이다.
  const others = sent.map(([, cmd]) => cmd).filter((cmd) => !isMove(cmd));
  assert.deepEqual([...new Set(others)].sort(), ["경험치", "봐"], others.join());
  // 예상보다 많이 들어 이동이 거절되면 쉬고 같은 이동을 한 번만 더 보낸다.
  const heavy = run({
    minutes: 80,
    monitor: true,
    world: { empty: true, stepCost: 190, regen: 40 },
  });
  assert.equal(heavy.memory.nest.result.home, true, heavy.out);
  assert.equal(heavy.memory.nest.result.complete, true, heavy.out);
  const moves = after(heavy);
  assert(moves.length > 28 + back.length, moves.join(" "));
  assert(moves.length <= 2 * 28 + back.length, moves.join(" "));
});

test("쉬어도 이동력이 차지 않으면 제한 시간 뒤 남은 이동력으로 돌아온다", () => {
  const r = run({ minutes: 60, monitor: true, world: { regen: 0 } });
  const { result } = r.memory.nest;
  assert.match(result.reason, /이동력 회복 제한 시간 초과/, r.out);
  assert.equal(result.home, true, r.out);
  assert(result.restMinutes >= 8 && result.restMinutes < 9, String(result.restMinutes));
});

test("이동 응답이 늦으면 다시 보내지 않고 결과를 확인해 잇거나 돌아온다", () => {
  const late = run({ monitor: true, late: { at: 6, ms: 60_000 } });
  assert.equal(late.memory.nest.result.complete, true, late.out);
  assert.match(late.out, /응답 지연 · 다시 보내지 않고 결과 확인/);
  assert.deepEqual(after(late).slice(0, 28), loop);
  assert.equal(count(inNest(late), "소지품"), 1);
  assert.equal(late.memory.nest.result.dodged, 0, late.out);
  // 6분 넘게 밀리면 한 바퀴를 그만두고 위치를 확인해 돌아온다.
  const long = run({ minutes: 60, monitor: true, late: { at: 6, ms: 400_000 } });
  assert.match(long.memory.nest.result.reason, /응답 없음/);
  assert.equal(long.memory.nest.result.home, true, long.out);
});

test("방 화면에서 사용자, 몹, 물건, 모르는 줄을 가린다", () => {
  const room = (lines, before = "", after = "") =>
    readView(
      before +
        "\t\t\t<< 벌레둥지 >>\n나비가 서 있다.\n.|. \n-O-   출구는 동 서 북 쪽으로 길게 이어져 있다.\n... \n\n" +
        lines.join("\n") +
        "\n\n[2860,3950,590] " +
        after,
    );
  const none = { users: [], userLines: [], own: [], ownLines: [], strange: [], mob: false, attacked: false };
  // 출구 앞의 설명은 보지 않는다.
  assert.deepEqual(room([]), none);
  assert.deepEqual(room([" *티셔츠"]), none);
  for (const line of [
    "거대개미가 있다.",
    "2마리의 거대땅벌이 이리저리 날아 다니고 있다.",
    "커다란 거대사마귀가 앞발을 들고 있다.",
    "해골귀신이 서 있다.",
  ])
    assert.deepEqual(room([line]), { ...none, mob: true }, line);
  assert.deepEqual(room(["나비가 서 있다.", "거대개미가 있다."]), {
    ...none,
    users: ["나비"],
    userLines: ["나비가 서 있다."],
    mob: true,
  });
  assert.deepEqual(room(["나비가 거대나방을 업고 서 있다."]).users, ["나비"]);
  assert.deepEqual(room(["나비가 거대나방을 공격하고 있다!"]), {
    ...none,
    users: ["나비"],
    userLines: ["나비가 거대나방을 공격하고 있다!"],
  });
  assert.equal(room(["거대나방이 나비를 공격하고 있다!"]).mob, false);
  // 우리 캐릭터(OWN_CHARACTERS)는 다른 사용자로 세지 않고 own에 따로 둔다.
  assert.deepEqual(room(["영문학과가 서 있다.", "거대개미가 있다."]), {
    ...none,
    own: ["영문학과"],
    ownLines: ["영문학과가 서 있다."],
    mob: true,
  });
  assert.deepEqual(room(["이상한 벌레가 있다."]).strange, ["이상한 벌레가 있다."]);
  // 상태 줄 뒤에 이어진 다른 출력은 방에 있는 줄이 아니다. 새로 들어온 사용자만 본다.
  assert.deepEqual(room([], "", "당신은 이제 뿌듯한 포만감을 느낍니다.\n"), none);
  assert.deepEqual(room([], "", "나비가 도착 했습니다.\n").users, ["나비"]);
  const ambush = "당신을 보자, 거대개미가 갑자기 당신을 사정없이 공격한다!\n";
  assert.deepEqual(room(["거대개미가 있다."], ambush), { ...none, mob: true, attacked: true });
  assert.equal(movementNeed(1, 640), 100);
  assert.equal(movementNeed(20, 640), 320);
  assert.equal(end - gate, loop.length);
});

test("도망은 성공, 실패, 이미 끝난 전투를 구분하고 다른 쪽으로 가면 멈춘다", async () => {
  const room = /<<[^>]+>>/;
  const play = (replies) => {
    const sent = [];
    return [sent, async (cmd) => (sent.push(cmd), replies.shift())];
  };
  const none = async () => {};
  const [a, sendA] = play(["당신은 도망가다가 덜미를 잡혔습니다.", "당신은 동쪽으로 도망갑니다!\n<< 잔디밭 >>"]);
  assert.match(await slipAway(sendA, "동", room, undefined, none), /잔디밭/);
  assert.deepEqual(a, ["동 도망", "동 도망"]);
  const [b, sendB] = play(["뭐가 무서워서 도망을 가요?", { blocked: true }, "<< 벌레둥지 >>"]);
  assert.match(await slipAway(sendB, "땅속", room, undefined, none), /벌레둥지/);
  assert.deepEqual(b, ["땅속 도망", "땅속", "땅속 도망"]);
  const [, sendC] = play(["당신은 남쪽으로 도망갑니다!\n<< 잔디밭 >>"]);
  await assert.rejects(slipAway(sendC, "땅속", room, undefined, none), /땅속 대신 남쪽/);
  const [d, sendD] = play(Array(30).fill("덜미를 잡혔습니다."));
  assert.equal(await slipAway(sendD, "동", room, undefined, none), null);
  assert.equal(d.length, 20);
});
