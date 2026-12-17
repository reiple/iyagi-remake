import { test } from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { compile } from "../../src/script/compiler";
import { preprocess } from "../../src/script/source";
import { createApp } from "../src/server";
import { ScriptService } from "../../src/script/service";
import { LapTrail, lapOptions, roomKey } from "../../src/script/single-lap";

const name = "(150)묘지_멸겁화.scs";
const nestName = "(180)벌레_풍뎅이포함_멸겁화.scs";
const dir = path.resolve(__dirname, "../OLD-UTF8/스킬사냥V1.1");
const workerPath = path.resolve(__dirname, "../dist/script-worker.cjs");
const fixture = import("../growth-agent/graveyard.fixture.mjs" as string);
// 실제로는 한 바퀴에 몇 분이 걸리므로 워커의 시계만 가상으로 돌린다. 혼잣말과 실행기는 그대로다.
const fastClock = `
  let now = Date.now();
  Date.now = () => now;
  globalThis.setTimeout = (done, ms = 0) => setImmediate(() => { now += ms; done(); });
  require(${JSON.stringify(workerPath)});
`;

async function hunt(
  options: Record<string, unknown> = {},
  minHp = 1430,
  nest?: { travel?: number; slip?: number[] },
) {
  const { world } = await fixture;
  const game = world(options);
  const road = nest ? game.nestRooms.slice(0, 22) : game.graveRoad;
  const trail: string[] = road.map((at: string) => roomKey(game.key(at)));
  const settings = lapOptions({ trail, minHp, ...nest });
  const lap = new LapTrail(settings);
  const file = nest ? nestName : name;
  const program = compile(
    preprocess(readFileSync(path.join(dir, file), "utf8"), file, (h) =>
      readFileSync(path.join(dir, h), "utf8"),
    ),
  );
  const worker = new Worker(fastClock, {
    eval: true,
    workerData: { program, singleLap: true, travel: settings.travel },
    resourceLimits: { maxOldGenerationSizeMb: 64, stackSizeMb: 4 },
  });
  let line = "";
  const sent: string[] = [];
  const deliver = (payload: string) => {
    const lines = (line + payload).split("\r\n");
    line = lines.pop()!;
    for (const cmd of lines) {
      if (cmd) sent.push(cmd);
      const text =
        "\r\n" +
        (cmd ? game.reply(cmd) : `\n[${game.state.hp},${game.state.mp},640] `);
      // 원본은 시전이 끝났다는 문구를 본 뒤 다음 기술을 쓴다.
      for (const chunk of cmd === "멸겁화" && text.includes("태워버립니다")
        ? [text, "\r\n당신은 심호흡을 합니다.\r\n"]
        : [text]) {
        worker.postMessage({ type: "data", text: chunk });
        lap.feed(chunk);
      }
    }
  };
  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await new Promise<string>((resolve, reject) => {
      timer = setTimeout(() => resolve("시간 초과"), 50000);
      worker.on("error", reject);
      worker.on("message", async (m) => {
        if (m.type === "failure") return resolve(m.error);
        if (m.type === "done") return resolve("done");
        if (m.type !== "request") return;
        try {
          let value: unknown = 0;
          if (m.action === "move") {
            game.state.hunting = lap.rooms.length >= trail.length;
            const moved = lap.move(m.payload);
            deliver(m.payload + "\r\n");
            value = await moved;
          } else if (m.action === "send") {
            lap.check(m.payload);
            deliver(m.payload);
          }
          worker.postMessage({ type: "response", id: m.id, value });
        } catch (e) {
          resolve((e as Error).message);
        }
      });
    });
    return { result, sent, lap, game, trail };
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}
const isMove = (cmd: string) => /^(?:동|서|남|북|나가는길|땅속)$/.test(cmd);
const huntMoves = (sent: string[]) =>
  sent.slice(sent.lastIndexOf("광장") + 1).filter(isMove);

test(
  "원본 묘지 혼잣말이 한 바퀴를 돌고 구휼부 전에 끝난다",
  { timeout: 60000 },
  async () => {
    const { lapRoute } = await fixture;
    const r = await hunt();
    assert.equal(r.result, "done");
    const route = lapRoute.flat();
    assert.deepEqual(huntMoves(r.sent), route);
    assert.deepEqual(
      r.lap.rooms.slice(1).map((room) => room.dir),
      route,
    );
    assert.equal(r.lap.rooms.at(-1)!.key, roomKey(r.game.key(r.game.state.at)));
    assert.equal(r.lap.pending, null);
    const talk = r.sent.filter((cmd) => cmd.endsWith(" 말"));
    assert.match(talk.at(-2)!, /^1회차 40\/40 /);
    assert.equal(talk.at(-1), "스킬사냥 v1.1 1회차 완료 2회차 시작 말");
    assert.equal(r.sent.at(-1), talk.at(-1));
    assert(!r.sent.includes("구휼부"));
    const kills = Number(/총\[(\d+)\]마리/.exec(talk.at(-2)!)![1]);
    assert.equal(kills, r.game.state.cleared.length);
    assert(kills > 30);
  },
);

