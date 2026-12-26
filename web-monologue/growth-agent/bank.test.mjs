// 동전 부족 → 은행 → 수련 재개. 가짜 게임만 쓰며 은행 응답 문구는 실서버 확인 전의 모의 응답이다.
import test from "node:test";
import assert from "node:assert/strict";
import { CommandFailed, cycle, trainingPlace } from "./growth.mjs";
import { game } from "./training.fixture.mjs";

const goal = { 민첩성: 80, 지능: 80, 오행술: 40 };
const bankRooms = {
  승강기: "갈수 있는 곳은 지하1층 1층 3층 4층 이다",
  "3층": "갈수 있는 곳은 승강기 카톨릭학원 이다",
  "3층 서쪽": "갈수 있는 곳은 승강기 은행 이다",
  은행: "입출금기 갈수 있는 곳은 밖 이다",
  광장: "갈수 있는 곳은 놀이터 승강기 시작점 게시판 이다",
};

async function visit({ cash = 0, cd = 0, ball = 0, coins = 0, balanceText } = {}) {
  const world = game({ room: "사냥터" });
  const sent = [];
  const seen = [];
  let at = null; // 은행 길에 있으면 그 방
  const bankReply = (cmd) => {
    const go = { 승강기: { "3층": "3층" }, "3층": { 서: "3층 서쪽", 승강기: "승강기" }, "3층 서쪽": { 은행: "은행", 동: "3층" }, 은행: { 밖: "3층 서쪽" } };
    if (at && go[at]?.[cmd]) {
      at = go[at][cmd];
      return bankRooms[at] + "\n[1,2,3]";
    }
    if (at === "승강기" && cmd === "1층") {
      at = null;
      world.room = "광장";
      return world.show();
    }
    if (at !== "은행" || cmd === "소지품") return;
    if (cmd === "잔고")
      return (balanceText ?? `현금 : ${cash}원\n CD (5억원짜리) : ${cd}구좌\n 에너지볼 : ${ball}개`) + "\n[1,2,3]";
    if (cmd === "매각") {
      cash += cd * 500000000;
      cd = 0;
    } else if (cmd === "에너지볼교환") {
      cd += ball;
      ball = 0;
    } else {
      const amount = Number(/^출금 (\d+)$/.exec(cmd)[1]);
      cash -= amount;
      coins += amount;
    }
    return "[1,2,3]";
  };
  const send = async (cmd, pattern) => {
    sent.push(cmd);
    // 3층은 학원 쪽 4층과 같은 승강기에서 갈린다.
    if (cmd === "3층" && world.room === "승강기") at = "승강기";
    let reply = bankReply(cmd);
    if (reply === undefined) {
      reply = world.reply(cmd);
      if (cmd === "소지품") reply = reply.replace("500000개", coins + "개");
    }
    if (!pattern.test(reply)) throw new CommandFailed(cmd + " 응답 확인 실패");
    return reply;
  };
  await cycle(send, goal, () => {}, (e) => seen.push(e), null, false, async () => {});
  const short = seen.filter((e) => "coinShort" in e).at(-1).coinShort;
  return {
    sent,
    short,
    learned: sent.filter((x) => x.endsWith(" 수련")),
    banks: sent.filter((x) => x === "은행").length,
    bank: sent.filter((x) => /^(잔고|매각|에너지볼교환|출금 \d+)$/.test(x)),
    mark: seen.filter((e) => "training" in e).at(-1).training,
    room: at ?? world.room,
  };
}

test("예금을 1억까지 찾아 수련을 잇는다", async () => {
  const r = await visit({ cash: 300000000 });
  assert.deepEqual(r.bank, ["잔고", "출금 100000000"]);
  assert.deepEqual(r.learned, ["지능 수련", "오행술 수련"]);
  assert.equal(r.short, false);
  assert.equal(r.mark, false);
  assert.equal(r.room, "광장");
});

test("예금이 없으면 CD를 매각해 찾고 수련한다", async () => {
  const r = await visit({ cd: 1 });
  assert.deepEqual(r.bank, ["잔고", "매각", "잔고", "출금 100000000"]);
  assert.deepEqual(r.learned, ["지능 수련", "오행술 수련"]);
  assert.equal(r.short, false);
});

test("에너지볼만 있으면 교환하고 매각해 수련한다", async () => {
  const r = await visit({ ball: 1 });
  assert.deepEqual(r.bank, ["잔고", "에너지볼교환", "매각", "잔고", "출금 100000000"]);
  assert.deepEqual(r.learned, ["지능 수련", "오행술 수련"]);
});

test("잔고가 0이면 한 번만 들르고 동전 대기를 남긴다", async () => {
  const r = await visit({});
  assert.deepEqual(r.bank, ["잔고"]);
  assert.equal(r.banks, 1);
  assert.equal(r.short, true);
  assert.deepEqual(r.learned, []);
  assert.equal(r.mark, false);
  assert.equal(r.room, "광장");
});

test("출금해도 모자라면 은행을 다시 가지 않고 대기한다", async () => {
  const r = await visit({ cash: 500 });
  assert.equal(r.banks, 1);
  assert.deepEqual(r.bank, ["잔고", "출금 500"]);
  assert.equal(r.short, true);
});

test("잔고 문구가 예상과 다르면 광장으로 돌아와 대기한다", async () => {
  const r = await visit({ cash: 1e9, balanceText: "모르는 형식" });
  assert.deepEqual(r.bank, ["잔고"]);
  assert.equal(r.short, true);
  assert.equal(r.room, "광장");
});

test("동전이 충분하면 은행에 가지 않는다", async () => {
  const r = await visit({ coins: 500000, cash: 1e9 });
  assert.equal(r.banks, 0);
});

test("은행 서쪽 방은 복귀 대상으로 알아본다", () => {
  assert.equal(trainingPlace("\t\t복도\n갈수 있는 곳은 승강기 은행 이다\n[1,2,3]"), "3층 서쪽");
});
