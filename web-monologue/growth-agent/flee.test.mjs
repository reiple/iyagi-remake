// 서쪽 사냥터에서 도망가는 동안의 피해와 늦은 도망. 피해 시점은 모두 첫 도망 명령을 보낸 때부터 잰다.
import test from "node:test";
import assert from "node:assert/strict";
import { cata1, cata2, ruin, zones } from "./routes.mjs";
import { gate } from "./cata2-map.mjs";
import { leftForGood, runAgent } from "./agent.fixture.mjs";

const stats = { 민첩성: 340, 정확도: 300, 인내: 250, 지능: 300, 힘: 200, 다리힘: 200 };
const go = (kind, world, scenario) =>
  runAgent({ minutes: 40, ...scenario, world: { stats, start: { ownBanner: true }, ...world } }, { trial: "0", [kind]: "1" });
const spotAfter = (dirs) => {
  const count = (dir) => dirs.filter((d) => d === dir).length;
  return `${count("동") - count("서")},${count("북") - count("남")}`;
};
const flees = (r) => r.timeline.filter(([, cmd]) => / 도망$/.test(cmd));
const grabbed = (spot, mob) => ({ grabOnLeave: { [spot]: mob }, visitors: { [spot]: mob + "가 서 있다." } });
const flight = { cmd: " 도망", executed: false };

// 공격 금지 대상에게 붙잡혀 체력이 충분한 채로 도망간다. 마녀촌은 싸우다 체력이 낮아져 도망간다.
const sites = [
  ["witch", "마녀촌", 1430, { witchHit: { at: 30, hp: 1440, casts: 30 } }, [{ cmd: "귀신 쳐", ms: 100, hit: 11 }], 300],
  ["ruin", "폐허수도원", 1430, grabbed("폐허 " + spotAfter(zones[ruin].bundles[0]), "가스트"), [], 1431],
  ["cata1", "카타 1층", 1430, grabbed("카타 0,0", "가디너"), [], 1431],
  ["cata2", "카타 2층", 1716, grabbed("카타 0,0", "가디너"), [], 1145],
];
for (const [kind, name, min, world, before, hit] of sites)
  for (const [how, tries, response] of [
    ["덜미를 잡힘", 2, { fleeFail: 1 }],
    ["도망 유실", 2, { fightReply: [flight] }],
    ["도망과 봐 유실", 2, { fightReply: [flight, { cmd: "봐", nth: kind === "witch" ? 1 : 2 }] }],
    ["맞은 직후 도망 성공", 1, { fightReply: [{ cmd: " 도망", ms: 200 }] }],
  ])
    for (const heal of [true, false])
      test(`${name}에서 도망가는 중에 기준 아래로 맞으면 오번으로 돌아온다 (${how}, 회복 ${heal ? "켬" : "끔"})`, () => {
        const r = go(kind, { heal, ...world, ...response, fightHits: [...before, { cmd: " 도망", ms: 100, hit }] });
        const first = flees(r)[0][0];
        assert(r.damage.some(([time, hp]) => time === first + 100 && hp < min), r.damage.join(" | ") + r.out);
        const { way, sent } = leftForGood(r);
        assert.equal(way.filter(([, cmd]) => / 도망$/.test(cmd)).length, tries, sent);
        assert.match(r.memory.trial.result.reason, new RegExp(`^체력 저하 · \\d+ < ${min}$`), r.out);
        assert.equal(r.memory.trial.result.returned, "오번", r.out);
      });

test("한 번에 온 상태 줄 중간에만 기준 아래였어도 회차를 끝낸다", () => {
  const r = go("cata2", {
    ...grabbed("카타 0,0", "가디너"), fleeFail: 1,
    fightHits: [{ cmd: " 도망", ms: 100, hit: 1145 }, { cmd: " 도망", ms: 200, hit: -800 }],
  });
  leftForGood(r);
  assert.match(r.memory.trial.result.reason, /^체력 저하 · 1715 < 1716$/, r.out);
});

test("다시 도망가기 전에 쉬는 사이 맞고 다음 명령 전에 회복해도 회차를 끝낸다", () => {
  const r = go("cata2", {
    heal: true, ...grabbed("카타 0,0", "가디너"),
    fightReply: [{ cmd: " 도망", ms: 7800 }], fightHits: [{ cmd: " 도망", ms: 7100, hit: 1145 }],
  });
  assert.equal(flees(r).length, 1, r.out);
  leftForGood(r);
  assert.match(r.memory.trial.result.reason, /^체력 저하 · 1715 < 1716$/, r.out);
});

test("공격 금지 대상에게서 끝내 도망가지 못해도 기준 아래로 맞았으면 체력 저하로 끝낸다", () => {
  const r = go("cata2", { ...grabbed("카타 0,0", "가디너"), fleeFail: 20, fightHits: [{ cmd: " 도망", ms: 100, hit: 1145 }] });
  assert.equal(flees(r).length, 20, r.out);
  assert.match(r.memory.trial.result.reason, /^체력 저하 · 1715 < 1716$/, r.out);
});

