// 에이전트 하나가 맡는 캐릭터. 컨테이너마다 CHARACTER_NAME과 CHARACTER_ID로 정한다.
// 둘 다 비우면 전산학과다. 다른 이름을 쓰면 ID도 반드시 함께 준다(main에서 확인).
export const defaultName = "전산학과";
export const defaultId = "2a0974e5-28c8-4d74-8ea1-e1e4f9ab8729";
export const characterName = (process.env.CHARACTER_NAME ?? "").trim() || defaultName;
export const characterId =
  (process.env.CHARACTER_ID ?? "").trim() ||
  (characterName === defaultName ? defaultId : "");
