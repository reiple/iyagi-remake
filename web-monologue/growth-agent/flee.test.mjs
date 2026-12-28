// 서쪽 사냥터에서 도망가는 동안의 피해와 늦은 도망. 피해 시점은 모두 첫 도망 명령을 보낸 때부터 잰다.
import test from "node:test";
import assert from "node:assert/strict";
import { cata1, cata2, ruin, zones } from "./routes.mjs";
import { gate as cata1Gate } from "./cata1-map.mjs";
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

// 사냥 중 60% 아래를 한 번이라도 읽으면 맞았는지, 회복했는지와 관계없이 마시거나 치지 않고 끝낸다.
const stepOf = (zone) => zones[zone].outward.length - zones[ruin].outward.length + 1;
const loop = zones[cata2].bundles[0];
const stop = stepOf(cata2) - 1 + loop.length;
const count = (r, re) => r.sent.filter((cmd) => re.test(cmd)).length;
const lateLow = "리치의 공격!\n[1500,3950,640]\n";
for (const [name, limit, world] of [
  ["평온하게 도착", 0, { witchHurtHp: 1000 }],
  ["이동 중 공격받고 도착", 0, { witchHurtHp: 1700, witchHurtLine: "리치의 공격!" }],
  ["공격이라는 말 없이 맞고 도착", 0, { witchHurtHp: 1500, witchHurtLine: "리치가 당신을 거의 아프게 못느낄 정도로 후려쳤다." }],
  ["이동 중 상태 줄이 더 오고 도착", 0, { witchHurtHp: 1700, witchHurtLine: "[1700,3950,640]" }],
  ["도망으로 도착", 0, { witchHurtHp: 1700, ...grabbed("카타 0,0", "가디너"), witchHurtAt: stepOf(cata1) + 1 }],
  ["2,200자 앞에서만 낮고 도착", 0, { witchHurtHp: 2450, witchHurtLine: lateLow + "기록".repeat(1100) }],
  ["점수 조회 앞에서만 낮고 도착", 0, { witchHurtHp: 2450, witchHurtLine: lateLow + "> 점수\n> 경험치" }],
  ["낮게 도착해 마시면 또 맞을 상황", 0, { witchHurtHp: 1000, bakkasHit: { ms: 300, hit: 200 } }],
  ["60% 위에서 마신 직후 맞음", 1, { witchHurtHp: 1800, bakkasHeal: 100, bakkasHit: { ms: 1, hit: 300 } }],
  ["마시는 중 몹이 덤빔", 1, { witchHurtHp: 1800, bakkasHeal: 0, lateMob: { hit: 150 } }],
  ["마시는 중 체력이 줄어듦", 1, { witchHurtHp: 1800, bakkasHeal: -100 }],
])
  test(`카타 2층에서 ${name}이면 더 마시거나 치지 않고 회차를 끝낸다`, () => {
    const r = go("cata2", { witchHurtAt: stepOf(cata2) + 3, ...world });
    assert.equal(count(r, /^박카스 마셔$/), limit, r.out);
    assert.equal(count(r, /^(?:멸겁화|귀신 쳐)$/), 0, r.sent.join(","));
    assert.match(r.memory.trial.fled ?? "", /^체력 저하 · \d+ < 1716$/, r.out);
    assert.equal(r.memory.trial.result.reason, r.memory.trial.fled, r.out);
    assert.equal(r.memory.trial.result.returned, "오번", r.out);
  });

test("싸우다 기준 아래로 맞은 줄 뒤에 회복과 점수 조회가 이어져도 회차를 끝낸다", () => {
  const r = go("cata2", {
    witchHit: { at: stop + 1, hp: 2400, casts: 30 },
    fightHits: [{ cmd: "멸겁화", ms: 10, hit: 685 }, { cmd: "멸겁화", ms: 20, hit: -2, query: true }],
  });
  assert.match(r.memory.trial.result?.reason ?? "", /^체력 저하 · 1715 < 1716$/, r.out);
  leftForGood(r);
});

