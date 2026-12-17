import { parentPort, workerData } from "node:worker_threads";
import { Runtime } from "./runtime";
import { basename } from "node:path";
import { waitForMountainMana } from "./mountain-mana";
import { MountainRoute } from "./mountain-route";
import { SingleLap, type MoveResult } from "./single-lap";
const port = parentPort!;
let serial = 0;
const pending = new Map<
  number,
  { resolve: (v: any) => void; reject: (e: Error) => void }
>();
const request = (action: string, payload: any) =>
  new Promise<any>((resolve, reject) => {
    const id = ++serial;
    pending.set(id, { resolve, reject });
    port.postMessage({ type: "request", id, action, payload });
  });
const functions = workerData.program.functions;
const filename = basename(functions["여기부터"].loc.file);
const mountain = functions["기술쓰기"] && filename === "(80)산촌_멸겁화.scs";
const route = mountain || filename === "산촌+by+델피에로.scs" ? new MountainRoute() : undefined;
const lap = workerData.singleLap ? new SingleLap(workerData.travel) : undefined;
const waitsForMana = mountain || !!lap;
const transmit = (text: string) => request("send", text);
const move = (dir: string): Promise<MoveResult> => request("move", dir);
let probeStart = 0;
const runtime: Runtime = new Runtime(workerData.program, {
  send: async (text) => {
    route?.check();
    if (waitsForMana && text === "\r\n") probeStart = runtime.receivedChars;
    if (waitsForMana && text === "멸겁화") {
      await waitForMountainMana(runtime, () => request("send", "\r\n"), probeStart);
    }
    if (lap) await lap.send(runtime, text, transmit, move);
    else if (route) await route.send(runtime, text, transmit);
    else await transmit(text);
  },
  sendByte:byte=>request("byte",byte),
  output: (text) => request("output", text),
  input: (prompt, max) => request("input", { prompt, max }),
  logEnd: () => request("logEnd", ""),
  location: (loc) => port.postMessage({ type: "location", loc }),
});
port.on("message", (m) => {
  if (m.type === "data") {
    const chunk = runtime.feed(m.text);
    route?.feed(chunk);
  }
  if (m.type === "pause") runtime.pause();
  if (m.type === "resume") runtime.resume();
  if (m.type === "stop") {
    runtime.stop();
    for (const p of pending.values()) p.reject(Error("실행 중지"));
    pending.clear();
  }
  if (m.type === "response") {
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) p?.reject(Error(m.error));
    else p?.resolve(m.value);
  }
});
runtime
  .run()
  .then(() => port.postMessage({ type: "done" }))
  .catch((e) => port.postMessage({ type: "failure", error: e.message }));
