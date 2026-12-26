import test from "node:test";
import assert from "node:assert/strict";
import {
  assessment,
  bagRoom,
  bannerRoom,
  cycle,
  equipBanner,
  levelOf,
  levelPlan,
} from "./growth.mjs";
import { direct } from "./chat.mjs";
import { bannerWait } from "./trial.mjs";
import { runAgent } from "./agent.fixture.mjs";

const hour = 3_600_000;
const fields = {
  힘: "strength",
  민첩성: "agility",
  지능: "intelligence",
  인내: "endurance",
  정확도: "accuracy",
  다리힘: "legStrength",
};
// 2026-12-17 실서버의 능력치에 먼저 채우는 다리힘과 오행술까지 마친 상태.
const start = { 힘: 24, 민첩성: 180, 지능: 220, 정확도: 150, 인내: 100, 다리힘: 130 };
// 2026-12-18 실서버의 능력치. 다리힘과 오행술이 모자란다.
const behind = { 힘: 24, 민첩성: 217, 지능: 220, 정확도: 180, 인내: 100, 다리힘: 90 };
// 150, 180, 220의 실측 비용을 잇는 곡선. 한 단계에 약 4.7%씩 늘어난다.
const cost = (v) => Math.round(359030 * (1432255 / 359030) ** ((v - 150) / 30));
// 오행술 40의 실측 비용에서 같은 비율로 늘린 추정값.
const skillCost = (v) =>
  Math.round(5064 * (1432255 / 359030) ** ((v - 40) / 30));
// 힘은 실측 비용(20에서 37), 십이지신술은 실측 시작가(0에서 1000)에서 조금씩 늘린 추정값.
const priceOf = (k, v) =>
  k === "오행술"
    ? skillCost(v)
    : k === "힘"
      ? 37 + v
      : k === "십이지신술"
        ? 1000 + 100 * v
        : cost(v);

// 명령에 따라 상태가 바뀌는 모의 게임. 방 이동은 기대 응답을 모두 만족시킨다.
function world({
  coins = 17152,
  spirit = 0,
  xp = 64_420_000,
  stats = start,
  skill = 120,
  zodiac = 31,
  known = true,
} = {}) {
  const game = {
    stats: { ...stats },
    skill,
    zodiac,
    coins,
    spirit,
    xp,
    trained: [],
    sent: [],
  };
  const line = (k, v) =>
    `${k} : ${v} ${priceOf(k, v)} ${Math.floor(priceOf(k, v) / 10)}\n`;
  const rooms =
    "입출금기\n" +
    "<< 갈림길 >>\n출구는 동 서 남 쪽\n출구는 동 서 북 쪽\n" +
    "초가집 입구 폐가촌 입구 오솔길 갈래길 커다란 나무 아래 경계선 부서진 주택가\n" +
    [
      "아래",
      "위",
      "광장",
      "나가는길",
      "밖",
      "승강기 체질개선소",
      "승강기 주술학원",
      "승강기 카톨릭학원",
      "승강기 은행",
    ]
      .concat("승강기 접수계 게시판", "지하1층 4층")
      .map((x) => `갈수 있는 곳은 ${x} 이다\n`)
      .join("") +
    "\t\t체질개선소\n갈수 있는 곳은 밖 이다\n" +
    "구루가 서 수련장이 보인다 준후가 서\n[1,2,3]";
  const send = async (cmd, re) => {
    game.sent.push(cmd);
    const name = cmd.replace(/ 수련$/, "");
    let reply = rooms;
    if (cmd === "접수") {
      game.coins += game.spirit;
      game.spirit = 0;
      reply = "동전으로 보상";
    } else if (cmd === "잔고") reply = "현금 : 0원\n CD (5억원짜리) : 0구좌\n[1,2,3]";
    else if (cmd === "소지품")
      reply = `영 기 : ${game.spirit}\n${game.coins}개의 동전\n물품의 무게`;
    else if (cmd === "수련도")
      reply =
        `당신이 가진 경험치 : ${game.xp}\n` +
        Object.entries(game.stats)
          .map((x) => line(...x))
          .join("") +
        line("오행술", game.skill) +
        line("십이지신술", game.zodiac) +
        "부적술 : 0 1000 100\n";
    else if (name !== cmd) {
      const value =
        name === "오행술"
          ? game.skill++
          : name === "십이지신술"
            ? game.zodiac++
            : game.stats[name]++;
      game.xp -= priceOf(name, value);
      game.coins -= Math.floor(priceOf(name, value) / 10);
      game.trained.push(name);
      reply = `${name}을 수련하였습니다`;
    }
    assert.match(reply, re);
    return reply;
  };
  let prices = known
    ? { 오행술: { value: skill }, 십이지신술: { value: zodiac } }
    : {};
  game.assess = (shortAt = game.shortAt, patch = {}) =>
    assessment(
      {
        gameStatus: {
          state: "ok",
          latest: {
            name: "전산학과",
            observedAt: new Date().toISOString(),
            experience: game.xp,
            level: 86,
            fullness: 80,
            hp: { current: 100, max: 100 },
            movement: { current: 100 },
            stats: Object.fromEntries(
              Object.entries(fields).map(([k, v]) => [v, game.stats[k]]),
            ),
            ...patch,
          },
        },
      },
      50000,
      prices,
      shortAt,
    );
  game.visit = async () => {
    const before = game.trained.length;
    const sent = game.sent.length;
    await cycle(
      send,
      game.assess().goal,
      () => {},
      ({ rows, coinShort }) => {
        if (rows) prices = { ...prices, ...rows };
        if (coinShort !== undefined)
          game.shortAt = coinShort ? Date.now() : undefined;
      },
    );
    game.lastTrip = game.sent.slice(sent);
    return game.trained.length - before;
  };
  return game;
}

