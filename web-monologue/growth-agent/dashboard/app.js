const $ = (id) => document.getElementById(id);
const put = (id, value) => ($(id).textContent = value);
const num = (x) => x?.toLocaleString("ko-KR") ?? "—";
const time = (x) =>
  x ? new Date(x).toLocaleTimeString("en-GB", { timeZone: "Asia/Seoul" }) : "—";
function el(tag, text) {
  const n = document.createElement(tag);
  n.textContent = text;
  return n;
}
function row(label, val, max, color) {
  const r = el("div", "");
  r.className = "row";
  const p = el("progress", "");
  p.max = max || 1;
  p.value = val ?? 0;
  p.setAttribute("aria-label", label);
  p.style.setProperty("--color", color);
  r.append(el("span", label), p, el("b", num(val) + " / " + num(max)));
  return r;
}
let events = [];
function historyList() {
  const choice = $("filter").value;
  const list = events.filter(({ phase }) => {
    if (choice === "수련")
      return ["체질개선소", "주술학원", "수련"].includes(phase);
    if (choice === "복귀") return phase === "접수계" || phase?.includes("복귀");
    return choice === "전체" || phase === choice;
  });
  const nodes = list.map((e) => {
    const li = el("li", ""),
      body = el("div", "");
    body.append(el("b", e.phase), el("div", e.msg));
    const t = el("time", time(e.at));
    t.title = new Date(e.at).toLocaleString("ko-KR", {
      timeZone: "Asia/Seoul",
    });
    li.append(t, body);
    return li;
  });
  $("events").replaceChildren(
    ...(nodes.length ? nodes : [el("li", "해당 활동 기록이 없습니다.")]),
  );
}
$("filter").onchange = historyList;
let lastMeasurement, lastFailure;
// 캐릭터 이름은 에이전트 상태에서 받는다(CHARACTER_NAME). 받기 전에는 전산학과로 둔다.
let who = "전산학과";
function showName(name) {
  if (!name || name === who) return;
  who = name;
  document.title = name + " · 성장 모니터";
  $("who").textContent = name + " ";
  $("question").placeholder = name + "에 대해 물어보세요";
  $("thread").setAttribute("aria-label", name + " 에이전트와의 대화");
}
function render(s) {
  showName(s.name);
  const stopped = s.phase === "확인 필요";
  const { metrics, mountain } = s;
  if (s.observedAt) lastMeasurement = s;
  const measured =
    stopped && !s.observedAt && s.xp == null && lastMeasurement
      ? lastMeasurement
      : s;
  put("phase", stopped ? s.phase : s.stale ? "응답 지연" : s.phase);
  $("phase").classList.toggle("warn", stopped || !!s.stale);
  put("sync", "최근 응답 " + time(s.at));
  put(
    "mode",
    s.active == null
      ? ""
      : !s.active
        ? "관찰 전용"
        : s.training === false
          ? "자동 사냥 켜짐 · 수련 꺼짐"
          : "자동 수련 켜짐",
  );
  put(
    "lv",
    measured.level
      ? [
          "Lv. " + measured.level,
          measured.rank,
          // 레벨은 여섯 능력치 합으로 정해진다. 목표를 채우면 오를 레벨을 함께 보인다.
          s.levels?.goal > measured.level &&
            "목표 능력치를 채우면 Lv. " + s.levels.goal,
        ]
          .filter(Boolean)
          .join(" · ")
      : "",
  );
  const hunting = ["사냥 중", "복귀 대기"].includes(s.phase);
  put(
    "location",
    stopped || s.stale
      ? "마지막 사냥 기록 · " + (s.room ?? "위치 미확인")
      : hunting
        ? ((s.region ?? "폐가촌") === "폐가촌"
            ? "폐가촌 · 마녀 제외"
            : s.region + " · 멸겁화") +
          " / " +
          (s.room ?? "진행 중")
        : s.msg,
  );
  const warnings = [];
  lastFailure = stopped ? "확인 필요 · " + (s.msg || "원인 미확인") : "";
  if (lastFailure) warnings.push(lastFailure);
  if (s.stale)
    warnings.push("30초 이상 응답이 없어 마지막 수신 상태를 표시합니다.");
  const age = Date.now() - Date.parse(s.observedAt);
  if (s.state !== "ok" || !(age >= -5000 && age < 120000)) {
    warnings.push(
      s.state === "ok"
        ? "최신 실측값을 기다리고 있습니다."
        : "실측 갱신 대기 · " + (s.state ?? "측정 전"),
    );
  }
  warnings.push(...(metrics?.warnings ?? []));
  $("warning").hidden = !warnings.length;
  put("warning", warnings.join("\n"));
  put("observed", "마지막 측정 " + time(measured.observedAt));
  put(
    "rate",
    metrics?.xpPerHour == null ? "집계 대기" : num(metrics.xpPerHour) + " XP",
  );
  put("rateLabel", (s.region ?? "현재") + " 시간당");
  put("window", metrics ? metrics.minutes.toFixed(1) + "분 집계" : "");
  // 묘지 기록이 있으면 산촌과 묘지를, 없으면 폐가촌과 산촌을 비교한다.
  const zones = s.rates?.묘지?.xpPerHour == null ? ["폐가촌", "산촌"] : ["산촌", "묘지"];
  const compared = zones
    .filter((zone) => zone !== s.region)
    .map((zone) => {
      const rate = s.rates?.[zone];
      return (
        zone +
        " " +
        (rate?.xpPerHour == null
          ? "집계 대기"
          : num(rate.xpPerHour) + " XP/시간 (" + rate.minutes.toFixed(1) + "분)")
      );
    });
  put("comparison", "비교 · " + compared.join(" · "));
  put("reason", s.reason || "판단 대기");
  const advice = s.stale ? null : s.advisor;
  put(
    "zoneTitle",
    advice?.next ? advice.current + " → " + advice.next : "다음 사냥터",
  );
  put("zoneVerdict", advice?.label ?? "판단 보류");
  $("zoneGoals").replaceChildren(
    ...(advice?.requirements ?? []).map(({ name, value, target }) =>
      row(name, value, target, value >= target ? "#368b87" : "#be7821"),
    ),
  );
  put("zoneReason", advice?.reason ?? "최신 사냥 기록을 기다립니다.");
  put("skill", s.skill == null ? "미확인" : num(s.skill));
  put("damage", mountain?.damage == null ? "미측정" : num(mountain.damage));
  put("samples", mountain ? num(mountain.samples) + "회 측정" : "");
  put(
    "ready",
    !mountain ? "판단 대기" : mountain.ready ? "수치 충족" : "준비 중",
  );
  put("mountainReason", mountain?.reason || "");
  // 벌레둥지 시험은 묘지 회차가 이어져도 지워지지 않게 다른 칸에 남긴다.
  renderTrial(s.trial?.nest || s.trial?.witch ? null : s.trial, s.graveyard);
  renderNest(s.nest, s.trial?.nest ? s.trial : null);
  const open = s.trial?.witch ? s.trial : null;
  renderWitch("witch", "마녀촌", s.witch, open && !open.ruin && !open.cata1 && !open.cata2 ? open : null);
  renderWitch("ruin", "폐허수도원", s.ruin, open?.ruin ? open : null);
  renderWitch("cata1", "카타 1층", s.cata1, open?.cata1 ? open : null);
  renderWitch("cata2", "카타 2층", s.cata2, open?.cata2 ? open : null);
  renderMeasurement(measured, s.threshold);
  if (!events.length || events[0]?.at !== s.events?.[0]?.at) {
    events = s.events ?? [];
    historyList();
  }
}
// 묘지 시험이나 사냥을 켰을 때만 기록이 생긴다. 둘 다 없으면 칸을 숨긴다.
function renderTrial(trial, yard) {
  $("trial").hidden = !trial && !yard?.on;
  $("yardState").hidden = !yard;
  if (yard)
    put(
      "yardState",
      "주 사냥터 " +
        yard.label +
        " · " +
        yard.reason +
        (yard.laps ? " 완주 " + num(yard.laps) + "회." : ""),
    );
  put("trialTitle", trial?.hunt ? "묘지 회차" : "묘지 시험");
  if (!trial) {
    put("trialState", "기록 없음");
    $("trialRows").replaceChildren();
    put("trialReason", "");
    return;
  }
  showLap("trial", trial, ["산촌 시간당 경험치", trial.result?.summitXpPerHour]);
}
function renderNest(nest, open) {
  put("nestTitle", nest?.main ? "벌레둥지 사냥" : nest?.hunt ? "벌레둥지 방문" : "벌레둥지 시험");
  // 정식 방문은 진행 중일 때만 회차 표를, 아니면 묘지와 나란히 비교한 표를 보여 준다.
  if (nest?.hunt && !open) return renderVisits(nest);
  const trial = open ?? (nest?.result ? { result: nest.result } : null);
  $("nest").hidden = !trial && !nest?.on;
  put("nestLabel", nest ? nest.label + " · " + nest.reason : "");
  if (trial) showLap("nest", trial, ["묘지 시간당 경험치", trial.result?.yardXpPerHour]);
  else {
    put("nestState", "기록 없음");
    $("nestRows").replaceChildren();
    put("nestReason", "");
  }
}
// 마녀촌은 진행 중이면 그 회차를, 아니면 마지막 회차와 누적 시간당 경험치를 보여 준다.
function renderWitch(id, name, witch, open) {
  const trial = open ?? (witch?.result && !witch.hunt ? { result: witch.result } : null);
  $(id).hidden = !trial && !witch?.on;
  put(id + "Title", name + ((open ? open.hunt : witch?.hunt) ? " 회차" : " 시험"));
  put(id + "Label", witch ? witch.label + " · " + witch.reason : "");
  if (trial) return showLap(id, trial, ["묘지 시간당 경험치", trial.result?.yardXpPerHour]);
  const last = witch?.runs?.[0];
  put(id + "State", witch?.total?.runs ? num(witch.total.runs) + "번 다녀옴" : "기록 없음");
  const minutes = (x) => (x == null ? "—" : x.toFixed(1) + "분");
  const rows = witch?.total?.runs
    ? [
        [name + " 시간당 경험치", num(witch.rate)],
        ["회차 완료", num(witch.laps) + "번"],
        ["연달아 실패", num(witch.fails) + "번"],
        ...(last
          ? [
              ["마지막", last.complete ? "한 바퀴 완료" : "중단"],
              ["돌아온 방법", last.home ? (last.returned ?? "—") : "광장 복귀 못 함"],
              ["걸린 시간", minutes(last.minutes)],
              ["얻은 경험치", num(last.xp)],
              ["잡은 몹", num(last.kills) + "마리"],
              ["비켜 간 방", num(last.dodged) + "곳"],
            ]
          : []),
      ]
    : [];
  $(id + "Rows").replaceChildren(
    ...rows.map(([label, value]) => {
      const line = el("div", "");
      line.className = "line measure";
      line.append(el("span", label), el("b", value));
      return line;
    }),
  );
  put(
    id + "Reason",
    [last?.reason, last?.strange?.length && "모르는 줄: " + last.strange.join(" / ")]
      .filter(Boolean)
      .join(" · "),
  );
}
function renderVisits(nest) {
  $("nest").hidden = false;
  put("nestLabel", nest.label + " · " + nest.reason);
  put("nestState", "방문 " + num(nest.total.visits) + "번");
  const last = nest.visits[0];
  const minutes = (x) => (x == null ? "—" : x.toFixed(1) + "분");
  const rows = [
    ["둥지 시간당 경험치", num(nest.rate)],
    ["묘지 시간당 경험치", num(nest.yardRate)],
    ["둥지 누적", num(nest.total.xp) + " XP · " + minutes(nest.total.minutes)],
    ...(last
      ? [
          ["마지막 방문", last.complete ? "한 바퀴 완료" : "일찍 돌아옴"],
          ["걸린 시간", minutes(last.minutes)],
          ["얻은 경험치", num(last.xp)],
          ["잡은 몹", num(last.kills) + "마리"],
          ["비켜 간 방", num(last.dodged) + "곳"],
        ]
      : []),
    ["쉬는 묘지 회차", num(nest.skip) + "번"],
  ];
  $("nestRows").replaceChildren(
    ...rows.map(([label, value]) => {
      const line = el("div", "");
      line.className = "line measure";
      line.append(el("span", label), el("b", value));
      return line;
    }),
  );
  put(
    "nestReason",
    [last?.reason, last?.strange?.length && "모르는 줄: " + last.strange.join(" / ")]
      .filter(Boolean)
      .join(" · "),
  );
}
function showLap(id, trial, [otherName, otherRate]) {
  const r = trial.result;
  put(
    id + "State",
    !r
      ? "진행 중"
      : (r.complete ? "한 바퀴 완료" : "중단") +
          (r.home ? "" : " · 광장 복귀 못 함"),
  );
  const minutes = (x) => (x == null ? "—" : x.toFixed(1) + "분");
  const rows = r
    ? [
        ["시간당 경험치", num(r.xpPerHour)],
        [otherName, num(otherRate)],
        ["사냥 시간", minutes(r.minutes)],
        ["왕복 포함 시간", minutes(r.totalMinutes)],
        ["얻은 경험치", num(r.xp)],
        ["잡은 몹", num(r.kills) + "마리"],
        ["만난 몹", r.mobs.join(", ") || "—"],
        [
          "멸겁화 피해",
          r.damage
            ? `평균 ${num(r.damage.average)} (${num(r.damage.min)}~${num(r.damage.max)})`
            : "미측정",
        ],
        ["최저 체력", num(r.lowHp) + " / " + num(r.maxHp)],
        ["최저 정신력", num(r.lowMp) + " / " + num(r.maxMp)],
        ["진행한 방", r.room ?? "—"],
        ...(r.dodged == null
          ? []
          : [
              ["비켜 간 방", num(r.dodged) + "곳"],
              ["이동력 회복", minutes(r.restMinutes)],
            ]),
      ]
    : [
        ["잡은 몹", num(trial.kills) + "마리"],
        ["최저 체력", num(trial.lowHp)],
        ["최저 정신력", num(trial.lowMp)],
      ];
  $(id + "Rows").replaceChildren(
    ...rows.map(([label, value]) => {
      const line = el("div", "");
      line.className = "line measure";
      line.append(el("span", label), el("b", value));
      return line;
    }),
  );
  const notes = [
    r?.reason ?? trial.reason,
    r && !r.home && r.returned,
    r?.missed && "일부 구간은 기록하지 못했습니다.",
    r?.dodged > 0 && "다른 사용자 등을 비켜 간 방이 있어 묘지와 비교할 때 감안하세요.",
    r?.strange?.length && "모르는 줄: " + r.strange.join(" / "),
  ].filter(Boolean);
  put(id + "Reason", notes.join(" · "));
}
function renderMeasurement(s, threshold) {
  const pending = s.xp == null || !(threshold > 0);
  put("target", "복귀 기준 " + num(threshold) + " XP");
  put("xp", num(s.xp) + " XP");
  $("exp").max = threshold || 1;
  $("exp").value = pending ? 0 : s.xp;
  put("percent", pending ? "" : Math.floor((100 * s.xp) / threshold) + "%");
  put(
    "remaining",
    pending
      ? "측정 대기"
      : s.xp < threshold
        ? num(threshold - s.xp) + " XP 남음"
        : "경험치 기준 도달",
  );
  $("vitals").replaceChildren(
    ...[
      ["체력", s.hp, "#ee776a"],
      ["정신력", s.mp, "#548ae5"],
      ["이동력", s.movement, "#00a48c"],
      ["포만감", { current: s.fullness, max: 100 }, "#dd9a39"],
    ].map(([l, p, c]) => row(l, p?.current, p?.max, c)),
  );
  $("stats").replaceChildren(
    ...Object.entries({ ...s.stats, 오행술: s.skill, 십이지신술: s.zodiac })
      .filter(([k]) => s.targets?.[k])
      .map(([k, v]) => row(k, v, s.targets?.[k], "#368b87")),
  );
}
async function refresh() {
  if ($("refresh").disabled) return;
  $("refresh").disabled = true;
  try {
    const r = await fetch("/api/status", { signal: AbortSignal.timeout(4500) });
    if (!r.ok) throw Error();
    render(await r.json());
  } catch {
    put("phase", lastFailure ? "확인 필요" : "연결 대기");
    $("phase").classList.add("warn");
    $("warning").hidden = false;
    put(
      "warning",
      [lastFailure, "상태를 불러오지 못했습니다. 자동으로 다시 시도합니다."]
        .filter(Boolean)
        .join("\n"),
    );
  } finally {
    $("refresh").disabled = false;
  }
}
$("refresh").onclick = refresh;
refresh();
setInterval(refresh, 3000);
const c = document.querySelector("canvas").getContext("2d");
function box(x, y, w, h, color) {
  c.fillStyle = color;
  c.fillRect(Math.floor(x), Math.floor(y), w, h);
}
const sky = c.createLinearGradient(120, 0, 480, 100);
sky.addColorStop(0, "#102c38");
sky.addColorStop(0.7, "#25616a");
sky.addColorStop(1, "#83bda7");
box(0, 0, 500, 130, sky);
for (let i = 0; i < 70; i++)
  box(165 + ((i * 71) % 335), (i * i * 3) % 79, 1, 1, "#faecc998");
