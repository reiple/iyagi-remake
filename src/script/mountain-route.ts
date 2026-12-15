import type { Runtime } from "./runtime";

// 산촌 1-2 임무의 호랑이와 다른 임무 전용 대상. 일반 호랑이귀신과 구분한다.
const protectedName =
  /어미\s*호랑이|새끼\s*호랑이|강철도깨비|물의도인|너구리영|흑암성제|털보의영|그림의악령|죽음의신|스기노방|숙요마장/;
const direction = /^(?:동|서|남|북|남동|남서|북동|북서)$/;

function roomInfo(text: string) {
  const start = text.lastIndexOf("<<");
  if (start < 0) return;
  const body = text.slice(start);
  const name = /^<<\s*([^>]+?)\s*>>/.exec(body)?.[1];
  const end = /\[\d+,\d+,\d+\]/.exec(body);
  if (!name || !end) return;
  const room = body.slice(0, end.index);
  const main = /출구는 ([가-힣 ]+) 쪽/.exec(room)?.[1]?.trim() ?? "";
  const extra = /갈수 있는 곳은 ([가-힣 ]+) 이다/.exec(room)?.[1]?.trim() ?? "";
  if (!main && !extra) return;
  return {
    key: [name, main, extra].join("/"),
    exits: (main + " " + extra).split(/ +/),
  };
}

// 첫 두 방의 이름과 동서남북 출구가 같다. 첫 방에서 서쪽으로 가면 임무 방이다.
const anchors = [
  "좁은 산길/동 남/",
  "좁은 산길/서 남 북/아래",
  "좁은 산길/서 남 북/",
  "좁은 산길/동 서 남/",
];

export class MountainRoute {
  private text = "";
  private room?: ReturnType<typeof roomInfo>;
  private protectedRoom = false;
  private started = false;

  feed(chunk: string) {
    if (!this.started) return;
    this.text = (this.text + chunk).slice(-16384);
    if (
      protectedName.test(this.text) ||
      roomInfo(this.text)?.key === "산길/동/북서 남서"
    )
      this.protectedRoom = true;
  }

  check() {
    if (this.protectedRoom) throw Error("산촌 임무 대상 감지 · 자동 사냥 중지");
  }

  async send(
    runtime: Runtime,
    text: string,
    transmit: (s: string) => Promise<void>,
  ) {
    this.check();
    const legacy = runtime.globals.has("방순차");
    const list = runtime.globals.get(legacy ? "방순차" : "방목록")?.value;
    const n = Number(runtime.globals.get(legacy ? "방순서" : "방번호")?.value);
    // 실행 중인 SCS의 경로 배열을 그대로 사용한다. 정비 명령은 별도로 처리하지 않는다.
    if (
      !Array.isArray(list) ||
      !list[n] ||
      text !== runtime.str(list[n]).replaceAll("|", "\r\n") ||
      (legacy && (n === 0 || n === 51))
    )
      return transmit(text);
    const parts = text.split("\r\n");
    const inline = parts.findIndex(
      (cmd) => !direction.test(cmd) && cmd !== "나가는길" && cmd !== "봐",
    );
    const moves = inline < 0 ? parts : parts.slice(0, inline);
    if (!moves.length) throw Error("산촌 이동 명령 미확인");
    // 50번 종료 지점이 이미 1번 방인 회차는 남쪽으로 중복 이동하지 않는다.
    if (n === 1 && this.room?.key === anchors[1]) moves[0] = "봐";
    if (n === 3 && moves[0] === "서" && this.room?.key !== anchors[2])
      throw Error("산촌 2번 방 미확인 · 서쪽 이동 중지");
    if (
      n > 0 &&
      this.room &&
      direction.test(moves[0]) &&
      !this.room.exits.includes(moves[0])
    )
      throw Error("산촌 " + n + "번 이동 출구 불일치");
    this.started = true;
    this.text = "";
    await transmit(moves.join("\r\n") + "\r\n");
    for (let i = 0; i < 100; i++) {
      await runtime.sleep(50);
      this.check();
      // 이동 거절 시 기존 SCS가 방번호를 되돌리고 현재 전투를 처리한다.
      if (this.text.includes("전투중엔 움직일") && this.room) return;
      const next = roomInfo(this.text);
      if (!next || (n === 0 && next.key !== anchors[0])) continue;
      if (anchors[n] && next.key !== anchors[n])
        throw Error("산촌 " + n + "번 방 불일치 · " + next.key);
      this.room = next;
      if (inline >= 0) {
        const rest = parts.slice(inline).join("\r\n");
        if (rest) await transmit(rest);
      }
      return;
    }
    throw Error("산촌 " + n + "번 방 도착 미확인 · 자동 사냥 중지");
  }
}
