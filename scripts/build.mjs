import { build } from "esbuild";

// 루트 시험(tests/script-service.test.ts)이 쓰는 Worker 번들. 웹 앱은 web-monologue/build.mjs가 만든다.
await build({
  entryPoints: ["src/script/worker.ts"],
  outfile: "dist/script-worker.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
});
