const $ = (id) => document.getElementById(id);
const modes = [
  ["게임 상태", "→", "활동 기록", "→", $("explain").textContent],
  [
    "게임 명령",
    "←",
    "진행 기록",
    "→",
    "에이전트가 웹 모노로그에 이동과 수련 명령을 보냅니다. 성장 모니터에서는 그 과정을 지켜볼 수 있습니다.",
  ],
  [
    "",
    "",
    "질문과 답변",
    "↔",
    "성장 모니터에서 에이전트로 질문이 전달됩니다. 에이전트는 저장한 상태를 읽고 필요하면 이 PC의 AI에 설명을 부탁합니다. 게임에는 질문이 전달되지 않습니다.",
  ],
];
const tabs = document.querySelectorAll(".switch button");
tabs.forEach(
  (btn, i) =>
    (btn.onclick = () => {
      tabs.forEach((t) => t.setAttribute("aria-pressed", String(btn === t)));
      document.querySelectorAll(".arrow").forEach((el, n) => {
        el.firstElementChild.textContent = modes[i][2 * n];
        el.lastElementChild.textContent = modes[i][2 * n + 1];
      });
      document.querySelector(".map").classList.toggle("chat", i === 2);
      $("explain").textContent = modes[i][4];
    }),
);
function update() {
  const xp = +$("xp").value,
    room = +$("room").value;
  $("xpOut").textContent = xp.toLocaleString("ko-KR") + "점";
  $("roomOut").textContent = room + " / 122";
  const [title, reason] = !$("ok").checked
    ? [
        "복귀 보류",
        "다른 조건이 충족되지 않았습니다. 다음 회차가 끝날 때 다시 판단합니다.",
      ]
    : xp < 50000
      ? [
          "사냥 계속",
          (50000 - xp).toLocaleString("ko-KR") +
            "점이 더 필요합니다. 경험치를 모으며 사냥을 계속합니다.",
        ]
      : room < 122
        ? [
            "복귀 대기",
            "경험치 기준을 충족했습니다. 마지막 방까지 " +
              (122 - room) +
              "개 방이 남았습니다.",
          ]
        : [
            "수련하러 복귀",
            "모든 조건을 충족했습니다. 잠시 사냥을 멈추고 접수계로 향합니다.",
          ];
  $("choice").textContent = title;
  $("why").textContent = reason;
  $("finish").textContent =
    room === 122 ? "처음 예시로 돌아가기 ↺" : "122번 방까지 가 보기 →";
}
$("finish").onclick = () => {
  if ($("room").value === "122") {
    $("room").value = 85;
    $("xp").value = 64000;
    $("ok").checked = true;
  } else $("room").value = 122;
  update();
};
document.querySelectorAll("input").forEach((input) => (input.oninput = update));
update();
