import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { createServer, get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { characters, summarize, activityOf, waits, staleAgentMs, scrub } from "./overview/interpret.mjs";
import { createCollector } from "./overview/collect.mjs";
import { createOverview } from "./overview/server.mjs";
import { holdMs, failHoldMs } from "./trial.mjs";

const now = Date.parse("2026-12-22T22:12:00Z");
const [computing, english] = characters;
const agent = (over = {}) => ({
  name: computing.name,
  at: now - 1000,
  phase: "사냥 중",
  msg: "산촌 3/50",
  observedAt: new Date(now - 60_000).toISOString(),
  level: 155,
  xp: 100,
  stats: { 힘: 24, 민첩성: 268, 지능: 249, 인내: 150, 정확도: 228, 다리힘: 130 },
  targets: { 민첩성: 280, 인내: 150 },
  threshold: 500,
  training: true,
  region: "산촌",
  events: [],
  ...over,
});
const web = (over = {}) => [
  {
    id: computing.id,
    name: computing.name,
    connected: true,
    loginState: "ready",
    scriptToken: "TOKEN-SECRET",
    secret: false,
    error: "",
    gameStatus: { latest: null },
    ...over,
  },
];
const texts = (card) => card.alerts.map((a) => a.text).join("\n");

test("수련 목표의 남은 양과 다음 비용은 현재값의 것만 쓴다", () => {
  const card = summarize(
    computing,
    {
      agent: agent(),
      memory: { id: computing.id, prices: { 민첩성: { value: 268, cost: 900 }, 인내: { value: 140, cost: 1 } } },
      web: web(),
    },
    now,
  );
  assert.deepEqual(card.training.goals, [
    { name: "민첩성", current: 268, target: 280, left: 12, nextCost: 900 },
    { name: "인내", current: 150, target: 150, left: 0, nextCost: null },
  ]);
  assert.equal(card.connection.state, "연결됨");
  assert.equal(card.activity.kind, "사냥");
  assert.deepEqual(card.alerts, []);
});

test("더 새 측정값을 쓰고 접속 끊김·체력 저하를 알린다", () => {
  const card = summarize(
    computing,
    {
      agent: agent(),
      memory: null,
      web: web({
        connected: false,
        error: "/app/data/x/USE_SKILL.H:311: 산촌 2번 방 도착 미확인",
        gameStatus: {
          latest: {
            observedAt: new Date(now).toISOString(),
            experience: 7,
            hp: { current: 1, max: 6089 },
            fullness: 0,
            stats: { strength: 24, agility: 268 },
          },
        },
      }),
    },
    now,
  );
  assert.equal(card.measured.source, "웹 모노로그");
  assert.equal(card.measured.xp, 7);
  assert.equal(card.measured.stats.지능, null);
  assert.equal(card.connection.error, "산촌 2번 방 도착 미확인");
  assert.match(texts(card), /접속이 끊겼습니다/);
  assert.match(texts(card), /체력 1 \/ 6089/);
  assert.match(texts(card), /포만감 0/);
});

test("오래 멈춘 상태는 확인 필요, 갱신이 끊긴 상태는 미확인이다", () => {
  const stuck = summarize(
    computing,
    {
      agent: agent({
        phase: "복구 대기",
        msg: "복귀 경로 미확인",
        events: [
          { phase: "복구 대기", at: now - 1000 },
          { phase: "복구 대기", at: now - 3_600_000 },
          { phase: "사냥 중", at: now - 3_700_000 },
        ],
      }),
      web: web(),
    },
    now,
  );
  assert.equal(stuck.alerts[0].level, "critical");
  assert.equal(stuck.alerts[0].at, now - 3_600_000);
  const stale = summarize(computing, { agent: agent({ at: now - staleAgentMs - 1 }), web: web() }, now);
  assert.equal(stale.activity.kind, "미확인");
  assert.match(texts(stale), /갱신되지 않습니다/);
});

test("데이터가 없으면 지어내지 않고, 다른 캐릭터의 파일은 쓰지 않는다", () => {
  const empty = summarize(english, { agent: agent(), memory: { id: computing.id }, web: null }, now);
  assert.equal(empty.measured, null);
  assert.equal(empty.training, null);
  assert.equal(empty.hunt, null);
  assert.equal(empty.connection.state, "미확인");
  assert.match(texts(empty), /읽지 못했습니다/);
});

test("마녀촌 중지와 보류 시각, 동전 대기를 계획에 담는다", () => {
  const stopped = summarize(
    computing,
    {
      agent: agent({
        witch: { on: true, hunt: true, label: "중지", reason: "2번 연달아 실패" },
        graveyard: { on: true, label: "사용", reason: "묘지" },
      }),
      memory: { id: computing.id, coinShortAt: now - 60_000, trainingAt: now - waits.training - 1 },
      web: web(),
    },
    now,
  );
  assert.deepEqual(stopped.hunt.map((p) => [p.site, p.label, p.at]), [["마녀촌", "중지", null]]);
  assert.match(texts(stopped), /마녀촌 사냥 중지/);
  assert.deepEqual(stopped.training.resume, [{ why: "동전 부족 뒤 영기 교환", at: now - 60_000 + waits.coin }]);
  const held = summarize(
    computing,
    {
      agent: agent({ witch: { on: true, hunt: true, label: "보류", reason: "체력" } }),
      memory: { id: computing.id, witch: { holdAt: now - 60_000 } },
      web: web(),
    },
    now,
  );
  assert.equal(held.hunt[0].at, now - 60_000 + holdMs);
  assert.equal(waits.hold, holdMs);
  assert.equal(waits.failHold, failHoldMs);
});

test("통합 화면은 에이전트의 보류 종료 시각을 사용한다", () => {
  const retryAt = now + 15 * 60_000;
  const held = summarize(computing, {
    agent: agent({ witch: { on: true, label: "보류", reason: "15분 뒤 다시 갑니다", retryAt } }),
    memory: { id: computing.id, witch: { failedAt: now } },
    web: web(),
  }, now);
  assert.equal(held.hunt[0].at, retryAt);
});

test("phase를 활동으로 나눈다", () => {
  assert.equal(activityOf("복귀 대기"), "사냥");
  assert.equal(activityOf("복귀 중", "광장 복귀 · 영기 교환과 수련 시작"), "수련");
  assert.equal(activityOf("마녀촌 사냥 준비", ""), "이동·준비");
  assert.equal(activityOf("광장 대기"), "대기");
  assert.equal(activityOf("확인 필요"), "멈춤");
  assert.equal(activityOf(undefined), "미확인");
});

const listen = (server) => new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));
const fetchText = (port, path, host, method = "GET") =>
  new Promise((resolve, reject) => {
    const req = get({ port, host: "127.0.0.1", path, method, headers: { host } }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode, body }));
    });
    req.on("error", reject);
  });

