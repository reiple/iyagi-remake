// 카타 2층((340)카타2층_멸겁화.scs). 길 확인·기록·복귀는 카타 1층과 같은 westMap을 쓴다.
import { backLinks, westMap } from "./witch-map.mjs";
import * as cata1Map from "./cata1-map.mjs";
import { cata2 } from "./routes.mjs";

export { NeedRecall, arrival, dark, moved, roomKeyOf, teleports, tidy } from "./witch-map.mjs";

// 첫 15칸만 마녀촌과 같다. 그 뒤는 실서버에서 본 적이 없어 오번으로 돌아온다.
export const seen = cata1Map.seen;
export const {
  route, gate, end, west, stops, lapRooms, reached, matchesSeen, confirmed,
  Chart, Homeward, learn, forget,
} = westMap(cata2, seen, backLinks(cata2, 16));

// 원본은 "귀신 쳐"만 보내 몹 이름이 없다. 리빙스태튜는 옛 카타 2층 혼잣말에 나오는 몹이고
// ("살아있는 석상 리빙스태튜가 꼼짝도 않고 서 있다."), 나머지는 가는 길(카타 1층까지)의 몹이다.
// 2층의 다른 이름은 치지 않고 "모르는 줄"에 남긴다. CATA2_MOBS로 더한다.
// 리치 셋·스컬번·강철가고일은 2026-12-27 실서버 1차 시험에서 확인했다. 리치류는 먼저 덤비므로 잡는다.
export const mobs = [...cata1Map.mobs, "리빙스태튜", "리치", "레드리치", "블랙리치", "스컬번", "강철가고일"];
// 리치 셋이 겹친 6분 전투에서 체력이 10까지 떨어졌다. 다른 사냥터(50%·70%)보다 일찍 물러난다.
export const minHpRatio = 0.6;
export const engageRatio = 0.8;
// 옛 카타 2층 혼잣말·임무 2-x가 "봐"로 만나는 NPC.
export const passBy = [...cata1Map.passBy, "칼라스", "뒤프르", "빌리에", "마르크스", "이반"];
// 죽음의신은 원본의 제외몹목록이다.
export const avoid = ["죽음의신", ...cata1Map.avoid];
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
