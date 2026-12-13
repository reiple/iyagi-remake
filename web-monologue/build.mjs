import { build } from "esbuild";
import { mkdir, cp, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
await mkdir(path.join(root, "dist"), { recursive: true });
const common = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node24",
  nodePaths: [path.join(root, "node_modules")],
};
const workerOnly = process.argv.includes("--worker-only");
if (!workerOnly) {
  await build({
    ...common,
    entryPoints: [path.join(root, "src/status-main.ts")],
    outfile: path.join(root, "dist/status-monitor.cjs"),
  });
  await build({
    ...common,
    entryPoints: [path.join(root, "src/main.ts")],
    outfile: path.join(root, "dist/main.cjs"),
  });
  await cp(path.join(root, "public"), path.join(root, "dist/public"), {
    recursive: true,
  });
  const library = path.join(root, "dist/OLD-UTF8");
  await rm(library, { recursive: true, force: true });
  await cp(path.join(root, "OLD-UTF8"), library, {
    recursive: true,
    filter: file => !/\.(bak|txt)$/i.test(file),
  });
}
await build({
  ...common,
  entryPoints: [path.join(root, "../src/script/worker.ts")],
  outfile: path.join(root, "dist/script-worker.cjs"),
});
