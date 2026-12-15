import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const historyLimit = 288;
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

// Work only on output following a fresh command echo. The transcript can also
// contain old score tables, combat damage and experience awards.
export function parseScore(text: string, name: string) {
  const normalized = text
    .replace(/(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\r/g, "");
  const lines = normalized
    .split("\n")
    .map((line) => line.trim().replace(/^(?:\[\d+,\s*\d+,\s*\d+\]\s*)+/, ""));
  const start = lines.findIndex(
    (line) => /^\[\s*(.*?)\s*\]$/.exec(line)?.[1] === name,
  );
  if (start < 0) return;
  const fields = new Map<string, string>();
  let fullness: number | undefined;
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("> ") || /^\[\s*[^\]]+\s*\]$/.test(line)) break;
    const match = /\(\s*포만감\s*:\s*(\d+)\s*\)/.exec(line);
    if (match) fullness = Number(match[1]);
    if (!line.startsWith("|") || !line.endsWith("|")) continue;
    const cells = line
      .slice(1, -1)
      .split("|")
      .map((cell) => cell.trim());
    for (let i = 0; i + 1 < cells.length; i += 2) {
      fields.set(cells[i].replace(/\s/g, ""), cells[i + 1]);
    }
    if (fields.has("등급")) break;
  }
  function points(label: string) {
    const match = /^(\d+)\s*\/\s*(\d+)$/.exec(fields.get(label) ?? "");
    return match && { current: Number(match[1]), max: Number(match[2]) };
  }
  const hp = points("체력"),
    mp = points("정신력"),
    movement = points("이동력");
  const labels = ["레벨", "힘", "민첩성", "인내", "지능", "정확도", "다리힘"];
  if (
    !hp ||
    !mp ||
    !movement ||
    !fields.get("등급") ||
    !labels.every((label) => /^\d+$/.test(fields.get(label) ?? ""))
  )
    return;
  const [
    level,
    strength,
    agility,
    endurance,
    intelligence,
    accuracy,
    legStrength,
  ] = labels.map((label) => Number(fields.get(label)));
  return {
    level,
    rank: fields.get("등급")!,
    hp,
    mp,
    movement,
    fullness: fullness ?? null,
    stats: {
      strength,
      agility,
      endurance,
      intelligence,
      accuracy,
      legStrength,
    },
  };
}

// Track server output only. A lost result must not indefinitely delay status sampling.
export class SpellObservation {
  private tail = "";
  private until = 0;

  feed(text: string, now = Date.now()) {
    const lines = (this.tail + text).split("\n");
    const tail = lines.pop()!;
    this.tail = tail.length <= 512 ? tail : "#";
    for (const raw of lines) {
      const line = raw.replace(/(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]/g, "").trim()
        .replace(/^(?:\[\d+,\d+,\d+\]\s*)+/, "");
      if (line === "- 당신은 주위의 자연에서 강한 주술의 기운을 모아 들입니다.")
        this.until = now + 5000;
      else if (/^[가-힣]+[을를] .*태워버립니다\. \[\d+\]$/.test(line) ||
        line === "정신력이 모자라" || line === "당신은 정신력이 모자라 이 기술을 사용할 수 없습니다.")
        this.until = 0;
    }
  }

  pending(now = Date.now()) {
    return now < this.until;
  }
}

type GameSession = {
  gameStatus?: StatusView;
  name: string;
  connected: boolean;
  loginState: string;
  scriptState: string;
  connectionGeneration: number;
  secret: boolean;
  pendingInput: unknown;
  partialCommand?: boolean;
  spellPending?: boolean;
};
type Snapshot = NonNullable<ReturnType<typeof parseScore>> & {
  name: string;
  observedAt: string;
  experience: number;
  scriptState: string;
};
type Options = {
  id: string;
  base: string;
  dataDir: string;
  intervalMs: number;
};

