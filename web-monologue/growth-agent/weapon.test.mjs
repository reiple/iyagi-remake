import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { runAgent } from "./agent.fixture.mjs";
import { world } from "./graveyard.fixture.mjs";
import { summit } from "./routes.mjs";
import { characters, summarize } from "./overview/interpret.mjs";

// 새 모듈이 없는 코드에서도 본체 시험은 돌아가도록 따로 불러온다.
const load = () => import("./weapon.mjs");

const square = /갈수 있는 곳은 .*승강기.*게시판/;
// 모의 게임에 명령을 바로 보내 무기 확인만 한 번 돌린다.
async function tend(weapon, { game = world({ weapon }), book = {} } = {}) {
  const { tendWeapon } = await load();
  const from = game.state.sent.length;
  const go = (dir, room) => async () => assert.match(game.reply(dir), room);
  const result = await tendWeapon({
    ask: async (cmd, pattern) => {
      const reply = game.reply(cmd);
      return pattern.test(reply) ? reply : null;
    },
    square,
    south: go("남", /접수계/),
    north: go("북", square),
    book,
  });
  assert.equal(game.state.at, "광장");
  return { ...result, book, game, sent: game.state.sent.slice(from) };
}
const changing = (sent) => sent.filter((cmd) => /무장|주세요|재활용|^남$|^북$/.test(cmd));

test("착용 목록과 강도 문구를 읽는다", async () => {
  const { equipment, condition, birdHere } = await load();
  const worn = "당신이 사용하고 있는 물품:\n[상  체] : 십이지번.\n[오른손] : 축복받은 엑토스탭.\n[1,2,3] ";
  assert.deepEqual(equipment(worn), { hand: "축복받은 엑토스탭.", wielded: true, banner: true });
  assert.deepEqual(equipment("당신이 사용하고 있는 물품:\n[1,2,3] "), {
    hand: null,
    wielded: false,
    banner: false,
  });
  assert.equal(equipment("[1,2,3] "), null);
  const stage = (said) => condition("현재  강도 : 엑토스탭은 " + said + "\n")?.stage;
  assert.equal(stage("완전한 상태입니다."), "완전");
  assert.equal(stage("꽤 낡았습니다."), "낡음");
  assert.equal(stage("군데 군데 금이 갔습니다."), "금");
  assert.equal(stage("곧 부서질 것 같습니다."), "나쁨");
  assert.equal(condition("그런 것은 보이지 않는다."), null);
  assert.equal(birdHere("<<  광 장 >>\n파랑새가 있다.\n"), true);
  assert.equal(birdHere('누군가 : 파랑새 어디 갔지\n'), false);
});

test("들고 있고 완전하면 조회만 한다", async () => {
  const r = await tend({});
  assert.deepEqual(r.sent, ["나 봐", "엑토스탭 봐"]);
  assert.equal(r.book.wielded, true);
  assert.match(r.book.condition, /완전한 상태/);
  assert.equal(r.book.reason, undefined);
  assert(r.book.at > 0);
});

test("소지품에만 있으면 무장하고 착용 목록으로 다시 확인한다", async () => {
  const r = await tend({ hand: false, bag: 1 });
  assert.deepEqual(r.sent, ["나 봐", "소지품", "엑토스탭 무장", "나 봐", "엑토스탭 봐"]);
  assert.equal(r.book.wielded, true);
});

test("없고 파랑새가 있으면 받아서 무장한다", async () => {
  const r = await tend({ hand: false, bird: true });
  assert.deepEqual(changing(r.sent), ["엑토스탭주세요", "엑토스탭 무장"]);
  assert.equal(r.book.wielded, true);
  assert.equal(r.book.reason, undefined);
});

test("없고 파랑새도 없으면 이유만 남기고, 파랑새가 오면 받는다", async () => {
  const r = await tend({ hand: false });
  assert.deepEqual(changing(r.sent), []);
  assert.equal(r.book.wielded, false);
  assert.equal(r.book.reason, "무기 없음 · 광장에 파랑새 없음");
  r.game.state.weapon.bird = true;
  const again = await tend({}, r);
  assert.equal(again.book.wielded, true);
  assert.equal(again.book.reason, undefined);
});

test("금이 갔으면 파랑새를 확인하고 남쪽에서 재활용한 뒤 새것을 받는다", async () => {
  const r = await tend({ condition: "군데 군데 금이 갔", bird: true });
  assert.deepEqual(changing(r.sent), ["남", "엑토스탭 재활용", "북", "엑토스탭주세요", "엑토스탭 무장"]);
  assert(r.sent.indexOf("봐") < r.sent.indexOf("남"));
  assert.equal(r.game.state.weapon.recycledAt, "접수계 앞");
  assert.match(r.book.condition, /완전한 상태/);
  assert(r.book.replacedAt > 0);
  assert.equal(r.book.recycleBlocked, undefined);
});

