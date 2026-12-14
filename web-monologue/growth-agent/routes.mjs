export const village = "평타사냥V1.0/평타사냥/(50)폐가촌_구리마녀제외.scs";
export const summit = "스킬사냥V1.1/(80)산촌_멸겁화.scs";
export const zone = (script) => (script === summit ? "산촌" : "폐가촌");
export function roomProgress(text, script) {
  const last = script === summit ? 50 : 122;
  return [
    ...text
      .slice(-24000)
      .matchAll(new RegExp("당신 : (\\d+회차 \\d+/" + last + ") ", "g")),
  ].at(-1)?.[1];
}
export function lapComplete(text, script) {
  return script === summit
    ? /당신 : 스킬사냥 v1\.1 \d+회차 완료 \d+회차 시작/.test(text)
    : /당신 : 평타사냥 v1\.0 \d+회차 완료 \d+회차 시작 10초간 대기/.test(text);
}

// OLD-UTF8 스킬사냥V1.1/(80)산촌_멸겁화.scs 방목록[0].
// Record the actual room signatures, then traverse the inverse path before
// allowing a trial. A missing or changed signature stops all further moves.
export const outward = [
  "북",
  "나가는길",
  "북",
  "서",
  "북",
  "서",
  ...Array(8).fill("북"),
  "서",
];
const reverse = { 북: "남", 서: "동", 나가는길: "광장" };
const prompt = /<<[^>]+>>[\s\S]*?출구는 [가-힣 ]+ 쪽[\s\S]*?\[\d+,\d+,\d+\]/;
export async function survey(move) {
  const trail = [await move("봐", prompt, null)];
  if (!trail[0]?.includes("승강기") || !trail[0]?.includes("게시판"))
    throw Error("중앙광장 확인 실패");
  for (const dir of outward) {
    const from = trail.at(-1);
    if (!from.split(/[ /]/).includes(dir))
      throw Error("산촌 출구 불일치 " + dir);
    const key = await move(dir, prompt, from);
    if (!key || !key.split(/[ /]/).includes(reverse[dir]))
      throw Error("산촌 역방향 출구 미확인");
    trail.push(key);
  }
  await backtrack(move, trail);
  return trail;
}
export async function backtrack(move, trail) {
  if (trail?.length !== outward.length + 1) throw Error("산촌 경로 미확인");
  let current = await move("봐", prompt, null);
  // The last lap can stop one room south of the recorded trail endpoint.
  if (
    current === "좁은 산길/서 남 북/아래" &&
    trail.at(-1) === "좁은 산길/동 남/"
  )
    current = await move("북", prompt, current);
  if (!current || current !== trail.at(-1))
    throw Error("산촌 출발 위치 불일치");
  for (let i = outward.length - 1; i >= 0; i--) {
    current = await move(reverse[outward[i]], prompt, current);
    if (!current || current !== trail[i])
      throw Error("산촌 복귀 위치 불일치 " + i);
  }
}
