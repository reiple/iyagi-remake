import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mountain } from "./mountain.mjs";

const stats = { 민첩성: 80, 지능: 80, 인내: 60, 정확도: 60 };
const echo = "> 멸겁화\n";
const run = (text, prev) => mountain(prev, text, stats, 40);

const observed = `> 멸겁화

- 당신은 주위의 자연에서 강한 주술의 기운을 모아 들입니다.

[1168,990,231] 몽달귀신의 공격이 빗나갔다.

- 당신이 오행의 방위를 밟으면서 주문을 외우자
  불의 기운이 서서히 고개를 들기 시작합니다.

- 당신의 등뒤에 부동명왕의 환영이 맺혀갑니다.
몽달귀신의 공격이 빗나갔다.

- 당신이 손을 내밀자 이글거리는 불줄기가 쏘아져 나가
  몽달귀신을 까맣게 탈 정도로 태워버립니다. [3710]
몽달귀신의 혼이 쓰러졌다.`;

test("산촌 스킬 스크립트에서만 직접 입력 없는 본인 시전 허용", () => {
  const text = observed
    .slice(echo.length)
    .replaceAll("몽달귀신", "거미귀신")
    .replace("까맣게 탈", "머리카락이 끄슬릴")
    .replace("3710", "3672");
  assert.equal(run(text).samples, 0);
  assert.equal(mountain(undefined, text, stats, 40, true).damage, 3672);
  assert.equal(
    mountain(undefined, text.replace("당신은", "다른이는"), stats, 40, true)
      .samples,
    0,
  );
});
test("업위 실측 피해와 평타 구분", () => {
  const combat = observed
    .replaceAll("몽달귀신", "업위")
    .replace("까맣게 탈", "완전히 타서 숯이될")
    .replace("업위을", "업위를");
  assert.equal(run(combat).damage, 3710);
});
test("몽달귀신 실측은 분할 위치와 무관하게 3710 한 건", () => {
  for (let i = 0; i <= observed.length; i++) {
    const prev = JSON.parse(JSON.stringify(run(observed.slice(0, i))));
    const state = run(observed.slice(i), prev);
    assert.equal(state.samples, 1);
    assert.equal(state.damage, 3710);
    assert.equal(state.ready, true);
  }
});

test("시전 누락, 다른 화자, 명령 개입, 회복, 피해 뒤 채팅은 제외", () => {
  for (const text of [
    observed.slice(echo.length),
    observed.replace("당신이 손을", "철수가 손을"),
    observed.replace("- 당신이 손을", "당신 : - 당신이 손을"),
    observed.replace("  몽달귀신을", "> 쳐\n  몽달귀신을"),
    observed.replace("태워버립니다", "회복합니다"),
    observed.replace("[3710]", "[3710] 이라고 말했다."),
    observed.replace("[3710]", "[1168,990,231]"),
  ])
    assert.equal(run(text).samples, 0);
});

const hit = observed
  .slice(echo.length)
  .replace("3710", "3000")
  .split("몽달귀신의 혼")[0];

test("분할 수신과 JSON 복원, 시전당 한 건, 최근 피해로 재판정", () => {
  let state;
  for (const c of echo + "\x1b[31m" + hit + hit)
    state = JSON.parse(JSON.stringify(run(c, state)));
  assert.equal(state.damage, 3000);
  assert.equal(state.samples, 1);
  assert.equal(state.ready, true);
  assert.match(state.reason, /시험 권고/);
  const next = run(echo + hit.replace("3000", "2999"), state);
  assert.equal(next.samples, 2);
  assert.equal(next.damage, 2999);
  assert.equal(next.ready, false);
});

test("평타, 채팅, 타인, 회복, 실패, 다른 명령, 잘못된 숫자는 제외", () => {
  for (const text of [
    hit,
    "> 쳐\n" + hit,
    echo + "당신은 주먹으로 4000의 피해를 입혔습니다.\n",
    echo + "당신 : " + hit,
    echo + hit.replace("당신은", "철수는"),
    echo + "당신은 멸겁화로 정신력을 4000 회복했습니다.\n",
    echo + "정신력이 모자라\n" + hit,
    echo + "> 점수\n" + hit,
    echo + hit.replace("3000", "30,00"),
  ]) {
    const state = run(text);
    assert.equal(state.damage, null, text);
    assert.equal(state.samples, 0);
    assert.equal(state.ready, false);
  }
});

test("능력치와 오행술은 매번 확인", () => {
  const prev = run(echo + hit);
  for (const k of Object.keys(stats))
    assert.equal(
      mountain(prev, "", { ...stats, [k]: stats[k] - 1 }, 40).ready,
      false,
    );
  for (const skill of [undefined, 39])
    assert.equal(mountain(prev, "", stats, skill).ready, false);
});

test("산촌 경로와 반복 위치를 원본과 대조", () => {
  const { route } = run("");
  const src = readFileSync(
    new URL("../OLD-UTF8/" + route.script, import.meta.url),
    "utf8",
  );
  const moves = [...src.matchAll(/방목록\[(\d+)\] = "([^"]+)"/g)];
  assert.equal(moves[0][2].split("|").length, 15);
  assert.match(moves[7][2], /거미귀신 쳐\|여우귀신 쳐/);
  assert.equal(+moves.at(-1)[1], route.last);
  assert.ok(src.includes("되돌이방번호 = " + route.repeatFrom + ";"));
});
