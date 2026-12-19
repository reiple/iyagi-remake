import { characterName } from "./character.mjs";

export function observedSkill(text) {
  const i = text.lastIndexOf("\n> 기술\n");
  if (i < 0) return;
  const body = text.slice(i).split("\n> ")[1];
  const match =
    /당신의 직업은 주술사 입니다\.[\s\S]{1,180}\n *오 *행 *술 *: *(\d+) *\n/.exec(
      body,
    );
  if (match) return Number(match[1]);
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
