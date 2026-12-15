import { test } from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import { readFileSync } from "node:fs";
import path from "node:path";
import { compile } from "../../src/script/compiler";
import { preprocess } from "../../src/script/source";
import { ScriptService } from "../../src/script/service";
import { MountainRoute } from "../../src/script/mountain-route";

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

async function run(
  rooms: string[],
  nums: number[],
  tail = '보내기("|귀신 쳐|"); 기술쓰기();',
) {
  const steps = nums
    .map((n) => "방번호=" + n + '; 보내기(방목록[방번호]); 보내기("|");')
    .join("\n");
  return execute(
    source.slice(0, source.lastIndexOf("여기부터()")) +
      "여기부터(){ 공통파일초기화(); 개별파일초기화(); " +
      steps +
      tail +
      " }",
    name,
    dir,
    rooms,
  );
}

// 실제 서버 대신 명령마다 rooms의 응답을 하나씩 돌려주는 가짜 host다.
async function execute(
  text: string,
  file: string,
  headers: string,
  rooms: string[],
) {
  const program = compile(
    preprocess(text, file, (h) => readFileSync(path.join(headers, h), "utf8")),
  );
  const worker = new Worker(
    path.resolve(__dirname, "../dist/script-worker.cjs"),
    { workerData: { program } },
  );
  const sent: string[] = [];
  let line = "";
  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await new Promise<string>((resolve, reject) => {
      worker.on("error", reject);
      // 보호가 풀리면 원본 SCS는 끝없이 반복하므로 시간을 제한한다.
      timer = setTimeout(() => resolve("시간 초과"), 15000);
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
    clearTimeout(timer);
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

const prompt = "[2860,2930,640] ";
const chats = [
  "철수 : 어미호랑이 어디 있나요?",
  prompt + "철수 : 어미호랑이 어디 있나요?",
  prompt + prompt + "당신 : 새끼호랑이가 있다.",
  prompt + '당신은 "___새끼호랑이 보신 분?___" 하고 외칩니다.',
  "> 어미호랑이 봐",
];
const mobs = [
  "새끼호랑이가 있다.",
  "슬프게 울부짖고 있는 어미호랑이가 앉아 있다.",
  prompt + "어미호랑이가 당신을 사정없이 공격한다!",
  prompt + "당신은 새끼호랑이를 주먹으로 조금 아프게 때렸습니다. [12]",
  prompt + "새끼호랑이가 서쪽에서 왔습니다.",
  "슬프게 울부짖고 있는 어미\r\n호랑이가 앉아 있다.",
  // 몹도 채팅과 같은 형식으로 말한다.
  prompt + "어미호랑이 : 어흥~",
  // 형식을 확인하지 못한 출력은 안전하게 중지한다.
  '철수가 "어미호랑이 어디 있나요?" 하고 외칩니다.',
  "철수가 어미호랑이 보고 굴러다닙니다. 뒹굴뒹굴~~~!!!",
];

// 첫 청크는 이동을 보내기 전에, 나머지는 보낸 뒤에 도착한다.
async function stopped(chunks: string[], before = 0) {
  const route = new MountainRoute();
  const runtime = {
    globals: new Map([
      ["방목록", { value: ["", "", "", "", "남"] }],
      ["방번호", { value: 4 }],
    ]),
    str: String,
    sleep: async () => {},
  } as any;
  const move = () =>
    route.send(runtime, "남", async () => route.feed(third + "\r\n" + prompt));
  await move();
  route.feed("\r\n");
  try {
    for (const [i, chunk] of chunks.entries()) {
      if (i === before && i) await move();
      route.feed(chunk);
    }
    route.check();
    return false;
  } catch (e: any) {
    assert.match(e.message, /임무 대상 감지/);
    return true;
  }
}

test("채팅과 명령 에코 속 임무 몹 이름은 어느 위치에서 나뉘어 와도 멈추지 않는다", async () => {
  for (const line of chats) {
    const text = line + "\r\n" + prompt;
    assert.equal(await stopped([...text]), false, line);
    for (let i = 1; i < text.length; i++)
      assert.equal(
        await stopped([text.slice(0, i), text.slice(i)]),
        false,
        line + " / " + i,
      );
  }
});
test("방, 전투, 이동으로 나타난 임무 몹은 어느 위치에서 나뉘어 와도 멈춘다", async () => {
  for (const line of mobs) {
    const text = line + "\r\n" + prompt;
    assert.equal(await stopped([...text]), true, line);
    for (let i = 1; i < text.length; i++)
      assert.equal(
        await stopped([text.slice(0, i), text.slice(i)]),
        true,
        line + " / " + i,
      );
    // 채팅 바로 다음 줄에 나타나도 놓치지 않는다.
    assert.equal(await stopped([chats[0] + "\r\n" + text]), true, line);
  }
});
test("줄 중간에 이동을 보내도 앞부분을 잊지 않는다", async () => {
  // 이동 응답이 끼어들지 않도록 전송만 하고 바로 나머지 줄을 받는다.
  const cut = async (head: string, rest: string) => {
    const route = new MountainRoute();
    const runtime = {
      globals: new Map([
        ["방목록", { value: ["", "", "", "", "남"] }],
        ["방번호", { value: 4 }],
      ]),
      str: String,
      sleep: async () => {},
    } as any;
    const move = (text: string) =>
      route.send(runtime, "남", async () => route.feed(text));
    const room = "\r\n" + third + "\r\n" + prompt;
    await move(room + "\r\n" + head);
    await move(rest + room);
  };
  await cut("철수 : 어", "미호랑이 봤어요\r\n");
  await cut("철수 : ", "어미호랑이 봤어요\r\n");
  await assert.rejects(cut("어미", "호랑이가 있다.\r\n"), /임무/);
});

test("사냥 중 채팅에 임무 몹 이름이 나와도 실제 워커는 공격을 계속한다", async () => {
  const { sent, result } = await run([third + "\n" + chats[1]], [7]);
  assert.equal(result, "done");
  assert.deepEqual(sent, [
    "남서",
    "거미귀신 쳐",
    "여우귀신 쳐",
    "귀신 쳐",
    "멸겁화",
  ]);
});
test("채팅과 임무 몹이 함께 도착하면 실제 워커는 공격하지 않는다", async () => {
  const { sent, result } = await run(
    [third + "\n새끼호랑이가 있다.\n" + chats[1]],
    [7],
  );
  assert.deepEqual(sent, ["남서"]);
  assert.match(result, /임무/);
});

test("확인한 방에 다음 이동 출구가 없으면 이동과 공격을 보내지 않는다", async () => {
  const { sent, result } = await run([third, third], [6, 7]);
  assert.deepEqual(sent, ["남"]);
  assert.match(result, /7번 이동 출구 불일치/);
});
test("이동 뒤 방 도착을 확인하지 못하면 공격을 보내지 않는다", async () => {
  const { sent, result } = await run([""], [7]);
  assert.deepEqual(sent, ["남서"]);
  assert.match(result, /7번 방 도착 미확인/);
});

const fork =
  "<< 산속 >>\n출구는 남 쪽으로 길게 이어져 있다.\n갈수 있는 곳은 남서 이다.";
const refusal = "전투중엔 움직일수 없습니다.";
test("전투 중 이동 거절이면 묶음 공격을 빼고 기존 SCS의 방이동으로 제어를 넘긴다", async () => {
  const { sent, result } = await run(
    [fork, refusal],
    [6],
    ' 방번호=7; 방이동(); 보내기("방번호 "); 정수보내기(방번호); 보내기("|");',
  );
  assert.equal(result, "done");
  // SCS가 거절을 확인해 방번호를 되돌리고 현재 전투의 기술을 쓴다.
  assert.deepEqual(sent, ["남", "남서", "리젠!!! ", "멸겁화", "방번호 6"]);
});

const oldName = "산촌+by+델피에로.scs";
const oldDir = path.resolve(
  __dirname,
  "../OLD-UTF8/MUD/MUD/퇴마요새/혼잣말",
);
const oldSource = readFileSync(path.join(oldDir, oldName), "utf8");
// 원본의 방순차 선언까지 그대로 쓰고, 긴 사냥 반복만 지정한 이동으로 바꾼다.
const oldRun = (rooms: string[], nums: number[]) =>
  execute(
    oldSource.slice(0, oldSource.indexOf(' 찾을글("사냥')) +
      nums.map((n) => "방순서=" + n + "; 보내기(방순차[방순서]);").join(" ") +
      " }",
    oldName,
    oldDir,
    rooms,
  );

test("델피에로 산촌은 도착을 확인한 뒤에만 묶음 공격을 보낸다", async () => {
  const { sent, result } = await oldRun(
    [first, "", "", second, "", "", third],
    [1, 2, 3],
  );
  assert.equal(result, "done");
  const attack = ["귀신 쳐", "멸"];
  assert.deepEqual(sent, ["남", ...attack, "남", ...attack, "서", ...attack]);
});
test("델피에로 산촌도 임무 몹, 방 불일치, 출구 불일치, 도착 미확인에서 공격하지 않는다", async () => {
  for (const [rooms, nums, expected, error] of [
    [[third + "\n새끼호랑이가 있다."], [7], ["남서"], /임무/],
    [[tiger.split("슬프게")[0]], [7], ["남서"], /임무/],
    [[first, "", "", first], [1, 2, 3], ["남", "귀신 쳐", "멸", "남"], /2번 방 불일치/],
    [[third, "", "", third], [6, 7], ["남", "귀신 쳐", "멸"], /출구 불일치/],
    [[""], [7], ["남서"], /도착 미확인/],
  ] as [string[], number[], string[], RegExp][]) {
    const { sent, result } = await oldRun(rooms, nums);
    assert.deepEqual(sent, expected);
    assert.match(result, error);
  }
});
test("델피에로 산촌은 이동 거절이면 공격을 빼고, 채팅 속 이름에는 멈추지 않는다", async () => {
  const refused = await oldRun([fork, "", "", refusal], [6, 7]);
  assert.equal(refused.result, "done");
  assert.deepEqual(refused.sent, ["남", "귀신 쳐", "멸", "남서"]);
  const chat = await oldRun([third + "\n" + chats[1]], [7]);
  assert.equal(chat.result, "done");
  assert.deepEqual(chat.sent, ["남서", "귀신 쳐", "멸"]);
});
test("수정하지 않은 델피에로 원본 전체도 첫 방의 임무 몹에서 공격 없이 멈춘다", async () => {
  const { sent, result } = await execute(oldSource, oldName, oldDir, [
    "당신 : 산촌 깡그리 다 멸겁화로 잡기!!!",
    "",
    first + "\n어미호랑이가 있다.",
  ]);
  assert.deepEqual(sent, [
    "산촌 깡그리 다 멸겁화로 잡기!!! 하",
    "모조리 다 때려잡자! 하",
    "남",
  ]);
  assert.match(result, /임무/);
});

test("산촌 입구 이동과 정신력 확인 전송도 ScriptService의 묶음과 간격 제한을 따른다", async () => {
  const sent: { text: string; at: number }[] = [];
  let probes = 0;
  const result = await new Promise<string>((resolve) => {
    const svc = new ScriptService({
      workerPath: path.resolve(__dirname, "../dist/script-worker.cjs"),
      canRun: () => true,
      logEnd: () => {},
      event: (e) => {
        if (e.type === "failure") resolve(e.error);
        if (e.type === "state" && e.state === "completed") resolve("done");
      },
      send: (text) => {
        sent.push({ text, at: performance.now() });
        const last = text.endsWith("서\r\n") ? entry : "";
        // 첫 확인은 정신력 부족, 다음 확인은 회복으로 응답한다.
        if (sent.some((s) => s.text.endsWith("서\r\n")) && text === "\r\n") probes++;
        const mana = probes < 3 ? 100 : 2930;
        setImmediate(() =>
          svc.feed("\r\n" + last + "\r\n[2860," + mana + ",640] "),
        );
      },
    });
    svc.sourceFile = path.join(dir, name);
    const text =
      source.slice(0, source.lastIndexOf("여기부터()")) +
      '여기부터(){ 공통파일초기화(); 개별파일초기화(); 방번호=0; 보내기(방목록[0]); 보내기("|"); 기술쓰기(); }';
    svc.setHeaderRoot(dir);
    svc.translate(text);
    svc.run(text);
  });
  assert.equal(result, "done");
  assert.deepEqual(
    sent.map((s) => s.text.split("\r\n").slice(0, -1)),
    [
      ["북", "나가는길", "북", "서", "북", "서", "북", "북", "북", "북"],
      ["북", "북", "북", "북", "서"],
      [""],
      [""],
      [""],
      [],
      [""],
    ],
  );
  assert.equal(sent[5].text, "멸겁화");
  sent.slice(1).forEach(({ at }, i) => {
    const lines = sent[i].text.split("\r\n").length - 1;
    const gap = lines === 10 ? 1500 : lines ? 150 : 20;
    assert.ok(at - sent[i].at >= gap - 1, i + ": " + (at - sent[i].at));
  });
});