// 카타 2층의 예외 하나: 이동 명령 하나로 별일 없이 도착했을 때만 60% 아래여도 먼저 마신다.
const stepOf = (zone) => zones[zone].outward.length - zones[ruin].outward.length + 1;
const drinks = (r) => r.sent.filter((cmd) => cmd === "박카스 마셔").length;
test("카타 2층에 평온하게 도착해 60% 아래면 먼저 마시고 회차를 잇는다", () => {
  const r = go("cata2", { witchHurtAt: stepOf(cata2) + 3, witchHurtHp: 1000 }, { minutes: 180 });
  assert(drinks(r) >= 3, r.out);
  assert.equal(r.memory.trial.fled, undefined, r.out);
  assert.equal(r.memory.trial.result.complete, true, r.out);
});
for (const [name, limit, world] of [
  ["이동 중 공격받고 도착", 0, { witchHurtHp: 1700, witchHurtLine: "리치의 공격!" }],
  ["이동 중 상태 줄이 더 오고 도착", 0, { witchHurtHp: 1700, witchHurtLine: "[1700,3950,640]" }],
  ["도망으로 도착", 0, { witchHurtHp: 1700, ...grabbed("카타 0,0", "가디너"), witchHurtAt: stepOf(cata1) + 1 }],
  ["마시는 중 몹이 덤빔", 1, { witchHurtHp: 1500, lateMob: { hit: 150 } }],
  ["마시는 중 체력이 줄어듦", 1, { witchHurtHp: 1500, bakkasHeal: -100 }],
])
  test(`카타 2층에서 ${name}이면 60% 아래에서 더 마시지 않고 회차를 끝낸다`, () => {
    const r = go("cata2", { witchHurtAt: stepOf(cata2) + 3, ...world });
    assert.equal(drinks(r), limit, r.out);
    assert(!r.sent.some((cmd) => /^(?:멸겁화|귀신 쳐)$/.test(cmd)), r.sent.join(","));
    assert.match(r.memory.trial.fled ?? "", /^체력 저하 · \d+ < 1716$/, r.out);
    assert.equal(r.memory.trial.result.reason, r.memory.trial.fled, r.out);
    assert.equal(r.memory.trial.result.returned, "오번", r.out);
  });

test("체력 저하로 끝난 회차와 돌아온 뒤의 낮은 체력은 다음 회차를 막지 않는다", () => {
  const low = go("cata2", { ...grabbed("카타 0,0", "가디너"), fleeFail: 1, fightHits: [{ cmd: " 도망", ms: 100, hit: 1145 }] });
  assert(low.memory.trial.fled, low.out);
  const r = runAgent(
    { minutes: 180, world: { stats, heal: true, start: { ownBanner: true, hp: 1000 } } },
    { trial: "0", cata2: "2", memory: low.memory },
  );
  assert.equal(r.memory.trial.witch, 2, r.out);
  assert.equal(r.memory.trial.fled, undefined, r.out);
  assert.equal(r.memory.trial.result.complete, true, r.out);
});

// 앞의 도망이 늦게 실행되고 닿은 방에서 또 덤비면, 다시 보낸 도망도 실행되어 두 칸을 간다.
const loop = zones[cata2].bundles[0];
const at = zones[cata2].outward.length - zones[ruin].outward.length + loop.length + 1;
for (const ms of [1200, 1800, 1950, 7800])
  for (const more of [true, false])
    test(`카타 2층에서 도망이 ${ms}ms 늦게 실행되고 닿은 방에서 기습받아도 한 칸만 옮긴다 (추가 피해 ${more ? "있음" : "없음"})`, () => {
      // 오번을 보내기 직전에 멈춰 이동 기록과 실제 위치를 견준다.
      const r = go("cata2", {
        witchHit: { at, hp: 2400, casts: 60 },
        fleeAmbush: ["지하 " + spotAfter(loop.slice(0, -1))],
        fightReply: [{ cmd: " 도망", ms }],
        fightHits: [{ cmd: "멸겁화", ms: 100 }, ...(more ? [{ cmd: " 도망", ms: 400, hit: 300 }] : [])],
      }, { cut: { cmd: "전산학과 오번", steps: 0 } });
      const sent = r.timeline.slice(r.timeline.indexOf(flees(r)[0])).map((x) => x.join(" ")).join(" | ");
      assert.equal(r.room, "지하 " + spotAfter(loop.slice(0, -1)), sent);
      assert(flees(r).every(([, , room]) => room === "지하 " + spotAfter(loop)), sent);
      const rooms = r.memory.trial.path.rooms.slice(gate + 1).map(({ dir }) => dir);
      assert.equal("지하 " + spotAfter(rooms), r.room, sent);
    });

for (const ms of [1200, 1800, 7800])
  test(`공격 금지 대상에게서 ${ms}ms 늦게 도망가 닿은 방에서 기습받아도 도망을 한 번 더 보내지 않는다`, () => {
    const r = go("cata1", {
      ...grabbed("카타 0,0", "가디너"), fleeAmbush: ["카타 0,-1"],
      fightReply: [{ cmd: " 도망", ms }], fightHits: [{ cmd: " 도망", ms: 400, hit: 300 }],
    });
    const tries = flees(r);
    assert(tries.length > 0, r.out);
    assert(tries.every(([, , room]) => room === "카타 0,0"), tries.join(" | "));
    assert.equal(r.memory.trial.mismatch ?? null, null, r.out);
  });
