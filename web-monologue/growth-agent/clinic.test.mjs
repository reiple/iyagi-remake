import test from "node:test";
import assert from "node:assert/strict";
import { atClinic, prepareAtClinic } from "./growth.mjs";

const clinic = "\n\t치료소\n지연보살\n... 갈수 있는 곳은 밖 이다.";
const square = "갈수 있는 곳은 놀이터 승강기 시작점 게시판";
const stats = (n) =>
  "[ 전산학과 ]\n( 포만감 : " +
  n +
  " )\n| 체 력 | 100 / 100 |\n| 정신력 | 100 / 100 |\n| 이동력 | 100 / 100 |\n" +
  "| 힘 | 20 | 민첩성 | 80 | 인 내 | 60 |\n| 지 능 | 80 | 정확도 | 60 | 다리힘 | 48 |\n| 레 벨 | 39 | 등 급 | 화전자 |\n";

test("가장 최근 방이 치료소일 때만 복구", () => {
  assert.ok(atClinic(square + clinic + stats(0)));
  assert.ok(!atClinic(clinic + "\n상가\n출구는 남 쪽"));
  assert.ok(!atClinic(clinic + "\n" + square));
});

test("덜 찬 흡령부는 영기만 접수하고 부족하면 CD 매각과 출금 뒤 식사와 구매", () =>
  recoverWithBank(false));

test("치료소에서 나와 영기 없이 꽉찬 흡령부를 교환하고 부족하면 은행에 간다", () =>
  recoverWithBank(true));

async function recoverWithBank(fullPaper) {
  const bag = (items) => items + "\n물품의 무게";
  const reception = "갈수 있는 곳은 접수계";
  const lift = "갈수 있는 곳은 3층 지하1층 4층";
  const third = "갈수 있는 곳은 승강기 카톨릭학원";
  const bank = "갈수 있는 곳은 승강기 은행";
  const east = "갈수 있는 곳은 식당가";
  const shops = "갈수 있는 곳은 승강기 클래식카페";
  const dining = "갈수 있는 곳은 한식집";
  const prompt = "[100,100,100]";
  const steps = [
    ["봐", clinic],
    ["점수", stats(0)],
    ["밖", "갈수 있는 곳은 치료소"],
    ["동", square],
    [
      "소지품",
      bag(fullPaper ? " 흡령부 ( 영  기 : 0 )\n 꽉찬 흡령부" : " 흡령부 ( 영  기 : 1 )"),
    ],
    ["남", reception],
    ["접수계", "갈수 있는 곳은 밖"],
    fullPaper ? ["흡령부교환", "교환 뒤의 모의 응답\n" + prompt] : ["접수", "동전으로 보상"],
    ["소지품", bag(" 흡령부 ( 영  기 : 0 )\n 10개의 동전")],
    ["밖", reception],
    ["북", square],
    ["승강기", lift],
    ["3층", third],
    ["서", bank],
    ["은행", "입출금기 갈수 있는 곳은 밖"],
    ["잔고", "현금 : 0원\n CD (5억원짜리) : 1구좌\n[1,2,3]"],
    ["매각", prompt],
    ["잔고", "현금 : 500000000원\n CD (5억원짜리) : 0구좌\n[1,2,3]"],
    ["출금 500000000", prompt],
    ["소지품", bag("500000010개의 동전")],
    ["밖", bank],
    ["동", third],
    ["승강기", lift],
    ["1층", square],
    ["점수", stats(0)],
    ["소지품", bag("")],
    ["동", east],
    ["식당가", dining],
    ["한식집", "\t한식집\n갈수 있는 곳은 밖"],
    ["불갈비 구입", prompt],
    ["소지품", bag("1개의 불갈비")],
    ["불갈비 먹어", prompt],
    ["점수", stats(100)],
    ["밖", dining],
    ["북", east],
    ["서", square],
    ["소지품", bag("")],
    ["동", east],
    ["동", shops],
    ["클래식카페", "클래식카페\n갈수 있는 곳은 밖"],
    ["박카스 100", "박카스 100개를 주었습니다"],
    ["소지품", bag("100개의 박카스")],
    ["밖", shops],
    ["서", east],
    ["서", square],
    ["점수", stats(100)],
    ["점수", stats(100)],
  ];
  const exchanges = [];
  const result = await prepareAtClinic(
    async (cmd, pattern) => {
      const [expected, reply] = steps.shift();
      assert.equal(cmd, expected);
      assert.match(reply, pattern);
      return reply;
    },
    ({ soul }) => {
      if (soul) exchanges.push([soul.papers, soul.coins]);
    },
  );
  assert.equal(result.fullness, 100);
  assert.equal(steps.length, 0);
  assert.deepEqual(exchanges, fullPaper ? [[[1, 0], [0, 10]]] : []);
}