test("금이 가도 파랑새가 없으면 헌것을 두고, 낡음은 기록만 한다", async () => {
  const cracked = await tend({ condition: "군데 군데 금이 갔" });
  assert.deepEqual(changing(cracked.sent), []);
  assert.equal(cracked.book.reason, "교체 대기 · 광장에 파랑새 없음");
  const old = await tend({ condition: "꽤 낡았", bird: true });
  assert.deepEqual(changing(old.sent), []);
  assert.equal(old.book.stage, "낡음");
});

test("재활용 결과를 확인하지 못하면 다시 보내지 않는다", async () => {
  const r = await tend({ condition: "군데 군데 금이 갔", bird: true, recycleRefuse: "무슨 말인지 모르겠군요." });
  assert.deepEqual(changing(r.sent), ["남", "엑토스탭 재활용", "북"]);
  assert.match(r.book.reason, /재활용 결과 미확인.*무슨 말인지/);
  assert.equal(r.book.wielded, true);
  const again = await tend({}, r);
  assert.deepEqual(changing(again.sent), []);
  assert.match(again.book.reason, /교체 보류/);
  // 소유자가 바꿔 완전해지면 보류를 푼다.
  r.game.state.weapon.condition = "완전한 상태";
  assert.equal((await tend({}, r)).book.recycleBlocked, undefined);
});

test("재활용했는데 파랑새가 떠났으면 다음 광장에서 받는다", async () => {
  const r = await tend({ condition: "군데 군데 금이 갔", bird: true, birdGone: true });
  assert.equal(r.book.wielded, false);
  assert.equal(r.book.reason, "무기 없음 · 광장에 파랑새 없음");
  r.game.state.weapon.bird = true;
  const again = await tend({}, r);
  assert.deepEqual(changing(again.sent), ["엑토스탭주세요", "엑토스탭 무장"]);
  assert.equal(again.book.wielded, true);
});

test("무장에 실패하면 이유를 남긴다", async () => {
  const r = await tend({ hand: false, bag: 1, wieldRefuse: "지금은 무장할 수 없습니다." });
  assert.equal(r.book.wielded, false);
  assert.match(r.book.reason, /^무장 실패 · 지금은 무장할 수 없습니다/);
});

// 광장에 멈춘 채 켜서 마녀촌 시험을 떠나는 본체.
const depart = (weapon, start = {}) =>
  runAgent(
    { minutes: 6, idle: { file: summit, trail: true }, world: { weapon, start: { ownBanner: true, ...start } } },
    { trial: "0", witch: "1", env: { AUTO_RESUME: "1" } },
  );

test("마녀촌에 떠나기 전 광장에서 빈손이면 무장하고 떠난다", () => {
  const r = depart({ hand: false, bag: 1 });
  const west = r.sent.indexOf("서양이동");
  assert(west > 0, r.out);
  const wield = r.sent.indexOf("엑토스탭 무장");
  assert(r.sent.indexOf("나 봐") < wield && wield < west, r.sent.slice(0, west).join(","));
  assert.equal(r.memory.weapon.wielded, true);
  assert.deepEqual(r.memory.trial.weapon.wielded, true);
  assert.equal(r.snapshot.weapon.wielded, true);
});

test("무기를 얻지 못해도 떠나고, 상태와 통합 대시보드에 남긴다", () => {
  const r = depart({ hand: false });
  assert(r.sent.includes("서양이동"), r.out);
  assert(!r.sent.includes("엑토스탭주세요"));
  assert.equal(r.snapshot.weapon.reason, "무기 없음 · 광장에 파랑새 없음");
  assert.match(r.out, /무기 확인 · 무기 없음/);
  const [computing] = characters;
  const alerts = (weapon) =>
    summarize(computing, { agent: { ...r.snapshot, weapon }, memory: null, web: null })
      .alerts.map((a) => a.text)
      .join("\n");
  assert.match(alerts(r.snapshot.weapon), /무기 없음: .*파랑새 없음/);
  assert.match(
    alerts({ wielded: true, stage: "금", condition: "엑토스탭은 군데 군데 금이 갔습니다." }),
    /무기 낡음: .*금이 갔/,
  );
  assert.doesNotMatch(alerts({ wielded: true, stage: "완전" }), /무기/);
});

test("산촌 사냥을 다시 시작하기 전에도 광장에서 확인한다", () => {
  const r = runAgent(
    { minutes: 6, idle: { file: summit, trail: true }, world: { weapon: { hand: false, bag: 1 } } },
    { trial: "0", env: { AUTO_RESUME: "1" } },
  );
  assert.equal(r.runs.at(-1)?.[0], summit, r.out);
  assert(r.sent.includes("엑토스탭 무장"), r.out);
  assert.equal(r.memory.weapon.wielded, true);
});

test("배포 이미지에 무기 모듈이 들어간다", () => {
  const docker = fs.readFileSync(new URL("./Dockerfile", import.meta.url), "utf8");
  assert.match(docker, /weapon\.mjs/);
});
