// 카타 1층((300)카타1층_멸겁화.scs). 길 확인·기록·복귀는 마녀촌·폐허수도원과 같은 westMap을 쓴다.
import { backLinks, westMap } from "./witch-map.mjs";
import * as ruinMap from "./ruin-map.mjs";
import { cata1 } from "./routes.mjs";

export { NeedRecall, arrival, dark, moved, roomKeyOf, teleports, tidy } from "./witch-map.mjs";

// 첫 15칸은 마녀촌·폐허수도원과 같다. 그 뒤는 실서버에서 본 적이 없어 오번으로 돌아온다.
export const seen = ruinMap.seen;
export const {
  route, gate, end, west, stops, lapRooms, reached, matchesSeen, confirmed,
  Chart, Homeward, learn, forget,
} = westMap(cata1, seen, backLinks(cata1, 16));

// 원본의 체크몹목록과 실서버 시험에서 확인한 카타 1층 몹. 나머지는 가는 길(폐허수도원)에서 본 몹이다.
// 카타 1층의 다른 몹 이름은 모르므로 치지 않고 지나가며 "모르는 줄"에 남긴다. CATA1_MOBS로 더한다.
export const mobs = [
  ...new Set([
    "오우거",
    "셰도우",
    "유령기사",
    "버서커",
    "땅의정령",
    "바람의정령",
    "뱀파이어",
    ...ruinMap.mobs,
  ]),
];
// 임무 2-x의 NPC.
export const passBy = [...ruinMap.passBy, "길리틴", "크리스티", "게르헨", "클렘펠러", "여자귀신",
  // "죽고서도 안식을 얻지 못한 …이 서 있다." NPC로 가정해 치지 않고 지나간다(실서버 확인 전).
  "니진스키", "오토", "실비아"];
// 가디너는 원본의 제외몹목록이다.
export const avoid = ["가디너", ...ruinMap.avoid];
export const shunned = (text = "") =>
  avoid.filter((name) => text.replace(/\s+/g, "").includes(name));
export function mobList(extra = "") {
  const names = extra
    .split(/[,\s]+/)
    .filter((name) => /^[가-힣]{1,12}$/.test(name) && !avoid.includes(name));
  return [...new Set([...mobs, ...names])];
}
// 원본에 보조기술 설정이 없다.
export const skillFor = () => "멸겁화";