test("이전 최종 목표를 마쳤어도 새 목표로 바로 복귀한다", () => {
  const { goal, view } = world().assess();
  assert.deepEqual(goal, {
    민첩성: 240,
    지능: 220,
    정확도: 180,
    인내: 100,
    힘: 24,
    십이지신술: 31,
    다리힘: 130,
    오행술: 120,
  });
  assert.equal(view.targets, goal);
  assert.equal(view.focus, null);
  assert.equal(view.coinWait, false);
});

test("자원이 충분하면 90회를 세 번에 나눠 마치고 복귀를 끝낸다", async () => {
  const game = world({ coins: 100_000_000, xp: 1_000_000_000 });
  for (const count of [40, 40, 10]) {
    assert.ok(game.assess().view.ready);
    assert.equal(await game.visit(), count);
    assert.equal(game.shortAt, undefined);
  }
  assert.deepEqual(game.stats, {
    ...start,
    민첩성: 240,
    정확도: 180,
  });
  const { goal, view } = game.assess();
  assert.equal(goal, undefined);
  assert.equal(view.reason, "수련 목표 달성");
  // 목표 대비 낮은 순서라 민첩성이 200을 넘은 뒤 정확도와 번갈아 오른다.
  assert.deepEqual(game.trained.slice(0, 22), [
    ...Array(21).fill("민첩성"),
    "정확도",
  ]);
  for (const name of ["정확도", "민첩성"])
    assert.ok(game.trained.slice(-10).includes(name), name);
});

test("경험치 5,700만과 동전 600만으로 민첩성 202, 정확도 158까지 한 번에 오른다", async () => {
  const game = world({ coins: 6_000_000, xp: 57_000_000 });
  assert.equal(await game.visit(), 30);
  // 민첩성의 다음 비용이 모자라면 더 싼 정확도를 올린다.
  assert.deepEqual(game.trained, [
    ...Array(21).fill("민첩성"),
    "정확도",
    "민첩성",
    ...Array(7).fill("정확도"),
  ]);
  assert.deepEqual(game.stats, { ...start, 민첩성: 202, 정확도: 158 });
});

test("처음에는 복귀해 영기를 바꾸고, 동전이 모자라면 2시간 쉰 뒤 다시 간다", async () => {
  const game = world({ coins: 500 });
  assert.ok(game.assess().goal);
  assert.equal(await game.visit(), 0);
  assert.ok(Number.isFinite(game.shortAt));

  const { goal, view } = game.assess();
  assert.equal(goal, undefined);
  assert.equal(view.ready, false);
  assert.match(view.reason, /^동전 부족 · 120분 뒤/);
  assert.ok(game.assess(Date.now() - 2 * hour + 60000).view.coinWait);
  assert.ok(game.assess(Date.now() - 2 * hour).goal);
  // 시계가 뒤로 바뀌어도 대기가 길어지지 않는다.
  assert.ok(game.assess(Date.now() + hour).goal);

  game.spirit = 50_000;
  game.shortAt -= 2 * hour;
  assert.ok((await game.visit()) > 0);
  assert.ok(game.sent.includes("접수"));
  assert.ok(game.coins >= 1000);
});