test(
  "이동 중 전투로 막히면 전투를 끝내고 막힌 이동부터 잇는다",
  { timeout: 60000 },
  async () => {
    const { lapRoute } = await fixture;
    const r = await hunt({ roadFight: 9 });
    assert.equal(r.result, "done");
    const moves = huntMoves(r.sent);
    // 열 번째 이동이 거절돼 한 번 더 보낸 것 말고는 원본 길과 같다.
    assert.equal(moves[9], moves[10]);
    moves.splice(10, 1);
    assert.deepEqual(moves, lapRoute.flat());
    assert.equal(r.lap.rooms.length, lapRoute.flat().length + 1);
  },
);

test(
  "체력이 낮거나 출구가 없으면 다음 이동을 보내지 않는다",
  { timeout: 60000 },
  async () => {
    const { lapRoute } = await fixture;
    const hurt = await hunt({ hurtAt: 20 });
    assert.match(hurt.result, /체력 저하 · 1200 < 1430/);
    assert.equal(huntMoves(hurt.sent).length, 17 + 21);
    assert.notEqual(hurt.sent.at(-1), "귀신 쳐");
    const broken = await hunt({ brokenRoad: 10 });
    assert.match(broken.result, /출구 없음/);
    assert.deepEqual(huntMoves(broken.sent), lapRoute[0].slice(0, 10));
  },
);

// 성장 에이전트가 벌레둥지 시험에 쓰는 설정.
const nestLap = { travel: 2, slip: [20] };
test(
  "원본 벌레둥지 혼잣말이 입구까지 싸우지 않고 지나가 한 바퀴를 돈다",
  { timeout: 60000 },
  async () => {
    const { nestRoute } = await fixture;
    const r = await hunt({}, 1430, nestLap);
    assert.equal(r.result, "done");
    assert.deepEqual(huntMoves(r.sent), nestRoute.flat());
    // 땅속에 들어가기 전에는 공격하지 않는다.
    const road = r.sent.slice(r.sent.lastIndexOf("광장") + 1, r.sent.indexOf("땅속"));
    assert.deepEqual(road, ["엑토스탭 봐", ...nestRoute.slice(0, 2).flat()]);
    assert(r.sent.slice(r.sent.indexOf("땅속")).includes("귀신 쳐"));
    assert(!r.sent.includes("구휼부"));
    const talk = r.sent.filter((cmd) => cmd.endsWith(" 말"));
    assert.match(talk.at(-2)!, /^1회차 23\/23 /);
    // 한 바퀴 뒤에는 위로 나가는 출구가 있는 땅속 첫 방이다.
    assert.equal(r.lap.rooms.at(-1)!.key, r.trail.at(-1));
    assert.equal(r.lap.rooms.length, nestRoute.flat().length + 1);
  },
);

test(
  "벌레굴 입구에서 왕역귀에게 붙잡히면 공격하지 않고 땅속으로 도망간다",
  { timeout: 60000 },
  async () => {
    const { nestRoute } = await fixture;
    const r = await hunt({ denMob: 35, fleeFail: 4 }, 1430, nestLap);
    assert.equal(r.result, "done");
    const road = r.sent.slice(r.sent.lastIndexOf("광장") + 1);
    const at = road.indexOf("땅속");
    assert.deepEqual(road.slice(at, at + 6), ["땅속", ...Array(5).fill("땅속 도망")]);
    // 도망친 뒤에도 원본 길을 벗어나지 않는다.
    assert.deepEqual(huntMoves(r.sent), nestRoute.flat());
    assert.deepEqual(
      r.lap.rooms.slice(1).map((room) => room.dir),
      nestRoute.flat(),
    );
    assert(!road.slice(0, at + 6).some((cmd) => /쳐|멸겁화/.test(cmd)));
    const stuck = await hunt({ denMob: 35, fleeFail: 99 }, 1430, nestLap);
    assert.match(stuck.result, /땅속 도망 실패/);
    assert.equal(stuck.sent.filter((cmd) => cmd === "땅속 도망").length, 20);
    assert(!stuck.sent.includes("멸겁화"));
  },
);

test(
  "벌레둥지로 가는 길에서 다른 몹에 막히면 잡고 남은 이동을 잇는다",
  { timeout: 60000 },
  async () => {
    const { nestRoute } = await fixture;
    const r = await hunt({ roadFight: 9 }, 1430, nestLap);
    assert.equal(r.result, "done");
    const moves = huntMoves(r.sent);
    assert.equal(moves[9], moves[10]);
    moves.splice(10, 1);
    assert.deepEqual(moves, nestRoute.flat());
  },
);

