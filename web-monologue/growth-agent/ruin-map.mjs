// 폐허수도원((280)폐허수도원_멸겁화.scs). 길 확인·기록·복귀는 마녀촌과 같은 westMap을 쓰고,
// 길과 몹만 다르다.
import { backLinks, seen as witchSeen, westMap } from "./witch-map.mjs";
import { ruin } from "./routes.mjs";

export { NeedRecall, arrival, dark, moved, roomKeyOf, teleports, tidy, passBy } from "./witch-map.mjs";

// 첫 15칸이 마녀촌 길과 같아 1~16번 방은 마녀촌에서 실서버로 본 기록을 쓴다. 그 뒤(토굴,
// 폐허수도원)는 확인하지 못했으므로 걸어서 되짚지 않고 오번으로 돌아온다.
export const seen = Object.fromEntries(Object.entries(witchSeen).filter(([n]) => n <= 16));
export const {
  route, gate, end, west, stops, lapRooms, reached, matchesSeen, confirmed,
  Chart, Homeward, learn, forget,
} = westMap(ruin, seen, backLinks(ruin, 16));

// 원본의 보조기술몹목록.
export const assist = { skill: "삼매신수", mobs: ["악마", "듈라한"] };
// 안의 몹은 원본에 나오는 둘만 안다. 나머지는 가는 길에서 먼저 덤비는 것(원본 주석)이다. 그 밖의
// 이름은 공격하지 않고 지나가며 "모르는 줄"에 남긴다. RUIN_MOBS로 더할 수 있다.
export const mobs = [...assist.mobs, "비단뱀", "독도마뱀", "흡혈박쥐", "거대쥐", "먹깨비"];
// 공략(tip.md 9항) "가스트는 패스". 하급악마·숙요마장은 마녀촌과 같이 치지 않는다.
export const avoid = ["가스트", "하급악마", "숙요마장"];
export const shunned = (text = "") =>
  avoid.filter((name) => text.replace(/\s+/g, "").includes(name));
export function mobList(extra = "") {
  const names = extra
    .split(/[,\s]+/)
    .filter((name) => /^[가-힣]{1,12}$/.test(name) && !avoid.includes(name));
  return [...new Set([...mobs, ...names])];
}
export const skillFor = (found = []) =>
  found.some((name) => assist.mobs.includes(name)) ? assist.skill : "멸겁화";
