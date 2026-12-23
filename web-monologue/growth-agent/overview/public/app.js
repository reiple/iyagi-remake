const $ = (id) => document.getElementById(id);
const unknown = "미확인";
const fmt = (n) => (n === null || n === undefined ? unknown : n.toLocaleString("ko-KR"));
// 만·억 단위로 줄인다. 정확한 값은 title에 둔다.
const short = (n) => {
  if (n === null || n === undefined) return unknown;
  if (n >= 1e8) return (n / 1e8).toFixed(2) + "억";
  if (n >= 1e4) return Math.round(n / 1e4).toLocaleString("ko-KR") + "만";
  return n.toLocaleString("ko-KR");
};
const clock = (at) =>
  at
    ? new Date(at).toLocaleString("ko-KR", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : unknown;
const ago = (at, now) => {
  if (!at) return unknown;
  const min = Math.max(0, Math.round((now - at) / 60000));
  if (min < 1) return "방금";
  if (min < 60) return min + "분 전";
  if (min < 1440) return Math.floor(min / 60) + "시간 " + (min % 60) + "분 전";
  return Math.floor(min / 1440) + "일 전";
};

// 요소 만들기. 상태 문구는 항상 textContent로 넣는다.
function el(tag, attrs = {}, ...children) {
  const svg = ["svg", "rect", "path", "line", "text", "circle"].includes(tag);
  const node = svg
    ? document.createElementNS("http://www.w3.org/2000/svg", tag)
    : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs))
    if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v);
  for (const c of children.flat(Infinity))
    if (c !== null && c !== undefined && c !== false)
      node.append(c instanceof Node ? c : document.createTextNode(c));
  return node;
}
const muted = (text) => el("p", { class: "muted" }, text);
const block = (title, ...body) => el("section", {}, el("h3", {}, title), ...body);

function hover(node, text) {
  const tip = $("tip");
  const show = () => {
    tip.textContent = text;
    tip.hidden = false;
    const r = node.getBoundingClientRect();
    const w = tip.offsetWidth;
    tip.style.left =
      Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8) + scrollX + "px";
    tip.style.top = r.top + scrollY - tip.offsetHeight - 6 + "px";
  };
  const hide = () => (tip.hidden = true);
  node.addEventListener("pointerenter", show);
  node.addEventListener("pointerleave", hide);
  node.addEventListener("focus", show);
  node.addEventListener("blur", hide);
  node.setAttribute("tabindex", "0");
  node.setAttribute("aria-label", text);
  return node;
}

const level = (c) => (c.alerts.length ? c.alerts[0].level : "ok");
const mark = { critical: "확인 필요", warning: "주의", ok: "정상" };

// 게임에 외형 정보가 없어 학과 이름, 직업(주술사), 장비, 능력치, 계급 이름에서 상상한 모습이다.
const looks = {
  computing: "푸른 도포, 안경, 단말기(전산학과) · 초승달(계급 월명사) · 날씬한 몸(힘 24)",
  english: "주황 도포, 베레모, 펼친 책(영문학과) · 풀꽃(계급 초화전자) · 넓은 몸(힘 200)",
  psychology: "청록 두건, 흔들리는 추(심리학과) · 수평 고리(계급 초지평자)",
};
const shared = " · 셋 공통: 엑토스탭, 등의 십이지번(주술사 장비)";
// 화면을 갈아 끼워도 캔버스는 그대로 옮겨 쓴다.
const portraits = {};
let drawing = null;
function portrait(c) {
  portraits[c.key] ??= (() => {
    const stage = el(
      "div",
      { class: "stage" },
      el(
        "svg",
        { viewBox: "0 0 60 72", "aria-hidden": "true" },
        el("path", { class: "fill", d: "M18 66 L24 40 L36 40 L42 66 Z" }),
        el("circle", { class: "fill", cx: 30, cy: 26, r: 18 }),
      ),
    );
    const caption = el("figcaption", {}, "예상 모습");
    hover(caption, "상상한 모습입니다. " + looks[c.key] + shared);
    return { stage, figure: el("figure", { role: "group", "aria-label": c.name + " 예상 모습" }, stage, caption) };
  })();
  return portraits[c.key].figure;
}
const poseOf = (c) =>
  level(c) === "critical" ? "alert" : c.activity.kind === "사냥" ? "hunt" : c.activity.kind === "수련" ? "train" : "idle";
// 3D를 못 쓰면(WebGL 없음, 파일 오류) 간단한 그림을 남긴다. 수치 표시에는 영향이 없다.
function animate(cards) {
  drawing ??= import("./figures.js");
  drawing
    .then(({ show }) => {
      for (const c of cards) show(c.key, portraits[c.key].stage, poseOf(c));
    })
    .catch(() => {
      for (const p of Object.values(portraits))
        p.figure.querySelector("figcaption").firstChild.textContent = "3D를 표시할 수 없음";
    });
}