c.fillStyle = "#ffe5a4";
c.beginPath();
c.arc(396, 43, 23, 0, Math.PI * 2);
c.fill();
for (let i = 0; i < 3; i++) {
  for (let x = 115; x < 500; x++) {
    const y =
      78 +
      i * 19 +
      Math.sin(x / 23 + i * 3) * 17 +
      Math.cos(x / 9 + i) * 6 +
      Math.sin(x / 3) * 2;
    box(x, y, 1, 130, ["#39777b", "#215561", "#0d303e"][i]);
    if (i === 2 && x % 6 === 0)
      for (let j = 0; j < 8; j++)
        box(x - j / 2, y - 14 + j * 2, j + 1, 4, "#0d303e");
  }
}
for (let i = 0; i < 3; i++) {
  const y = 61 + i * 16,
    w = 12 + i * 5;
  box(427 - w, y, 2 * w, 18, "#102d38");
  for (let x = -w + 2; x < w; x += 5) box(427 + x, y + 5, 2, 6, "#ffca71");
  for (let x = -w - 9; x <= w + 9; x++)
    box(
      427 + x,
      y - 9 + Math.min(9, Math.abs(x) * 0.6) - Math.max(0, Math.abs(x) - w - 4),
      1,
      5,
      "#092431",
    );
}
box(426, 39, 2, 17, "#092431");
const fade = c.createLinearGradient(125, 0, 330, 0);
fade.addColorStop(0, "#102c38");
fade.addColorStop(1, "#102c3800");
box(0, 0, 500, 130, fade);

