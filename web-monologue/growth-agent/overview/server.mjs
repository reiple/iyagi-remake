// 세 캐릭터 통합 성장 대시보드. 읽기 전용이며 GET만 받는다.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createCollector } from "./collect.mjs";

const files = new Map([
  ["/", ["index.html", "text/html"]],
  ["/style.css", ["style.css", "text/css"]],
  ["/app.js", ["app.js", "text/javascript"]],
  ["/figures.js", ["figures.js", "text/javascript"]],
  // 3D 라이브러리는 CDN 없이 함께 제공한다(overview/package.json).
  ...["three.module.js", "three.core.js"].map((f) => [
    "/vendor/" + f,
    ["../node_modules/three/build/" + f, "text/javascript"],
  ]),
]);

export function createOverview({ collect, port, allowedHosts = [] }) {
  // DNS 재결합을 막으려고 이 PC의 주소와 지정한 주소로 온 요청만 받는다. 주소와 포트가 정확히 같아야 한다.
  const hosts = ["localhost", "127.0.0.1", ...allowedHosts].map((h) => h.toLowerCase() + ":" + port);
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    );
    const reply = (status, type, body) => {
      res.writeHead(status, type && { "Content-Type": type + "; charset=utf-8" });
      res.end(body);
    };
    if (!hosts.includes(req.headers.host?.toLowerCase())) return reply(403);
    if (req.method !== "GET") return reply(405);
    try {
      if (req.url === "/favicon.ico") return reply(204);
      if (req.url === "/api/overview")
        return reply(200, "application/json", JSON.stringify(await collect()));
      const item = files.get(req.url);
      if (!item) return reply(404);
      reply(200, item[1], await readFile(fileURLToPath(new URL("public/" + item[0], import.meta.url))));
    } catch {
      reply(503);
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.OVERVIEW_PORT || 3020);
  const collect = createCollector({
    stateDir: process.env.OVERVIEW_STATE_DIR || "/state",
    monologueUrl: process.env.MONOLOGUE_URL || "http://host.docker.internal:3000",
  });
  // 화면을 열지 않아도 경험치 흐름이 쌓이게 1분마다 읽는다.
  setInterval(() => collect().catch(() => {}), 60_000);
  collect().catch(() => {});
  // 웹 모노로그의 WEB_ALLOWED_HOSTS처럼 포트와 http:// 없이 쉼표로 구분한다.
  const allowedHosts = (process.env.OVERVIEW_ALLOWED_HOSTS || "")
    .split(",")
    .map((host) => host.trim())
    .filter(Boolean);
  createOverview({ collect, port, allowedHosts }).listen(8080, "0.0.0.0");
}
