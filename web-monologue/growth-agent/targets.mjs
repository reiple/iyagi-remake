// 캐릭터마다 정하는 수련 목표 단계(TRAINING_TARGETS).
// 단계는 "/"로, 한 단계의 목표는 ","로 나누고 "이름=값"으로 쓴다. 앞 단계를 다 채우면 다음 단계로 넘어간다.
//   기본 / 민첩성=280,정확도=230,인내=150,지능=260 / 민첩성=300,정확도=260,인내=250,지능=300
// "기본"은 코드에 있는 전산학과 수련 단계(다리힘·오행술 먼저 포함)를 그 자리에 넣는다.
// "레벨=200"을 넣은 단계는 레벨이 그 값에 닿으면 남은 능력치 목표가 있어도 채운 것으로 본다
// (예: 레벨=200,힘=300,다리힘=300은 레벨 200까지 힘과 다리힘을 올린다).
// 비우면 기본 단계만 쓴다.

export const keys = {
  힘: "strength",
  민첩성: "agility",
  지능: "intelligence",
  인내: "endurance",
  정확도: "accuracy",
  다리힘: "legStrength",
};
const skills = ["오행술", "십이지신술"];
const aliases = { 민첩: "민첩성", 정확: "정확도" };

// 초보메뉴얼: 레벨은 여섯 능력치를 합친 값에서 120을 빼고 6으로 나눈 뒤 1을 더한 수다.
// 하나라도 모르면 계산하지 않는다.
export function levelOf(stats) {
  const values = Object.keys(keys).map((k) => stats?.[k]);
  if (!values.every(Number.isInteger)) return undefined;
  return Math.floor((values.reduce((a, b) => a + b, 0) - 120) / 6) + 1;
}

// 레벨 조건이 붙은 단계. 단계 객체에 레벨을 넣으면 수련 목표(estimate, choose)에 섞이므로 따로 둔다.
const gates = new WeakMap();
export const levelGate = (goal) => (goal ? gates.get(goal) : undefined);

export function parseTargets(text, builtIn) {
  const source = String(text ?? "").trim();
  if (!source) return builtIn;
  const stages = [];
  for (const part of source.split("/")) {
    const body = part.trim();
    if (body === "기본") {
      stages.push(...builtIn);
      continue;
    }
    if (!body) throw Error("TRAINING_TARGETS 빈 단계");
    const goal = {};
    let level;
    for (const item of body.split(",")) {
      const m = /^\s*([가-힣]+)\s*[=:]\s*(\d+)\s*$/.exec(item);
      if (!m) throw Error("TRAINING_TARGETS 형식 오류 · " + item.trim());
      const name = aliases[m[1]] ?? m[1];
      const value = Number(m[2]);
      if (!(Number.isSafeInteger(value) && value > 0))
        throw Error("TRAINING_TARGETS 값 오류 · " + item.trim());
      if (name === "레벨") level = value;
      else if (keys[name] || skills.includes(name)) goal[name] = value;
      else throw Error("TRAINING_TARGETS 모르는 목표 · " + m[1]);
    }
    if (!Object.keys(goal).length)
      throw Error("TRAINING_TARGETS 능력치 목표 없음 · " + body);
    if (level !== undefined) gates.set(goal, level);
    stages.push(goal);
  }
  if (!stages.length) throw Error("TRAINING_TARGETS 단계 없음");
  return stages;
}

// 한 단계를 채웠는지. stats는 한국어 능력치 이름의 현재값이다.
// 오행술은 점수에 나오지 않아 모를 수 있다. 모르면 focus(다리힘·오행술 먼저)에 머물러 주술학원에서
// 확인하고, 다른 단계는 능력치만으로 넘긴다. 십이지신술도 점수에 나오지 않아 모르면 못 채운 것으로 본다.
export function pending(goal, stats, skill, zodiac, focus, mastered) {
  const below = Object.keys(keys).some((k) => goal[k] > stats?.[k] && !mastered?.has(k));
  const gate = gates.get(goal);
  if (gate !== undefined) return below && !(levelOf(stats) >= gate);
  return (
    below ||
    (skill === undefined ? goal === focus : goal.오행술 > skill) ||
    (goal.십이지신술 !== undefined && !(zodiac >= goal.십이지신술))
  );
}
