import { test } from "node:test";
import assert from "node:assert/strict";
import { compile } from "../src/script/compiler";
import { preprocess } from "../src/script/source";
import { Runtime } from "../src/script/runtime";
const program = (s: string) => compile(preprocess(s, "test.scs", () => ""));
test("reference mutation, globals arrays and partial transmit", async () => {
  const sent: string[] = [];
  const r = new Runtime(
    program(
      '글월 a[2]; f(글월 s){strcat(s,"나");} 여기부터(){글월 x="가"; f(x); a[0]=x;보내기("|");보내기(a[0]);정수보내기(3);보내기("||");}',
    ),
    {
      send: async (s) => {
        sent.push(s);
      },
    },
  );
  await r.run();
  assert.equal(sent.join(""), "\r\n가나3\r\n\r\n");
});
test("pattern states chunked receive and waits", async () => {
  const sent: string[] = [];
  const r = new Runtime(
    program(
      '여기부터(){찾을글("혼이`쓰러졌다 싸움이`끝났습니다");지연(5);정수보내기(찾은글번호());찾은글정리();정수보내기(찾은글번호());만약(제한글마중("준비",50))보내기("완료|");}',
    ),
    {
      send: async (s) => {
        sent.push(s);
      },
    },
  );
  const work = r.run();
  setTimeout(() => {
    r.feed("혼이 쓰");
    r.feed("\x1b[31m러졌다");
  }, 10);
  setTimeout(() => r.feed("준비"), 100);
  await work;
  assert.equal(sent.join(""), "10완료\r\n");
});
test("stop interrupts tight loop and delay; pause prevents transmission", async () => {
  const sent: string[] = [];
  const r = new Runtime(
    program('여기부터(){맴돌이(1){지연(1);보내기("a|");}}'),
    {
      send: async (s) => {
        sent.push(s);
      },
    },
  );
  const work = r.run();
  r.pause();
  await new Promise((x) => setTimeout(x, 40));
  assert.equal(sent.length, 0);
  r.resume();
  await new Promise((x) => setTimeout(x, 40));
  r.stop();
  await work;
  const n = sent.length;
  await new Promise((x) => setTimeout(x, 30));
  assert.equal(sent.length, n);
  assert.ok(n > 0);
});
test("unsupported send escapes fail instead of silent transmission", async () => {
  const r = new Runtime(program('여기부터(){보내기("$Z|");}'), {
    send: async () => {
      throw Error("should not send");
    },
  });
  await assert.rejects(r.run(), /지원하지 않는/);
});

test("escaped dollar is literal", async () => {
  let s = "";
  const r = new Runtime(program('여기부터(){보내기("$$");}'), {
    send: async (x) => {
      s += x;
    },
  });
  await r.run();
  assert.equal(s, "$");
});
test("undefined vars, memory and divide zero fail with locations", async () => {
  for (const s of [
    "여기부터(){보내기(x);}",
    "여기부터(){정수 a[10001];}",
    "여기부터(){정수 a=1/0;}",
  ]) {
    await assert.rejects(
      new Runtime(program(s), { send: async () => {} }).run(),
      /test.scs:1/,
    );
  }
});
test("tight loop stop yields to event loop", async () => {
  const r = new Runtime(program("여기부터(){맴돌이(1){}}"), {
    send: async () => {},
  });
  const work = r.run();
  setTimeout(() => r.stop(), 20);
  await work;
  assert.equal(r.stopped, true);
});
test('loop local arrays reuse bounded memory',async()=>{const r=new Runtime(program('여기부터(){정수 i;for(i=0;i<15;i++){정수 a[10000];a[0]=i;}}'),{send:async()=>{}});await r.run();});

