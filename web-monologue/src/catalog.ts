import fs from "node:fs";
import path from "node:path";
import { preprocess } from "../../src/script/source";
import { compile } from "../../src/script/compiler";
import type { ScriptUpload } from "./sessions";

export function loadCatalog(root: string) {
  const uploads = new Map<string, ScriptUpload>();
  const entries: { id: string; name: string; group: string; error?: string }[] = [];
  const files = fs.readdirSync(root, { recursive: true, encoding: "utf8" });
  const sources = files.filter(file => /\.scs$/i.test(file));
  sources.sort((a, b) => a.localeCompare(b, "ko", { numeric: true }));
  for (const file of sources) {
    const id = file.split(path.sep).join("/");
    const name = path.basename(file);
    const group = path.posix.dirname(id);
    const text = fs.readFileSync(path.join(root, file), "utf8");
    const headers = new Map<string, string>();
    try {
      const prepared = preprocess(text, name, header => {
        const relative = path.join(path.dirname(file), header);
        const match = files.find(f => f.toLowerCase() === relative.toLowerCase());
        if (!match) throw Error("헤더를 찾지 못했습니다: " + header);
        const content = fs.readFileSync(path.join(root, match), "utf8");
        headers.set(header, content);
        return content;
      });
      compile(prepared);
      uploads.set(id, {
        name,
        data: Buffer.from(text).toString("base64"),
        headers: Array.from(headers, ([name, content]) => ({
          name, data: Buffer.from(content).toString("base64"),
        })),
      });
      entries.push({ id, name, group });
    } catch (e) {
      entries.push({ id, name, group, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return {
    entries,
    get(id: unknown) {
      const upload = typeof id === "string" && uploads.get(id);
      if (!upload) throw Error("실행할 수 있는 내장 혼잣말을 선택하세요.");
      return upload;
    },
  };
}
