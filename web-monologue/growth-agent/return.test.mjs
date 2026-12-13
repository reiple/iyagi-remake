import test from "node:test";
import assert from "node:assert/strict";
import { moveWithCheck, roomKey, command, id, script } from "./growth.mjs";
const before =
  "<<  초가집 입구 >>\n-O- 출구는 동 서 쪽으로 길게 이어져 있다.\n... 갈수 있는 곳은 위 아래 이다.\n[1168,910,225]";
const key = roomKey(before);
test("실제 이동 거부와 전투 종료 출력을 재생하고 세션 변경은 거부", async (t) => {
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
  const responses = [
    "전투중엔 움직일수 없습니다!\n[1168,910,225] 당신은 뱀귀신을 엑토스탭으로 사는게 뭔지도 생각 안날만큼 후려갈겼다. [598]\n싸움이 끝났습니다.",
    before,
    "<< 폐가촌 입구 >>",
  ];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert(url.includes("/characters/" + id + "/"));
    if (options.method === "POST") {
      const cmd = JSON.parse(options.body).text;
      seen.push(cmd);
      text += "\n> " + cmd + "\n" + responses.shift();
      return Response.json({ ok: true });
    }
    return Response.json({ character: c, text });
  });
  const send = (...args) => command(1, ...args);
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