test("앞선 목표를 마친 상태에서 동전이 조금씩 들어와도 민첩성과 정확도만 목표까지 오른다", async () => {
  for (const income of [60_000, 400_000]) {
    const game = world();
    while (game.assess().goal && game.sent.length < 50000) {
      game.spirit = income;
      await game.visit();
      assert.ok(game.coins >= 1000);
      // 경험치와 대기 시간은 이 시험의 대상이 아니다.
      game.shortAt = undefined;
      game.xp = 64_420_000;
    }
    assert.deepEqual(game.stats, { ...start, 민첩성: 240, 정확도: 180 });
    assert.deepEqual(new Set(game.trained), new Set(["민첩성", "정확도"]));
    assert.equal(game.trained.length, 90);
    assert.ok(!game.sent.some((x) => /출금|매각/.test(x)));
  }
});

test("동전 대기 중에도 식사하러 복귀하고 채팅이 이유를 알려준다", () => {
  const game = world();
  const hungry = game.assess(Date.now(), { fullness: 30 });
  assert.equal(hungry.goal, undefined);
  assert.equal(hungry.view.ready, true);
  assert.equal(hungry.view.reason, "회차 완료 후 식사");
  const { view } = game.assess(Date.now());
  const reply = direct(
    { ...view, at: Date.now(), phase: "사냥 중", active: true, region: "산촌" },
    "왜 아직 수련하러 안가?",
  );
  assert.match(reply, /동전 부족 · 120분 뒤부터 .*복귀합니다/);
});

const times = (game, name) => game.trained.filter((x) => x === name).length;

test("다리힘과 오행술을 먼저 채우고, 40회 상한 뒤에는 다음 방문에서 잇는다", async () => {
  const game = world({
    stats: behind,
    skill: 40,
    xp: 1_000_000_000,
    coins: 100_000_000,
  });
  const { goal, view } = game.assess();
  assert.deepEqual(goal, { 다리힘: 130, 오행술: 120 });
  assert.equal(view.targets.민첩성, 240);
  assert.equal(view.targets.오행술, 120);
  assert.match(view.reason, /다리힘·오행술 먼저/);

  // 경험치와 동전이 남아도 민첩성은 올리지 않는다.
  assert.equal(await game.visit(), 80);
  assert.equal(game.stats.다리힘, 130);
  assert.equal(game.skill, 80);
  assert.equal(times(game, "민첩성"), 0);

  // 능력치 목표는 찼고 오행술만 모자라도 다시 간다.
  assert.deepEqual(game.assess().goal, goal);
  assert.equal(await game.visit(), 40);
  assert.equal(game.skill, 120);
  assert.equal(times(game, "오행술"), 80);
  assert.equal(times(game, "민첩성"), 0);

  // 둘 다 채운 다음 방문부터 민첩성을 올리고 두 목표는 유지한다.
  assert.equal(game.assess().view.focus, null);
  assert.equal(await game.visit(), 23);
  assert.deepEqual(game.stats, { ...behind, 민첩성: 240, 다리힘: 130 });
  assert.equal(game.skill, 120);
  assert.equal(game.assess().goal, undefined);
});

test("묘지 한 바퀴의 경험치로도 오행술까지 올린다", async () => {
  const game = world({
    stats: behind,
    skill: 40,
    xp: 8_800_000,
    coins: 11_990_000,
  });
  assert.equal(await game.visit(), 80);
  game.xp += 8_800_000;
  assert.equal(await game.visit(), 40);
  assert.deepEqual([game.stats.다리힘, game.skill], [130, 120]);
  assert.equal(times(game, "민첩성"), 0);
});

