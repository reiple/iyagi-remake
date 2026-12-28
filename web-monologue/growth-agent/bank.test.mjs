// 동전 부족 → 은행 → 수련 재개. 가짜 게임만 쓰며 은행 응답 문구는 실서버 확인 전의 모의 응답이다.
import test from "node:test";
import assert from "node:assert/strict";
import { builtInStages, CommandFailed, cycle, trainingPlace, withdrawAtBank } from "./growth.mjs";
import { game } from "./training.fixture.mjs";

const goal = { 민첩성: 80, 지능: 80, 오행술: 40 };

// 가짜 은행 계좌. 응답이 없는 명령은 undefined. stuck이면 출금이 반영되지 않는다.
function account({ cash = 0, cd = 0, ball = 0, coins = 0, balanceText, stuck = false } = {}) {
  const state = { cash, cd, ball, coins };
  state.reply = (cmd) => {
    if (cmd === "잔고")
      return (
        (balanceText ??
          `당신의 잔고 :\n        현금 : ${state.cash}원\n        CD (5억원짜리) : ${state.cd}구좌\n        에너지볼 : ${state.ball}개\n        `) +
        "\n[22223,8955,2496] "
      );
    if (cmd === "매각") {
      state.cash += state.cd * 500000000;
      state.cd = 0;
    } else if (cmd === "에너지볼교환") {
      state.cd += Math.floor(state.ball / 5);
      state.ball %= 5;
    } else if (/^출금 \d+$/.test(cmd)) {
      const amount = Number(cmd.slice(3));
      if (!stuck) {
        state.cash -= amount;
        state.coins += amount;
      }
    } else return;
    return "[1,2,3]";
  };
  return state;
}

const bankCommands = (sent) => sent.filter((x) => /^(잔고|매각|에너지볼교환|출금 \d+)$/.test(x));

// 은행만 따로 부른다. 방 이동은 생략한다.
async function bank(options, need, target) {
  const state = account(options);
  const sent = [];
  const send = async (cmd, pattern) => {
    sent.push(cmd);
    const reply = cmd === "소지품" ? `${state.coins}개의 동전\n물품의 무게` : state.reply(cmd);
    if (!pattern.test(reply)) throw new CommandFailed(cmd + " 응답 확인 실패");
    return reply;
  };
  const walked = [];
  const walk = async (path) => walked.push(...path.map(([cmd]) => cmd));
  const coins = await withdrawAtBank(send, walk, need, state.coins, 100000000, () => {}, target);
  assert.deepEqual(walked.slice(-4), ["밖", "동", "승강기", "1층"]);
  return { coins, sent: bankCommands(sent) };
}

// 수련 방문 전체. costs는 체질개선소 수련도의 필요 동전을 바꾼다.
async function visit({ costs = {}, stage = goal, ...options } = {}) {
  const world = game({ room: "사냥터" });
  const state = account(options);
  const sent = [];
  const seen = [];
  const send = async (cmd, pattern) => {
    sent.push(cmd);
    let reply = world.room === "은행" ? state.reply(cmd) : undefined;
    if (reply === undefined) {
      reply = world.reply(cmd);
      if (cmd === "소지품") reply = reply.replace("500000개", state.coins + "개");
      if (cmd === "수련도")
        for (const [name, cost] of Object.entries(costs))
          reply = reply.replace(new RegExp(`^(${name} : \\d+ \\d+ )\\d+`, "m"), `$1${cost}`);
    }
    if (!pattern.test(reply)) throw new CommandFailed(cmd + " 응답 확인 실패");
    return reply;
  };
  await cycle(send, stage, () => {}, (e) => seen.push(e), null, false, async () => {});
  return {
    sent,
    short: seen.filter((e) => "coinShort" in e).at(-1).coinShort,
    learned: sent.filter((x) => x.endsWith(" 수련")),
    banks: sent.filter((x) => x === "은행").length,
    bank: bankCommands(sent),
    mark: seen.filter((e) => "training" in e).at(-1).training,
    balances: seen.filter((e) => e.bank).map((e) => e.bank),
    room: world.room,
  };
}

test("예금을 1억씩 5억까지 찾아 수련을 잇는다", async () => {
  const r = await visit({ cash: 1000000000, cd: 1 });
  assert.deepEqual(r.bank, ["잔고", ...Array(5).fill("출금 100000000")]);
  assert.deepEqual(r.learned, ["지능 수련", "오행술 수련"]);
  assert.equal(r.short, false);
  assert.equal(r.mark, false);
  assert.equal(r.room, "광장");
});

test("예금이 없으면 CD를 매각해 찾고 수련한다", async () => {
  const r = await visit({ cd: 1 });
  assert.deepEqual(r.bank.slice(0, 4), ["잔고", "매각", "잔고", "출금 100000000"]);
  assert.deepEqual(r.learned, ["지능 수련", "오행술 수련"]);
  assert.equal(r.short, false);
});

test("에너지볼만 있으면 교환하고 매각해 수련한다", async () => {
  const r = await visit({ ball: 5 });
  assert.deepEqual(r.bank.slice(0, 5), ["잔고", "에너지볼교환", "매각", "잔고", "출금 100000000"]);
  assert.deepEqual(r.learned, ["지능 수련", "오행술 수련"]);
});

