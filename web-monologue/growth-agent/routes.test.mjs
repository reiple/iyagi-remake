import test from "node:test";
import assert from "node:assert/strict";
import {
  village,
  summit,
  lapComplete,
  roomProgress,
  survey,
  backtrack,
  outward,
} from "./routes.mjs";
import { assessment, recoverPrices } from "./growth.mjs";
import { readFileSync } from "node:fs";
test("산촌과 폐가촌의 메시지 및 방 번호 분리", () => {
  const end =
    "당신 : 2회차 50/50 [19]마리 총[100]마리 잡음.\n당신 : 스킬사냥 v1.1 2회차 완료 3회차 시작 \n";
  assert(lapComplete(end, summit));
  assert(!lapComplete(end, village));
  assert.equal(roomProgress(end, summit), "2회차 50/50");
  assert.equal(roomProgress(end, village), undefined);
  const file = readFileSync(
    new URL("../OLD-UTF8/" + summit, import.meta.url),
    "utf8",
  );
  assert.deepEqual(
    file.match(/방목록\[0\] = "([^"]+)"/)[1].split("|"),
    outward,
  );
});
test("산촌 왕복 기록과 방향 확인, 다른 출발지 거부", async () => {
  const keys = [
    "광 장/동 서 남 북/승강기 게시판",
    ...outward.map((d, i) => i + "/동 서 남 북/광장 나가는길"),
  ];
  const moves = [],
    rooms = [...keys, ...keys.slice().reverse()];
  const trail = await survey(async (cmd) => {
    moves.push(cmd);
    return rooms.shift();
  });
  assert.deepEqual(trail, keys);
  assert.deepEqual(moves.slice(-15), [
    "동",
    ...Array(8).fill("남"),
    "동",
    "남",
    "동",
    "남",
    "광장",
    "남",
  ]);
  await assert.rejects(
    backtrack(async () => "미확인", trail),
    /위치 불일치/,
  );
  await assert.rejects(
    survey(async () => "다른방"),
    /중앙광장/,
  );
});
test("좁은 산길에서 북쪽 입구를 확인하고 저장된 역경로를 따른다", async () => {
  const trail = outward.map((_, i) => "방" + i).concat("좁은 산길/동 남/");
  const replies = ["좁은 산길/서 남 북/아래", ...trail.toReversed()];
  const sent = [];
  await backtrack(async (cmd) => {
    sent.push(cmd);
    return replies.shift();
  }, trail);
  assert.deepEqual(sent.slice(0, 3), ["봐", "북", "동"]);
  assert.equal(replies.length, 0);
  const wrong = ["좁은 산길/서 남 북/아래", "다른 산길/동 남/"];
  await assert.rejects(
    backtrack(async () => wrong.shift(), trail),
    /위치 불일치/,
  );
});
test("실측 수련표의 다음 비용으로 복귀 기준을 높이고 오래된 비용 제외", () => {
  const sample = {
    name: "전산학과",
    observedAt: new Date().toISOString(),
    level: 40,
    hp: { current: 100, max: 100 },
    movement: { current: 100 },
    experience: 60000,
    stats: {
      agility: 119,
      intelligence: 120,
      accuracy: 100,
      endurance: 80,
      legStrength: 70,
    },
  };
  const c = { gameStatus: { state: "ok", latest: sample } };
  const p = recoverPrices(
    "\n> 수련도\n당신이 가진 경험치: 60000\n필요경험치\n힘 : 20 37 3\n민첩성 : 119 80000 8000\n지 능 : 120 90000 9000\n정확도 : 100 30000 3000\n인내 : 80 11000 1100\n다리힘 : 70 5000 500\n",
  );
  const { view, goal } = assessment(c, 50000, p);
  assert.equal(view.threshold, 80000);
  assert(!goal);
  sample.stats.agility = 118;
  assert.equal(assessment(c, 50000, p).view.threshold, 50000);
});
