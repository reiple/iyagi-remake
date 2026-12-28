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

// 공격 응답을 받고 다음 공격을 기다리는 동안(200ms마다 읽음) 온 출력. 첫 줄은 370ms에 온다.
const lull = (chunks, minutes = 6) =>
  go("cata2", {
    witchHit: { at: stop + 1, hp: 2400, casts: 30 },
    inject: chunks.map(([ms, text, extra]) => ({ cmd: "멸겁화", ms: 370 + ms, text, ...extra })),
  }, { minutes });
// 마지막 조각이 온 뒤 더 치지 않고 바로 도망가 오번으로 돌아온다.
function leftAtOnce(r, last, reason) {
  const done = r.damage[last][0];
  assert.match(r.timeline.find(([time]) => time >= done)[1], / 도망$/, r.timeline.filter(([time]) => time >= done).slice(0, 5).join(" | "));
  assert.match(r.memory.trial.result?.reason ?? "", reason, r.out);
  assert.equal(r.memory.trial.result.returned, "오번", r.out);
  leftForGood(r);
}
const low1500 = /^체력 저하 · 1500 < 1716$/;
const after = (heal) => (heal ? "\n[2400,3950,640]\n" : "\n");
for (const query of ["점수", "경험치"])
  for (const [reads, echoAt, restAt] of [["한 번에", 1, 2], ["두 번에, 표시가 먼저", 1, 250], ["두 번에, 표시가 나중에", 249, 250]])
    for (const heal of [true, false])
      test(`상태 줄이 ${query} 표시로 갈라져 ${reads} 읽혀도 회차를 끝낸다 (${heal ? "곧 회복" : "회복 안 함"})`, () => {
        const hp = heal ? 2400 : 1500;
        const r = lull([[0, "\n리치의 공격!\n[1500,3950", { hp }], [echoAt, `\n> ${query}\n`], [restAt, ",640]" + after(heal)]]);
        leftAtOnce(r, 2, low1500);
      });

test("조회 표시를 걷어내도 다음 줄을 건너뛰거나 두 번 읽지 않는다", () => {
  const next = lull([[0, "\n[2400,3950,640]\n\n> 점수\n"], [250, "[1500,3950,640]\n[2400,3950,640]\n"]]);
  leftAtOnce(next, 1, low1500);
  const both = lull([[0, "\n리치의 공격!\n[1500,3950"], [1, "\n> 점수\n> 경험치\n"], [2, ",640]" + after(true)]]);
  leftAtOnce(both, 2, low1500);
  const line = "\n당신은 리치의 기를 흡수합니다.\n";
  const kills = (first) => lull([[0, first], [250, ",640]\n"]], 4).memory.trial.kills;
  const once = kills(line + "[2400,3950");
  assert.equal(once, kills("\n[2400,3950") + 1);
  assert.equal(kills(line + "\n> 점수\n[2400,3950\n> 경험치\n"), once);
  // 걷어낸 만큼 뒤로 물러나면 짧은 줄을 다음 읽기에서 또 센다.
  assert.equal(kills("\n> 점수\n\n> 경험치\n\n> 점수\n당신은 기를 흡수합니다.\n[2400,3950"), once);
});

for (const heal of [true, false])
  test(`새 출력이 24,500자여도 앞의 저하를 읽고 회차를 끝낸다 (${heal ? "곧 회복" : "회복 안 함"})`, () => {
    const r = lull([[0, "\n[1500,3950,640]\n" + "가".repeat(24_500) + after(heal), { hp: heal ? 2400 : 1500 }]]);
    leftAtOnce(r, 0, low1500);
  });

test("사냥 중 어디까지 읽었는지 알 수 없으면 체력이 충분해 보여도 회차를 끝낸다", () => {
  const r = lull([[0, "\n[2400,3950,640]\n", { keep: 600 }]]);
  leftAtOnce(r, 0, /^출력 연속성 불명/);
});

for (const monitor of [false, true])
  test(`같은 전투 출력이 18회 되풀이돼도 유실이 없으면 회차를 완주한다 (주기 조회 ${monitor ? "켬" : "끔"})`, () => {
    const r = go("cata2", { echo: true, witchHit: { at: stop + 1, hp: 2400, casts: 18 } }, { minutes: 90, monitor });
    assert.equal(r.memory.trial.fled, undefined, r.out);
    assert.equal(r.memory.trial.missed, undefined, r.out);
    assert.equal(r.memory.trial.result?.complete, true, r.out);
    assert.equal(r.memory.trial.kills, 77, r.out);
    assert.equal(r.memory.trial.result?.returned, "오번", r.out);
  });

const low1715 = /^체력 저하 · 1715 < 1716$/;
for (const [label, rest, extra] of [
  ["즉시 회복", ",640]\n[1717,3950,640]\n", { hp: 1717, fightReply: [{ cmd: "멸겁화", nth: 2, ms: 10 }] }],
  ["응답 지연", ",640]\n", { fightReply: [{ cmd: "멸겁화", nth: 2, ms: 3800 }] }],
  ["무응답", ",640]\n", { fightReply: [{ cmd: "멸겁화", nth: 2 }] }],
])
  test(`자체 명령 표시로 갈라진 상태 줄도 바로 읽고 회차를 끝낸다 (${label})`, () => {
    const { fightReply, hp } = extra;
    const r = go("cata2", {
      witchHit: { at: stop + 1, hp: 2400, casts: 30 },
      ...(fightReply && { fightReply }),
      inject: [
        { cmd: "멸겁화", nth: 1, ms: 1340, text: "\n리치의 공격!\n[1715,3950", hp: 1715 },
        { cmd: "멸겁화", nth: 2, ms: 1, text: rest, ...(hp && { hp }) },
      ],
    }, { minutes: 6 });
    leftAtOnce(r, 1, low1715);
    const done = r.damage[1][0];
    const fledAt = r.timeline.find(([time, cmd]) => time >= done && / 도망$/.test(cmd))[0];
    assert(fledAt - done <= 500, `도망 지연 ${fledAt - done}ms: ` + r.timeline.filter(([time]) => time >= done).slice(0, 5).join(" | "));
    assert.equal(count(r, /^박카스 마셔$/), 0, r.sent.join(","));
  });

test("광장에서 어디까지 읽었는지 알 수 없으면 지난 낮은 줄로 새 회차를 끝내지 않는다", () => {
  const r = go("cata2", { squareLine: "[1000,3950,640]", squareTrim: 1800 }, { cut: { cmd: "귀신 쳐", steps: 0 } });
  assert.equal(r.memory.trial.missed, true, r.out);
  assert.equal(r.memory.trial.fled, undefined, r.out);
  assert.equal(r.memory.trial.stage, "hunt", r.out);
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
      assert.equal(way.filter(([, cmd]) => /^(?:귀신 쳐|멸겁화|삼매신수|박카스 마셔|[동서남북])$/.test(cmd)).length, 0, sent);
      assert.equal(trial.reason, again, r.out);
      assert.equal(trial.walk.lost, again, r.out);
    } else {
      const rooms = trial.path.rooms.slice(cata1Gate + 1).map(({ dir }) => dir);
      assert.equal("카타 " + spotAfter(rooms), r.room, sent);
      assert.equal(trial.fled, undefined, r.out);
    }
  });
