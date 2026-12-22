// 읽기 전용 수집. 상태 파일을 읽고 웹 모노로그에는 GET /api/characters만 보낸다.
import { readFile } from "node:fs/promises";
import { request } from "node:http";
import { join } from "node:path";
import { characters, summarize } from "./interpret.mjs";

export const historyMs = 24 * 60 * 60_000;

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return null;
  }
}

// 웹 모노로그는 허용한 Host만 받는다. 컨테이너에서는 host.docker.internal로 접속하되
// Host는 127.0.0.1로 보낸다. 응답의 토큰과 화면 출력은 interpret에서 버린다.
export function readWeb(base, timeout = 5000) {
  return new Promise((resolve) => {
    const url = new URL("/api/characters", base);
    const req = request(
      url,
      { headers: { host: "127.0.0.1:" + (url.port || 80) }, signal: AbortSignal.timeout(timeout) },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("error", () => resolve(null));
        res.on("end", () => {
          try {
            const list = res.statusCode === 200 && JSON.parse(body).characters;
            resolve(Array.isArray(list) ? list : null);
          } catch {
            resolve(null);
          }
        });
      },
    );
    req.on("error", () => resolve(null));
    req.end();
  });
}

export function createCollector({ stateDir, monologueUrl, now = Date.now }) {
  // 보유 경험치의 흐름. 메모리에만 두므로 대시보드를 다시 시작하면 처음부터 쌓는다.
  const history = new Map(characters.map((c) => [c.key, []]));
  return async function collect() {
    const web = await readWeb(monologueUrl);
    const cards = await Promise.all(
      characters.map(async (c) => {
        const [agent, memory] = await Promise.all(
          ["agent.json", "growth.json"].map((f) => readJson(join(stateDir, c.key, f))),
        );
        const points = history.get(c.key);
        let card;
        try {
          card = summarize(c, { agent, memory, web }, now());
        } catch {
          // 한 캐릭터의 파일 모양이 달라도 나머지는 보여 준다.
          card = summarize(c, { agent: null, memory: null, web }, now());
        }
        const { at, xp } = card.measured ?? {};
        if (xp !== null && at > (points.at(-1)?.at ?? 0)) points.push({ at, xp });
        while (points.length && points[0].at < now() - historyMs) points.shift();
        return { ...card, history: points.slice() };
      }),
    );
    return { at: now(), webReachable: web !== null, characters: cards };
  };
}