test("오행술을 모르면 민첩성을 보류하고 주술학원에서 확인한다", async () => {
  for (const skill of [40, 120]) {
    const game = world({ skill, known: false, coins: 100_000_000 });
    const { goal, view } = game.assess();
    assert.deepEqual(goal, { 다리힘: 130, 오행술: 120 });
    assert.equal(view.skill, undefined);
    assert.match(view.reason, /오행술 확인 필요/);
    assert.equal(await game.visit(), skill === 40 ? 40 : 0);
    assert.ok(game.lastTrip.includes("주술학원"));
    assert.equal(times(game, "민첩성"), 0);
    assert.equal(game.assess().view.skill, skill === 40 ? 80 : 120);
    // 이미 채운 것을 확인했으면 다음 방문부터 민첩성으로 이어 간다.
    assert.equal(game.assess().goal.민첩성, skill === 40 ? undefined : 240);
  }
});

test("오행술 동전만 모자라도 매 회차 가지 않고 2시간 쉰다", async () => {
  const game = world({ skill: 60, coins: 1200 });
  assert.ok(game.assess().goal);
  assert.equal(await game.visit(), 0);
  assert.ok(Number.isFinite(game.shortAt));
  assert.equal(game.assess().view.coinWait, true);
  game.shortAt -= 2 * hour;
  game.spirit = 10_000_000;
  assert.equal(await game.visit(), 40);
  assert.equal(game.shortAt, undefined);
});

test("채팅이 먼저 올리는 목표와 오행술을 알려준다", () => {
  const ask = (game, question) =>
    direct(
      {
        ...game.assess().view,
        at: Date.now(),
        phase: "사냥 중",
        active: true,
        mountain: { damage: 39000, reason: "" },
      },
      question,
    );
  const game = world({ stats: behind, skill: 40 });
  assert.match(ask(game, "수련 목표"), /민첩성 217 \/ 240.*다리힘 90 \/ 130 · 오행술 40 \/ 120 · 십이지신술 31 \/ 31\n다리힘과 오행술을 먼저/);
  assert.match(ask(game, "오행술"), /오행술 40 \/ 목표 120/);
  assert.match(ask(world({ known: false }), "수련 목표"), /오행술 미확인 \/ 120/);
  assert.doesNotMatch(ask(world(), "수련 목표"), /먼저/);
});

test("묘지 주 사냥 회차 사이에 다리힘과 오행술만 올린다", () => {
  const skill = (value) => ({ 오행술: { value, cost: 1000, coins: 100 } });
  const start = { stats: behind, skill: 40 };
  for (const prices of [skill(40), {}]) {
    const r = runAgent(
      { minutes: 110, world: { start } },
      { trial: "2", hunt: "1", prices },
    );
    const lessons = r.sent.filter((x) => x.endsWith(" 수련"));
    const first = lessons.slice(0, 80);
    assert.deepEqual(
      first,
      [...Array(40).fill("다리힘 수련"), ...Array(40).fill("오행술 수련")],
      r.out,
    );
  }
});

// 2026-12-18 실서버: 레벨 129, 힘 20, 십이지신술 0. 나머지 목표는 채웠다.
const now = { 힘: 20, 민첩성: 240, 지능: 220, 정확도: 180, 인내: 100, 다리힘: 130 };

test("레벨은 여섯 능력치 합으로 계산하고 힘 24를 채우면 130이 된다", () => {
  assert.equal(levelOf(now), 129);
  assert.equal(levelOf({ ...now, 힘: 23 }), 129);
  assert.equal(levelOf({ ...now, 힘: 24 }), 130);
  assert.equal(levelOf({ ...now, 힘: undefined }), undefined);
  assert.deepEqual(levelPlan(now), { now: 129, goal: 130 });
});