test("체력 저하로 끝난 회차와 돌아온 뒤의 낮은 체력은 다음 회차를 막지 않는다", () => {
  const low = go("cata2", { ...grabbed("카타 0,0", "가디너"), fleeFail: 1, fightHits: [{ cmd: " 도망", ms: 100, hit: 1145 }] });
  assert(low.memory.trial.fled, low.out);
  const r = runAgent(
    { minutes: 180, world: { stats, heal: true, start: { ownBanner: true, hp: 1000 }, squareLine: "[1000,3950,640]" } },
    { trial: "0", cata2: "2", memory: low.memory },
  );
  assert.equal(r.memory.trial.witch, 2, r.out);
  assert.equal(r.memory.trial.fled, undefined, r.out);
  assert.equal(r.memory.trial.result.complete, true, r.out);
});

// 앞의 도망이 늦게 실행되고 닿은 방에서 또 덤비면, 다시 보낸 도망도 실행되어 두 칸을 간다.
for (const ms of [1200, 1800, 1950, 7800])
  for (const more of [true, false])
    test(`카타 2층에서 도망이 ${ms}ms 늦게 실행되고 닿은 방에서 기습받아도 한 칸만 옮긴다 (추가 피해 ${more ? "있음" : "없음"})`, () => {
      // 오번을 보내기 직전에 멈춰 이동 기록과 실제 위치를 견준다.
      const r = go("cata2", {
        witchHit: { at: stop + 1, hp: 2400, casts: 60 },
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

// 체력이 충분해도 도망을 다시 보냈으면 위치를 믿지 않는다. 마녀촌은 체력이 낮을 때만 도망간다.
const again = "도망을 다시 보냄 · 현재 방 미확인";
for (const [kind, name, , world, before, hit] of sites)
  for (const [how, response] of [["덜미를 잡힘", { fleeFail: 1 }], ["도망 유실", { fightReply: [flight] }]])
    test(`${name}에서 도망을 다시 보내면 체력이 충분해도 오번으로 돌아온다 (${how})`, () => {
      const low = kind === "witch" ? [...before, { cmd: " 도망", ms: 100, hit }] : [];
      const r = go(kind, { ...world, ...response, fightHits: low }, { cut: { cmd: "전산학과 오번", steps: 0 } });
      const { trial } = r.memory;
      const way = r.timeline.slice(r.timeline.indexOf(flees(r)[0]));
      const sent = way.map((x) => x.join(" ")).join(" | ");
      assert.equal(flees(r).length, 2, sent);
      assert(way.every(([, cmd]) => / 도망$|^(?:봐|소지품|점수|경험치)$/.test(cmd)), sent);
      assert.equal(trial.stage, "return", r.out);
      if (kind === "witch") assert.match(trial.reason, /^체력 저하/, r.out);
      else assert.equal(trial.reason, again, r.out);
      // 이동 기록에 기대지 않는다.
      assert.equal(trial.walk.lost, trial.reason, r.out);
    });

// 도망이 늦게 실행되고 닿은 방에서 또 덤빈다. 한 번만 보냈으면 기록한 방과 실제 방이 같은 채로 사냥을
// 잇고, 두 번 보냈으면 두 칸을 갔을 수 있어 더 치지 않고 돌아간다.
for (const [ms, tries] of [[1200, 1], [1800, 1], [2100, 2], [2500, 2], [4000, 2], [7800, 2], [9000, 2]])
  test(`공격 금지 대상에게서 ${ms}ms 늦게 도망가 닿은 방에서 기습받으면 위치가 맞을 때만 사냥을 잇는다`, () => {
    const world = {
      ...grabbed("카타 0,0", "가디너"), fleeAmbush: ["카타 0,-1"],
      fightReply: [{ cmd: " 도망", ms }], fightHits: [{ cmd: " 도망", ms: 400, hit: 300 }],
    };
    const r = go("cata1", world, { cut: { cmd: tries > 1 ? "전산학과 오번" : "귀신 쳐", steps: 0 } });
    const { trial } = r.memory;
    const way = r.timeline.slice(r.timeline.indexOf(flees(r)[0]));
    const sent = way.map((x) => x.join(" ")).join(" | ");
    assert.equal(flees(r).length, tries, sent);
    if (tries > 1) {
      assert.equal(way.filter(([, cmd]) => /^(?:귀신 쳐|박카스 마셔|[동서남북])$/.test(cmd)).length, 0, sent);
      assert.equal(trial.reason, again, r.out);
      assert.equal(trial.walk.lost, again, r.out);
    } else {
      const rooms = trial.path.rooms.slice(cata1Gate + 1).map(({ dir }) => dir);
      assert.equal("카타 " + spotAfter(rooms), r.room, sent);
      assert.equal(trial.fled, undefined, r.out);
    }
  });
