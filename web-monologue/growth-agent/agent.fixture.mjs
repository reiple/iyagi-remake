import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { id } from "./growth.mjs";
import { summit } from "./routes.mjs";

// 묘지와 벌레둥지 시험은 수련 목표를 모두 채운 캐릭터로 시작한다.
const reached = {
  오행술: { value: 120, cost: 1000, coins: 100 },
  십이지신술: { value: 31, cost: 4100, coins: 410 },
};

// 에이전트 본체를 별도 프로세스로 실행한다. fixture가 fetch를 바꾸므로
// 웹 모노로그나 게임 서버에는 요청이 나가지 않는다.
export function runAgent(
  scenario,
  {
    trial = "1",
    hunt = "0",
    nest = "0",
    nestHunt = "0",
    witch = "0",
    witchHunt = "0",
    witchMobs,
    ruin = "0",
    ruinHunt = "0",
    cata1 = "0",
    cata1Hunt = "0",
    cata2 = "0",
    cata2Hunt = "0",
    memory,
    prices = reached,
    env: extraEnv,
  } = {},
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "growth-graveyard-"));
  const state = path.join(dir, "growth.json");
  fs.writeFileSync(
    state,
    JSON.stringify(
      memory ?? {
        id,
        initialized: true,
        script: summit,
        hit: { damage: 9000, samples: 3 },
        prices,
        rates: { 산촌: { gained: 2_510_000, elapsedMs: 3_600_000 } },
        missions: Object.fromEntries(
          [1, 2, 3, 4, 5].map((n) => ["1-" + n, "완료"]),
        ),
        // 십이지번은 goal.test에서 따로 시험한다.
        banner: { at: 0, state: "착용 명령 보냄" },
      },
    ),
  );
  fs.writeFileSync(path.join(dir, "agent.json"), '{"events":[]}');
  // 저장 상태를 이어받는 시나리오는 Linux의 환경변수 한 개 한도(128KB)를 넘어 파일로 넘긴다.
  const scenarioFile = path.join(dir, "scenario.json");
  fs.writeFileSync(scenarioFile, JSON.stringify(scenario));
  const env = {
    ...process.env,
    ACTIVE: "1",
    MIN_XP: "50000",
    MOUNTAIN_TRIAL: "0",
    STATUS_DIR: dir,
    GRAVEYARD_SCENARIO_FILE: scenarioFile,
    GRAVEYARD_HUNT: hunt,
    NEST_TRIAL: nest,
    NEST_HUNT: nestHunt,
    WITCH_TRIAL: witch,
    WITCH_HUNT: witchHunt,
    RUIN_TRIAL: ruin,
    RUIN_HUNT: ruinHunt,
    CATA1_TRIAL: cata1,
    CATA1_HUNT: cata1Hunt,
    CATA2_TRIAL: cata2,
    CATA2_HUNT: cata2Hunt,
    ...(witchMobs && { WITCH_MOBS: witchMobs }),
    ...extraEnv,
  };
  if (trial === null) delete env.GRAVEYARD_TRIAL;
  else env.GRAVEYARD_TRIAL = trial;
  try {
    const out = execFileSync(
      process.execPath,
      ["--import", "./graveyard.fixture.mjs", "growth.mjs"],
      {
        cwd: path.dirname(fileURLToPath(import.meta.url)),
        encoding: "utf8",
        // 긴 시나리오(묘지 540분 등)는 이 PC에서 50~60초가 걸려 여유를 둔다.
        timeout: 120000,
        maxBuffer: 64 * 1024 * 1024,
        env,
      },
    );
    const memory = JSON.parse(fs.readFileSync(state, "utf8"));
    return {
      ...JSON.parse(out.split("RESULT ")[1]),
      out: out.split("RESULT ")[0],
      memory,
      result: memory.trial?.result,
      snapshot: JSON.parse(fs.readFileSync(path.join(dir, "agent.json"), "utf8")),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// 첫 도망부터 오번까지 보낸 명령 전체. 더 치거나 마시지 않고, 한 번 벗어난 방에 다시 들어가지 않는다.
export function leftForGood(r) {
  const from = r.timeline.findIndex(([, cmd]) => / 도망$/.test(cmd));
  assert(from >= 0, r.out);
  const way = r.timeline.slice(from, r.timeline.findIndex(([, cmd], i) => i > from && cmd === "전산학과 오번") + 1);
  const sent = way.map(([time, cmd, room]) => time - way[0][0] + " " + cmd + " " + room).join(" | ");
  assert(way.length, r.out);
  assert.deepEqual(way.filter(([, cmd]) => /^(?:멸겁화|삼매신수|귀신 쳐|박카스 마셔)$/.test(cmd)), [], sent);
  const rooms = way.map(([, , room]) => room).filter((room, i, all) => room !== all[i - 1]);
  assert.equal(rooms.length, 2, "한 칸만 옮겨야 함 " + sent);
  return { way, sent };
}
