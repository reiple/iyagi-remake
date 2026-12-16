import test from "node:test";
import assert from "node:assert/strict";
import { answer, direct } from "./chat.mjs";
const s = {
  at: Date.now(),
  phase: "사냥 중",
  room: "1회차 70/122",
  xp: 45324,
  threshold: 50000,
  level: 37,
  active: true,
  events: [],
  stats: { 지능: 76 },
  targets: { 지능: 80 },
};
test("quick answers use the current snapshot", () => {
  assert.match(
    direct(
      { ...s, active: true, ready: true, xp: 69814 },
      "왜 아직 수련하러 가지 않았어?",
    ),
    /122번 방/,
  );
  assert.match(direct(s, "경험치 얼마나 남았어?"), /4,676/);
  assert.match(direct(s, "지금 뭐해?"), /70\/122/);
  assert.match(direct(s, "수련 목표"), /76 \/ 80/);
  assert.match(
    direct({ ...s, at: Date.now() - 31000 }, "현재 상태"),
    /응답이 없습니다/,
  );
  assert.match(direct(s, "사냥 중지해줘"), /조회 전용/);
  assert.match(direct(s, "그럼 어디에서 수련해?"), /주술학원/);
  assert.match(
    direct({ ...s, fullness: 25 }, "배고프면?"),
    /25.*한식집.*불갈비 구입/,
  );
  assert.match(direct(s, "구휼부는?"), /부적상점.*주술학원.*21.*수동/);
});
test("local model receives context and prior turns", async () => {
  let request;
  const result = await answer(
    s,
    "그 다음은?",
    [{ role: "user", content: "산촌은?" }],
    async (url, opts) => {
      request = JSON.parse(opts.body);
      return Response.json({ message: { content: "대답" } });
    },
  );
  assert.equal(result.answer, "대답");
  assert.match(request.messages[0].content, /45324/);
  assert.equal(request.messages[1].content, "산촌은?");
  assert.equal(request.messages.at(-1).content, "그 다음은?");
});
test("model failure leaves direct answers available", async () => {
  const fail = () => {
    throw Error();
  };
  assert.match(
    (await answer(s, "어떤 계획이야?", [], fail)).answer,
    /로컬 모델/,
  );
  assert.match((await answer(s, "지금 뭐해?", [], fail)).answer, /사냥 중/);
});
test("묘지 시험 결과를 산촌 값과 함께 답한다", () => {
  assert.match(direct(s, "묘지 시험 결과는?"), /기록이 없습니다/);
  const trial = {
    result: {
      complete: false,
      home: true,
      reason: "체력 저하",
      minutes: 4,
      xp: 200000,
      xpPerHour: 3000000,
      summitXpPerHour: 2510000,
      kills: 7,
      mobs: ["무덤귀신"],
      damage: { count: 7, average: 9000, min: 8000, max: 10000 },
      lowHp: 1200,
      maxHp: 2860,
      lowMp: 900,
      maxMp: 3950,
    },
  };
  const reply = direct({ ...s, trial }, "묘지 시험 결과는?");
  assert.match(reply, /중단 · 체력 저하.*3,000,000 \(산촌 2,510,000\)/);
  assert.match(reply, /무덤귀신.*평균 9,000.*1,200\/2,860/);
});
