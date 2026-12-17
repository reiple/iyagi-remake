import type { Runtime } from "./runtime";

// 성장 에이전트의 시험 사냥용. 한 바퀴만 돌고, 이동할 때마다 도착을 확인해 지나온 길을 남긴다.
export type LapOptions = {
  // 광장부터 사냥터 입구까지 미리 왕복하며 확인한 방.
  trail: string[];
  // 체력이 이보다 낮으면 다음 이동이나 새 공격을 시작하지 않는다.
  minHp: number;
  // 방목록의 이 번호까지는 몹을 찾지 않고 한 번에 지나간다.
  travel?: number;
  // trail에서 이 번호의 방은 싸우지 않는다. 전투로 이동이 막히면 가려던 쪽으로 도망간다.
  slip?: number[];
};
type Room = { dir: string; key: string; at: number };
// slip은 싸우지 않을 방에서 붙잡힌 것, clear는 도망갈 전투가 이미 끝난 것이다.
export type MoveResult = "arrived" | "blocked" | "slip" | "clear";

const replyWait = 6500;
const direction = /^(?:동|서|남|북|나가는길|땅속)$/;
const flee = " 도망";
// 실서버 기록에서 도망은 덜미를 잡혀 실패하기도 했다. 1초 간격으로 이만큼 시도한다.
const slipTries = 20;
const slipWait = 1000;
const attack = /^\s*귀신 쳐\s*$/;
const ansi = /(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]|\r/g;

// 성장 에이전트의 roomKey와 같은 형식이어야 검증한 길과 비교할 수 있다.
export function roomKey(text: string) {
  const block = text.split("<<").at(-1)!;
  const title = /^\s*([^>\n]+)>>/.exec(block)?.[1];
  const exits = /출구는 ([가-힣 ]+) 쪽/.exec(block)?.[1];
  const extra = /갈수 있는 곳은 ([가-힣0-9 ]+) 이다/.exec(block)?.[1];
  return title && exits ? [title.trim(), exits, extra].join("/") : null;
}

export function lapOptions(value: unknown): LapOptions {
  const { trail, minHp, travel, slip } = (value ?? {}) as LapOptions;
  if (
    !Array.isArray(trail) ||
    trail.length < 2 ||
    trail.length > 100 ||
    trail.some((key) => typeof key !== "string" || !key || key.length > 300) ||
    !Number.isInteger(minHp) ||
    minHp < 1 ||
    (travel !== undefined && !(Number.isInteger(travel) && travel > 0 && travel <= 100)) ||
    (slip !== undefined &&
      !(
        Array.isArray(slip) &&
        slip.length <= 10 &&
        slip.every((n) => Number.isInteger(n) && n > 0 && n < trail.length)
      ))
  )
    throw Error("한 바퀴 실행 설정이 올바르지 않습니다.");
  return {
    trail: [...trail],
    minHp,
    ...(travel !== undefined && { travel }),
    ...(slip && { slip: [...slip] }),
  };
}

// 메인 스레드에 두어 혼잣말을 멈춘 뒤에 온 이동 응답도 기록한다.
export class LapTrail {
  rooms: Room[];
  pending: string | null = null;
  lost = false;
  done = false;
  endedAt: number | null = null;
  private text = "";
  private status = "";
  private hp?: number;
  private settle?: (result: MoveResult | Error) => void;
  private options: LapOptions;

  constructor(options: LapOptions) {
    this.options = options;
    this.rooms = [{ dir: "", key: options.trail[0], at: Date.now() }];
  }

  private checkHp() {
    if (this.hp !== undefined && this.hp < this.options.minHp)
      throw Error(`체력 저하 · ${this.hp} < ${this.options.minHp}`);
  }

  check(text: string) {
    if (attack.test(text)) this.checkHp();
  }

