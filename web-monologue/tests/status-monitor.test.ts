import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { createMonitor, createStatusCollector, parseScore, SpellObservation } from "../src/status-monitor";

const name = "예시캐릭터";
const score = [
  "[140,180,60] [ 예시캐릭터 ]",
  "당신은 이제 뿌듯한 포만감을 느낍니다.( 포만감 : 66 )",
  "\x1b[36m| 체  력 | 140 / 140 |\x1b[0m",
  "| 정신력 | 140 / 180 |",
  "| 이동력 | 60 / 60 |",
  "| 힘 | 20 | 민첩성 | 29 | 인 내 | 20 |",
  "| 지 능 | 28 | 정확도 | 28 | 다리힘 | 20 |",
  "| 레 벨 | 5 | 등 급 | 조양자 |",
  "",
].join("\r\n");

test("사냥 프롬프트와 색상이 섞인 점수 표를 완전히 받은 경우에만 읽는다", () => {
  assert.equal(parseScore(score, "다른이름"), undefined);
  assert.equal(
    parseScore(score.slice(0, score.indexOf("| 레 벨")), name),
    undefined,
  );
  const parsed = parseScore(score, name)!;
  assert.equal(parsed.fullness, 66);
  assert.deepEqual(parsed.mp, { current: 140, max: 180 });
  assert.equal(parsed.stats.agility, 29);
  assert.equal(parsed.level, 5);
});

test("혼잣말이 한 줄을 나눠 보낼 때 안전한 시점에 조회하고 수신 중인 점수는 유지한다", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iyagi-fragment-"));
  const character = { name, connected: true, loginState: "ready", scriptState: "running",
    secret: false, pendingInput: null, partialCommand: true, spellPending: false, connectionGeneration: 1 };
  let text = "";
  const commands: string[] = [];
  const collector = createStatusCollector(path.join(dir, "score.json"), 60000,
    () => ({ character, text }), command => {
      assert.equal(character.partialCommand, false);
      assert.equal(character.spellPending, false);
      commands.push(command);
      text += "\n> " + command + "\n" + (command === "점수" ? score : "당신의 남은 경험치 : 43\r\n");
      character.partialCommand = true;
      return true;
    });
  try {
    collector.start();
    await delay(100);
    assert.deepEqual(commands, []);
    character.partialCommand = false;
    await delay(400);
    assert.deepEqual(commands, ["점수"]);
    character.spellPending = true;
    character.partialCommand = false;
    await delay(150);
    assert.deepEqual(commands, ["점수"]);
    character.spellPending = false;
    for (let i = 0; !collector.view().latest && i < 40; i++) await delay(50);
    assert.equal(collector.view().latest?.experience, 43);
    assert.deepEqual(commands, ["점수", "경험치"]);
  } finally {
    collector.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("명령 대기 기한 직전에 시전을 시작하면 이번 조회를 건너뛴다", async (t) => {
  let now = 0, reads = 0, sends = 0;
  t.mock.method(Date, "now", () => now);
  const collector = createStatusCollector("unused", 60000, () => {
    if (++reads === 3) now = 5100;
    return { character: { name, connected: true, loginState: "ready", scriptState: "running",
      secret: false, pendingInput: null, connectionGeneration: 1,
      partialCommand: reads === 2, spellPending: reads >= 3 }, text: "" };
  }, () => { sends++; return false; });
  try {
    collector.start();
    for (let i = 0; i < 30 && reads < 3; i++) await delay(20);
    assert.ok(reads >= 3);
    assert.equal(sends, 0);
  } finally { collector.close(); }
});

test("분할된 본인 시전부터 피해까지 자동 조회를 보류하고 결과 누락 시 만료한다", () => {
  const start = "\x1b[31m- 당신은 주위의 자연에서 강한 주술의 기운을 모아 들입니다.\x1b[0m\r\n";
  const hit = "  몽달귀신을 까맣게 탈 정도로 태워버립니다. [3710]\r\n";
  const spell = new SpellObservation();
  spell.feed("채팅 : " + start, 100);
  assert.equal(spell.pending(110), false);
  for (const ch of start) spell.feed(ch, 200);
  assert.equal(spell.pending(201), true);
  for (const ch of hit) spell.feed(ch, 300);
  assert.equal(spell.pending(301), false);
  spell.feed(start, 400);
  assert.equal(spell.pending(5400), false);
  spell.feed(start, 6000);
  spell.feed("[2860,363,640] 당신은 정신력이 모자라 이 기술을 사용할 수 없습니다.\r\n", 6100);
  assert.equal(spell.pending(6101), false);
});

test("주기 수집, 새 응답만 저장, 오프라인 보존과 재시작 후 REST 조회", async () => {
  const id = "11111111-2222-4444-8888-111111111111";
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "iyagi-status-"));
  const character = {
    name,
    connectionGeneration: 7,
    connected: true,
    loginState: "ready",
    scriptState: "running",
    secret: false,
    pendingInput: null,
  };
  const commands: string[] = [];
  let output =
    "\n> 점수\n" + score + "\n> 경험치\n당신의 남은 경험치 : 999999\r\n";
  let pending = "";
  const game = http.createServer(async (req, res) => {
    if (req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const { text, connectionGeneration } = JSON.parse(body);
      assert.equal(connectionGeneration, 7);
      commands.push(text);
      output += "\n> " + text + "\n";
      pending = text === "점수" ? score : "당신의 남은 경험치 : 1,500\r\n";
      res.end(JSON.stringify({ recordable: true }));
    } else {
      res.end(JSON.stringify({ character, text: output }));
      output += pending;
      pending = "";
    }
  });
  game.listen(0, "127.0.0.1");
  await once(game, "listening");
  const options = {
    id,
    base: "http://127.0.0.1:" + (game.address() as AddressInfo).port,
    intervalMs: 50,
    dataDir,
  };
  let monitor = createMonitor(options);
  async function listen() {
    monitor.server.listen(0, "127.0.0.1");
    await once(monitor.server, "listening");
    return (
      "http://127.0.0.1:" +
      (monitor.server.address() as AddressInfo).port +
      "/api/characters/" +
      id +
      "/status"
    );
  }
  try {
    const url = await listen();
    let history: any[] = [];
    for (let n = 0; n < 100 && history.length < 2; n++) {
      await delay(50);
      history = (await (await fetch(url + "/history")).json()).history;
    }
    assert.equal(history.length, 2);
    assert.equal(history[1].experience, 1500);
    assert.ok(history[0].observedAt < history[1].observedAt);
    assert.deepEqual(commands, ["점수", "경험치", "점수", "경험치"]);
    character.connected = false;
    monitor.close();
    monitor = createMonitor(options);
    const restored = await listen();
    await delay(100);
    const status = await (await fetch(restored)).json();
    assert.equal(status.state, "offline");
    assert.deepEqual(status.latest, history[1]);
    assert.equal(commands.length, 4);
  } finally {
    monitor.close();
    game.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
