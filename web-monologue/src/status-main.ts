import path from "node:path";
import { createMonitor } from "./status-monitor";

const id = process.argv[2] ?? "";
const monitor = createMonitor({
  id,
  base: process.env.MONOLOGUE_URL || "http://127.0.0.1:3000",
  dataDir: path.join(
    process.env.DATA_DIR || path.resolve(__dirname, "../data"),
    "status",
  ),
  intervalMs: 60_000,
});
monitor.server.listen(Number(process.env.STATUS_PORT || 3001), "127.0.0.1");
process.once("SIGINT", monitor.close);
process.once("SIGTERM", monitor.close);
