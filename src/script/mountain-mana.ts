import type { Runtime } from "./runtime";

// 전산학과 산촌 실측 소모량. 부족할 때만 연속 시전 세 번 분량을 확보한다.
const cost = 469;

function latestMana(buffer: string) {
  const tail = buffer.slice(-4096);
  if (/(?:^|[\r\n\]])[ \t]*\[\d*(?:,\d*){0,2}$/.test(tail)) return;
  const prompts = tail.matchAll(/^[ \t]*(?:\[\d+,(\d+),\d+\][ \t]*)+/gm);
  let mp: number | undefined;
  for (const prompt of prompts) mp = Number(prompt[1]);
  return mp;
}

export async function waitForMountainMana(
  runtime: Pick<Runtime, "buffer" | "sleep"> & { receivedChars?: number },
  refresh: () => Promise<void>,
  probeStart = 0,
) {
  // 버퍼 앞부분이 잘려도 이번 기술쓰기 직전 빈 줄 이후의 응답만 읽는다.
  let threshold = cost;
  const ready = () => {
    const count = (runtime.receivedChars ?? runtime.buffer.length) - probeStart;
    if (count <= 0) return false;
    const mp = latestMana(runtime.buffer.slice(-count));
    if (mp === undefined) return false;
    if (mp < cost) threshold = 3 * cost;
    return mp >= threshold;
  };
  await runtime.sleep(250);
  if (ready()) return;
  // 회복 중에는 빈 줄로만 확인한다. 프롬프트가 끊겨도 무한 대기하지 않는다.
  for (let i = 0; i < 24; i++) {
    await runtime.sleep(3750);
    if (ready()) return;
    probeStart = runtime.receivedChars ?? runtime.buffer.length;
    await refresh();
    await runtime.sleep(250);
    if (ready()) return;
  }
}