function head(c, now) {
  const m = c.measured;
  return el(
    "div",
    { class: "head", id: c.key },
    el("h2", {}, c.name),
    el("span", { class: "badge " + level(c) }, mark[level(c)]),
    portrait(c),
    el(
      "p",
      { class: "doing" },
      el("b", {}, c.activity.kind),
      " ",
      c.activity.message ?? "에이전트 상태를 읽지 못했습니다",
    ),
    el(
      "p",
      { class: "muted" },
      "접속 " + c.connection.state + ", 에이전트 기록 " + ago(c.agentAt, now) + (m ? ", 측정 " + ago(m.at, now) : ""),
    ),
  );
}

function alerts(c) {
  const list = c.alerts.map((a) =>
    el("li", { class: a.level }, el("b", {}, a.level === "critical" ? "확인" : "주의"), " ", a.text + (a.at ? " " + clock(a.at) : "")),
  );
  if (c.connection.error)
    list.push(el("li", { class: "note" }, el("b", {}, "웹 모노로그 오류"), " ", c.connection.error));
  return el("section", { class: "alerts" }, list.length ? el("ul", {}, list) : muted("확인할 문제가 없습니다"));
}

function meter(label, value, max, text, cls = "") {
  const ratio = value === null || !max ? 0 : Math.min(1, value / max);
  return el(
    "div",
    { class: "meter " + cls },
    el("span", {}, label),
    el(
      "svg",
      { viewBox: "0 0 100 6", preserveAspectRatio: "none", "aria-hidden": "true" },
      el("rect", { class: "track", width: 100, height: 6 }),
      el("rect", { class: "fill", width: ratio * 100, height: 6 }),
    ),
    el("span", { class: "v" }, text),
  );
}

function vitals(c) {
  const m = c.measured;
  if (!m) return block("레벨과 상태", muted(unknown + ": 측정한 적이 없습니다"));
  const g = (label, v, low) =>
    meter(
      label,
      v?.current ?? null,
      v?.max,
      v ? fmt(v.current) + " / " + fmt(v.max) : unknown,
      v && v.current < v.max * low ? "low" : "",
    );
  return block(
    "레벨과 상태",
    el(
      "p",
      { class: "level" },
      el("strong", {}, m.level ?? unknown),
      " 레벨 ",
      el("span", { class: "muted" }, [m.rank, c.levelGoal && "수련 목표를 채우면 " + c.levelGoal].filter(Boolean).join(", ")),
    ),
    g("체력", m.hp, 0.5),
    // 사냥 중에는 정신력이 자주 낮아지므로 오번으로 못 돌아올 만큼일 때만 강조한다.
    g("정신력", m.mp, 0.1),
    g("이동력", m.movement, 0.1),
    meter("포만감", m.fullness, 100, m.fullness === null ? unknown : m.fullness + " / 100", m.fullness !== null && m.fullness <= 30 ? "low" : ""),
    muted(m.source + " 측정, " + clock(m.at)),
  );
}

// 능력치 자는 세 캐릭터가 같은 눈금을 쓴다. 세로선이 지금 수련 단계의 목표다.
function stats(c, scale) {
  const m = c.measured;
  if (!m) return block("능력치", muted(unknown));
  const goals = new Map((c.training?.goals ?? []).map((g) => [g.name, g]));
  const names = Object.keys(m.stats);
  return block(
    "능력치와 수련 목표",
    names.map((name) => {
      const value = m.stats[name];
      const target = goals.get(name)?.target;
      const max = scale[name] || 1;
      const x = (v) => (v / max) * 100;
      return el(
        "div",
        { class: "meter stat" },
        el("span", {}, name),
        el(
          "svg",
          { viewBox: "0 0 100 10", preserveAspectRatio: "none", "aria-hidden": "true" },
          el("rect", { class: "track", y: 2, width: 100, height: 6 }),
          el("rect", { class: "fill", y: 2, width: value === null ? 0 : x(value), height: 6 }),
          target && el("rect", { class: "goal", x: Math.min(99, x(target)), width: 1, height: 10 }),
        ),
        el("span", { class: "v" }, (value ?? unknown) + (target ? " / " + target : "")),
      );
    }),
  );
}

