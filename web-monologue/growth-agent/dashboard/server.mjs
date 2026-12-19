import { createServer, request } from "node:http";
import { readFile } from "node:fs/promises";
const files = new Map([
  ["/guide", ["guide.html", "text/html"]],
  ["/guide.css", ["guide.css", "text/css"]],
  ["/guide.js", ["guide.js", "text/javascript"]],
  ["/", ["index.html", "text/html"]],
  ["/style.css", ["style.css", "text/css"]],
  ["/app.js", ["app.js", "text/javascript"]],
]);
// 채팅은 이 컨테이너를 연 호스트 포트(127.0.0.1:DASHBOARD_PORT)에서 온 요청만 받는다.
const port = process.env.DASHBOARD_PORT || "3010";
const hosts = ["localhost:" + port, "127.0.0.1:" + port];
createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method === "POST" && req.url === "/api/chat") {
    if (
      !hosts.includes(req.headers.host) ||
      (req.headers.origin &&
        req.headers.origin !== "http://" + req.headers.host) ||
      req.headers["content-type"] !== "application/json"
    )
      return res.writeHead(403).end();
    const length = Number(req.headers["content-length"]);
    if (!(length > 0 && length <= 24000)) return res.writeHead(413).end();
    const proxy = request(
      { socketPath: "/state/chat.sock", method: "POST", timeout: 50000 },
      (reply) => {
        res.writeHead(reply.statusCode, {
          "Content-Type": "application/json; charset=utf-8",
        });
        reply.pipe(res);
      },
    );
    proxy.on("timeout", () => proxy.destroy(new Error("timeout")));
    proxy.on("error", () => {
      if (!res.headersSent) res.writeHead(503);
      res.end();
    });
    req.pipe(proxy);
    return;
  }
  if (req.method !== "GET") return res.writeHead(405).end();
  try {
    if (req.url === "/api/status") {
      const s = JSON.parse(await readFile("/state/agent.json", "utf8"));
      res
        .writeHead(200, { "Content-Type": "application/json; charset=utf-8" })
        .end(JSON.stringify({ ...s, stale: Date.now() - s.at > 30000 }));
      return;
    }
    const item = files.get(req.url);
    if (!item) return res.writeHead(404).end();
    const body = await readFile(item[0]);
    res
      .writeHead(200, { "Content-Type": item[1] + "; charset=utf-8" })
      .end(body);
  } catch {
    res.writeHead(503).end();
  }
}).listen(8080, "0.0.0.0");