test("힘 24와 십이지신술 31을 채우러 가서 체질개선소와 주술학원 수련장에서 올린다", async () => {
  const game = world({
    stats: now,
    zodiac: 0,
    xp: 1_000_000_000,
    coins: 100_000_000,
  });
  const { goal, view } = game.assess();
  assert.equal(goal.힘, 24);
  assert.equal(goal.십이지신술, 31);
  assert.deepEqual(view.levels, { now: 129, goal: 130 });
  assert.equal(await game.visit(), 35);
  assert.equal(game.stats.힘, 24);
  assert.equal(game.zodiac, 31);
  assert.deepEqual(game.trained, [
    ...Array(4).fill("힘"),
    ...Array(31).fill("십이지신술"),
  ]);
  // 힘은 체질개선소 수련도를 본 뒤, 십이지신술은 주술학원 수련도를 본 뒤 올린다.
  const trip = game.lastTrip;
  assert.ok(trip.indexOf("힘 수련") > trip.indexOf("체질개선소"));
  assert.ok(trip.indexOf("십이지신술 수련") > trip.indexOf("주술학원"));
  const after = game.assess();
  assert.equal(after.goal, undefined);
  assert.equal(after.view.reason, "수련 목표 달성");
  assert.deepEqual(after.view.levels, { now: 130, goal: 130 });
});

test("십이지신술을 모르면 채우지 못한 것으로 보고 수련장에서 확인한다", () => {
  const game = world({ stats: { ...now, 힘: 24 } });
  const prices = { 오행술: { value: 120 } };
  const view = assessment(
    {
      gameStatus: {
        state: "ok",
        latest: {
          name: "전산학과",
          observedAt: new Date().toISOString(),
          experience: game.xp,
          level: 130,
          fullness: 80,
          hp: { current: 100, max: 100 },
          movement: { current: 100 },
          stats: Object.fromEntries(
            Object.entries(fields).map(([k, v]) => [v, game.stats[k]]),
          ),
        },
      },
    },
    50000,
    prices,
  );
  assert.equal(view.goal.십이지신술, 31);
  assert.notEqual(view.view.reason, "수련 목표 달성");
});

test("채팅이 레벨 계산과 목표 레벨, 십이지신술을 알려준다", () => {
  const game = world({ stats: now, zodiac: 0 });
  const view = { ...game.assess().view, at: Date.now(), phase: "사냥 중", active: true, level: 129 };
  assert.match(direct(view, "레벨"), /레벨 129입니다.*지금 계산 129.*레벨 130이 됩니다/);
  assert.match(direct(view, "수련 목표"), /^현재 수치와 목표입니다\.\n힘 20 \/ 24 · .*십이지신술 0 \/ 31/);
});

// 십이지번을 사러 가는 모의 게임. 방은 실서버 형식을 흉내 낸 것이고 성구점 배치는 가정이다.
function shop({ items = "", weight = "555080/593000", volume = "555400/573000", hall = "잡화점 성구점", refuse } = {}) {
  const sent = [];
  let bag = items;
  const rooms = {
    승강기: "갈수 있는 곳은 2층 5층 3층 지하1층 옥상 1층 6층 4층 지하2층 이다\n",
    "3층": "갈수 있는 곳은 승강기 카톨릭학원 이다\n",
    동: `갈수 있는 곳은 ${hall} 이다\n`,
    성구점: "\t성구점\n갈수 있는 곳은 밖 이다\n",
    밖: `갈수 있는 곳은 ${hall} 이다\n`,
    서: "갈수 있는 곳은 승강기 카톨릭학원 이다\n",
    "1층": "갈수 있는 곳은 승강기 시작점 게시판 이다\n",
  };
  const send = async (cmd, re) => {
    sent.push(cmd);
    let reply;
    if (cmd === "소지품")
      reply = `${bag}\n물품의 무게: ${weight}\n       부피: ${volume}\n`;
    else if (cmd === "십이지번 구입" && refuse) reply = refuse;
    else if (cmd === "십이지번 구입") {
      bag += "\n십이지번";
      reply = "십이지번을 샀습니다.";
    } else if (cmd === "십이지번 착용") reply = "십이지번을 착용했습니다.";
    else reply = rooms[cmd] ?? "모르는 명령";
    reply += "[2860,5800,1180]";
    assert.match(reply, re, cmd);
    return reply;
  };
  const walk = async (path) => {
    let reply;
    for (const [cmd, re] of path) reply = await send(cmd, re);
    return reply;
  };
  return { sent, send, walk };
}

test("소지품 무게와 부피의 남은 몫을 실서버 형식에서 읽는다", () => {
  assert.deepEqual(
    bagRoom("물품의 무게: 555080/593000\n       부피: 555400/573000\n"),
    { weight: 37920, volume: 17600 },
  );
  assert.equal(bagRoom("물품의 무게"), null);
});

