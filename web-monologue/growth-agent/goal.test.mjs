import test from "node:test";
import assert from "node:assert/strict";
import { assessment, cycle } from "./growth.mjs";
import { direct } from "./chat.mjs";

const hour = 3_600_000;
const fields = {
  민첩성: "agility",
  지능: "intelligence",
  인내: "endurance",
  정확도: "accuracy",
  다리힘: "legStrength",
};
// 직전 최종 목표를 마친 2026-12-17 실서버의 능력치.
const start = { 민첩성: 180, 지능: 220, 정확도: 150, 인내: 100, 다리힘: 90 };
// 150, 180, 220의 실측 비용을 잇는 곡선. 한 단계에 약 4.7%씩 늘어난다.
const cost = (v) => Math.round(359030 * (1432255 / 359030) ** ((v - 150) / 30));

// 명령에 따라 상태가 바뀌는 모의 게임. 방 이동은 기대 응답을 모두 만족시킨다.
function world({
  coins = 17152,
  spirit = 0,
  xp = 64_420_000,
  stats = start,
} = {}) {
  const game = {
    stats: { ...stats },
    coins,
    spirit,
    xp,
    trained: [],
    sent: [],
  };
  const line = (k, v) => `${k} : ${v} ${cost(v)} ${Math.floor(cost(v) / 10)}\n`;
  const rooms =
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
    } else if (cmd === "소지품")
      reply = `영 기 : ${game.spirit}\n${game.coins}개의 동전\n물품의 무게`;
    else if (cmd === "수련도")
      reply =
        `당신이 가진 경험치 : ${game.xp}\n` +
        Object.entries(game.stats)
          .map((x) => line(...x))
          .join("") +
        "오행술 : 40 5000 500\n부적술 : 0 1000 100\n";
    else if (name !== cmd) {
      const value = game.stats[name]++;
      game.xp -= cost(value);
      game.coins -= Math.floor(cost(value) / 10);
      game.trained.push(name);
      reply = `${name}을 수련하였습니다`;
    }
    assert.match(reply, re);
    return reply;
  };
  let prices = {};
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
    다리힘: 90,
  });
  assert.equal(view.targets, goal);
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
  assert.equal(view.reason, "능력치 목표 달성");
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
    assert.ok(!game.sent.some((x) => /출금|매각|은행/.test(x)));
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
