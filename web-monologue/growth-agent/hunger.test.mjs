import test from "node:test";
import assert from "node:assert/strict";
import { fightOff } from "./growth.mjs";
import { runAgent } from "./agent.fixture.mjs";

// 2026-12-19 실서버의 벌레둥지 22/28: "배가 너무 고파서 현기증이 납니다." 뒤 정신력이 차지 않아
// 거대풍뎅이에게 "정신력이 모자라"만 10분 넘게 되풀이했다. 먹을 것은 더블백에 있었다.
const short = "당신은 정신력이 모자라 이 기술을 사용할 수 없습니다.\n";

test("정신력이 모자라 기술이 세 번 연달아 거절되면 같은 기술을 계속 보내지 않고 먹고 기다린다", async () => {
  const replies = [short, short, short, short, short, short, "싸움이 끝났습니다.\n"];
  const sent = [];
  const pauses = [];
  let shorts = 0;
  await fightOff(
    async (cmd) => {
      sent.push(cmd);
      return replies.shift();
    },
    async (ms) => pauses.push(ms),
    60_000,
    () => false,
    "멸겁화",
    async () => {
      shorts++;
      sent.push("먹고 기다림");
    },
  );
  assert.equal(shorts, 2);
  assert.deepEqual(sent, [
    "멸겁화",
    "멸겁화",
    "멸겁화",
    "먹고 기다림",
    "멸겁화",
    "멸겁화",
    "멸겁화",
    "먹고 기다림",
    "멸겁화",
  ]);
  assert.deepEqual(pauses, [4000, 4000, 4000, 4000]);
  // 다른 응답이 끼면 다시 센다. onShort가 없으면 지금처럼 4초씩 쉰다.
  const mixed = [short, short, "당신은 심호흡을 합니다.\n", short, short, "싸움이 끝났습니다.\n"];
  let called = 0;
  await fightOff(
    async () => mixed.shift(),
    async () => {},
    60_000,
    () => false,
    "멸겁화",
    async () => called++,
  );
  assert.equal(called, 0);
});

let provenMemory;
function proven() {
  if (!provenMemory) {
    const r = runAgent({ minutes: 12 });
    assert.equal(r.memory.graveyard.proof?.no, 1, r.out);
    provenMemory = r.memory;
  }
  return structuredClone(provenMemory);
}
const nestRun = (world) =>
  runAgent(
    { minutes: 40, world: { starve: { at: 5 }, ...world } },
    { trial: "1", hunt: "1", nest: "1", memory: proven() },
  );
const count = (list, cmd) => list.filter((x) => x === cmd).length;

test("배가 너무 고프면 바로 먹고, 소지품에 없으면 더블백에서 꺼내 먹은 뒤 사냥을 잇는다", () => {
  const r = nestRun({ doubleBag: { 닭고기: 1300, 개떡: 700 } });
  const result = r.memory.nest.result;
  assert.equal(result.complete, true, r.out);
  assert.equal(result.home, true);
  const look = r.sent.indexOf("더블백 속봐");
  assert(look > 0, r.out);
  assert.equal(r.sent[look - 1], "소지품");
  assert.equal(r.sent[look + 1], "더블백 닭고기 10 꺼내");
  const meals = count(r.sent, "닭고기 먹어");
  assert(meals >= 5 && meals <= 10, String(meals));
  // 먹고 나서 포만감이 50을 넘었다.
  assert(r.saved.game.fullness >= 50);
  // 배고픈 채로 같은 기술을 되풀이하지 않았다.
  const after = r.sent.slice(r.sent.indexOf("더블백 속봐") - 10);
  assert(count(after.slice(0, 10), "멸겁화") <= 3, after.join(","));
  assert.match(r.out, /닭고기 식사 · 포만감 \d+/);
});

test("먹을 것이 소지품에도 더블백에도 없으면 더 공격하지 않고 돌아온다", () => {
  const r = nestRun({});
  const result = r.memory.nest.result;
  assert.equal(result.complete, false, r.out);
  assert.match(result.reason, /^먹을 것 없음/);
  assert.equal(result.home, true);
  assert(r.sent.includes("더블백 속봐"));
  assert(!r.sent.some((cmd) => /^(?:닭고기|개떡) 먹어$/.test(cmd)));
});

test("둥지는 허기 1단계만으로 회차를 접지 않는다", () => {
  const r = nestRun({ starve: { at: 5, line: "당신은 조금씩 허기가 느껴집니다.", fullness: 39 } });
  assert.equal(r.memory.nest.result.complete, true, r.out);
});
