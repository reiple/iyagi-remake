import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const cold = { connectionGeneration: 0, coldConnectAvailable: true };
const run = (
  scenario,
  { enabled, active = "1", name = "영문학과" } = {},
) => {
  const id = "00000000-0000-0000-0000-000000000001";
  const script = `
    import timers from "node:timers/promises";
    import { syncBuiltinESMExports } from "node:module";
    import fs, { writeSync } from "node:fs";
    import { pathToFileURL } from "node:url";
    const post = [];
    const scenario = ${JSON.stringify(scenario)};
    const { CHARACTER_ID: id, CHARACTER_NAME: name } = process.env;
    let now = 0;
    Date.now = () => now;
    timers.setTimeout = async (ms) => {
      now += ms;
      if (now > 210000) {
        writeSync(1, "RESULT " + JSON.stringify(post) + "\\n");
        process.exit(0);
      }
    };
    const writeFileSync = fs.writeFileSync;
    fs.writeFileSync = (path, ...args) => {
      if (path !== "/tmp/status.json") writeFileSync(path, ...args);
    };
    syncBuiltinESMExports();
    globalThis.fetch = async (url, options) => {
      if (url.endsWith("/output")) {
        const state = (post.length && scenario.afterPost) ||
          scenario.states.findLast(([at]) => at <= now)[1];
        if (!state) throw Error("서버 준비 중");
        return Response.json({
          character: {
            id, name, connected: false, connecting: false,
            loginState: "offline", fileName: "", scriptState: "stopped", ...state,
          },
          text: "",
        });
      }
      post.push([now, url.split("/").at(-1), options.method, options.headers, options.body]);
      return new Response("{}", { status: scenario.reject ? 503 : 200 });
    };
    await import(pathToFileURL(process.argv[1]).href);
  `;
  const env = {
    ...process.env,
    ACTIVE: active,
    CHARACTER_ID: id,
    CHARACTER_NAME: name,
    STATUS_DIR: "",
  };
  if (enabled === undefined) delete env.AUTO_CONNECT_ON_BOOT;
  else env.AUTO_CONNECT_ON_BOOT = enabled;
  const output = execFileSync(
    process.execPath,
    ["--input-type=module", "-e", script, fileURLToPath(new URL("growth.mjs", import.meta.url))],
    { env, encoding: "utf8", timeout: 5000 },
  );
  return { output, calls: JSON.parse(output.split("RESULT ")[1]) };
};

test("웹 모노로그가 다시 켜지면 영문학과에 접속을 요청한다", () => {
  const { calls, output } = run({
    states: [
      [0, { connectionGeneration: 3 }],
      [1000, null],
      [20000, cold],
    ],
    afterPost: { connectionGeneration: 1, connecting: true },
  }, { enabled: "1" });
  assert.equal(calls.length, 1, output);
  const [at, action, method, headers, body] = calls[0];
  assert(at >= 20000 && at < 60000, output);
  assert.equal(action, "connect-cold");
  assert.equal(method, "POST");
  assert.equal(headers["x-iyagi-request"], "1");
  assert.deepEqual(JSON.parse(body), {});
});

test("수동으로 끊은 세션에는 접속하지 않는다", () => {
  const { calls } = run({
    states: [[0, { connectionGeneration: 2, coldConnectAvailable: false }]],
  }, { enabled: "1" });
  assert.deepEqual(calls, []);
});

test("기본값, 끈 설정, 관찰 전용, 다른 캐릭터는 접속하지 않는다", () => {
  for (const env of [{}, { enabled: "0" }, { enabled: "1", active: "0" }, { enabled: "1", name: "심리학과" }])
    assert.deepEqual(run({ states: [[0, cold]] }, env).calls, [], JSON.stringify(env));
});

test("접속 요청 실패는 30초 간격으로 여섯 번까지 재시도하고 포기를 남긴다", () => {
  const { output, calls } = run({ states: [[0, cold]], reject: true }, { enabled: "1" });
  assert.equal(calls.length, 6, output);
  assert.equal(calls[0][0], 0);
  for (let i = 1; i < calls.length; i++)
    assert(calls[i][0] - calls[i - 1][0] >= 30000);
  assert.equal(output.match(/자동 접속 포기/g)?.length, 1);
});

test("서버가 계속 늦어지면 한도 뒤에는 자동 접속을 보내지 않는다", () => {
  const { output, calls } = run({
    states: [[0, null], [190000, cold]],
  }, { enabled: "1" });
  assert.deepEqual(calls, []);
  assert.equal(output.match(/자동 접속 포기/g)?.length, 1);
});

test("연결 중이거나 이미 연결된 경우에는 추가 요청을 보내지 않는다", () => {
  const { calls, output } = run({
    states: [
      [0, cold],
      [1000, { ...cold, connectionGeneration: 1, connecting: true }],
      [90000, { ...cold, connectionGeneration: 1, connected: true, loginState: "verifying" }],
    ],
  }, { enabled: "1" });
  assert.deepEqual(calls.map(([at]) => at), [0], output);
});

test("TCP 연결 전에 실패한 자동 접속은 양의 세대 번호에서도 다시 시도한다", () => {
  const { calls, output } = run({
    states: [
      [0, cold],
      [1000, { ...cold, connectionGeneration: 1 }],
      [38000, { connectionGeneration: 2, coldConnectAvailable: false }],
    ],
  }, { enabled: "1" });
  assert.equal(calls.length, 2, output);
  assert(calls[1][0] - calls[0][0] >= 30000);
});