function line(points) {
  if (points.length < 2)
    return muted("대시보드를 켠 뒤 측정이 두 번 이상 쌓이면 흐름을 그립니다.");
  const [w, h] = [300, 64];
  const xs = points.map((p) => p.at);
  const ys = points.map((p) => p.xp);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const X = (v) => 4 + ((v - x0) / (x1 - x0 || 1)) * (w - 8);
  const Y = (v) => h - 4 - ((v - y0) / (y1 - y0 || 1)) * (h - 8);
  const svg = el("svg", { class: "line", viewBox: `0 0 ${w} ${h}`, role: "img", "aria-label": "보유 경험치 흐름" });
  svg.append(el("path", { d: points.map((p, i) => (i ? "L" : "M") + X(p.at) + " " + Y(p.xp)).join("") }));
  points.forEach((p, i) => {
    const next = points[i + 1]?.at ?? p.at;
    const prev = points[i - 1]?.at ?? p.at;
    const left = X((prev + p.at) / 2);
    svg.append(
      hover(
        el("rect", { class: "hit", x: left, width: Math.max(1, X((next + p.at) / 2) - left), height: h }),
        clock(p.at) + " · " + fmt(p.xp),
      ),
    );
  });
  return el("div", {}, svg, el("p", { class: "muted axis" }, el("span", {}, clock(x0)), el("span", {}, "최저 " + short(y0) + ", 최고 " + short(y1)), el("span", {}, clock(x1))));
}

function experience(c) {
  const m = c.measured;
  const t = c.training;
  const threshold = t?.threshold ?? null;
  return block(
    "경험치",
    el("p", { class: "big", title: fmt(m?.xp ?? null) }, short(m?.xp ?? null)),
    threshold !== null && m
      ? meter("수련 복귀 기준", m.xp, threshold, short(threshold))
      : muted("수련 복귀 기준 " + unknown),
    line(c.history),
    c.rates.length
      ? el(
          "dl",
          {},
          c.rates.map((r) => [
            el("dt", {}, r.site + " 누적"),
            el("dd", {}, "시간당 " + short(r.xpPerHour) + (r.minutes === null ? "" : " (" + Math.round(r.minutes) + "분 관측)")),
          ]),
        )
      : null,
  );
}

function runs(c, top, now) {
  if (!c.runs.length) return block("최근 사냥 회차", muted("회차 기록이 없습니다"));
  const list = [...c.runs].reverse();
  const [w, h, slot] = [300, 72, 15];
  const svg = el("svg", { class: "bars", viewBox: `0 0 ${w} ${h}`, role: "img", "aria-label": "회차별 시간당 경험치" });
  svg.append(el("line", { class: "base", x1: 0, x2: w, y1: h - 8, y2: h - 8 }));
  list.forEach((r, i) => {
    const x = w - (list.length - i) * slot;
    const height = r.xpPerHour === null ? 0 : Math.max(2, (r.xpPerHour / top) * (h - 14));
    if (height) svg.append(el("rect", { class: r.complete ? "fill" : "fill part", x: x + 2, y: h - 8 - height, width: slot - 4, height, rx: 2 }));
    if (!r.complete) svg.append(el("text", { class: "cross", x: x + slot / 2, y: h }, "×"));
    svg.append(
      hover(
        el("rect", { class: "hit", x, width: slot, height: h }),
        `${clock(r.at)} ${r.site} · 시간당 ${short(r.xpPerHour)} · 처치 ${fmt(r.kills)} · ${r.complete ? "완주" : (r.reason ?? "중단")}`,
      ),
    );
  });
  const last = c.runs[0];
  return block(
    "최근 사냥 회차",
    el("p", {}, el("b", {}, last.complete ? "완주" : "중단"), " " + last.site + ", " + ago(last.at, now)),
    el(
      "dl",
      {},
      el("dt", {}, "시간당 경험치"),
      el("dd", {}, short(last.xpPerHour)),
      el("dt", {}, "경험치, 처치"),
      el("dd", {}, short(last.xp) + ", " + fmt(last.kills) + "마리"),
      el("dt", {}, "걸린 시간"),
      el("dd", {}, last.minutes === null ? unknown : last.minutes.toFixed(1) + "분"),
      last.reason ? [el("dt", {}, "중단 이유"), el("dd", {}, last.reason)] : null,
    ),
    svg,
    el("p", { class: "muted" }, `최근 ${list.length}회의 시간당 경험치. 세 캐릭터 같은 눈금(최고 ${short(top)}), × 는 중단.`),
    el(
      "details",
      { "data-id": c.key },
      el("summary", {}, "표로 보기"),
      el(
        "table",
        {},
        el("tr", {}, ["끝난 시각", "시간당", "처치", "결과"].map((t) => el("th", {}, t))),
        c.runs.map((r) =>
          el("tr", {}, el("td", {}, clock(r.at)), el("td", {}, short(r.xpPerHour)), el("td", {}, fmt(r.kills)), el("td", {}, r.complete ? "완주" : (r.reason ?? "중단"))),
        ),
      ),
    ),
  );
}