type StatusView = {
  state: string;
  lastCheckedAt: string | null;
  latest: Snapshot | null;
};
type Source = { character: GameSession; text: string };
export function createStatusCollector(
  file: string,
  intervalMs: number,
  read: () => Source | Promise<Source>,
  send: (command: string, generation: number) => boolean | Promise<boolean>,
  legacyFile?: string,
) {
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 1)
    throw Error("조회 주기를 확인하세요.");
  const initialFile = fs.existsSync(file) ? file : legacyFile;
  const history: Snapshot[] =
    initialFile && fs.existsSync(initialFile)
      ? JSON.parse(fs.readFileSync(initialFile, "utf8"))
      : [];
  let state = "starting";
  let lastCheckedAt: string | null = null;
  let timer: NodeJS.Timeout | undefined;
  let closed = false;
  function ready(s: GameSession) {
    return (
      s.connected && s.loginState === "ready" && !s.secret && !s.pendingInput
    );
  }
  async function query<T>(
    s: GameSession,
    command: string,
    parse: (text: string) => T | undefined,
  ) {
    const generation = s.connectionGeneration;
    if (closed) throw Error("종료");
    const boundaryDeadline = Date.now() + 5000;
    for (;;) {
      const current = (await read()).character;
      if (closed || !ready(current) || current.connectionGeneration !== generation)
        throw Error("세션 변경");
      const timedOut = Date.now() >= boundaryDeadline;
      if (!current.partialCommand && (!current.spellPending || timedOut)) break;
      if (timedOut) throw Error("명령 전송 대기");
      await delay(50);
    }
    if (!(await send(command, generation))) throw Error("입력 대기");
    const marker = "\n> " + command + "\n";
    const deadline = Date.now() + 25000;
    do {
      await delay(200);
      if (closed) throw Error("종료");
      const { character, text } = await read();
      if (closed) throw Error("종료");
      if (!ready(character) || character.connectionGeneration !== generation)
        throw Error("세션 변경");
      const index = text.lastIndexOf(marker);
      if (index >= 0) {
        const parsed = parse(text.slice(index + marker.length));
        if (parsed !== undefined) return parsed;
      }
    } while (Date.now() < deadline);
    throw Error(command + " 응답 시간 초과");
  }
  async function collect() {
    try {
      lastCheckedAt = new Date().toISOString();
      const s: GameSession = (await read()).character;
      if (!ready(s)) {
        state = s.connected ? "waiting" : "offline";
        return;
      }
      const snapshot = s.gameStatus ? s.gameStatus.latest : await sample(s);
      if (s.gameStatus) state = s.gameStatus.state;
      if (!snapshot || history.at(-1)?.observedAt === snapshot.observedAt)
        return;
      save(snapshot);
      if (!s.gameStatus) state = "ok";
    } catch (error) {
      state = error instanceof Error ? error.message : "조회 실패";
    } finally {
      if (!closed) timer = setTimeout(collect, intervalMs).unref();
    }
  }
  async function sample(s: GameSession): Promise<Snapshot> {
    const score = await query(s, "점수", (text) => parseScore(text, s.name));
    const experience = await query(s, "경험치", (text) => {
      const match = /당신의 남은 경험치\s*:\s*([\d,]+)[ \t]*\r?\n/.exec(
        text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, ""),
      );
      if (match) return Number(match[1].replaceAll(",", ""));
    });
    return {
      ...score,
      name: s.name,
      observedAt: new Date().toISOString(),
      experience,
      scriptState: s.scriptState,
    };
  }
  function save(snapshot: Snapshot) {
    const next = [...history, snapshot].slice(-historyLimit);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file + ".tmp", JSON.stringify(next), { mode: 0o600 });
    fs.renameSync(file + ".tmp", file);
    history.splice(0, history.length, ...next);
  }
  return {
    view(): StatusView {
      return { state, lastCheckedAt, latest: history.at(-1) ?? null };
    },
    history,
    start(delayMs = 0) {
      if (!closed && !timer) timer = setTimeout(collect, delayMs).unref();
    },
    close() {
      closed = true;
      clearTimeout(timer);
    },
  };
}

export function createMonitor({ id, base, dataDir, intervalMs }: Options) {
  if (!uuid.test(id)) throw Error("캐릭터 UUID를 지정하세요.");
  const sessionUrl = new URL("/api/characters/" + id + "/", base);
  async function api(action: string, body?: object) {
    const response = await fetch(new URL(action, sessionUrl), {
      method: body ? "POST" : "GET",
      signal: AbortSignal.timeout(4000),
      headers: body
        ? { "Content-Type": "application/json", "X-Iyagi-Request": "1" }
        : {},
      body: body && JSON.stringify(body),
    });
    if (!response.ok) throw Error("웹 모노로그 HTTP " + response.status);
    return response.json();
  }
  const collector = createStatusCollector(
    path.join(dataDir, id + ".json"),
    intervalMs,
    () => api("output"),
    async (text, generation) =>
      (await api("send", { text, connectionGeneration: generation }))
        .recordable,
  );
  const route = "/api/characters/" + id + "/status";
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    if (
      !/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(req.headers.host ?? "")
    ) {
      res.writeHead(403).end();
      return;
    }
    if (
      req.method !== "GET" ||
      (req.url !== route && req.url !== route + "/history")
    ) {
      res.writeHead(404).end();
      return;
    }
    res.end(
      JSON.stringify(
        req.url === route + "/history"
          ? { history: collector.history }
          : { id, intervalMs, ...collector.view() },
      ),
    );
  });
  server.once("listening", () => collector.start());
  return {
    server,
    close() {
      collector.close();
      server.close();
    },
  };
}
