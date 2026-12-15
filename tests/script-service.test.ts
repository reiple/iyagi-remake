import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { ScriptService } from "../src/script/service";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
test("worker terminates a tight loop; stale source rejected; paused worker cannot send", async () => {
  const sent: string[] = [];
  const svc = new ScriptService({
    workerPath: path.resolve("dist/script-worker.cjs"),
    canRun: () => true,
    send: (s) => sent.push(s),
    event: () => {},
    logEnd: () => {},
  });
  try {
    let source = "여기부터(){맴돌이(1){}}";
    svc.translate(source);
    assert.throws(() => svc.run(source + " "), /먼저 번역/);
    svc.run(source);
    await sleep(60);
    svc.stop();
    assert.equal(svc.worker, undefined);
    source = '여기부터(){맴돌이(1){보내기("a|");지연(1);}}';
    svc.translate(source);
    svc.run(source);
    svc.pause();
    await sleep(80);
    assert.equal(sent.length, 0);
    svc.resume();
    await sleep(120);
    assert.ok(sent.length > 0);
    svc.stop();
    const n = sent.length;
    await sleep(40);
    assert.equal(sent.length, n);
  } finally {
    svc.stop();
  }
});
test("worker error includes source line and disconnected run is rejected", async () => {
  let failure = "";
  const svc = new ScriptService({
    workerPath: path.resolve("dist/script-worker.cjs"),
    canRun: () => true,
    send: () => {},
    event: (e) => {
      if (e.type === "failure") failure = e.error;
    },
    logEnd: () => {},
  });
  try {
    const src = "여기부터(){정수 a[2];a[5]=1;}";
    svc.translate(src);
    svc.run(src);
    await sleep(150);
    assert.match(failure, /배열 인덱스/);
    svc.options.canRun = () => false;
    assert.throws(() => svc.run(src), /연결 후/);
  } finally {
    svc.stop();
  }
});
import fs from 'node:fs';import os from 'node:os';
test('different header versions never silently win',()=>{const base=fs.mkdtempSync(path.join(os.tmpdir(),'iyagi-headers-'));const other=path.join(base,'v2');fs.mkdirSync(other);const src=path.join(base,'test.scs');fs.writeFileSync(src,'#포함 <CUSTOM.H>\n여기부터(){foo();}');fs.writeFileSync(path.join(base,'CUSTOM.H'),'foo(){보내기("v1|");}');fs.writeFileSync(path.join(other,'CUSTOM.H'),'foo(){보내기("v2|");}');const svc=new ScriptService({workerPath:'unused',canRun:()=>false,send:()=>{},event:()=>{},logEnd:()=>{}});try{svc.load(src);svc.setHeaderRoot(other);assert.throws(()=>svc.translate(fs.readFileSync(src,'utf8')),/여러 버전|충돌/);}finally{fs.rmSync(base,{recursive:true,force:true});}});
test('worker output is bounded and backpressured',async()=>{const outputs:string[]=[];const svc=new ScriptService({workerPath:path.resolve('dist/script-worker.cjs'),canRun:()=>true,send:()=>{},event:e=>{if(e.type==='output')outputs.push(e.text);},logEnd:()=>{}});try{const src='여기부터(){맴돌이(1){글월쓰기("'+ 'x'.repeat(10000)+'");}}';svc.translate(src);svc.run(src);await sleep(350);svc.stop();assert.ok(outputs.length>0&&outputs.length<=5);assert.ok(outputs.every(s=>s.length<4200));}finally{svc.stop();}});

type Sent = { text: string | number; at: number };
const service = (sent: Sent[], options: object = {}) =>
  new ScriptService({
    workerPath: path.resolve("dist/script-worker.cjs"),
    canRun: () => true,
    send: (text) => sent.push({ text, at: performance.now() }),
    sendByte: (text) => sent.push({ text, at: performance.now() }),
    event: () => {},
    logEnd: () => {},
    ...options,
  });
const start = (svc: ScriptService, source: string) => {
  svc.translate(source);
  svc.run(source);
};
const gaps = (sent: Sent[]) => sent.slice(1).map((s, i) => s.at - sent[i].at);
// 워커는 실제로 실행하고 ScriptService의 시계만 1ms씩 돌려 긴 대기를 빠르게 확인한다.
function fakeClock(t: any) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 100000 });
  t.mock.method(performance, "now", () => Date.now());
  return async (svc: ScriptService, done: () => boolean) => {
    const limit = process.hrtime.bigint() + 10_000_000_000n;
    while (!done()) {
      assert.ok(process.hrtime.bigint() < limit, "시간 초과");
      if (svc.sendTimers.size) t.mock.timers.tick(1);
      else await new Promise((r) => setImmediate(r));
    }
  };
}
const numbered = (n: number) => Array.from({ length: n }, (_, i) => i + 1 + "|").join("");

