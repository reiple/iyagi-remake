const goals = { 민첩성: 80, 지능: 80, 인내: 60, 정확도: 60, 오행술: 40 };

// OLD-UTF8 스킬사냥V1.1 정적 분석. 번호는 명령 묶음이고 광장 복귀는 미검증.
const route = Object.freeze({
  script: "스킬사냥V1.1/(80)산촌_멸겁화.scs",
  entry: "광장 → 북 → 나가는길 → 북 → 서 → 북 → 서 → 북 8회 → 서",
  last: 50,
  repeatFrom: 1,
  caution:
    "7번 거미귀신·여우귀신 공격, 초기 정비·장신구 모드 1, 회차 후 광장 복귀 미검증",
});

// 실측 순서. 마지막 불줄기와 피해 행 사이에는 다른 출력을 허용하지 않는다.
const cast = [
  "- 당신은 주위의 자연에서 강한 주술의 기운을 모아 들입니다.",
  "- 당신이 오행의 방위를 밟으면서 주문을 외우자",
  "불의 기운이 서서히 고개를 들기 시작합니다.",
  "- 당신의 등뒤에 부동명왕의 환영이 맺혀갑니다.",
  "- 당신이 손을 내밀자 이글거리는 불줄기가 쏘아져 나가",
];
const miss = /^(?:\[\d+,\d+,\d+\] )?[가-힣]+의 공격이 빗나갔다\.$/;
const burn =
  /^[가-힣]+[을를] (?:까맣게 탈|완전히 타서 숯이될|머리카락이 끄슬릴) 정도로 태워버립니다\. \[([1-9]\d{0,5})\]$/;
export function mountain(previous, freshText, stats, skill, autoCast = false) {
  let {
    damage = null,
    samples = 0,
    pending = false,
    step = 0,
    tail = "",
  } = previous ?? {};
  const lines = (tail + freshText).split("\n");
  tail = lines.pop();
  for (const raw of lines) {
    const line = raw.replace(/\x1b\[[0-9;]*m/g, "").trim();
    if (!line) continue;
    if (line === "> 멸겁화") {
      pending = true;
      step = 0;
      continue;
    }
    // The skill script sends directly, without a manual command echo.
    if (autoCast && line === cast[0]) {
      pending = true;
      step = 1;
      continue;
    }
    if (!pending) continue;
    if (line === cast[step]) {
      step++;
      continue;
    }
    if (step < cast.length && miss.test(line)) continue;
    const match = step === cast.length && burn.exec(line);
    if (match) {
      damage = Number(match[1]);
      samples++;
    }
    pending = false;
    step = 0;
  }
  // 긴 미완성 행은 다음 줄바꿈까지 무시한다.
  if (tail.length > 256) tail = "#";

  const values = { ...stats, 오행술: skill };
  const missing = Object.entries(goals)
    .filter(([k, min]) => !Number.isFinite(values[k]) || values[k] < min)
    .map(([k, min]) => k + " " + min);
  if (damage === null || damage < 3000)
    missing.push("멸겁화 피해 3,000 이상 실측");
  const ready = !missing.length;
  const reason = ready
    ? "산촌 1회 시험 권고. 정신력 회복·이동력·포만감과 광장 왕복 시간 확인"
    : missing.join(", ") + " 필요";
  return { damage, samples, ready, reason, route, pending, step, tail };
}