const room = (title: string) =>
  `<< ${title} >>\n출구는 동 서 쪽으로 길게 이어져 있다.\n[100,100,100] `;
const key = (title: string) => `${title}/동 서/`;

test("검증한 길과 다르거나 응답을 못 받으면 한 바퀴 실행이 멈춘다", async (t) => {
  const trail = [key("가"), key("나")];
  const wrong = new LapTrail({ trail, minHp: 10 });
  const moved = wrong.move("동");
  wrong.feed(room("다"));
  await assert.rejects(moved, /1번째 방 불일치/);
  assert.deepEqual(
    wrong.rooms.map((r) => r.key),
    [key("가"), key("다")],
  );
  assert.throws(() => wrong.move("북"), /출구 없음/);

  t.mock.timers.enable({ apis: ["setTimeout"] });
  const silent = new LapTrail({ trail, minHp: 10 });
  const lost = assert.rejects(silent.move("동"), /도착 미확인/);
  t.mock.timers.tick(6500);
  await lost;
  // 늦게 온 방은 어느 이동의 응답인지 알 수 없으므로 기록하지 않는다.
  silent.feed(room("나"));
  assert.equal(silent.rooms.length, 1);
  assert.equal(silent.pending, "동");
  assert.equal(silent.lost, true);
  for (const bad of [
    null,
    {},
    { trail: ["가"], minHp: 1 },
    { trail, minHp: 0 },
    { trail, minHp: 1, travel: 0 },
    { trail, minHp: 1, slip: [2] },
    { trail, minHp: 1, slip: 1 },
  ])
    assert.throws(() => lapOptions(bad), /한 바퀴 실행 설정/);
});

test("실행기는 멈춘 뒤에 온 이동 응답도 지나온 길에 남긴다", async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "iyagi-lap-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "길.scs");
  const text =
    '글월 방목록[3]; 정수 방번호,회차번호;\n여기부터(){ 회차번호 = 1; 방목록[0] = "동"; 방목록[1] = "동|동";\n' +
    '방번호 = 0; 보내기("|"); 보내기(방목록[0]); 보내기("|"); 방번호 = 1; 보내기(방목록[1]); }';
  writeFileSync(file, text);
  const sent: string[] = [];
  let reply = true;
  const service = new ScriptService({
    workerPath,
    canRun: () => true,
    send: (part) => {
      sent.push(part);
      if (part === "동\r\n" && reply)
        setTimeout(() => service.feed(room("방" + sent.length)), 10);
      if (sent.filter((x) => x === "동\r\n").length === 2) reply = false;
    },
    event: () => {},
    logEnd: () => {},
  });
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 300 && !ok(); i++)
      await new Promise((r) => setTimeout(r, 10));
    assert(ok(), JSON.stringify([sent, service.lap?.view()]));
  };
  service.load(file);
  service.translate(text);
  service.run(text, { trail: [key("가"), key("방2")], minHp: 10 });
  await until(() => sent.filter((x) => x === "동\r\n").length === 3);
  assert.equal(service.lap!.rooms.length, 3);
  assert.equal(service.lap!.pending, "동");
  service.stop();
  assert.equal(service.lap!.done, false);
  service.feed(room("끝"));
  await until(() => service.lap!.pending === null);
  assert.equal(service.lap!.rooms.at(-1)!.key, key("끝"));
  // 일반 실행은 지나온 길을 기록하지 않는다.
  service.run(text);
  assert.equal(service.lap, undefined);
  service.stop();
});

test("웹 API는 한 바퀴 실행 지원을 알리고 잘못된 설정을 거부한다", async (t) => {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), "iyagi-lap-"));
  const app = createApp({
    dataDir,
    workerPath,
    publicDir: path.resolve(__dirname, "../public"),
  });
  t.after(async () => {
    await app.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const { port } = app.server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}/api/`;
  const catalog = await (await fetch(base + "scripts")).json();
  assert.equal(catalog.singleLap, true);
  assert.equal(catalog.lapTravel, true);
  const entry = catalog.scripts.find((x: { name: string }) => x.name === name);
  assert.equal(entry.error, undefined);
  const { id } = app.manager.add("시험", "pw-for-test");
  const run = async (lap: unknown) => {
    const response = await fetch(`${base}characters/${id}/run`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-iyagi-request": "1" },
      body: JSON.stringify({ catalogId: entry.id, lap }),
    });
    return [response.status, (await response.json()).error];
  };
  assert.deepEqual(await run({ trail: [] }), [
    400,
    "한 바퀴 실행 설정이 올바르지 않습니다.",
  ]);
  const [, accepted] = await run({ trail: [key("가"), key("나")], minHp: 1 });
  assert.match(accepted, /서버에 연결/);
});