const waiting = (units: number) => {
  const sent: string[] = [];
  const r = new Runtime(
    program('여기부터(){정수보내기(제한글마중("준비",' + units + "));}"),
    { send: async (s) => { sent.push(s); } },
  );
  return { r, sent };
};
const elapsed = async (work: () => Promise<unknown>) => {
  const start = performance.now();
  await work();
  return performance.now() - start;
};
test("제한글마중은 지정한 실제 시간만큼 기다린다", async () => {
  const { r, sent } = waiting(100);
  const ms = await elapsed(() => r.run());
  assert.deepEqual(sent, ["0"]);
  assert.ok(ms >= 950 && ms < 1300, String(ms));
});
test("제한글마중은 문구가 도착하면 바로 끝난다", async () => {
  const { r, sent } = waiting(500);
  setTimeout(() => r.feed("준"), 50);
  setTimeout(() => r.feed("비"), 100);
  const ms = await elapsed(() => r.run());
  assert.deepEqual(sent, ["1"]);
  assert.ok(ms >= 80 && ms < 1000, String(ms));
});
test("제한글마중은 일시정지한 시간을 빼고, 재개 후 도착한 문구도 찾는다", async () => {
  const { r, sent } = waiting(50);
  setTimeout(() => r.pause(), 100);
  setTimeout(() => r.resume(), 1100);
  const ms = await elapsed(() => r.run());
  assert.deepEqual(sent, ["0"]);
  assert.ok(ms >= 1400 && ms < 2000, String(ms));

  const late = waiting(50);
  setTimeout(() => late.r.pause(), 100);
  setTimeout(() => late.r.resume(), 1100);
  setTimeout(() => late.r.feed("준비"), 1250);
  await late.r.run();
  assert.deepEqual(late.sent, ["1"]);
});
test("제한글마중 시간이 0이어도 이미 받은 문구를 한 번 확인한다", async () => {
  for (const [text, expected] of [["준비", "1"], ["", "0"]]) {
    const { r, sent } = waiting(0);
    r.feed(text);
    await r.run();
    assert.deepEqual(sent, [expected]);
  }
});

const execute = async (source: string) => {
  const sent: string[] = [];
  const r = new Runtime(program(source), {
    send: async (s) => { sent.push(s); },
  });
  let error = "";
  await r.run().catch((e) => { error = e.message; });
  return { r, sent, error };
};
test("기다리며 서로 이어 부르는 함수는 깊이와 배열 메모리를 쌓지 않는다", async () => {
  const { r, sent, error } = await execute(
    "정수 n; 가(){정수 a[10000]; 지연(1); n++; 만약(n<200){나();}아니면 정수보내기(n);} 나(){가();} 여기부터(){가();}",
  );
  assert.equal(error, "");
  assert.deepEqual(sent, ["200"]);
  assert.equal(r.calls, 0);
  assert.equal(r.allocated, 0);
});
test("끝없는 재귀는 종류와 관계없이 호출 깊이 오류로 끝난다", async () => {
  for (const source of [
    "가(){가();} 여기부터(){가();}",
    "가(){나();} 나(){만약(1){가();}} 여기부터(){가();}",
    "가(){지연(0); 가();} 여기부터(){가();}",
    // 부른 뒤에 할 일이 남거나 인자가 있으면 기다리더라도 깊이가 쌓인다.
    "정수 n; 가(){지연(1); 가(); n++;} 여기부터(){가();}",
    "가(){지연(1); 맴돌이(1){가();}} 여기부터(){가();}",
    '가(글월 s){지연(1); 가(s);} 여기부터(){가("a");}',
    "정수 가(){지연(1); 되돌리기 가();} 여기부터(){가();}",
  ]) {
    const { error } = await execute(source);
    assert.match(error, /함수 호출 깊이 한도\(128\)/, source);
  }
});
test("전송만 하는 끝없는 재귀도 전과 같은 횟수에서 멈춘다", async () => {
  const { sent, error } = await execute('가(){보내기("a"); 가();} 여기부터(){가();}');
  assert.match(error, /깊이 한도/);
  assert.ok(sent.length <= 127, String(sent.length));
});
test("마지막에 부른 함수의 반환값과 지역 변수는 호출한 함수에 섞이지 않는다", async () => {
  const { sent, error } = await execute(
    "정수 나(){되돌리기 5;} 가(){정수 x=3; 나();} 여기부터(){정수보내기(가());정수보내기(나());}",
  );
  assert.equal(error, "");
  assert.deepEqual(sent, ["0", "5"]);
  const leak = await execute("나(){정수보내기(x);} 가(){정수 x=3; 나();} 여기부터(){가();}");
  assert.match(leak.error, /정의되지 않은 변수: x/);
});
