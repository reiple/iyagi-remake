import { characterName } from "./character.mjs";

// 수련도 표와 기술 응답은 다 배운 기술을 숫자 대신 "마스터"로 보인다(2026-12-19 영문학과: 오행술 200,
// 십이지신술 100). 그 기술의 최고 수련도로 읽는다. 최고값을 모르는 능력치는 비교에서 언제나 넘도록
// 큰 수를 쓴다. JSON에 남겨야 해서 Infinity는 쓰지 않는다.
export const masterValue = { 오행술: 200, 십이지신술: 100 };
export const masterOf = (name) => masterValue[name] ?? 999;
// 숫자가 아닌 수련도 표기(마스터 등). 숫자 없는 한 낱말이거나 "인간의 한계"(2026-12-31 영문학과 지능 380)일
// 때만 인정한다.
export const masterMark = /^(?:인간의 한계|[^\d\s:|]+)$/;

// 주술사 기술 응답("기술" 또는 "능력")의 기술 수련도. 숫자나 마스터를 읽는다.
export function observedSkills(text) {
  const i = Math.max(text.lastIndexOf("\n> 기술\n"), text.lastIndexOf("\n> 능력\n"));
  if (i < 0) return {};
  const body = text.slice(i).split("\n> ")[1];
  const start = body.indexOf("당신의 직업은 주술사 입니다.");
  if (start < 0) return {};
  const skills = {};
  for (const line of body.slice(start).split("\n")) {
    const m = /^\s*([가-힣][가-힣 ]*?)\s*:\s*(\S+)\s*$/.exec(line);
    if (!m) continue;
    const name = m[1].replaceAll(" ", "");
    if (/^\d+$/.test(m[2])) skills[name] = Number(m[2]);
    else if (masterMark.test(m[2])) skills[name] = masterOf(name);
  }
  return skills;
}
export function observedSkill(text) {
  return observedSkills(text).오행술;
}

// Only use complete score tables following our own fresh echo. Missing
// measurements never inherit the timestamp of the recovery query.
export function score(body, name = characterName) {
  const start = body.indexOf("[ " + name + " ]");
  if (start < 0) return;
  const text = body.slice(start).split("\n> ")[0];
  const fields = {};
  for (const row of text.split("\n")) {
    if (!row.startsWith("|")) continue;
    const parts = row
      .split("|")
      .slice(1, -1)
      .map((v) => v.trim());
    for (let i = 0; i + 1 < parts.length; i += 2)
      fields[parts[i].replaceAll(" ", "")] = parts[i + 1];
    if (fields.등급) break;
  }
  const result = { name, rank: fields.등급, stats: {} };
  if (!result.rank || !/^\d+$/.test(fields.레벨)) return;
  result.level = Number(fields.레벨);
  for (const [k, label] of Object.entries({
    hp: "체력",
    mp: "정신력",
    movement: "이동력",
  })) {
    const pair = /^(\d+) *\/ *(\d+)$/.exec(fields[label]);
    if (!pair || !Number(pair[2])) return;
    result[k] = { current: Number(pair[1]), max: Number(pair[2]) };
  }
  for (const [k, label] of Object.entries({
    strength: "힘",
    intelligence: "지능",
    agility: "민첩성",
    accuracy: "정확도",
    endurance: "인내",
    legStrength: "다리힘",
  })) {
    if (!/^\d+$/.test(fields[label])) return;
    result.stats[k] = Number(fields[label]);
  }
  const fullness = /포만감 *: *(\d+)/.exec(text);
  result.fullness = fullness ? Number(fullness[1]) : null;
  return result;
}
export function experience(body) {
  const m = /당신의 남은 경험치 *: *(\d+)\s*\n/.exec(body);
  if (m) return Number(m[1]);
}