test("십이지번이 없고 여유가 있으면 3층 성구점에서 사서 광장으로 돌아오고, 광장에서는 입지 않는다", async () => {
  const s = shop();
  const result = await equipBanner(s.send, s.walk);
  assert.equal(result.state, "준비됨");
  assert.equal(result.bought, true);
  assert.deepEqual(s.sent, [
    "소지품",
    "승강기",
    "3층",
    "동",
    "성구점",
    "십이지번 구입",
    "소지품",
    "밖",
    "서",
    "승강기",
    "1층",
  ]);
  assert.ok(!s.sent.some((x) => /엑토스탭/.test(x)));
});

test("이미 있으면 사지 않고 준비됨으로 둔다(착용은 광장을 벗어난 뒤)", async () => {
  const s = shop({ items: "1개의 십이지번" });
  assert.equal((await equipBanner(s.send, s.walk)).state, "준비됨");
  assert.deepEqual(s.sent, ["소지품"]);
});

test("실서버 구입 응답이면 소지품에 보이지 않아도 산 것으로 본다", async () => {
  // 2026-12-19 전산학과: 이 응답을 받고도 "십이지번 구입 미확인"으로 75분 보류했다.
  const said = "주인이 당신에게 십이지번을 주었습니다.\n당신은 십이지번을 구입했습니다.";
  const s = shop({ refuse: said });
  const result = await equipBanner(s.send, s.walk);
  assert.equal(result.state, "준비됨");
  assert.equal(result.bought, true);
  assert.equal(result.reason, "구입 응답 확인 · 소지품에는 보이지 않음");
  // 지난 "구입 미확인" 보류는 다시 사지 않고 소지품과 그때의 구입 응답만 다시 본다.
  const again = shop();
  const old = { state: "보류", reason: "십이지번 구입 미확인", reply: said, tries: 2 };
  assert.equal(bannerWait(old, Date.now()), 0);
  const checked = await equipBanner(again.send, again.walk, { recheck: old });
  assert.equal(checked.state, "준비됨");
  assert.deepEqual(again.sent, ["소지품"]);
  const unclear = shop();
  const other = await equipBanner(unclear.send, unclear.walk, { recheck: { ...old, reply: "" } });
  assert.equal(other.state, "보류");
  assert.equal(other.reason, "구입 뒤 소지품에서 십이지번 확인 못함");
  assert.deepEqual(unclear.sent, ["소지품"]);
  // 그 뒤의 보류는 보통처럼 30분부터 기다린다.
  assert(bannerWait({ at: Date.now(), ...other, tries: 2 }) > 0);
});

test("소지품에 없어도 입고 있다는 기록(오번 성공)이 있으면 사지 않는다", async () => {
  const s = shop();
  const result = await equipBanner(s.send, s.walk, { worn: true });
  assert.equal(result.state, "준비됨");
  assert.equal(result.worn, true);
  assert.deepEqual(s.sent, ["소지품"]);
});

test("사지 못하면 구입 응답 원문을 이유에 남기고 광장으로 돌아온다", async () => {
  const s = shop({ refuse: "주인 : 돈이 모자라는군요." });
  const result = await equipBanner(s.send, s.walk);
  assert.equal(result.state, "보류");
  assert.equal(result.reason, "십이지번 구입 미확인 · 응답: 주인 : 돈이 모자라는군요.");
  assert.deepEqual(s.sent.slice(-4), ["밖", "서", "승강기", "1층"]);
});

test("소지품 여유가 모자라거나 성구점이 안 보이면 사지 않고 이유를 남긴다", async () => {
  const full = shop({ weight: `${593000 - bannerRoom + 1}/593000` });
  const result = await equipBanner(full.send, full.walk);
  assert.equal(result.state, "보류");
  assert.match(result.reason, /소지품 여유 부족 · 무게 9999/);
  assert.deepEqual(full.sent, ["소지품"]);

  const lost = shop({ hall: "잡화점 꽃집" });
  const other = await equipBanner(lost.send, lost.walk);
  assert.equal(other.reason, "3층 동쪽 방에 성구점 출구 없음");
  assert.ok(!lost.sent.includes("십이지번 구입"));
  assert.deepEqual(lost.sent.slice(-3), ["서", "승강기", "1층"]);
});