function plans(c) {
  const t = c.training;
  if (!t) return block("앞으로의 계획", muted(unknown + ": 에이전트 상태를 읽지 못했습니다"));
  const open = t.goals.filter((g) => g.left === null || g.left > 0);
  const training = !t.enabled
    ? muted("자동 수련이 꺼져 있습니다")
    : !t.goals.length
      ? muted("수련 목표 " + unknown)
      : !open.length
        ? muted("지금 단계의 수련 목표를 모두 채웠습니다")
        : el(
            "ul",
            { class: "goals" },
            open.map((g) =>
              el(
                "li",
                {},
                el("b", {}, g.name + " " + (g.current ?? unknown) + " → " + g.target),
                g.left === null ? "" : " (" + g.left + " 남음)",
                g.nextCost === null ? "" : el("span", { class: "muted" }, " 다음 1 올리기 " + short(g.nextCost)),
              ),
            ),
          );
  const hunt = c.hunt.map((p) =>
    el(
      "li",
      {},
      el("b", {}, p.site + " " + p.label),
      p.room ? " " + p.room : "",
      el("span", { class: "muted" }, " " + p.reason),
      p.at ? el("span", {}, " 다음 출발 " + clock(p.at) + " 이후") : "",
    ),
  );
  const missions = c.missions && Object.entries(c.missions);
  return block(
    "앞으로의 계획",
    el("h4", {}, "다음 수련"),
    training,
    t.reason ? muted("복귀 판단: " + t.reason.replace(/\d{5,}/g, (n) => fmt(Number(n)))) : null,
    t.resume.map((r) => el("p", {}, r.why + ": " + clock(r.at) + " 이후")),
    t.last ? muted("마지막 수련: " + t.last.label + " " + t.last.value + ", " + clock(t.last.at)) : null,
    el("h4", {}, "다음 사냥"),
    el("p", {}, "지금 사냥터: " + (c.region ?? unknown)),
    hunt.length ? el("ul", { class: "goals" }, hunt) : muted("예정된 사냥터 전환이 기록에 없습니다."),
    c.nextRegion
      ? el(
          "p",
          {},
          c.nextRegion.name + " 진입 기준: ",
          c.nextRegion.requirements.map((r) => r.name + " " + (r.current ?? unknown) + "/" + r.target).join(", "),
          el("span", { class: "muted" }, " (참고 기준이며 자동으로 이동하지 않습니다)"),
        )
      : null,
    el("h4", {}, "임무"),
    missions?.length
      ? el(
          "p",
          {},
          missions.map(([no, result]) =>
            el("span", { class: "mission" + (result === "완료" ? " done" : ""), title: result }, no + (result === "완료" ? " 완료" : " " + unknown)),
          ),
        )
      : muted("확인한 임무 " + unknown),
  );
}

function render(data) {
  const now = data.at;
  const cards = data.characters;
  const scale = {};
  for (const c of cards) {
    for (const [k, v] of Object.entries(c.measured?.stats ?? {})) scale[k] = Math.max(scale[k] ?? 0, v ?? 0);
    for (const g of c.training?.goals ?? []) scale[g.name] = Math.max(scale[g.name] ?? 0, g.target);
  }
  const top = Math.max(1, ...cards.flatMap((c) => c.runs.map((r) => r.xpPerHour ?? 0)));
  $("summary").replaceChildren(
    ...cards.map((c) =>
      el(
        "a",
        { href: "#" + c.key, class: level(c) },
        el("b", {}, c.name),
        el("span", {}, mark[level(c)] + ", " + c.activity.kind),
      ),
    ),
  );
  const open = new Set([...document.querySelectorAll("details[open]")].map((d) => d.dataset.id));
  $("board").replaceChildren(
    ...cards.map((c) =>
      el(
        "article",
        { class: c.key, "aria-label": c.name },
        head(c, now),
        alerts(c),
        vitals(c),
        stats(c, scale),
        experience(c),
        runs(c, top, now),
        plans(c),
      ),
    ),
  );
  for (const d of document.querySelectorAll("details")) d.open = open.has(d.dataset.id);
  animate(cards);
}

let lastAt = null;
async function refresh() {
  try {
    const res = await fetch("/api/overview", { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw Error(res.status);
    const data = await res.json();
    lastAt = data.at;
    // 도움말을 보고 있을 때는 화면을 갈아 끼우지 않는다.
    if ($("tip").hidden) render(data);
    $("sync").textContent =
      "마지막 확인 " + clock(data.at) + (data.webReachable ? "" : ". 웹 모노로그에 연결하지 못했습니다");
    document.body.classList.remove("offline");
  } catch {
    $("sync").textContent = "대시보드 서버에 연결하지 못했습니다. 화면은 " + clock(lastAt) + "의 값입니다";
    document.body.classList.add("offline");
  }
  setTimeout(refresh, 10000);
}
refresh();
