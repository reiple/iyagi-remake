import test from "node:test";
import assert from "node:assert/strict";
import { syncBuiltinESMExports } from "node:module";
import timers from "node:timers/promises";
import {
  moveWithCheck,
  roomKey,
  id,
  script,
} from "./growth.mjs";
const before =
  "<<  초가집 입구 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n... 갈수 있는 곳은 위 아래 이다.\n[1168,910,225]";
const key = roomKey(before);
const agentFor = (t) => {
  // 가상 시각에서 쌓인 전송·조회 제한 상태가 다음 테스트에 남지 않게 한다.
  const url = new URL("./growth.mjs", import.meta.url);
  url.searchParams.set("test", t.name);
  return import(url.href);
};

test("실행 응답이 유실돼도 한 번만 요청하고 새 이동 응답까지 기다린다", async (t) => {
  const { resumeHunt } = await agentFor(t);
  let runs = 0,
    polls = 0;
  const character = {
    id,
    name: "전산학과",
    connected: true,
    loginState: "ready",
    connectionGeneration: 3,
    fileName: script.split("/").at(-1),
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("/run")) {
      assert.equal(JSON.parse(options.body).scriptToken, "stop-a");
      runs++;
      throw Error("응답 유실");
    }
    if (runs) polls++;
    return Response.json({
      character: { ...character, scriptState: runs ? "running" : "stopped" },
      text:
        "이전 사냥\n" +
        before +
        (polls >= 2 ? "\n> 점수\n[100,100,100]" : "") +
        (polls >= 3 ? "\n<< 오솔길 >>\n출구는 남 북 쪽" : ""),
    });
  });
  await resumeHunt(3, script, "stop-a");
  assert.equal(runs, 1);
  assert.equal(polls, 3);
});
async function simulate(t, responses) {
  const { command } = await agentFor(t);
  const seen = [];
  let text = "시작\n" + before;
  const c = {
    name: "전산학과",
    id,
    connected: true,
    loginState: "ready",
    scriptState: "stopped",
    fileName: script.split("/").at(-1),
    connectionGeneration: 1,
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert(url.includes("/characters/" + id + "/"));
    if (options.method === "POST") {
      const cmd = JSON.parse(options.body).text;
      seen.push(cmd);
      const reply = responses.shift();
      if (reply !== null) text += "\n> " + cmd + "\n" + reply;
      return Response.json({ ok: true });
    }
    return Response.json({ character: c, text });
  });
  return { send: (...args) => command(1, ...args), seen, c };
}
test("수련 결과 한가운데 들어온 모니터 조회 기록만 제거", async (t) => {
  const { send, seen } = await simulate(t, [
    "당신은 경험치 7462점과 동전 746개를 주고 인내를 수\n> 경험치\n련하였습니다.\n\n[1660,1694,374] 당신의 남은 경험치 : 17114",
    "인내를 수\n> 서\n련하였습니다.",
  ]);
  const re = /인내를 수련하였습니다/;
  assert.match(await send("인내 수련", re), re);
  await assert.rejects(send("인내 수련", re), /중단/);
  assert.deepEqual(seen, ["인내 수련", "인내 수련"]);
});
test("조회만 한 번 재전송하고 무응답, 거절, 입력 기록 누락을 구분", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => (now += 3500));
  const { send, seen } = await simulate(t, [
    "",
    before,
    "[1,2,3]",
    "",
    "",
    "모르는 명령",
    null,
  ]);
  assert.equal(await send("봐", /초가집/), before);
  await assert.rejects(send("소지품", /무게/), /응답 없음/);
  await assert.rejects(send("접수", /보상/), /실행 여부 불명/);
  await assert.rejects(send("점수", /레벨/), /중단/);
  await assert.rejects(send("수련도", /다리힘/), /응답 확인 실패/);
  assert.deepEqual(seen, [
    "봐",
    "봐",
    "소지품",
    "소지품",
    "접수",
    "점수",
    "수련도",
  ]);
});
test("실제 이동 거부와 전투 종료 출력을 재생하고 세션 변경은 거부", async (t) => {
  const wait = timers.setTimeout;
  t.mock.method(timers, "setTimeout", (ms) => {
    assert(ms <= 350, "이전 테스트의 전송 제한이 남음: " + ms + "ms");
    return wait(ms);
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  const { send, seen, c } = await simulate(t, [
    "전투중엔 움직일수 없습니다!\n[1168,910,225] 당신은 뱀귀신을 엑토스탭으로 사는게 뭔지도 생각 안날만큼 후려갈겼다. [598]\n싸움이 끝났습니다.",
    before,
    "<< 폐가촌 입구 >>",
  ]);
  await moveWithCheck(send, "서", /폐가촌 입구/, key);
  c.connectionGeneration++;
  await assert.rejects(send("서", /경계선/), /세션 변경/);
  assert.deepEqual(seen, ["서", "봐", "서"]);
});
test("return retries only the blocked step after confirming the room", async () => {
  assert.equal(key, "초가집 입구/동 서/위 아래");
  const commands = [];
  const replies = [{ blocked: true }, before, "<< 폐가촌 입구 >>"];
  await moveWithCheck(
    async (cmd, re) => {
      commands.push(cmd);
      const reply = replies.shift();
      if (typeof reply === "string") assert.match(reply, re);
      return reply;
    },
    "서",
    /폐가촌 입구/,
    key,
  );
  assert.deepEqual(commands, ["서", "봐", "서"]);
});
test("no repeat on ambiguous transport failure, changed location or interrupted check", async () => {
  for (const reply of [
    null,
    "<< 갈림길 >>\n출구는 동 서 남 쪽",
    before.replace("위 아래", "위"),
  ]) {
    let count = 0;
    await assert.rejects(
      moveWithCheck(
        async (cmd) => {
          if (cmd === "서") count++;
          if (!reply) throw Error("timeout");
          return cmd === "봐" ? reply : { blocked: true };
        },
        "서",
        /폐가촌/,
        key,
      ),
    );
    assert.equal(count, 1);
  }
});
test("bounded attempts even if combat repeats", async () => {
  let count = 0;
  await assert.rejects(
    moveWithCheck(
      async (cmd) => {
        if (cmd === "봐") return before;
        count++;
        return { blocked: true };
      },
      "서",
      /폐가촌/,
      key,
    ),
  );
  assert.equal(count, 3);
});
