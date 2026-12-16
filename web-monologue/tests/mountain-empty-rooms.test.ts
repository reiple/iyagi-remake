import { test } from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import { readFileSync } from "node:fs";
import path from "node:path";
import { compile } from "../../src/script/compiler";
import { preprocess } from "../../src/script/source";

const name = "(80)산촌_멸겁화.scs";
const dir = path.resolve(__dirname, "../OLD-UTF8/스킬사냥V1.1");
const workerPath = path.resolve(__dirname, "../dist/script-worker.cjs");
// 빈 방 하나에 약 3초가 걸리므로 워커의 시계만 가상으로 돌린다. 혼잣말과 실행기는 그대로다.
const fastClock = `
  let now = Date.now();
  Date.now = () => now;
  globalThis.setTimeout = (done, ms = 0) => setImmediate(() => { now += ms; done(); });
  require(${JSON.stringify(workerPath)});
`;
const narrow = "<< 좁은 산길 >>\n출구는 ";
const anchors: Record<number, string> = {
  0: narrow + "동 남 쪽으로 길게 이어져 있다.",
  1: narrow + "서 남 북 쪽으로 길게 이어져 있다.\n갈수 있는 곳은 아래 이다.",
  2: narrow + "서 남 북 쪽으로 길게 이어져 있다.",
  3: narrow + "동 서 남 쪽으로 길게 이어져 있다.",
};
anchors[50] = anchors[1];
const open =
  "<< 산속 >>\n출구는 동 서 남 북 쪽으로 길게 이어져 있다.\n갈수 있는 곳은 북동 북서 남동 남서 이다.";
const move = /^(?:동|서|남|북|남동|남서|북동|북서|봐)$/;

// 원본 SCS 전체를 실제 워커에서 실행한다. 서버는 명령마다 바로 답하는 가짜다.
async function hunt(rooms: number, mobAt = 0) {
  const program = compile(
    preprocess(readFileSync(path.join(dir, name), "utf8"), name, (h) =>
      readFileSync(path.join(dir, h), "utf8"),
    ),
  );
  const worker = new Worker(fastClock, {
    eval: true,
    workerData: { program },
    resourceLimits: { maxOldGenerationSizeMb: 64, stackSizeMb: 4 },
  });
  let line = "";
  let steps = -Infinity; // 나가는길 뒤 13번째 이동이 산촌 입구(0번)다.
  let visited = 0;
  const casts: number[] = [];
  const reply = (cmd: string) => {
    if (cmd === "나가는길") steps = -13;
    else if (move.test(cmd) && ++steps >= 0) {
      visited = steps + 1;
      return anchors[steps && ((steps - 1) % 50) + 1] ?? open;
    }
    if (cmd === "엑토스탭 봐") return "완전한 상태";
    if (cmd === "점수") return "당신은 이제 뿌듯한 포만감";
    if (cmd === "멸겁화") {
      casts.push(visited);
      return "누구를 공격하나요?";
    }
    if (cmd === "귀신 쳐")
      return visited === mobAt && !casts.length
        ? "당신은 귀신을 때렸습니다."
        : "여기에는 귀신이 없습니다.";
    if (cmd.endsWith("귀신 쳐")) return "그런 것은 이곳에 없습니다.";
    return "";
  };
  try {
    const result = await new Promise<string>((resolve, reject) => {
      worker.on("error", reject);
      worker.on("message", (m) => {
        if (m.type === "failure") return resolve(m.error);
        if (m.type === "done") return resolve("done");
        if (m.type !== "request") return;
        const lines = (line + m.payload).split("\r\n");
        line = lines.pop()!;
        for (const cmd of lines)
          worker.postMessage({
            type: "data",
            text: "\r\n" + reply(cmd) + "\r\n[2860,2930,640] ",
          });
        if (visited >= rooms) return resolve("계속");
        worker.postMessage({ type: "response", id: m.id, value: 0 });
      });
    });
    return { result, visited, casts };
  } finally {
    await worker.terminate();
  }
}

test("산촌은 빈 방이 500개 이어져도 호출 깊이 한도로 멈추지 않는다", { timeout: 60000 }, async () => {
  assert.deepEqual(await hunt(500), { result: "계속", visited: 500, casts: [] });
});

test("산촌은 긴 빈 방 뒤에 만난 몹을 잡고 다시 이동한다", { timeout: 60000 }, async () => {
  assert.deepEqual(await hunt(300, 150), {
    result: "계속",
    visited: 300,
    casts: [150],
  });
});
