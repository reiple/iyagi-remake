import type { Runtime } from "./runtime";

// 전산학과 산촌 실측 소모량. 부족할 때만 연속 시전 세 번 분량을 확보한다.
const cost = 469;

function latestMana(buffer: string) {
  const prompts = buffer.slice(-4096).matchAll(/^[ \t]*(?:\[\d+,(\d+),\d+\][ \t]*)+/gm);
  let mp: number | undefined;
  for (const prompt of prompts) mp = Number(prompt[1]);
  return mp;
}

export async function waitForMountainMana(
  runtime: Pick<Runtime, "buffer" | "sleep">,
  refresh: () => Promise<void>,
) {
  // 기술쓰기 직전 빈 줄에 대한 새 프롬프트를 기다린다.
  await runtime.sleep(250);
  const mp = latestMana(runtime.buffer);
  if (mp === undefined || mp >= cost) return;
  // 회복 중에는 빈 줄로만 확인한다. 프롬프트가 끊겨도 무한 대기하지 않는다.
  for (let i = 0; i < 24; i++) {
    await runtime.sleep(3750);
    await refresh();
    await runtime.sleep(250);
    if ((latestMana(runtime.buffer) ?? 0) >= 3 * cost) return;
  }
}
