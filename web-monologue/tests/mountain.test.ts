import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { waitForMountainMana } from "../../src/script/mountain-mana";
import { Worker } from "node:worker_threads";
import { compile } from "../../src/script/compiler";
import { preprocess } from "../../src/script/source";

for (const mountain of [true, false]) {
  test(
    mountain
      ? "산촌은 정신력 부족 시 회복을 확인하고 멸겁화를 보낸다"
      : "다른 사냥 파일은 대기 없이 전송한다",
    { timeout: 8000 },
    async (t) => {
      const name = mountain ? "(80)산촌_멸겁화.scs" : "다른사냥.scs";
      const program = compile(
        preprocess(
          "#정의 전체방수 51\n#포함 <USE_SKILL.H>\n개별파일초기화(){} 여기부터(){ 공통파일초기화(); 기술쓰기(); }",
          name,
          (header) =>
            fs.readFileSync(
              path.resolve(__dirname, "../OLD-UTF8/스킬사냥V1.1", header),
              "utf8",
            ),
        ),
      );
      const worker = new Worker(
        path.resolve(__dirname, "../dist/script-worker.cjs"),
        { workerData: { program } },
      );
      t.after(() => worker.terminate());
      const sent: string[] = [];
      await new Promise<void>((resolve, reject) => {
        worker.on("error", reject);
        worker.on("message", (m) => {
          if (m.type === "failure") reject(Error(m.error));
          if (m.type === "done") resolve();
          if (m.type !== "request") return;
          if (m.action === "send") {
            sent.push(m.payload);
            if (sent.length === 1) {
              worker.postMessage({ type: "data", text: "[2860,36" });
              worker.postMessage({ type: "data", text: "3,640] " });
            } else if (m.payload === "\r\n") {
              worker.postMessage({
                type: "data",
                text: "\r\n[2860,1535,640] ",
              });
            }
          }
          worker.postMessage({ type: "response", id: m.id, value: 0 });
        });
      });
      assert.deepEqual(
        sent,
        mountain
          ? ["\r\n", "\r\n", "멸겁화", "\r\n"]
          : ["\r\n", "멸겁화", "\r\n"],
      );
    },
  );
}

test("최근 프롬프트의 정신력이 469면 지연 없이 첫 확인에서 통과한다", async () => {
  const runtime = {
    buffer: "[2860,363,640] [2860,469,640] 피해 [17450]",
    sleep: async () => {},
  };
  await waitForMountainMana(runtime, async () =>
    assert.fail("추가 조회 불필요"),
  );
});

test("회복 중 한 번 분량에 도달해도 세 번 분량까지 기다린다", async () => {
  const runtime = {
    buffer: "[2860,832,640] [2860,350,640]",
    sleep: async () => {},
  };
  const readings = [643, 936, 1229, 1522];
  await waitForMountainMana(runtime, async () => {
    const mp = readings.shift();
    assert.ok(mp);
    runtime.buffer += "\r\n[2860," + mp + ",640] ";
  });
  assert.equal(readings.length, 0);
});

test("최신 프롬프트가 분할되면 앞선 고정신력 값으로 시전하지 않는다", async () => {
  const runtime = {
    buffer: "[2860,1535,640]\r\n[2860,3",
    sleep: async (ms: number) => {
      if (ms > 250) runtime.buffer += "63,640] ";
    },
  };
  let polls = 0;
  await waitForMountainMana(runtime, async () => {
    polls++;
    runtime.buffer += "\r\n[2860,1535,640] ";
  });
  assert.equal(polls, 1);
});

test("확인 요청 전의 높은 정신력만 남아 있으면 재조회한다", async () => {
  const runtime = {
    buffer: "[2860,1535,640]",
    receivedChars: 70000,
    sleep: async () => {},
  };
  let polls = 0;
  await waitForMountainMana(
    runtime,
    async () => {
      polls++;
      runtime.buffer = "[2860,600,640]";
      runtime.receivedChars += runtime.buffer.length;
    },
    70000,
  );
  assert.equal(polls, 1);
});

test("프롬프트가 끊겨도 회복 확인은 96초로 제한한다", async () => {
  let elapsed = 0,
    polls = 0;
  const runtime = {
    buffer: "[2860,0,640]",
    sleep: async (ms: number) => {
      elapsed += ms;
    },
  };
  await waitForMountainMana(runtime, async () => {
    polls++;
    runtime.buffer = "";
  });
  assert.equal(polls, 24);
  assert.equal(elapsed, 96250);
});