test("잔고가 0이면 한 번만 들르고 동전 대기를 남긴다", async () => {
  const r = await visit({});
  assert.deepEqual(r.bank, ["잔고"]);
  assert.equal(r.banks, 1);
  assert.deepEqual(r.balances, [{ need: 1100, before: 0, after: 0 }]);
  assert.equal(r.short, true);
  assert.deepEqual(r.learned, []);
  assert.equal(r.mark, false);
  assert.equal(r.room, "광장");
});

test("동전이 충분하면 은행에 가지 않는다", async () => {
  assert.equal((await visit({ coins: 500000, cash: 1e9 })).banks, 0);
});

// 첫 단계에 남은 능력치(지능)는 비싸고, 뒤 단계의 다른 능력치는 싸다.
const first = { costs: { 지능: 30000000 }, stage: builtInStages[0], coins: 5000 };

test("은행에 돈이 있으면 싼 능력치보다 현재 단계를 먼저 수련한다", async () => {
  const r = await visit({ ...first, cash: 1000000000 });
  assert.deepEqual(r.learned, ["오행술 수련", "지능 수련"]);
  assert(r.sent.indexOf("지능 수련") > r.sent.indexOf("잔고"));
});

test("은행에 다녀와도 모자랄 때만 뒤 단계의 싼 능력치를 수련한다", async () => {
  const r = await visit(first);
  const cheap = r.learned.filter((x) => !["오행술 수련", "지능 수련"].includes(x));
  assert(cheap.length > 0, r.learned.join());
  assert(!r.learned.includes("지능 수련"));
  assert(r.sent.indexOf(cheap[0]) > r.sent.indexOf("잔고"));
  assert.equal(r.banks, 1);
});

test("출금이 반영되지 않으면 CD·에너지볼을 팔지 않는다", async () => {
  const r = await bank({ cash: 1000, cd: 1, ball: 1, stuck: true }, 5000);
  assert.deepEqual(r.sent, ["잔고", "출금 1000"]);
});

test("보유 동전 15억 상한에 막히면 CD를 팔지 않는다", async () => {
  const r = await bank({ cash: 1e9, cd: 1, coins: 1450000000 }, 1460000000 + 40000000);
  assert.deepEqual(r.sent, ["잔고", "출금 49999999"]);
  assert(r.coins < 1500000000);
});

test("예금이 need 이상이면 목표까지 찾되 CD는 팔지 않는다", async () => {
  const r = await bank({ cash: 250000000, cd: 1 }, 35000000, Infinity);
  assert.deepEqual(r.sent, ["잔고", "출금 100000000", "출금 100000000", "출금 50000000"]);
  assert.equal(r.coins, 250000000);
});

test("잔고에 현금 줄이 없어도 광장으로 돌아온다", async () => {
  const r = await bank({ balanceText: " CD (5억원짜리) : 1구좌" }, 5000);
  assert.deepEqual(r.sent, ["잔고"]);
});

test("잔고는 프롬프트까지 받아야 읽는다", async () => {
  let seen;
  const send = async (cmd, pattern) => {
    if (cmd !== "잔고") return "";
    seen = pattern;
    throw new CommandFailed("중단");
  };
  await withdrawAtBank(send, async () => {}, 1, 0, 1);
  const partial = "현금 : 0원\n CD (5억원짜리) : 0구좌\n";
  assert(!seen.test(partial));
  assert(seen.test(partial + " 에너지볼 : 1개\n[1,2,3]"));
});

test("3층과 은행의 방을 출력만으로 알아본다", () => {
  const show = (title, exits) => `\t\t${title}\n갈수 있는 곳은 ${exits} 이다\n[1,2,3]`;
  assert.equal(trainingPlace(show("복도", "승강기 은행")), "3층 서쪽");
  assert.equal(trainingPlace(show("복도", "승강기 카톨릭학원")), "3층");
  assert.equal(trainingPlace("입출금기\n갈수 있는 곳은 밖 이다\n[1,2,3]"), "은행");
  assert.equal(trainingPlace("남씨 : 입출금기\n갈수 있는 곳은 밖 이다\n[1,2,3]"), null);
});

test("에너지볼이 5개 미만이면 교환하지 않는다", async () => {
  assert.deepEqual((await bank({ ball: 4 }, 5000)).sent, ["잔고"]);
});

// 2026-12-26 실서버 원문(색 코드 제거 뒤).
test("실서버의 은행 길 세 방을 알아본다", () => {
  const prompt = "\n[22223,8955,2496] ";
  const rooms = {
    "3층":
      "\t\t3층로비\n종교적인 능력과 초능력을 배울수 있는 학원들이 위치해 있는 \n주건물 3층이다. \n... \n-O-   출구는 동 서 쪽으로 길게 이어져 있다.\n...   갈수 있는 곳은 승강기 카톨릭학원 불법강론장 초능력학원 이다.\n\n",
    "3층 서쪽":
      "\t\t공공건물3층\n은행과 방송실이 위치해있는 공공건물의 3층이다.\n... \n.O-   출구는 동 쪽으로 길게 이어져 있다.\n...   갈수 있는 곳은 승강기 은행 방송실 이다.\n\n",
    은행:
      "\t\t은\t행\n\n현금을 가지고 다닐만한 일은 사실 별로 없지만 그래도 흐뭇한 장소인\n은행이다. 돈을 입출금할수 있는 입출금기와 송금할수 있는 송금기가 보인다.\n... \n.O. \n...   갈수 있는 곳은 밖 이다.\n\n네스포린이 앉아 있다.\n",
  };
  for (const [name, text] of Object.entries(rooms)) assert.equal(trainingPlace(text + prompt), name, name);
});
