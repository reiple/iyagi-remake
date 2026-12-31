import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { graveyard, summit, village, witch, zones } from "./routes.mjs";
import * as map from "./witch-map.mjs";
import { ownList, ownNames, readView } from "./nest-lap.mjs";
import { runAgent } from "./agent.fixture.mjs";
import { build, world } from "./graveyard.fixture.mjs";
import { direct } from "./chat.mjs";
import { lapGaps, notMob, recordWitch, recoverable, track, unlit, witchDue, witchView } from "./trial.mjs";

const source = fs.readFileSync(new URL("../OLD-UTF8/" + witch, import.meta.url), "utf8");
const bundles = [...source.matchAll(/방목록\[\d+\] = "([^"]+)"/g)].map((m) =>
  m[1].split("|").filter((x) => x !== ":"),
);
const isMove = (cmd) => /^(?:동|서|남|북|서양이동|샛길|마녀촌)$/.test(cmd);
const count = (list, cmd) => list.filter((x) => x === cmd).length;

test("마녀촌 길은 원본 방목록과 같고 한 바퀴는 118방에서 몹을 찾는다", () => {
  assert.equal(bundles.length, 130);
  assert.deepEqual(zones[witch].outward, bundles.slice(0, 12).flat());
  assert.deepEqual(zones[witch].bundles, bundles.slice(12));
  // 방목록[24]의 ":" 하나만 이동이 아니어서 뺐다.
  assert.equal(source.match(/\|:"/g).length, 1);
  assert.deepEqual([map.west, map.gate, map.end], [2, 24, 24 + 226]);
  assert.equal(Object.keys(map.stops).length, 118);
  assert.equal(map.stops[map.gate + 2], 1);
  assert.equal(map.stops[map.end], 118);
  assert.deepEqual([map.reached(map.gate), map.reached(map.gate + 2), map.reached(map.end)], [0, 1, 118]);
  // 원본 길을 격자로 따라가면 끝 방이 마녀촌 첫 방 자리다(되돌이방번호 12).
  let x = 0,
    y = 0;
  for (const dir of zones[witch].loop) {
    x += (dir === "동") - (dir === "서");
    y += (dir === "북") - (dir === "남");
  }
  assert.deepEqual([x, y], [0, 0]);
});

test("좀비·흑마법사에는 삼매신수를 쓰고, 모르는 몹과 하급악마는 공격 대상에서 뺀다", () => {
  assert.deepEqual(map.mobList(""), map.mobs);
  assert.deepEqual(map.mobList("마녀, 하급악마 해골병사 bad"), [
    ...map.mobs,
    "마녀",
    "해골병사",
  ]);
  assert.equal(map.skillFor(["마녀", "흑마법사"]), "삼매신수");
  assert.equal(map.skillFor(["마녀"]), "멸겁화");
  const view = readView(
    "<<  마녀촌 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n좀비가 있다.\n하급악마가 있다.\n[1,2,3]",
    map.mobList("하급악마"),
  );
  assert.deepEqual(view.found, ["좀비"]);
  assert.deepEqual(view.strange, ["하급악마가 있다."]);
  // 벌레둥지는 지금처럼 읽는다.
  assert.equal(readView("<<  벌레둥지 >>\n출구는 북 쪽\n거대개미가 있다.\n[1,2,3]").mob, true);
});

// 2026-12-19 실서버의 방. 숲 방에는 제목 줄이 없다.
const wood = {
  침엽수림: "하늘을 찌를 듯 빽빽하게 솟아있는 침엽수림이다.",
  숲속: "울창하게 우거져 햇빛마저 들어오지 않는 숲 속이다.",
};
const keys = {
  0: "광 장/동 서 남 북/승강기 게시판",
  1: "광 장/동 서/치료소",
  2: "숲속의 공터/서/",
  3: wood.침엽수림 + "/동 서 남/",
  4: wood.숲속 + "/동 북/",
  5: wood.침엽수림 + "/동 남 북/",
};
const rooms = [
  { dir: "", key: keys[0] },
  { dir: "서", key: keys[1] },
  { dir: "서양이동", key: keys[2] },
  { dir: "서", key: keys[3] },
  { dir: "서", key: keys[4] },
  { dir: "북", key: keys[5] },
];

test("숲 방은 제목 줄이 없어 출구 바로 위의 설명 줄로 구분하고, 출구와 상태 줄로 도착을 확인한다", () => {
  const moved =
    "[2860,3950,640] 서양이동\n특수한 힘에 의하여 당신은 서양지역으로 옮겨 집니다.\n" +
    "<<  숲속의 공터 >>\n-O- 출구는 서 쪽으로 길게 이어져 있다.\n*한국전송기 *안내판\n" +
    "이반교수가 서 있다.\n[2860,3950,640] ";
  assert.equal(map.roomKeyOf(moved), keys[2]);
  // 앞 화면에 제목이 있어도 상태 줄 뒤의 제목 없는 방을 읽는다.
  const forest = moved + "서\n" + wood.침엽수림 + "\n-O- 출구는 동 서 남 쪽으로 길게 이어져 있다.\n[2860,3950,640] ";
  assert.equal(map.roomKeyOf(forest), keys[3]);
  assert.match(forest.slice(moved.length), map.arrival);
  assert.doesNotMatch("서\n" + wood.침엽수림 + "\n", map.arrival);
  const gate =
    "<<  마녀촌 입구 >>\n-O- 출구는 서 남 쪽으로 길게 이어져 있다.\n... 갈수 있는 곳은 마녀촌 이다.\n" +
    "마계의 대장군 숙요마장이 서 있다.\n[1,2,3]";
  assert.equal(map.roomKeyOf(gate), "마녀촌 입구/서 남/마녀촌");
  assert(map.matchesSeen(23, map.roomKeyOf(gate)));
  assert.deepEqual(map.shunned(gate), ["숙요마장"]);
  assert.equal(map.roomKeyOf("출구 없는 화면\n[1,2,3]"), null);
  // 실서버 광장 서쪽 방의 제목은 "광"과 "장" 사이가 탭이다. 공백과 탭은 하나로 맞춘다.
  const west = "<<  광\t장 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n... 갈수 있는 곳은 치료소 이다.\n[1,2,3]";
  assert.equal(map.roomKeyOf(west), keys[1]);
  assert(map.matchesSeen(1, "광\t장/동 서/치료소"));
  assert(map.matchesSeen(1, "광  \t 장/동 서/치료소"));
  assert(!map.matchesSeen(1, "광장/동 서/치료소"));
  // 제목 없는 방에서도 먼저 덤빈 몹과 물건을 가린다.
  const bite = readView(
    forest + "북\n당신을 보자, 흡혈박쥐가 갑자기 당신을 사정없이 공격한다!\n" + wood.숲속 +
      "\n-O- 출구는 동 남 쪽으로 길게 이어져 있다.\n흡혈박쥐가 있다.\n*안내판\n[1,2,3]",
    map.mobList(""),
  );
  assert.equal(bite.attacked, true);
  assert.deepEqual(bite.users, []);
});

test("확인된 길: 숲 방은 되짚고 숲속의 공터에서 한국이동, 마녀촌 입구부터는 걷지 않는다", () => {
  const learned = { keys: { ...keys }, links: [] };
  const best = new map.Chart(learned).home();
  assert.equal(best[1].dir, "동");
  assert.equal(best[2].dir, "한국이동");
  assert.deepEqual([best[5].dir, best[5].to], ["남", "4"]);
  assert.deepEqual([best[3].dir, best[3].to], ["동", "2"]);
  // 마녀촌 입구(23)의 남쪽은 22번이 아니라 숲으로 가는길(24)에서도 걸어갈 길이 없다.
  const inner = { keys: { ...learned.keys, 23: "마녀촌 입구/서 남/마녀촌", 24: "숲으로 가는길/동 북/숲" } };
  const far = new map.Chart(inner).home();
  assert.equal(far[23], undefined);
  assert.equal(far[24], undefined);
  assert.deepEqual(map.confirmed.links.at(-1), [24, "숲", 23]);
  // 한 방향 통로를 찾으면 그 이동만 빼고 되짚는다.
  const oneWay = { links: [], oneWay: [2] };
  assert.equal(new map.Chart(learned, {}, oneWay).home()[3], undefined);
  // 지금 방에 그 출구가 보이지 않으면 쓰지 않는다.
  const blind = { keys: { ...keys, 3: wood.침엽수림 + "/서 남/" }, links: [] };
  assert.equal(new map.Chart(blind).home()[3], undefined);
});

test("숲 방에서는 걸어서, 한국이동이 광장에 닿아도 돌아온 것으로 보고, 마녀촌 안에서는 오번을 알린다", async () => {
  const learned = { keys: {}, links: [] };
  const inside = [...rooms, { dir: "동", key: "숲 속/서 북/" }];
  const far = new map.Homeward(learned, map.Homeward.locate(inside.slice(0, 3), null, null));
  far.state.at = ["24"];
  assert.equal(far.walkable(), false);
  assert.throws(() => far.plan(), map.NeedRecall);
  map.learn(learned, rooms);
  for (const square of [true, false]) {
    const walk = new map.Homeward(learned, map.Homeward.locate(rooms, null, null));
    assert.equal(walk.walkable(), true);
    const sent = [];
    const answer = { 봐: keys[5], 남: keys[4], 한국이동: square ? keys[0] : keys[1] };
    let at = 4;
    const way = await walk.home(async (dir) => {
      sent.push(dir);
      if (dir === "동") return keys[at === 2 ? 0 : --at];
      return answer[dir];
    });
    assert.deepEqual(sent, ["봐", "남", "동", "동", "한국이동", ...(square ? [] : ["동"])]);
    assert.equal(walk.state.at[0], "0");
    assert.equal(way, "확인된 길");
  }
});

test("지나온 방을 남기고 실서버 기록이나 원본 길과 다르면 그 번호에서 멈춘다", () => {
  const learned = { keys: {}, links: [] };
  assert.equal(map.learn(learned, rooms), null);
  assert.equal(learned.keys[3], keys[3]);
  assert.equal(learned.keys[0], undefined);
  assert.equal(map.learn(learned, [...rooms.slice(0, 2), { dir: "서양이동", key: "다른 곳/서/" }]), 2);
  assert.equal(map.learn(learned, [rooms[0], { dir: "동", key: keys[1] }]), 1);
  assert.equal(map.learn(learned, [{ dir: "", key: "아무 방/동/" }]), 0);
  // 처음 가 보는 방이어도 실서버에서 본 출구와 다르면 멈춘다.
  const fresh = { keys: {}, links: [] };
  assert.equal(map.learn(fresh, [...rooms.slice(0, 3), { dir: "서", key: wood.침엽수림 + "/동 서/" }]), 3);
  map.forget(learned, 2);
  assert.deepEqual(Object.keys(learned.keys), ["1"]);
});

const stats = { 민첩성: 240, 정확도: 180, 레벨: 130 };
const ready = {
  missions: { "1-4": "완료" },
  banner: { state: "착용 명령 보냄" },
  prices: { 십이지신술: { value: 31 } },
  witch: {},
};
const view = (no, hunt, memory = ready, s = stats, now) =>
  witchView(no, hunt, memory, summit, s, now);

test("마녀촌은 진입 조건과 오번 준비를 확인하고, 시험은 번호마다 한 번, 주 사냥은 완주 뒤에만 한다", () => {
  assert.equal(view(0, 0).label, "꺼짐");
  assert.equal(witchDue(0, 0, ready, summit, stats), null);
  assert.equal(view(1, 0).label, "대기");
  assert.equal(witchDue(1, 0, ready, summit, stats), "witch");
  assert.equal(view(1, 0, ready, { ...stats, 레벨: 129 }).reason, "레벨 130");
  assert.equal(view(1, 0, ready, { ...stats, 민첩성: 239 }).reason, "민첩성 240");
  assert.match(view(1, 0, { ...ready, missions: {} }).reason, /임무 1-4/);
  // 십이지번 준비가 보류면 30분(실패마다 두 배, 최대 4시간) 동안 미루고, 그 뒤에는 광장에서 다시 본다.
  const shelf = (tries) => ({ ...ready, banner: { at: 0, state: "보류", tries } });
  assert.match(view(1, 0, shelf(), stats, 29 * 60_000).reason, /십이지번\(보류 · 1분 뒤 다시 확인\)/);
  assert.equal(view(1, 0, shelf(), stats, 30 * 60_000).label, "대기");
  assert.equal(view(1, 0, shelf(2), stats, 119 * 60_000).label, "조건 미달");
  assert.equal(view(1, 0, shelf(9), stats, 4 * 60 * 60_000).label, "대기");
  assert.equal(view(1, 0, { ...ready, banner: undefined }).label, "대기");
  assert.match(view(1, 0, { ...ready, prices: {} }).reason, /십이지신술 31/);
  assert.equal(witchView(1, 0, ready, village, stats).label, "조건 미달");
  const done = { ...ready, witch: { no: 1 } };
  assert.equal(view(1, 0, done).label, "시험 마침");
  assert.equal(view(1, 1, done).label, "시험 필요");
  assert.equal(witchDue(1, 1, done, summit, stats), null);
  const proven = { ...ready, witch: { no: 1, proof: { at: 0 } } };
  assert.equal(witchDue(1, 1, proven, summit, stats), "witchHunt");
  // 새 시험 번호가 먼저다.
  assert.equal(witchDue(2, 1, proven, summit, stats), "witch");
  const held = { ...ready, witch: { holdAt: 1000, holdReason: "십이지번 없음" } };
  assert.match(view(1, 0, held, stats, 2000).reason, /^십이지번 없음 · 30분/);
  assert.equal(witchDue(1, 0, held, summit, stats, 2000), null);
});

test("회차 결과를 쌓고 연달아 두 번 실패하면 번호를 바꿀 때까지 쓰지 않는다", () => {
  const book = {};
  const run = (more = {}, result = {}) => ({
    witch: "회차",
    hunt: true,
    ...more,
    result: {
      complete: true,
      home: true,
      returned: "오번",
      reason: null,
      minutes: 60,
      totalMinutes: 62,
      xp: 1_000_000,
      xpPerHour: 1_000_000,
      kills: 100,
      dodged: 0,
      strange: [],
      lowHp: 2000,
      maxHp: 2860,
      endedAt: 1,
      ...result,
    },
  });
  recordWitch(book, run({ witch: 1, hunt: false }), 0, 10);
  assert.deepEqual(book.proof, { at: 10, no: 1, hunt: false });
  assert.equal(book.result.no, 1);
  recordWitch(book, run({ fault: true }, { complete: false, reason: "체력 저하" }), 1, 20);
  assert.equal(book.fails, 1);
  recordWitch(book, run(), 1, 30);
  assert.deepEqual([book.fails, book.laps], [0, 1]);
  for (const at of [40, 50])
    recordWitch(book, run({ fault: true }, { complete: false, reason: "체력 저하" }), 1, at);
  assert.equal(book.stopped, 1);
  assert.equal(view(0, 1, { ...ready, witch: book }).label, "중지");
  assert.deepEqual(book.total, { runs: 5, xp: 5_000_000, minutes: 300 });
  assert.equal(view(0, 1, { ...ready, witch: book }).rate, 1_000_000);
  assert.equal(book.runs[0].reason, "체력 저하");
});

const crowdedStop = "다른 사용자와 3곳 연속 겹침";
const darkStop = "어두운 방 · 호롱불·관솔불 없음";
const minute = 60_000;
const retryView = (book, now) => view(0, 1, { ...ready, witch: book }, stats, now);
const endHunt = (book, now, result, fault = true) => recordWitch(book, {
  hunt: true,
  witch: "회차",
  fault,
  result: { complete: false, home: true, returned: "오번", endedAt: now, ...result },
}, 1, now);

for (const reason of [crowdedStop, darkStop]) {
  test(`${reason} · 첫 중단은 15분 뒤 다시 출발한다`, () => {
    const now = 100 * minute;
    const book = { proof: {} };
    endHunt(book, now, { reason });
    assert.match(retryView(book, now).reason, /15분 뒤 다시 갑니다/);
    const due = (at) => witchDue(0, 1, { ...ready, witch: book }, summit, stats, at);
    assert.equal(due(now + 15 * minute - 1), null);
    assert.equal(due(now + 15 * minute), "witchHunt");
  });
}

test("두 짧은 대기 사유가 섞여 반복되면 60분을 쉬며 중지하지 않는다", () => {
  const book = { proof: {} };
  endHunt(book, 100 * minute, { reason: crowdedStop });
  for (const [at, reason] of [[115, darkStop], [175, crowdedStop]]) {
    endHunt(book, at * minute, { reason });
    assert.match(retryView(book, at * minute).reason, /60분 뒤 다시 갑니다/);
    assert.equal(retryView(book, (at + 60) * minute).label, "사용");
  }
  assert.equal(book.fails ?? 0, 0);
});

test("짧은 대기 사유가 위험 실패 사이에 있어도 중지하며 완주하면 초기화한다", () => {
  const book = { proof: {} };
  for (const [at, reason] of [[100, "체력 저하"], [160, crowdedStop], [175, "도망 · 체력 저하"]]) {
    endHunt(book, at * minute, { reason });
  }
  assert.equal(book.fails, 2);
  assert.equal(retryView(book, 175 * minute).label, "중지");

  const completed = { proof: {} };
  endHunt(completed, 100 * minute, { reason: "체력 저하" });
  endHunt(completed, 160 * minute, { reason: crowdedStop });
  endHunt(completed, 175 * minute, { complete: true }, false);
  assert.equal(completed.fails, 0);
  endHunt(completed, 180 * minute, { reason: darkStop });
  assert.match(retryView(completed, 180 * minute).reason, /15분 뒤 다시 갑니다/);
});

test("60분 보류와 중지 횟수는 기존 실패에 같은 기준을 적용한다", () => {
  const now = 100 * minute;
  for (const [result, fault, fails] of [
    [{ reason: crowdedStop, home: false }, true, 1],
    [{ reason: darkStop, returned: "치료소" }, true, 0],
    [{ reason: "길 잃음" }, true, 1],
    [{ reason: "어두운 방 · 관솔불 남은 횟수 없음" }, true, 0],
    [{ reason: crowdedStop + " 추가 정보" }, true, 1],
    [{ reason: null }, true, 1],
  ]) {
    const book = { proof: {} };
    endHunt(book, now, result, fault);
    assert.match(retryView(book, now).reason, /60분 뒤 다시 갑니다/, result.reason);
    assert.equal(book.fails ?? 0, fails, result.reason);
    assert.equal(retryView(book, now + 60 * minute).label, "사용", result.reason);
  }
  const old = { proof: {}, failedAt: now };
  assert.match(retryView(old, now).reason, /60분 뒤 다시 갑니다/);
});

// 26c0198의 recordWitch·witchView 결과. retryAt은 통합 화면에 추가한 표시용 값이다.
test("일반 회차 결과와 다음 출발 판정은 기준 커밋과 같다", () => {
  const now = 100 * minute;
  for (const [reason, home, returned, fault, retries, fails, wait] of [
    ["체력 저하", true, "오번", true, 0, 1, 60],
    [null, true, "오번", true, 0, 1, 60],
    [crowdedStop, false, null, true, 0, 1, 60],
    [darkStop, true, "치료소", true, 0, 0, 60],
    ["이동력 부족 · 50", true, "오번", true, 1, 0, 0],
    ["동 응답 없음 · 실행 여부 불명", true, "오번", true, 1, 0, 0],
    ["동 응답 확인 실패", true, "오번", true, 1, 0, 0],
    ["도망을 다시 보냄 · 현재 방 미확인", true, "오번", true, 1, 0, 0],
    ["접속 끊김", false, null, false, 0, 0, 0],
    ["수동 조작 감지", false, null, false, 0, 0, 0],
    ["접속이 바뀌어 위치 기록 무효", false, null, false, 0, 0, 0],
  ]) {
    const book = { proof: {} };
    const run = endHunt(book, now, { reason, home, returned, xp: null, minutes: 1 }, fault);
    const expectedRun = {
      at: now, hunt: true, complete: false, home, returned, reason, minutes: 1, xp: null,
      totalMinutes: undefined, xpPerHour: undefined, kills: undefined, dodged: undefined,
      strange: undefined, lowHp: undefined, maxHp: undefined,
      ...(retries && { retry: retries }),
    };
    assert.deepEqual(run, expectedRun, reason);
    assert.deepEqual(book, {
      proof: {}, runs: [expectedRun], total: { runs: 1, xp: 0, minutes: 0 }, retries,
      ...(wait && { failedAt: now }), ...(fails && { fails }),
    }, reason);
    const { retryAt, ...display } = retryView(book, now);
    assert.deepEqual(display, {
      on: true, hunt: true, label: wait ? "보류" : "사용", laps: 0, fails, rate: null,
      reason: wait ? "지난 회차 실패 · 60분 뒤 다시 갑니다." : "마녀촌에서 회차를 반복합니다.",
      total: { runs: 1, xp: 0, minutes: 0 }, runs: [expectedRun], result: null,
    }, reason);
  }
});

for (const [reason, home, fault] of [
  ["이동력 부족 · 50", true, true],
  ["동 응답 확인 실패", true, true],
  ["도망을 다시 보냄 · 현재 방 미확인", true, true],
  ["접속 끊김", false, false],
  ["수동 조작 감지", false, false],
  ["접속이 바뀌어 위치 기록 무효", false, false],
]) {
  test(`15분 뒤 출발한 회차의 지난 보류를 되살리지 않는다 (${reason})`, () => {
    const book = { proof: {} };
    endHunt(book, 100 * minute, { reason: crowdedStop });
    assert.equal(retryView(book, 115 * minute).label, "사용");
    endHunt(book, 120 * minute, { reason, home }, fault);
    assert.equal(book.failedAt, undefined);
    assert.equal(retryView(book, 120 * minute).label, "사용");
    endHunt(book, 125 * minute, { reason: darkStop });
    assert.match(retryView(book, 125 * minute).reason, /15분 뒤 다시 갑니다/);
  });
}

test("끊김이나 수동 조작은 이미 유효한 보류 시간을 연장하지 않는다", () => {
  for (const reason of ["접속 끊김", "수동 조작 감지", "접속이 바뀌어 위치 기록 무효"]) {
    const old = { proof: {}, failedAt: 100 * minute, fails: 1 };
    endHunt(old, 110 * minute, { reason, home: false }, false);
    assert.equal(old.failedAt, 100 * minute);
    assert.equal(old.fails, 1);
    assert.match(retryView(old, 110 * minute).reason, /50분 뒤 다시 갑니다/);

    const book = { proof: {} };
    endHunt(book, 100 * minute, { reason: crowdedStop });
    endHunt(book, 110 * minute, { reason, home: false }, false);
    assert.match(retryView(book, 110 * minute).reason, /5분 뒤 다시 갑니다/);
    assert.equal(retryView(book, 115 * minute).label, "사용");
  }
});

// 수련 목표를 모두 채우고 십이지번을 가진 캐릭터. 묘지 시험은 하지 않는다.
const go = (scenario = {}, extra = {}) =>
  runAgent(
    {
      minutes: 75,
      ...scenario,
      world: { ...scenario.world, start: { ownBanner: true, ...scenario.world?.start } },
    },
    { trial: "0", witch: "1", ...extra },
  );
// 광장에서 떠나기 직전 소지품을 본 명령의 위치. 십이지번은 광장에서 입지 않는다.
const depart = (sent) => sent.lastIndexOf("소지품", sent.indexOf("서양이동"));
// 마녀촌에 다녀온 명령. 떠나기 직전 소지품부터 첫 오번까지다.
const trip = (r) => {
  const from = depart(r.sent);
  return r.sent.slice(from, r.sent.indexOf("전산학과 오번", from) + 1);
};

let trialRun;
const proven = () => (trialRun ??= go());

test("시험: 서양이동으로 가서 118방을 돌고 오번으로 광장에 돌아와 결과를 남긴 뒤 하던 사냥을 잇는다", () => {
  const r = proven();
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  assert.equal(result.home, true);
  assert.equal(result.returned, "오번");
  assert.equal(result.kills, 118);
  assert.equal(result.xp, 1_180_000);
  assert(result.minutes > 0 && result.xpPerHour > 0);
  assert.deepEqual(result.mobs.toSorted(), ["좀비", "흑마법사"]);
  // 원본 길을 빠짐없이 그대로 갔다.
  const moves = trip(r).filter(isMove);
  assert.deepEqual(moves, map.route);
  // 원본처럼 118방에서만 몹을 찾고 좀비·흑마법사에는 삼매신수를 썼다.
  assert.equal(count(trip(r), "귀신 쳐"), 118);
  assert.equal(count(trip(r), "삼매신수"), 118);
  assert.equal(count(trip(r), "멸겁화"), 0);
  assert.equal(count(r.sent, "전산학과 오번"), 1);
  // 소지품에 먹을 것이 없어 더블백을 확인하고(이 캐릭터는 더블백이 없다) 식당가에서 채운 뒤 떠났다.
  // 광장에서는 착용이 거절되므로 서양이동 뒤 숲속의 공터에서 입었다.
  const stocked = r.sent.slice(0, depart(r.sent));
  assert(stocked.indexOf("더블백 속봐") < stocked.indexOf("불갈비 구입"), stocked.join(","));
  assert.equal(count(stocked, "불갈비 구입"), 25);
  const west = r.sent.indexOf("서양이동");
  assert.equal(r.sent.indexOf("십이지번 착용"), west + 2, r.sent.slice(west, west + 5).join(","));
  assert.equal(r.memory.banner.state, "착용함");
  assert.match(r.memory.banner.reply, /당신은 십이지번을 착용합니다/);
  // 시험 기록과 주 사냥에 쓸 완주 확인.
  const book = r.memory.witch;
  assert.equal(book.no, 1);
  assert.equal(book.proof.no, 1);
  assert.equal(book.result.complete, true);
  assert.equal(book.runs.length, 1);
  assert.equal(book.keys[map.gate] !== undefined, true);
  assert.equal(book.stranded, undefined);
  assert.match(r.out, /마녀촌 시험 결과 \{/);
  assert.match(r.out, /마녀촌 한 바퀴 완료 · 광장 복귀 확인\(오번\) · 사냥 [\d.]+분 · 경험치 1,180,000/);
  // 끝나면 산촌 사냥으로 돌아간다.
  assert.equal(r.runs.at(-1)[0], summit);
  assert.equal(r.snapshot.witch.label, "시험 마침");
  assert.match(direct(r.snapshot, "마녀촌 결과는?"), /마녀촌 · 시험 마침.*마지막 시험 한 바퀴 완료 · 광장 복귀\(오번\) · 처치 118마리/);
  // 명령은 350ms보다 촘촘하게 나가지 않는다.
  for (let i = 1; i < r.timeline.length; i++)
    assert(r.timeline[i][0] - r.timeline[i - 1][0] >= 350);
});

test("켜지 않으면 지금과 같이 마녀촌에 가지 않는다", () => {
  const r = go({ minutes: 30 }, { witch: "0" });
  assert(!r.sent.includes("서양이동"), r.out);
  assert(!r.sent.includes("십이지번 착용"));
  assert.equal(r.snapshot.witch.label, "꺼짐");
  assert.equal(r.memory.witch.runs, undefined);
  const compose = fs.readFileSync(new URL("./compose.yaml", import.meta.url), "utf8");
  assert.match(compose, /WITCH_TRIAL: "\$\{WITCH_TRIAL:-0\}"/);
  assert.match(compose, /WITCH_HUNT: "\$\{WITCH_HUNT:-0\}"/);
  const docker = fs.readFileSync(new URL("./Dockerfile", import.meta.url), "utf8");
  assert.match(docker, /witch-map\.mjs/);
  // 완주 확인 없이 주 사냥만 켜도 가지 않는다.
  const unproven = go({ minutes: 30 }, { witch: "0", witchHunt: "1" });
  assert(!unproven.sent.includes("서양이동"), unproven.out);
  assert.equal(unproven.snapshot.witch.label, "시험 필요");
});

test("주 사냥: 완주를 확인한 뒤에는 묘지 대신 마녀촌 회차를 반복한다", () => {
  const r = runAgent(
    { minutes: 200, world: { start: { ownBanner: true } } },
    { trial: "0", hunt: "1", witch: "1", witchHunt: "1", memory: proven().memory },
  );
  const book = r.memory.witch;
  assert(book.laps >= 2, r.out);
  assert.equal(book.fails ?? 0, 0);
  assert(book.runs.filter((x) => x.hunt && x.complete && x.home).length >= 2);
  assert(!r.runs.some(([name]) => name === graveyard), r.out);
  assert.match(r.out, /마녀촌 사냥 회차 시작/);
  assert.match(r.out, /마녀촌 회차 결과 \{/);
  assert.equal(r.snapshot.witch.hunt, true);
  assert(r.snapshot.witch.rate > 0);
  // 첫 회차에 숲속의 공터에서 입고, 입은 십이지번은 소지품에 나오지 않아 다음 회차부터는 입은
  // 것으로 보고 떠난다.
  assert.equal(count(r.sent, "십이지번 착용"), 1);
  assert.match(r.out, /소지품에 십이지번 없음 · 착용 중으로 보고 출발/);
});

test("모르는 몹, 하급악마, 숙요마장은 치지 않고 지나가며, WITCH_MOBS로 더한 몹은 멸겁화로 잡는다", () => {
  const world = {
    witchMobs: { "마녀촌 1,1": "마녀", "마녀촌 1,2": "하급악마", "마녀촌 0,3": "숙요마장" },
  };
  const skip = go({ world });
  const result = skip.memory.trial.result;
  assert.equal(result.complete, true, skip.out);
  assert.equal(result.kills, 115);
  assert.equal(result.dodged, 3);
  // 방에서 본 모르는 줄과 공격 금지 표시를 남긴다. 공격 금지 이름의 방 줄은 이미 알아 뺀다.
  assert.deepEqual(result.strange, [
    "마녀가 있다.",
    "하급악마 · 공격 금지",
    "숙요마장 · 공격 금지",
  ]);
  // WITCH_MOBS에 넣어도 하급악마와 숙요마장에게는 공격 명령을 보내지 않는다.
  const added = go({ world }, { witchMobs: "마녀,하급악마,숙요마장" });
  const more = added.memory.trial.result;
  assert.equal(more.kills, 116, added.out);
  assert.equal(more.dodged, 2);
  assert.deepEqual(more.strange, ["하급악마 · 공격 금지", "숙요마장 · 공격 금지"]);
  assert(count(trip(added), "멸겁화") >= 1);
  for (const r of [skip, added]) {
    const struck = r.saved.game.struck;
    assert(struck.includes("마녀촌 1,1") === (r === added));
    for (const room of ["마녀촌 1,2", "마녀촌 0,3", "마녀촌 입구"]) assert(!struck.includes(room), room);
  }
});

test("마녀촌 입구의 숙요마장은 치지 않고, 숲 방에서 먼저 덤빈 몹은 잡고 지나간다", () => {
  const r = go({ world: { forestBite: 18 } });
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  // 마녀촌 안 118마리와, 숲 방 18번에서 덤빈 흡혈박쥐를 멸겁화로 잡았다.
  assert.equal(result.kills, 119);
  const sent = trip(r);
  assert(count(sent.slice(0, sent.indexOf("샛길")), "멸겁화") >= 1, sent.join(","));
  assert(!r.saved.game.struck.includes("마녀촌 입구"));
  // 가는 길은 실서버에서 본 방과 같아 그대로 남았다.
  const keys = r.memory.witch.keys;
  for (const n of [1, 2, 3, 12, 22, 23, 24, 25]) assert(map.matchesSeen(n, keys[n]), n + " " + keys[n]);
  assert.equal(keys[23], "마녀촌 입구/서 남/마녀촌");
  assert.equal(keys[12], "나지막한 동산 같은 바위언덕이다./남 북/");
});

test("체력이 절반 아래로 떨어지면 새로 공격하지 않고 오번으로 돌아오며 주 사냥이면 실패로 센다", () => {
  const r = runAgent(
    { minutes: 75, world: { witchHurtAt: 30, start: { ownBanner: true } } },
    { trial: "0", witch: "1", witchHunt: "1", memory: proven().memory },
  );
  const run = r.memory.witch.runs[0];
  assert.equal(run.hunt, true, r.out);
  assert.equal(run.complete, false);
  assert.equal(run.home, true);
  assert.equal(run.returned, "오번");
  assert.match(run.reason, /^체력 저하 · 1200 < 1430/);
  assert.equal(r.memory.witch.fails, 1);
  assert(run.kills < 30);
  // 체력이 떨어진 뒤로는 공격하지 않았다.
  const sent = trip(r);
  assert.equal(sent.at(-1), "전산학과 오번");
  // 마녀촌으로 들어간 이동부터 30번째 이동에서 체력이 떨어졌다.
  const moves = sent.filter(isMove).length;
  assert.equal(moves, map.gate - 1 + 30);
  const hurt = sent.findLastIndex(isMove);
  assert(!sent.slice(hurt).includes("귀신 쳐"), sent.slice(hurt).join(","));
});

test("숲 방에서 멈추면 숲을 되짚고 숲속의 공터에서 한국이동으로 걸어 돌아온다", () => {
  // 한국이동의 응답은 확인하지 못했다. 한 줄뿐이든 방 화면까지 오든 돌아온다.
  for (const [koreaTo, koreaView] of [[undefined, false], ["광장", false], [undefined, true]]) {
    const r = go({ minutes: 30, world: { roadHurtAt: 10, koreaTo, koreaView } });
    const result = r.memory.trial.result;
    assert.equal(result.complete, false, r.out);
    assert.match(result.reason, /^체력 저하/);
    assert.equal(result.home, true);
    assert.equal(result.returned, "확인된 길");
    assert(!r.sent.includes("전산학과 오번"), r.out);
    const from = r.sent.lastIndexOf("봐", r.sent.indexOf("한국이동"));
    const back = r.sent.slice(from + 1).filter((cmd) => /^(?:동|서|남|북|한국이동)$/.test(cmd));
    // 10번 방에서 3번 방까지 온 길을 되짚고 한국이동, 광장 서쪽 방에 닿았으면 동쪽으로 간다.
    const there = map.route.slice(2, 10).toReversed().map((dir) => ({ 동: "서", 서: "동", 남: "북", 북: "남" })[dir]);
    assert.deepEqual(back, [...there, "한국이동", ...(koreaTo ? [] : ["동"])]);
    assert.equal(r.room, "광장");
    // 한 줄뿐이면 봐로 도착한 방을 확인하고, 방 화면이 오면 바로 다음 이동을 한다.
    const korea = r.sent.indexOf("한국이동");
    assert.equal(r.sent[korea + 1], koreaView ? "동" : "봐", r.sent.slice(korea, korea + 3).join(","));
  }
});

test("서양이동은 방 화면 없이 한 줄로 답하므로 그 문구를 받고 봐로 숲속의 공터를 확인한다", () => {
  // 2026-12-19 실서버: "특수한 힘에 의하여 당신은 서양지역으로 옮겨 집니다." 뒤 상태 줄뿐이다.
  const game = world();
  game.state.at = "광장 서쪽";
  const reply = game.reply("서양이동");
  assert.match(reply, /^특수한 힘에 의하여 당신은 서양지역으로 옮겨 집니다\.\n/);
  assert.doesNotMatch(reply, /출구는|<</);
  assert.match(reply, map.moved);
  assert.equal(map.roomKeyOf(game.reply("봐")), "숲속의 공터/서/");
  const sent = trip(proven());
  const west = sent.indexOf("서양이동");
  // 숲속의 공터를 확인한 뒤 거기서 십이지번을 입는다.
  assert.deepEqual(sent.slice(west, west + 4), ["서양이동", "봐", "십이지번 착용", "서"]);
});

// 십이지번 준비가 보류로 남은 상태. 12/18 실서버에서 소지품이 가득 차 사지 못한 뒤 다시 보지 않았다.
function shelved(at) {
  const memory = structuredClone(proven().memory);
  memory.banner = { at, state: "보류", reason: "소지품 여유 부족 · 무게 0, 부피 0 남음 (각 10000 필요)" };
  return memory;
}
test("십이지번이 보류로 남아 있으면 30분 뒤 광장에서 다시 보고, 소지품에 있으면 착용만 하고 시험한다", () => {
  const r = go({}, { witch: "2", memory: shelved(0) });
  assert.equal(r.memory.banner.state, "착용함", r.out);
  assert.match(r.out, /십이지번 준비됨 · 소지품에 있음 · 광장을 벗어난 뒤 착용/);
  assert(!r.sent.includes("십이지번 구입"));
  assert.equal(r.memory.witch.no, 2);
  assert.equal(r.memory.trial.result.complete, true, r.out);
  // 방금 보류했으면 30분 동안은 다시 보지 않는다.
  const soon = go({ minutes: 20 }, { witch: "2", memory: shelved(Date.now()) });
  assert.equal(soon.memory.banner.state, "보류", soon.out);
  assert(!soon.sent.includes("서양이동"));
  assert.match(soon.snapshot.witch.reason, /십이지번/);
});

test("오번이 듣지 않으면 십이지번을 다시 입고 다시 부르며, 삼매신수를 모르면 멸겁화로 잡는다", () => {
  // 멸겁화는 정신력이 더 들어 회복을 더 기다린다.
  const r = go({ minutes: 150, world: { recallFail: 1, noAssist: true } });
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  assert.equal(result.home, true);
  assert.equal(result.kills, 118);
  assert.equal(count(r.sent, "삼매신수"), 1);
  assert(count(r.sent, "멸겁화") >= 118);
  const calls = r.sent.flatMap((cmd, n) => (cmd === "전산학과 오번" ? [n] : []));
  assert.equal(calls.length, 2);
  assert(r.sent.slice(calls[0], calls[1]).includes("십이지번 착용"), r.out);
  assert.match(r.out, /오번 뒤 광장 미확인/);
});

test("원본 길의 출구가 보이지 않으면 거기서 멈추고 오번으로 돌아온다", () => {
  const r = go({ minutes: 40, world: { witchSealed: "30 동" } });
  const result = r.memory.trial.result;
  assert.equal(result.complete, false, r.out);
  assert.match(result.reason, /^동 출구 없음/);
  assert.equal(result.home, true);
  assert.equal(result.returned, "오번");
  assert(result.minutes > 0);
  assert.equal(trip(r).filter(isMove).length, 30);
});

test("마녀촌을 먼저 다녀와도 묘지 시험 번호는 그대로라 묘지 시험도 한다", () => {
  const r = go({ minutes: 110 }, { trial: "1" });
  assert.equal(r.memory.witch.result?.complete, true, r.out);
  assert.equal(r.memory.graveyard.proof?.no, 1, r.out);
  assert.equal(r.memory.trial.no, 1);
});

test("비단뱀은 기본 공격 몹이고, 당신을 공격하는 모르는 몹이나 설명된 이름이 다시 들어온 줄은 사용자로 세지 않는다", () => {
  assert(map.mobList("").includes("비단뱀"));
  assert.deepEqual(map.mobList("하급악마,숙요마장"), map.mobs);
  const head = "<<  마녀촌 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n";
  const snake = readView(
    head + "징그럽게 또아리를 튼 채 비단뱀이 꿈틀거리고 있다.\n[1,2,3]",
    map.mobList(""),
  );
  assert.deepEqual([snake.found, snake.users, snake.strange], [["비단뱀"], [], []]);
  // 목록에 없는 몹.
  const names = ["좀비", "흑마법사"];
  const coil = readView(
    head + "징그럽게 또아리를 튼 채 비단뱀이 꿈틀거리고 있다.\n[1,2,3]\n비단뱀이 도착했습니다.",
    names,
  );
  assert.deepEqual(coil.users, []);
  assert.deepEqual(coil.strange, ["징그럽게 또아리를 튼 채 비단뱀이 꿈틀거리고 있다."]);
  const bite = readView(head + "비단뱀이 당신을 공격하고 있다!\n[1,2,3]", names);
  assert.deepEqual([bite.users, bite.attacked], [[], true]);
  // 사용자는 지금처럼 "서 있다"와 다른 대상을 공격하는 줄, 도착 줄로 본다.
  const people = readView(
    head + "순돌이가 서 있다.\n나비가 좀비를 공격하고 있다!\n[1,2,3]\n철수가 도착했습니다.",
    names,
  );
  assert.deepEqual(people.users, ["순돌이", "나비", "철수"]);
});

// 원본 길로 n번째 몹 찾는 방들의 이름.
const stopRooms = (count, from = 0) => {
  const { witchRooms } = build({});
  return Object.keys(map.stops)
    .map(Number)
    .sort((a, b) => a - b)
    .slice(from, from + count)
    .map((n) => witchRooms[n]);
};

test("마녀촌 몹 찾는 방에 모르는 몹이 잇달아 있어도 사용자 겹침으로 세지 않고, 모르는 줄은 중복 없이 모두 남긴다", () => {
  const visitors = {};
  const rooms = stopRooms(14);
  rooms.forEach((room, i) => {
    visitors[room] = `징그럽게 또아리를 튼 채 이무기${i % 12}가 꿈틀거리고 있다.`;
  });
  const r = go({ world: { visitors } });
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  assert.doesNotMatch(r.out, /연속 겹침/);
  assert.equal(result.dodged, 14);
  assert.deepEqual(
    result.strange,
    Array.from({ length: 12 }, (_, i) => `징그럽게 또아리를 튼 채 이무기${i}가 꿈틀거리고 있다.`),
  );
  for (const room of rooms) assert(!r.saved.game.struck.includes(room), room);
});

test("마녀촌에서도 다른 사용자와 세 곳 연속 겹치면 일찍 돌아온다", () => {
  const visitors = {};
  for (const room of stopRooms(3)) visitors[room] = "철수가 서 있다.";
  const r = go({ world: { visitors } });
  const result = r.memory.trial.result;
  assert.equal(result.reason, "다른 사용자와 3곳 연속 겹침", r.out);
  assert.equal(result.home, true);
});

test("마녀촌 주 사냥에서 겹쳐 복귀하면 실제 보류 시간을 로그에 남긴다", () => {
  const visitors = Object.fromEntries(stopRooms(3).map((room) => [room, "철수가 서 있다."]));
  const memory = { ...proven().memory, script: summit, agentStop: "manual-0" };
  const r = go({ minutes: 30, idle: { file: summit, trail: true }, world: { visitors } }, {
    witchHunt: "1", memory,
  });
  assert.equal(r.memory.witch.runs[0].reason, crowdedStop, r.out);
  assert.equal(r.memory.witch.runs[0].home, true);
  assert.match(r.out, /지난 회차 실패 · 15분 뒤 다시 갑니다/);
});

test("시험 4번의 몹을 공격 목록에 넣고, 몹이 주어인 줄과 그 회차에 싸운 몹은 사용자로 세지 않는다", () => {
  for (const name of ["독도마뱀", "흡혈박쥐", "거대쥐", "먹깨비", "검은염소"])
    assert(map.mobs.includes(name), name);
  for (const name of ["순돌이", "파랑새", "하급악마", "숙요마장"]) assert(!map.mobs.includes(name), name);
  const head = "<<  마녀촌 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n";
  const names = map.mobList("");
  const seen = readView(
    head +
      "독도마뱀이 기어다닌다.\n먹깨비가 날아 다닌다.\n파랑새가 작은 목소리로 지저귀고 있다.\n" +
      "8개의 천공의방열쇠\n구멍\n[1,2,3]\n검은염소가 도착 했습니다.",
    names,
  );
  assert.deepEqual(seen.found, ["독도마뱀", "먹깨비"]);
  assert.deepEqual(seen.users, []);
  // 물건과 출구 줄은 모르는 줄로 남기지 않는다.
  assert.deepEqual(seen.strange, ["파랑새가 작은 목소리로 지저귀고 있다."]);
  // 몹이 다른 대상을 치는 줄은 사용자가 아니다.
  const busy = readView(head + "흡혈박쥐가 순돌이를 공격하고 있다!\n[1,2,3]", names);
  assert.deepEqual(busy.users, []);
  // 목록에 없어도 그 회차에 싸운 몹이면 사용자가 아니다.
  const wolf = head + "늑대인간이 서 있다.\n[1,2,3]\n늑대인간이 도착 했습니다.";
  assert.deepEqual(readView(wolf, names, ["늑대인간"]).users, []);
  const user = readView(wolf, names);
  assert.deepEqual(user.users, ["늑대인간", "늑대인간"]);
  assert.deepEqual(user.userLines, ["늑대인간이 서 있다.", "늑대인간이 도착 했습니다."]);
});

test("사용자로 본 방을 떠나다 그 대상이 덤비면 겹침에서 빼고, 사용자로 본 줄은 결과에 남긴다", () => {
  const rooms = stopRooms(4);
  const visitors = {};
  const grabOnLeave = {};
  rooms.forEach((room, i) => {
    visitors[room] = `괴물${i}이 서 있다.`;
    if (i < 3) grabOnLeave[room] = `괴물${i}`;
  });
  const r = go({ world: { visitors, grabOnLeave } });
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  assert.doesNotMatch(r.out, /연속 겹침/);
  assert.match(r.out, /사용자로 본 대상이 먼저 덤빈 몹 · 사용자 겹침에서 뺌/);
  assert.match(r.out, /다른 사용자 확인 · 공격하지 않고 지나가기 · 괴물0이 서 있다\./);
  assert.deepEqual(result.users, rooms.map((_, i) => `괴물${i}이 서 있다.`));
  // 덤비지 않은 사용자는 지금처럼 세지만 한 곳뿐이다.
  assert.equal(r.memory.witch.result.users.length, 4);
});

test("시험 5번의 몹을 공격하고, 띄어 쓴 몹 이름과 몹 설명 문장은 사용자로 세지 않는다", () => {
  for (const name of ["흡혈늑대", "염소뮤탄트", "양뮤탄트", "뱀뮤탄트", "두꺼비뮤탄트", "헤드리스", "오크", "좀비"])
    assert(map.mobs.includes(name), name);
  for (const name of ["흑이무기", "흑마녀", "왕두꺼비", "순돌이", "파랑새", "하급악마", "숙요마장"])
    assert(!map.mobs.includes(name), name);
  const head = "<<  마녀촌 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n";
  const look = (line, after = "") => readView(head + line + "\n[1,2,3]\n" + after, map.mobList(""), map.passBy);
  const goat = look("검은 염소가 음산한 모습으로 서 있다.", "검은 염소가 도착 했습니다.");
  assert.deepEqual([goat.found, goat.users], [["검은염소"], []]);
  for (const line of [
    "동양인이면서 초빙되어 온 듯한 흑주술사가 서 있다.",
    "흑마녀가 서 있다.",
    "하얀 늑대가 서 있다.",
  ]) {
    const view = look(line);
    assert.deepEqual([view.users, view.strange], [[], [line]], line);
  }
  // 아는 몹도 띄어 쓰면 맞춘다. 사용자는 이름으로 시작하는 줄이다.
  assert.deepEqual(map.shunned("마계의 대장군 숙요 마장이 서 있다."), ["숙요마장"]);
  assert.deepEqual(look("나비가 서 있다.", "철수가 도착 했습니다.").users, ["나비", "철수"]);
  assert.deepEqual(readView(head + "[1,2,3]\n검은 염소가 도착 했습니다.", ["좀비"], ["검은염소"]).users, []);
});

test("마녀촌에 떠나기 전 소지품에 먹을 것이 없으면 더블백에서 꺼내 간다", () => {
  const r = go({ minutes: 20, world: { doubleBag: { 닭고기: 30 } } });
  const start = r.sent.indexOf("서양이동");
  assert(start > 0, r.out);
  assert(r.sent.slice(0, start).includes("더블백 닭고기 10 꺼내"), r.out);
});

test("마녀촌은 광장에서 정신력이 90% 찬 뒤에 떠난다", () => {
  const r = go({ minutes: 20, world: { start: { mp: 2800 } } });
  assert.match(r.out, /마녀촌 출발 전 광장에서 회복 대기 · 정신력 90%/, r.out);
  const start = r.sent.indexOf("서양이동");
  assert(start > 0, r.out);
});

test("가는 길에서 호롱불장수를 보면 소지품과 더블백에 호롱불이 없을 때 한 번 사고 결과를 남긴다", () => {
  const { witchRooms } = build({});
  const lampSeller = witchRooms[map.gate + 3];
  const r = go({ world: { lampSeller } });
  assert.equal(r.memory.trial.result.complete, true, r.out);
  assert.equal(count(r.sent, "호롱불 사"), 1, r.out);
  assert.equal(r.memory.lamp.has, true);
  assert.equal(r.memory.lamp.last.ok, true);
  assert.match(r.out, /호롱불장수에게서 호롱불 구입/);
  // 사기 전에 소지품과 더블백을 확인했다.
  const at = r.sent.indexOf("호롱불 사");
  assert.deepEqual(r.sent.slice(at - 2, at), ["소지품", "더블백 속봐"]);
  // 실패하면 응답 원문을 남기고, 같은 회차에 곧바로 되풀이하지 않는다.
  const poor = go({ world: { lampSeller, lampPoor: true } });
  assert.equal(count(poor.sent, "호롱불 사"), 1, poor.out);
  assert.equal(poor.memory.lamp.last.ok, false);
  assert.match(poor.memory.lamp.last.reply, /돈이 모자라는구려/);
  assert.match(poor.out, /호롱불 구입 실패 · [\s\S]*돈이 모자라는구려/);
  // 호롱불장수는 사용자도 몹도 아니다.
  assert.equal(poor.memory.trial.result.complete, true, poor.out);
  assert(map.passBy.includes("호롱불장수"));
});

test("호롱불장수의 외침이 섞여도 빈 소지품과 더블백을 확인하고 구입한다", () => {
  const { witchRooms } = build({});
  const world = { lampSeller: witchRooms[map.gate + 3], lampSellerChatter: true };
  const bought = go({ minutes: 20, world });
  const at = bought.sent.indexOf("호롱불 사");
  assert.equal(count(bought.sent, "호롱불 사"), 1);
  assert.deepEqual(bought.sent.slice(at - 2, at), ["소지품", "더블백 속봐"]);
  assert.equal(bought.memory.lamp.has, true);
  assert.equal(bought.memory.lamp.last.ok, true);

  const poor = go({ minutes: 20, world: { ...world, lampPoor: true } });
  assert.equal(count(poor.sent, "호롱불 사"), 1);
  assert.equal(poor.memory.lamp.last.ok, false);
  assert.equal(poor.memory.lamp.has ?? false, false);
});

test("호롱불장수의 외침이 섞여도 보유한 호롱불은 켜고 중복 구입하지 않는다", () => {
  const { witchRooms } = build({});
  const world = { lampSeller: witchRooms[map.gate + 3], lampSellerChatter: true };
  for (const lampItemLine of ["  호롱불 2개\r\n", "2개의\r\n 호롱불\r\n"]) {
    const carried = go({ minutes: 20, world: { ...world, start: { lamp: true }, lampItemLine } });
    const light = carried.sent.indexOf("호롱불켜");
    assert.deepEqual(carried.sent.slice(light, light + 3), ["호롱불켜", "호롱불 버려", "호롱불 가져"]);
    assert(light >= 0 && light < carried.sent.indexOf("서양이동"));
    assert.equal(count(carried.sent, "호롱불 사"), 0);
    assert.equal(carried.memory.lamp.has, true);
  }

  const stored = go({ minutes: 20, world: { ...world, doubleBag: { 호롱불: 1 } } });
  assert(stored.timeline.some(([, cmd, room]) => cmd === "더블백 속봐" && room === world.lampSeller));
  assert.equal(count(stored.sent, "호롱불 사"), 0);
  assert.equal(stored.memory.lamp.has, true);
});

test("상태 표시 바로 뒤의 호롱불장수 외침은 호롱불 보유나 구입 성공으로 세지 않는다", () => {
  const { witchRooms } = build({});
  const r = go({
    minutes: 20,
    world: { lampSeller: witchRooms[map.gate + 3], lampSellerChatter: "afterPrompt", lampPoor: true },
  });
  const at = r.sent.indexOf("호롱불 사");
  assert.equal(count(r.sent, "호롱불 사"), 1);
  assert.deepEqual(r.sent.slice(at - 2, at), ["소지품", "더블백 속봐"]);
  assert.equal(r.memory.lamp.last.ok, false);
  assert.equal(r.memory.lamp.has ?? false, false);
});

test("같은 줄에서 호롱불장수 외침 앞의 실제 호롱불은 보유로 센다", () => {
  const { witchRooms } = build({});
  const r = go({
    minutes: 20,
    world: {
      lampSeller: witchRooms[map.gate + 3],
      start: { lamp: true },
      lampItemLine: "1개의 호롱불 [100,200,300] 호롱불장수 : 어두운 밤에도 다닐 수 있는 호롱불 안사시려우?\n",
    },
  });
  const light = r.sent.indexOf("호롱불켜");
  assert(light >= 0 && light < r.sent.indexOf("서양이동"));
  assert.equal(count(r.sent, "호롱불 사"), 0);
  assert.equal(r.memory.lamp.has, true);
});

test("호롱불이 있으면 떠날 때 켜고, 어두운 방에서는 켜고 다시 보며, 켜도 어두우면 한 번만 더 해 보고 돌아온다", () => {
  const { witchRooms } = build({});
  // 떠날 때 옛 혼잣말과 같은 묶음으로 켠다.
  const lit = go({ minutes: 20, world: { start: { lamp: true, ownBanner: true } } });
  const light = lit.sent.indexOf("호롱불켜");
  assert.deepEqual(lit.sent.slice(light, light + 3), ["호롱불켜", "호롱불 버려", "호롱불 가져"], lit.out);
  assert(light > lit.sent.indexOf("더블백 속봐") && lit.sent.indexOf("서양이동") > light + 2);
  // 호롱불 없이 떠나 가는 길에서 사고, 그 뒤 어두운 방에서 켠다.
  const lampSeller = witchRooms[map.gate + 2];
  const darkRoom = witchRooms[map.gate + 6];
  const r = go({ world: { lampSeller, darkRoom } });
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  assert.equal(count(r.sent, "호롱불켜"), 1, r.out);
  assert(r.sent.indexOf("호롱불켜") > r.sent.indexOf("호롱불 사"));
  assert(result.strange.includes("어두운 방 · 너무 어두워서 아무것도 보이지 않습니다."), result.strange.join("\n"));
  // 켜도 어두우면 두 번까지만 켜고 돌아온다.
  const blind = go({ world: { start: { lamp: true, ownBanner: true }, darkRoom, darkAlways: true } });
  const stop = blind.memory.trial.result;
  assert.equal(stop.reason, "호롱불을 켜도 어두운 방", blind.out);
  assert.equal(stop.home, true);
  // 떠날 때 한 번, 어두운 방에서 두 번.
  assert.equal(count(blind.sent, "호롱불켜"), 3);
  // 호롱불이 없으면 바로 돌아온다.
  const none = go({ world: { darkRoom } });
  assert.equal(none.memory.trial.result.reason, "어두운 방 · 호롱불·관솔불 없음", none.out);
  assert.equal(count(none.sent, "호롱불켜"), 0);
});

test("앞서 읽은 점수와 달리 떠나기 직전 정신력이 낮으면 광장에서 90%까지 기다린 뒤 떠난다", () => {
  const r = go({ minutes: 30, world: { wearDrain: 1220 } });
  const wear = depart(r.sent);
  const west = r.sent.indexOf("서양이동");
  assert(wear > 0 && west > wear, r.out);
  assert(r.sent.slice(wear, west).includes("점수"), r.out);
  assert.match(r.out, /마녀촌 출발 전 광장에서 회복 대기 · 정신력 90%/);
});

test("떠나기 직전 정신력이 30분 안에 차지 않으면 떠나지 않고 시험 번호를 남긴 채 보류한다", () => {
  const r = go({ minutes: 45, world: { wearDrain: 1220, wearStarve: true } });
  assert(!r.sent.includes("서양이동"), r.out);
  assert.match(r.out, /출발 전 회복 실패 · 정신력 90%/);
  assert.equal(r.memory.witch.no, undefined);
  assert.match(r.memory.witch.holdReason, /출발 전 회복 실패/);
  assert.equal(r.memory.witch.proof, undefined);
});

test("우리 캐릭터 이름 줄은 다른 사용자가 아니라 own으로 읽고 자기 이름은 목록에서 뺀다", () => {
  assert.deepEqual(ownList("전산학과, 영문학과 심리학과", "전산학과"), ["영문학과", "심리학과"]);
  assert.deepEqual(ownList("", "전산학과"), []);
  assert(!ownNames.includes("전산학과"));
  assert.deepEqual(ownNames, ["영문학과", "심리학과", "국문학과", "전자과"]);
  const view = readView(
    "<<  마녀촌 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n좀비가 있다.\n" +
      "영문학과가 서 있다.\n심리학과가 좀비를 공격하고 있다!\n철수가 서 있다.\n[1,2,3]",
    map.mobs,
  );
  assert.deepEqual(view.own, ["영문학과", "심리학과"]);
  assert.deepEqual(view.ownLines, ["영문학과가 서 있다.", "심리학과가 좀비를 공격하고 있다!"]);
  assert.deepEqual(view.users, ["철수"]);
  // 우리 캐릭터만 있으면 users는 비어 있다.
  const ours = readView("<<  마녀촌 >>\n출구는 동 쪽\n좀비가 있다.\n영문학과가 서 있다.\n[1,2,3]", map.mobs);
  assert.deepEqual(ours.users, []);
  assert.deepEqual(ours.own, ["영문학과"]);
});

test("우리 캐릭터만 있는 방은 그냥 사냥하고, 겹침·비켜 간 방·모르는 줄에 세지 않고 own으로 남긴다", () => {
  const visitors = {};
  const rooms = stopRooms(4);
  visitors[rooms[0]] = "영문학과가 서 있다.";
  visitors[rooms[1]] = "심리학과가 좀비를 공격하고 있다!";
  visitors[rooms[2]] = "영문학과가 서 있다.";
  visitors[rooms[3]] = "국문학과가 서 있다.";
  const r = go({ world: { visitors } });
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  assert.equal(result.home, true);
  assert.equal(result.dodged ?? 0, 0);
  assert.equal(result.kills, 118);
  assert.deepEqual(result.users ?? [], []);
  assert.deepEqual(result.strange ?? [], []);
  assert(!result.mobs.some((mob) => /학과|당신/.test(mob)), result.mobs.join(","));
  assert.deepEqual(
    [...new Set(result.own.map((x) => x.line ?? x))].length >= 3,
    true,
    JSON.stringify(result.own),
  );
  for (const room of rooms) assert(r.saved.game.struck.includes(room), room);
  assert.doesNotMatch(r.out, /공격하지 않고 지나가기/);
});

test("우리 캐릭터의 싸움 줄과 '당신' 줄은 몹 이름이나 모르는 대상이 되지 않는다", () => {
  // 2026-12-19 전산학과 17:31 회차: 싸움 줄에서 "영문학과", "당신"을 몹으로 모아, 그 이름이 주어인
  // "영문학과가 서 있다."를 모르는 대상으로 보고 73방을 비켜 갔다.
  const screen = (lines) =>
    "<<  마녀촌 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n" + lines.join("\n") + "\n[1,2,3]";
  const view = readView(
    screen([
      "좀비가 있다.",
      "영문학과가 서 있다.",
      "영문학과가 헤드리스를 공격하고 있다!",
      "영문학과의 공격이 빗나갔다.",
      "심리학과가 서 있다.",
      "당신은 주위를 둘러봅니다.",
    ]),
    map.mobs,
    ["영문학과", "심리학과", "당신"],
  );
  assert.deepEqual(view.strange, []);
  assert.deepEqual(view.users, []);
  assert.deepEqual(view.found, ["좀비"]);
  assert.deepEqual(view.own, ["영문학과", "심리학과"]);
  // 먼저 덤빈 몹 줄은 그대로 읽는다.
  assert.equal(readView(screen(["이상한 놈이 당신을 공격하고 있다!"]), map.mobs).attacked, true);
  // 시험 기록도 싸움 줄의 우리 캐릭터와 "당신"을 몹으로 세지 않는다.
  const trial = { tail: "", mobs: {}, kills: 0, downs: 0, witch: 1, damage: { count: 0, sum: 0, min: null, max: null } };
  track(trial, "영문학과의 공격이 빗나갔다.\n당신의 공격이 빗나갔다.\n좀비의 공격이 빗나갔다.\n");
  assert.deepEqual(Object.keys(trial.mobs), ["좀비"]);
  assert(notMob("심리학과") && notMob("당신") && notMob("전산학과") && !notMob("좀비"));
});

test("마녀촌에서 싸우다 체력이 기준 아래로 떨어지면 지나온 방으로 도망가고 오번으로 돌아온다", () => {
  const r = go({ world: { witchHit: { at: 30, hp: 900, casts: 8 } } });
  const result = r.memory.trial.result;
  assert.equal(result.complete, false, r.out);
  assert.match(result.reason, /^체력 저하 · 900 < 1430/);
  assert.equal(result.home, true);
  assert.equal(result.returned, "오번");
  const sent = trip(r);
  const hit = sent.lastIndexOf("귀신 쳐");
  const flee = sent.findIndex((cmd, i) => i > hit && / 도망$/.test(cmd));
  assert(flee > hit, sent.slice(hit).join(","));
  // 체력이 떨어진 뒤로는 더 치지 않고 도망갔다.
  assert(sent.slice(hit + 1, flee).length <= 1, sent.slice(hit).join(","));
  assert(!sent.slice(flee).includes("귀신 쳐"));
  assert.equal(sent.at(-1), "전산학과 오번");
  assert(r.out.includes("지나온 방으로 도망"), r.out);
});

test("마녀촌에서 도망가지 못하면 싸움을 끝내고 오번으로 돌아온다", () => {
  const r = go({ world: { witchHit: { at: 30, hp: 900, casts: 3 }, fleeFail: 99 } });
  const result = r.memory.trial.result;
  assert.equal(result.complete, false, r.out);
  assert.match(result.reason, /^체력 저하/);
  assert.equal(result.returned, "오번");
  assert(r.out.includes("도망가지 못해 싸움을 끝냄"), r.out);
  assert.equal(trip(r).at(-1), "전산학과 오번");
});

test("체력이 70% 아래면 새 몹을 치지 않고 지나가며, 체력 저하 기준 위면 회차는 잇는다", () => {
  const r = go({ world: { witchHurtAt: 30, witchHurtHp: 1800 } });
  const sent = trip(r);
  const moves = sent.map((cmd, i) => [cmd, i]).filter(([cmd]) => isMove(cmd));
  const hurt = moves[map.gate - 1 + 30 - 1][1];
  assert(!sent.slice(hurt).includes("귀신 쳐"), sent.slice(hurt).join(","));
  assert.match(r.out, /새로 공격하지 않고 지나가기/);
  assert.notEqual(r.memory.trial.result.reason ?? "", "다른 사용자와 3곳 연속 겹침");
});

test("WITCH_START_DELAY 분만큼 에이전트 시작 뒤 첫 마녀촌 출발을 늦춘다", () => {
  const r = go({ minutes: 100 }, { env: { WITCH_START_DELAY: "20" } });
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  // 로그 시각으로 에이전트를 켠 때와 마녀촌 시험을 시작한 때를 잰다.
  const at = (out, pattern) => Date.parse(out.split("\n").find((line) => pattern.test(line)).split(" ")[0]);
  const delayed = at(r.out, /한 바퀴 시험 사냥 시작/) - at(r.out, /첫 마녀촌 출발 엇갈림 · 분 20/);
  assert(delayed >= 20 * 60_000, String(delayed / 60_000));
  // 꺼 두면 엇갈림 없이 첫 회차 끝에 바로 떠난다.
  const plain = proven();
  assert.doesNotMatch(plain.out, /엇갈림/);
  const first = Date.parse(plain.out.split("\n")[0].split(" ")[0]);
  assert(at(plain.out, /한 바퀴 시험 사냥 시작/) - first < delayed);
});

test("마녀촌은 이동력도 최대치의 90%가 찬 뒤 떠난다", () => {
  const stats = (movement) => ({
    hp: { current: 2860, max: 2860 },
    mp: { current: 3950, max: 3950 },
    movement: { current: movement, max: 640 },
    fullness: 80,
  });
  assert.deepEqual(lapGaps(stats(400), true), ["이동력 576"]);
  assert.deepEqual(lapGaps(stats(576), true), []);
  // 묘지·둥지 출발 기준은 그대로다.
  assert.deepEqual(lapGaps(stats(400)), []);
});

test("회차 중 이동력이 낮으면 멈추지 않고 제자리에서 쉰 뒤 끝까지 돈다", () => {
  const r = go({ world: { witchDrainAt: { at: 30, movement: 60 } } });
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  assert.equal(result.kills, 118);
  assert.match(r.out, /이동력 낮음 · 60 · 제자리에서 회복 뒤 계속/);
  assert.doesNotMatch(r.out, /이동력 부족 · /);
});

test("오번이 자원 부족으로 거절되면 더 채운 뒤 다시 불러 돌아온다", () => {
  const r = go({ world: { recallShort: 1 } });
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  assert.equal(result.returned, "오번");
  assert.equal(result.home, true);
  assert.match(r.out, /오번 자원 부족/);
  assert.equal(count(r.sent, "전산학과 오번"), 2);
});

test("이동 응답을 확인하지 못하면 현재 방을 다시 보고 위치를 복구해 잇는다", () => {
  for (const witchLost of [
    { at: 40 },
    { at: 40, mode: "garble" },
    { at: 40, executed: false },
    { at: 40, executed: false, mode: "garble" },
  ]) {
    const r = go({ world: { witchLost } });
    const result = r.memory.trial.result;
    const label = JSON.stringify(witchLost);
    assert.equal(result.complete, true, label + "\n" + r.out);
    assert.equal(result.kills, 118, label);
    assert.match(r.out, /현재 방을 다시 보고 위치 복구/, label);
    assert.match(r.out, witchLost.executed === false ? /이동하지 않았음/ : /이동 확인 · 다음 방에서 계속/, label);
    // 원본 길을 빠짐없이 갔다. 움직이지 않았으면 같은 이동을 한 번 더 보냈다.
    const moves = trip(r).filter(isMove);
    assert.equal(moves.length, map.route.length + (witchLost.executed === false ? 1 : 0), label);
  }
});

test("광장에 돌아온 복구 가능한 중단은 실패로 세지 않고 보류 없이 다시 떠난다", () => {
  assert(recoverable("이동력 회복 제한 시간 초과 · 40"));
  assert(recoverable("동 응답 확인 실패"));
  assert(recoverable("서 도착 방 미확인"));
  assert(!recoverable("체력 저하 · 900 < 1430"));
  assert(!recoverable("다른 사용자와 3곳 연속 겹침"));
  const now = Date.parse("2026-12-19T18:00:00Z");
  const ended = (reason, hunt = true) => ({
    hunt,
    witch: hunt ? "회차" : 2,
    fault: true,
    result: { endedAt: now, complete: false, home: true, returned: "오번", reason },
  });
  const book = { proof: { at: 0 }, no: 2 };
  for (let n = 1; n <= 3; n++) {
    const run = recordWitch(book, ended("이동력 회복 제한 시간 초과"), 1, now);
    assert.equal(run.retry, n);
    assert.equal(book.fails ?? 0, 0);
    assert.equal(book.failedAt, undefined);
  }

  // 네 번째로 연달아 멈추면 보통 실패처럼 센다.
  recordWitch(book, ended("동 응답 확인 실패"), 1, now);
  assert.equal(book.fails, 1);
  assert.equal(book.failedAt, now);
  assert.equal(book.retries, 0);
  // 위험한 중단(체력 저하)은 처음부터 실패로 센다.
  const other = { proof: { at: 0 } };
  recordWitch(other, ended("체력 저하 · 900 < 1430"), 1, now);
  assert.equal(other.fails, 1);
  // 시험이면 같은 번호를 다시 쓴다.
  const trialBook = { no: 2 };
  recordWitch(trialBook, ended("서 도착 방 미확인", false), 0, now);
  assert.equal(trialBook.no, undefined);
  assert.equal(trialBook.retries, 1);

});

test("이미 입어 소지품에 없는 십이지번은 오번 성공 기록으로 착용 중으로 보고 사러 가지 않는다", () => {
  // 2026-12-19 19:11 전산학과: 입고 있는 십이지번이 소지품에 없어 "떠날 때 소지품에 십이지번 없음"으로
  // 보류된 뒤 성구점에 사러 갔다가 "십이지번 구입 미확인"으로 마녀촌을 미뤘다.
  const { memory } = proven();
  assert(memory.bannerWornAt > 0);
  const r = runAgent(
    { minutes: 100, world: { start: { banner: true } } },
    {
      trial: "0",
      witch: "1",
      witchHunt: "1",
      memory: { ...memory, banner: { at: 0, state: "보류", reason: "떠날 때 소지품에 십이지번 없음" } },
    },
  );
  assert(r.memory.witch.laps >= 1, r.out);
  assert(!r.sent.some((cmd) => /십이지번 (?:구입|착용)|성구점/.test(cmd)), r.sent.join(","));
  assert.equal(r.memory.banner.state, "착용함");
  assert.equal(r.memory.banner.worn, true);
  assert.match(r.out, /착용 중으로 보고 출발/);
});

test("완주를 확인한 마녀촌 주 사냥이 보류된 동안은 산촌으로 가지 않고 광장에서 다시 확인한다", () => {
  const { memory } = proven();
  const r = runAgent(
    { minutes: 40, world: { start: { ownBanner: true } } },
    {
      trial: "0",
      witch: "1",
      witchHunt: "1",
      memory: { ...memory, witch: { ...memory.witch, fails: 1, failedAt: Date.now() } },
    },
  );
  assert.equal(r.snapshot.witch.label, "보류");
  // 돌던 산촌 회차를 마치면 광장에 돌아와 산촌을 다시 시작하지 않는다.
  assert.deepEqual(r.runs.map(([name]) => name), [], r.out);
  assert.match(r.out, /광장 대기 · 마녀촌 보류 · 지난 회차 실패/);
  assert(!r.sent.includes("서양이동"));
});

test("십이지번은 광장에서 입지 않고, 숲속의 공터에서 입기가 거절되면 더 가지 않고 걸어서 돌아온다", () => {
  // 2026-12-19 영문학과·심리학과: 광장에서 보낸 착용이 "광장에서는 이러지 맙시다."로 거절됐는데
  // "착용 명령 보냄"으로 보고 떠났다.
  const game = world({});
  assert.match(game.reply("십이지번 착용"), /광장에서는 이러지 맙시다/);
  const r = go({ minutes: 30, world: { wearRefuse: "그런 물건을 가지고 있지 않습니다." } });
  const result = r.memory.trial.result;
  assert.equal(result.complete, false, r.out);
  assert.match(result.reason, /^십이지번 착용 실패 · 그런 물건을 가지고 있지 않습니다/);
  assert.equal(result.home, true);
  assert.equal(result.returned, "확인된 길");
  assert(!r.sent.includes("전산학과 오번"));
  assert.equal(r.memory.banner.state, "보류");
  // 광장에서는 착용을 보내지 않았다.
  assert.equal(r.sent.indexOf("십이지번 착용"), r.sent.indexOf("서양이동") + 2);
});

test("지난 '십이지번 구입 미확인' 보류는 기다리지 않고 다시 사지 않으며 소지품으로 확인해 바로 떠난다", () => {
  const memory = structuredClone(proven().memory);
  delete memory.bannerWornAt;
  memory.witch.runs = [];
  memory.banner = {
    at: Date.now(),
    state: "보류",
    reason: "십이지번 구입 미확인",
    reply: "주인이 당신에게 십이지번을 주었습니다.\n당신은 십이지번을 구입했습니다.",
    tries: 2,
  };
  const r = go({ minutes: 100 }, { witch: "2", memory });
  assert(!r.sent.includes("십이지번 구입"), r.out);
  assert.match(r.out, /십이지번 구입 확인 · 다시 사지 않고/);
  assert.equal(r.memory.trial.result.complete, true, r.out);
  assert.equal(r.memory.banner.state, "착용함");
});

// 2026-12-23 실서버: 마녀촌 가는 길 5/24칸의 어두운 방에서 호롱불 없이 두 번 실패해 중지됐다.
// 소지품에는 관솔불이 있었다.
const torchWorld = (extra = {}, start = {}) => ({
  darkRoom: build({}).witchRooms[5],
  ...extra,
  start: { torch: 9, ...start },
});

test("호롱불이 없으면 어두운 방에서만 관솔불을 켜고, 광장에 돌아오면 끈다", () => {
  const r = go({ world: torchWorld() });
  const result = r.memory.trial.result;
  assert.equal(result.complete, true, r.out);
  assert.equal(count(r.sent, "불켜"), 1, r.out);
  assert(r.sent.indexOf("불켜") > r.sent.indexOf("서양이동"));
  assert.equal(r.sent[r.sent.indexOf("불켜") - 1], "관솔불 봐");
  assert.equal(count(r.sent, "불꺼"), 1);
  assert(r.sent.indexOf("불꺼") > r.sent.indexOf("전산학과 오번"));
  assert.equal(r.saved.game.torch, 8);
  assert.equal(r.memory.torch.left, 9);
  // 어둡지 않으면 켜지 않는다.
  const bright = go({ world: { start: { torch: 9 } } });
  assert.equal(count(bright.sent, "불켜"), 0, bright.out);
  assert.equal(count(bright.sent, "불꺼"), 0);
});

test("관솔불이 다 타면 다음 어두운 방에서 '불 없음'으로 돌아오고, 남아 있으면 다시 켠다", () => {
  const { witchRooms } = build({});
  const darkRoom = [witchRooms[5], witchRooms[map.gate + 6]];
  const burnt = go({ world: torchWorld({ darkRoom, torchBurnAt: 2 }) });
  const stop = burnt.memory.trial.result;
  assert.equal(stop.reason, "어두운 방 · 호롱불·관솔불 없음", burnt.out);
  assert.equal(stop.home, true);
  // 타지 않고 꺼지기만 했으면 다음 어두운 방에서 다시 켠다.
  const out = go({ world: torchWorld({ darkRoom, torchOutAt: 2 }) });
  assert.equal(out.memory.trial.result.complete, true, out.out);
  assert.equal(count(out.sent, "불켜"), 2);
});

test("관솔불의 남은 횟수가 없으면 상태에 남기고 켜지 않는다", () => {
  const r = go({ world: torchWorld({}, { torch: 0 }) });
  assert.equal(r.memory.trial.result.reason, "어두운 방 · 관솔불 남은 횟수 없음", r.out);
  assert.equal(count(r.sent, "불켜"), 0);
  assert.equal(r.memory.torch.left, 0);
  assert.match(r.out, /관솔불 남은 횟수 없음/);
});

test("불이 없어 실패한 것은 중지 횟수에 세지 않고 광장에서 기다리며, 지난 중지 기록도 푼다", () => {
  const book = {};
  const dark = (reason) => ({
    hunt: true,
    witch: "회차",
    fault: true,
    result: { complete: false, home: true, returned: "오번", reason, xp: null, minutes: 1 },
  });
  for (let i = 0; i < 3; i++) recordWitch(book, dark("어두운 방 · 호롱불·관솔불 없음"), 1, 1000 + i);
  assert.equal(book.stopped, undefined);
  assert.equal(book.fails ?? 0, 0);
  assert.equal(book.failedAt, 1002);
  // 체력 저하 같은 위험한 실패는 지금처럼 두 번이면 중지한다.
  for (let i = 0; i < 2; i++) recordWitch(book, dark("체력 저하 · 1309 < 1430"), 1, 2000 + i);
  assert.equal(book.stopped, 1);
  assert(!unlit("호롱불을 켜도 어두운 방"));

  const before = structuredClone(proven().memory);
  Object.assign(before.witch, {
    stopped: "1",
    fails: 2,
    failedAt: Date.now(),
    runs: [{ reason: "어두운 방 · 호롱불 없음" }, { reason: "어두운 방 · 호롱불 없음" }],
  });
  before.witch.stopped = 1;
  const r = runAgent(
    { minutes: 20, idle: { file: summit, trail: true }, world: { start: { ownBanner: true } } },
    { trial: "0", witchHunt: "1", memory: { ...before, script: summit, agentStop: "manual-0" } },
  );
  assert.equal(r.memory.witch.stopped, undefined, r.out);
  assert(r.sent.includes("서양이동"), r.out);
});
