import { observedSkill, score, experience } from "./rest.mjs";
import assert from "node:assert/strict";
import test from "node:test";
test("주술사 기술 응답만 오행술로 인정", () => {
  const skill =
    "\n> 기술\n\n당신의 직업은 주술사 입니다.\n===\n사용할 수 있는 기술들\n---\n  오  행  술 : 40\n";
  assert.equal(observedSkill(skill), 40);
  assert.equal(observedSkill(skill.replace("> 기술", "> 봐")), undefined);
  assert.equal(observedSkill(skill.replace("주술사", "다른직업")), undefined);
});
test("휴식 재조회는 완전한 본인 표와 남은 경험치만 사용", () => {
  const body =
    "[ 전산학과 ]\n( 포만감 : 77 )\n| 체 력 | 99 / 100 |\n| 정신력 | 10 / 40 |\n| 이동력 | 61 / 61 |\n| 힘 | 20 | 민첩성 | 80 | 인 내 | 60 |\n| 지 능 | 80 | 정확도 | 60 | 다리힘 | 48 |\n| 레 벨 | 39 | 등 급 | 화전자 |\n";
  assert.equal(score(body).stats.agility, 80);
  assert.equal(score(body).fullness, 77);
  assert.equal(score(body.replace("전산학과", "다른이름")), undefined);
  assert.equal(score(body.slice(0, -10)), undefined);
  assert.equal(experience("당신은 경험치 [45점]을 얻었습니다."), undefined);
  assert.equal(experience("당신의 남은 경험치 : 123"), undefined);
  assert.equal(experience("당신의 남은 경험치 : 123\n"), 123);
});