test("간격 없이 반복해도 완성된 명령 사이를 실제로 150ms 이상 띄운다", async () => {
  const sent: Sent[] = [];
  const svc = service(sent);
  try {
    start(svc, '여기부터(){맴돌이(1){보내기("a|");}}');
    await sleep(1200);
    svc.stop();
    assert.ok(sent.length >= 3, String(sent.length));
    // 타이머와 시각 측정의 반올림 오차 1ms만 허용한다.
    assert.ok(gaps(sent).every((ms) => ms >= 149), gaps(sent).join());
  } finally {
    svc.stop();
  }
});
test("묶음은 10개씩 순서대로 나누고 보낸 명령 수 x 150ms를 쉰다", async (t) => {
  const drive = fakeClock(t);
  for (const [count, sizes] of [
    [1, [1]],
    [3, [3]],
    [9, [9]],
    [10, [10]],
    [11, [10, 1]],
    [14, [10, 4]],
    [174, [...Array(17).fill(10), 4]],
  ] as [number, number[]][]) {
    const sent: Sent[] = [];
    const svc = service(sent);
    try {
      // 마지막 명령으로 묶음 뒤의 다음 전송 간격도 확인한다.
      start(svc, '여기부터(){보내기("' + numbered(count) + '");보내기("끝|");}');
      await drive(svc, () => svc.state === "completed");
      const lines = sent.map((s) => String(s.text).split("\r\n").length - 1);
      assert.deepEqual(lines, [...sizes, 1]);
      assert.equal(
        sent.map((s) => s.text).join(""),
        (numbered(count) + "끝|").replaceAll("|", "\r\n"),
      );
      assert.deepEqual(gaps(sent), sizes.map((n) => n * 150));
    } finally {
      svc.stop();
    }
  }
});
test("묶음 크기와 관계없이 반복 전송이 초당 약 6.7개 명령을 넘지 않는다", async (t) => {
  const drive = fakeClock(t);
  for (const body of [
    '보내기("' + numbered(9) + '");',
    '보내기("a|");',
    '보내기("' + numbered(19) + '");',
    '보내기("a|");보내기("b|c|d|");보내기("조각");보내기("|' + numbered(8) + '");',
  ]) {
    const sent: Sent[] = [];
    const svc = service(sent);
    try {
      start(svc, "여기부터(){맴돌이(1){" + body + "}}");
      await drive(svc, () => sent.length >= 21);
      // 마지막 전송 전까지 끝낸 명령 수를 마지막 전송까지 걸린 시간으로 나눈다.
      const commands = sent
        .slice(0, -1)
        .reduce((n, s) => n + String(s.text).split("\r\n").length - 1, 0);
      const rate = (commands * 1000) / (sent.at(-1)!.at - sent[0].at);
      assert.ok(rate > 6 && rate <= 1000 / 150 + 1e-9, body + " " + rate);
    } finally {
      svc.stop();
    }
  }
});
test("빈 줄도 명령으로 세고 줄바꿈 없는 마지막 조각은 그대로 보낸다", async (t) => {
  const drive = fakeClock(t);
  const sent: Sent[] = [];
  const svc = service(sent);
  try {
    start(
      svc,
      '여기부터(){보내기("|||||||||||남은 ");보내기("조각|");보내기("' +
        numbered(10) +
        '꼬리");보내기("|");}',
    );
    await drive(svc, () => svc.state === "completed");
    assert.deepEqual(
      sent.map((s) => s.text),
      [
        "\r\n".repeat(10),
        "\r\n남은 ",
        "조각\r\n",
        numbered(10).replaceAll("|", "\r\n") + "꼬리",
        "\r\n",
      ],
    );
    assert.deepEqual(gaps(sent), [1500, 150, 150, 1500]);
  } finally {
    svc.stop();
  }
});
test("한 줄을 나눠 보내는 글자와 바이트 조각은 20ms, 줄이 끝나면 150ms를 띄운다", async (t) => {
  const drive = fakeClock(t);
  const sent: Sent[] = [];
  const svc = service(sent);
  try {
    start(
      svc,
      '여기부터(){보내기("이번방은 ");정수보내기(7);보내기(" 번 방입니다|");보내기("$#65");보내기("$#13");보내기("다음|");}',
    );
    await drive(svc, () => svc.state === "completed");
    assert.deepEqual(
      sent.map((s) => s.text),
      ["이번방은 ", "7", " 번 방입니다\r\n", 65, 13, "다음\r\n"],
    );
    assert.deepEqual(gaps(sent), [20, 20, 150, 20, 150]);
  } finally {
    svc.stop();
  }
});
test("화면 출력은 100ms 제한을 지키고 게임 전송 간격을 바꾸지 않는다", async (t) => {
  const drive = fakeClock(t);
  const sent: Sent[] = [];
  const shown: number[] = [];
  const svc = service(sent, {
    event: (e: any) => e.type === "output" && shown.push(performance.now()),
  });
  try {
    start(svc, '여기부터(){보내기("a|");글월쓰기("x");보내기("b|");글월쓰기("y");글월쓰기("z");}');
    await drive(svc, () => svc.state === "completed");
    assert.deepEqual(gaps(sent), [150]);
    assert.deepEqual(shown.map((at) => at - sent[0].at), [100, 250, 350]);
  } finally {
    svc.stop();
  }
});
test("나눠 보내는 중 일시정지하면 나머지를 보류하고 재개 후 간격을 지켜 이어 보낸다", async (t) => {
  const drive = fakeClock(t);
  const sent: Sent[] = [];
  const svc = service(sent);
  const tick = (ms: number) => {
    for (let i = 0; i < ms; i++) t.mock.timers.tick(1);
  };
  try {
    start(svc, '여기부터(){보내기("' + numbered(24) + '");}');
    await drive(svc, () => sent.length === 1);
    tick(100);
    svc.pause();
    tick(200);
    // 간격이 남았을 때 재개하면 남은 시간을 채운다.
    svc.resume();
    tick(1150);
    assert.equal(sent.length, 1);
    await drive(svc, () => sent.length === 2);
    svc.pause();
    tick(5000);
    assert.equal(sent.length, 2);
    svc.resume();
    await drive(svc, () => svc.state === "completed");
    assert.equal(
      sent.map((s) => s.text).join(""),
      numbered(24).replaceAll("|", "\r\n"),
    );
    const [first, second] = gaps(sent);
    assert.ok(first >= 1500 && first <= 1520, String(first));
    assert.ok(second >= 5000 && second <= 5020, String(second));
  } finally {
    svc.stop();
  }
});
test("나눠 보내는 중 중지하거나 전송할 수 없게 되면 나머지를 보내지 않는다", async (t) => {
  const drive = fakeClock(t);
  for (const blocked of [false, true]) {
    const sent: Sent[] = [];
    let ready = true;
    const svc = service(sent, { canRun: () => ready });
    try {
      start(svc, '여기부터(){보내기("' + numbered(24) + '");}');
      await drive(svc, () => sent.length === 1);
      // 연결 끊김과 비밀 입력은 canRun이 거절한다.
      if (blocked) ready = false;
      else svc.stop();
      t.mock.timers.tick(10000);
      assert.equal(sent.length, 1);
      assert.equal(svc.state, blocked ? "error" : "stopped");
    } finally {
      svc.stop();
    }
  }
});
test("중지하고 바로 다시 실행해도 직전 전송과의 간격을 지킨다", async (t) => {
  const drive = fakeClock(t);
  for (const [bundle, gap] of [
    ["a|", 150],
    ["조각", 150],
    [numbered(3), 450],
    [numbered(9), 1350],
    [numbered(10), 1500],
  ] as [string, number][]) {
    const sent: Sent[] = [];
    const svc = service(sent);
    try {
      const source = '여기부터(){보내기("' + bundle + '");보내기("다음|");}';
      start(svc, source);
      await drive(svc, () => sent.length === 1);
      svc.run(source);
      await drive(svc, () => sent.length === 2);
      assert.equal(sent[1].text, sent[0].text);
      assert.deepEqual(gaps(sent), [gap]);
    } finally {
      svc.stop();
    }
  }
});
test("워커는 나눠 보낸 마지막 묶음이 나간 뒤에 다음으로 진행한다", async (t) => {
  const drive = fakeClock(t);
  const sent: Sent[] = [];
  const svc = service(sent);
  try {
    start(svc, '여기부터(){보내기("' + numbered(24) + '");}');
    for (const n of [1, 2]) {
      await drive(svc, () => sent.length === n);
      // 완료 응답이 먼저 갔다면 워커가 끝나 남은 묶음을 잃을 만큼 실제로 기다린다.
      const until = process.hrtime.bigint() + 100_000_000n;
      while (process.hrtime.bigint() < until)
        await new Promise((r) => setImmediate(r));
      assert.equal(svc.state, "running");
    }
    await drive(svc, () => svc.state === "completed");
    assert.equal(sent.length, 3);
  } finally {
    svc.stop();
  }
});
