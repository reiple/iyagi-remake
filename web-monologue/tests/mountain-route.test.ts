import { test } from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import { readFileSync } from "node:fs";
import path from "node:path";
import { compile } from "../../src/script/compiler";
import { preprocess } from "../../src/script/source";

const name = "(80)산촌_멸겁화.scs";
const dir = path.resolve(__dirname, "../OLD-UTF8/스킬사냥V1.1");
const source = readFileSync(path.join(dir, name), "utf8");
const entry = "<< 좁은 산길 >>\n출구는 동 남 쪽으로 길게 이어져 있다.";
const first =
  "<< 좁은 산길 >>\n출구는 서 남 북 쪽으로 길게 이어져 있다.\n갈수 있는 곳은 아래 이다.";
const second = "<< 좁은 산길 >>\n출구는 서 남 북 쪽으로 길게 이어져 있다.";
const third = "<< 좁은 산길 >>\n출구는 동 서 남 쪽으로 길게 이어져 있다.";
const tiger =
  "<< 산길 >>\n출구는 동 쪽으로 길게 이어져 있다.\n갈수 있는 곳은 북서 남서 이다.\n슬프게 울부짖고 있는 어미호랑이가 앉아 있다.";

async function run(rooms: string[], nums: number[]) {
  const steps = nums
    .map((n) => "방번호=" + n + '; 보내기(방목록[방번호]); 보내기("|");')
    .join("\n");
  const fixture =
    source.slice(0, source.lastIndexOf("여기부터()")) +
    "여기부터(){ 공통파일초기화(); 개별파일초기화(); " +
    steps +
    ' 보내기("|귀신 쳐|"); 기술쓰기(); }';
  const program = compile(
    preprocess(fixture, name, (h) => readFileSync(path.join(dir, h), "utf8")),
  );
  const worker = new Worker(
    path.resolve(__dirname, "../dist/script-worker.cjs"),
    { workerData: { program } },
  );
  const sent: string[] = [];
  let line = "";
  try {
    const result = await new Promise<string>((resolve, reject) => {
      worker.on("error", reject);
      worker.on("message", (m) => {
        if (m.type === "failure") return resolve(m.error);
        if (m.type === "done") return resolve("done");
        if (m.type !== "request") return;
        if (m.action === "send") {
          const lines = (line + m.payload).split("\r\n");
          line = lines.pop()!;
          for (const cmd of lines) {
            if (cmd) sent.push(cmd);
            const room = cmd && rooms.length ? rooms.shift() : "";
            const text = "\r\n" + room + "\r\n[2860,2930,640] ";
            worker.postMessage({ type: "data", text: text.slice(0, -20) });
            worker.postMessage({ type: "data", text: text.slice(-20) });
          }
        }
        worker.postMessage({ type: "response", id: m.id, value: 0 });
      });
    });
    return { result, sent };
  } finally {
    await worker.terminate();
  }
}

test("산촌 SCS의 두 번째 남쪽 이동이 빠지면 서쪽 임무 방에 들어가지 않는다", async () => {
  const { sent, result } = await run([first, first], [1, 2, 3]);
  assert.deepEqual(sent, ["남", "남"]);
  assert.match(result, /산촌/);
});
test("실제 SCS의 남·남·서 도착을 확인한 뒤 일반 사냥을 허용한다", async () => {
  const { sent, result } = await run([first, second, third], [1, 2, 3]);
  assert.equal(result, "done");
  assert.deepEqual(sent, ["남", "남", "서", "귀신 쳐", "멸겁화"]);
});
test("7번 방에 임무 몹이 있으면 묶음 공격과 무대상 시전을 모두 차단한다", async () => {
  for (const room of [
    tiger,
    third + "\n새끼호랑이가 있다.",
    third + "\n어미호랑이가 있다.",
  ]) {
    const { sent, result } = await run([room], [7]);
    assert.deepEqual(sent, ["남서"]);
    assert.match(result, /임무/);
  }
});
test("산촌 입구에서 SCS에 지정된 첫 방으로 이동한다", async () => {
  const { sent, result } = await run(
    [...Array(14).fill(""), entry, first],
    [0, 1],
  );
  assert.equal(result, "done");
  assert.deepEqual(sent.slice(-3), ["남", "귀신 쳐", "멸겁화"]);
});

test("50번이 이미 첫 방이면 다시 남쪽으로 이동하지 않고 SCS에 합류한다", async () => {
  const { sent, result } = await run(
    [first, first, second, third],
    [50, 1, 2, 3],
  );
  assert.equal(result, "done");
  assert.deepEqual(sent, ["북", "봐", "남", "서", "귀신 쳐", "멸겁화"]);
});

test("임무 방은 이름이 빠져도 출구로 차단하고 일반 호랑이귀신은 허용한다", async () => {
  const blocked = await run([tiger.split("슬프게")[0]], [7]);
  assert.match(blocked.result, /임무/);
  assert.deepEqual(blocked.sent, ["남서"]);
  const normal = await run([third + "\n호랑이귀신이 있다."], [7]);
  assert.equal(normal.result, "done");
  assert.deepEqual(normal.sent, [
    "남서",
    "거미귀신 쳐",
    "여우귀신 쳐",
    "귀신 쳐",
    "멸겁화",
  ]);
});