test("한 캐릭터를 못 읽어도 나머지는 보이고 토큰은 응답에 없다", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "overview-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "computing"));
  await mkdir(join(dir, "english"));
  await writeFile(join(dir, "computing", "agent.json"), JSON.stringify(agent({ token: "TOKEN-SECRET" })));
  await writeFile(join(dir, "english", "agent.json"), "{깨진");
  const hosts = [];
  const monologue = createServer((req, res) => {
    hosts.push(req.headers.host + " " + req.method + " " + req.url);
    res.end(JSON.stringify({ characters: web({ password: "PW-SECRET" }) }));
  });
  const webPort = await listen(monologue);
  t.after(() => monologue.close());
  const collect = createCollector({ stateDir: dir, monologueUrl: "http://localhost:" + webPort, now: () => now });
  const server = createOverview({ collect, port: 3020 });
  const port = await listen(server);
  t.after(() => server.close());
  const res = await fetchText(port, "/api/overview", "127.0.0.1:3020");
  assert.equal(res.status, 200);
  assert.doesNotMatch(res.body, /SECRET|scriptToken/);
  const [a, b, c] = JSON.parse(res.body).characters;
  assert.equal(a.measured.level, 155);
  assert.deepEqual(a.history, [{ at: now - 60_000, xp: 100 }]);
  assert.equal(b.measured, null);
  assert.equal(c.measured, null);
  assert.deepEqual(hosts, [`127.0.0.1:${webPort} GET /api/characters`]);
  for (const path of ["/", "/app.js", "/figures.js", "/style.css"])
    assert.equal((await fetchText(port, path, "127.0.0.1:3020")).status, 200, path);
  assert.equal((await fetchText(port, "/../server.mjs", "127.0.0.1:3020")).status, 404);
  assert.equal((await fetchText(port, "/api/overview", "evil.example")).status, 403);
  assert.equal((await fetchText(port, "/api/overview", "127.0.0.1:3020", "POST")).status, 405);
});

test("기본값은 LAN Host를 거절하고, 지정한 주소와 포트만 더 받는다", async (t) => {
  const open = async (allowedHosts) => {
    const server = createOverview({ collect: async () => ({}), port: 3020, allowedHosts });
    const port = await listen(server);
    t.after(() => server.close());
    return async (host) => (await fetchText(port, "/api/overview", host)).status;
  };
  const local = await open();
  assert.equal(await local("127.0.0.1:3020"), 200);
  assert.equal(await local("localhost:3020"), 200);
  assert.equal(await local("192.168.0.3:3020"), 403);
  const lan = await open(["192.168.0.3", "Mud-PC"]);
  for (const host of ["192.168.0.3:3020", "mud-pc:3020", "127.0.0.1:3020", "localhost:3020"])
    assert.equal(await lan(host), 200, host);
  for (const host of [
    "192.168.0.4:3020",
    "192.168.0.30:3020",
    "192.168.0.3:3000",
    "192.168.0.3",
    "192.168.0.3.evil.example:3020",
    "evil.example:3020",
  ])
    assert.equal(await lan(host), 403, host);
  const star = await open(["*", "192.168.0.0/24"]);
  assert.equal(await star("192.168.0.3:3020"), 403);
});

test("오류 문구의 접속 주소와 경로는 응답에서 가린다", () => {
  const card = summarize(
    computing,
    {
      agent: agent({ phase: "복구 대기", msg: "connect ECONNREFUSED 203.0.113.7:6666" }),
      web: web({ error: "getaddrinfo ENOTFOUND mud.example.com, http://10.0.0.2:3000/api 실패" }),
    },
    now,
  );
  assert.doesNotMatch(JSON.stringify(card), /203\.0\.113|example\.com|10\.0\.0|6666/);
  assert.match(card.activity.message, /ECONNREFUSED \(주소 가림\)/);
  assert.equal(scrub("열기 실패 /app/data/x/growth.json"), "열기 실패 (경로 가림)");
  for (const text of ["산촌 3/50, 체력 저하 1309 < 1430", "2번 방 도착 미확인. 3.5분"])
    assert.equal(scrub(text), text);
});