const thread = $("thread"),
  question = $("question"),
  ask = $("ask");
let turns = [];
function bubble(kind, label, text) {
  const item = el("div", "");
  item.className = kind;
  const content = el("p", text);
  item.append(el("small", label), content);
  thread.append(item);
  thread.scrollTop = thread.scrollHeight;
  return item;
}
function clearChat() {
  turns = [];
  thread.replaceChildren();
  bubble(
    "assistant",
    who,
    "현재 사냥 상황과 다음 수련 계획을 알려드릴게요. 무엇이 궁금하세요?",
  );
}
clearChat();
$("clear").onclick = clearChat;
$("suggest").onclick = (e) => {
  if (e.target.tagName === "BUTTON") {
    question.value = e.target.textContent;
    ask.requestSubmit();
  }
};
ask.onsubmit = async (e) => {
  e.preventDefault();
  const q = question.value.trim();
  if (!q || ask.dataset.busy) return;
  ask.dataset.busy = "1";
  const buttons = document.querySelectorAll("#chat button");
  buttons.forEach((b) => (b.disabled = true));
  question.value = "";
  bubble("user", "나", q);
  const pending = bubble("assistant", who, "확인 중…");
  try {
    const r = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: q, history: turns }),
      signal: AbortSignal.timeout(55000),
    });
    if (!r.ok) throw Error();
    const reply = await r.json();
    pending.remove();
    bubble("assistant", reply.source, reply.answer);
    turns = [
      ...turns,
      { role: "user", content: q },
      { role: "assistant", content: reply.answer.slice(0, 600) },
    ].slice(-6);
  } catch {
    pending.remove();
    bubble(
      "assistant",
      "연결 오류",
      "에이전트에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
    );
    if (!question.value) question.value = q;
  } finally {
    delete ask.dataset.busy;
    buttons.forEach((b) => (b.disabled = false));
    if (matchMedia("(min-width:761px)").matches) question.focus();
  }
};