  // text는 방향이거나 "방향 도망"이다.
  move(text: string): Promise<MoveResult> {
    const dir = text.endsWith(flee) ? text.slice(0, -flee.length) : text;
    const n = this.rooms.length;
    if (!this.rooms.at(-1)!.key.split(/[ /]/).includes(dir))
      throw Error(`${n}번째 이동 ${dir} 출구 없음 · 중지`);
    this.checkHp();
    this.pending = dir;
    this.text = "";
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.lost = true;
        this.settle?.(Error(`${n}번째 이동 ${dir} 도착 미확인 · 중지`));
      }, replyWait);
      timer.unref();
      this.settle = (result) => {
        clearTimeout(timer);
        this.settle = undefined;
        if (!this.lost) this.pending = null;
        if (result instanceof Error) reject(result);
        else resolve(result);
      };
    });
  }

  feed(chunk: string) {
    this.status = (this.status + chunk).slice(-256);
    const hp = [...this.status.replace(ansi, "").matchAll(/\[(\d+),\d+,\d+\]/g)].at(-1);
    if (hp) this.hp = Number(hp[1]);
    if (!this.settle) return;
    this.text = (this.text + chunk).slice(-16384);
    const text = this.text.replace(ansi, "");
    const block = text.lastIndexOf("<<");
    if (block >= 0 && /\[\d+,\d+,\d+\]/.test(text.slice(block))) {
      const key = roomKey(text);
      if (!key) return;
      const n = this.rooms.length;
      this.rooms.push({ dir: this.pending!, key, at: Date.now() });
      const expected = this.options.trail[n];
      return this.settle(
        expected && expected !== key
          ? Error(`가는 길 ${n}번째 방 불일치 · ${key}`)
          : "arrived",
      );
    }
    if (text.includes("전투중엔 움직일"))
      this.settle(this.options.slip?.includes(this.rooms.length - 1) ? "slip" : "blocked");
    else if (text.includes("덜미를 잡혔")) this.settle("slip");
    else if (text.includes("무서워서 도망")) this.settle("clear");
    else if (text.includes("그 방향은 없습니다"))
      this.settle(Error(`${this.rooms.length}번째 이동 ${this.pending} 거절 · 중지`));
  }

  view() {
    const { rooms, pending, lost, done, endedAt } = this;
    return { rooms, pending, lost, done, endedAt };
  }
}

// 워커에서 원본 SCS의 전송을 가로챈다. 원본 파일과 공통 헤더는 그대로 둔다.
export class SingleLap {
  private rest?: { n: number; moves: string[] };
  private travel: number;

  constructor(travel = 0) {
    this.travel = travel;
  }

  async send(
    runtime: Runtime,
    text: string,
    transmit: (text: string) => Promise<void>,
    move: (dir: string) => Promise<MoveResult>,
  ) {
    const value = (name: string) => runtime.globals.get(name)?.value;
    const list = value("방목록");
    const n = Number(value("방번호"));
    const lap = Number(value("회차번호"));
    if (!Array.isArray(list) || !Number.isInteger(lap))
      throw Error("한 바퀴 실행을 지원하지 않는 혼잣말입니다.");
    // 회차 안내를 끝낸 뒤 첫 명령에서 멈춘다. 구휼부 밥 만들기와 다음 회차는 시작하지 않는다.
    if (lap > 1 && /^\r\n[^\r\n]/.test(text)) return runtime.stop();
    if (!list[n] || text !== runtime.str(list[n]).replaceAll("|", "\r\n"))
      return transmit(text);
    const first = n === 0 && this.travel > 0 && !this.rest;
    if (first && this.travel >= list.length)
      throw Error("한 바퀴 실행 설정이 혼잣말의 방목록과 맞지 않습니다.");
    // 전투로 막혔던 묶음은 원본처럼 처음부터 다시 보내지 않고 남은 이동만 잇는다.
    const moves =
      this.rest?.n === n
        ? this.rest.moves
        : first
          ? list
              .slice(0, this.travel + 1)
              .flatMap((bundle) => runtime.str(bundle as string).split("|"))
          : text.split("\r\n");
    const at = first ? this.travel : n;
    // 원본은 묶음마다 귀신을 찾아 친다. 이어서 지나간 만큼 방 번호를 옮겨 그 공격을 건너뛴다.
    if (first) runtime.globals.get("방번호")!.value = at;
    this.rest = undefined;
    if (!moves.every((dir) => direction.test(dir)))
      throw Error("확인할 수 없는 이동 명령 · " + moves.join(" "));
    for (const [i, dir] of moves.entries()) {
      if ((await this.step(runtime, dir, move)) === "arrived") continue;
      this.rest = { n: at, moves: moves.slice(i) };
      return;
    }
  }

  private async step(
    runtime: Runtime,
    dir: string,
    move: (text: string) => Promise<MoveResult>,
  ) {
    let result = await move(dir);
    if (result !== "slip") return result;
    for (let tries = 0; tries < slipTries; tries++) {
      result = await move(result === "clear" ? dir : dir + flee);
      if (result === "arrived") {
        // 원본은 이 문구가 남아 있으면 이동이 막힌 줄 알고 제자리에서 기술을 쓴다.
        runtime.buffer = runtime.buffer.replaceAll("전투중엔 움직일", "");
        return result;
      }
      await runtime.sleep(slipWait);
    }
    throw Error(dir + " 도망 실패 · 중지");
  }
}
