import { createServer } from "node:http";
import { rmSync } from "node:fs";
import { missionGuide } from "./mission.mjs";
import { trialSummary, visitSummary, witchSummary } from "./trial.mjs";
import { graveyard, summit, village, zones } from "./routes.mjs";

const fmt = (n) => n.toLocaleString("ko-KR");
const clock = (at) =>
  new Date(at).toLocaleTimeString("en-GB", { timeZone: "Asia/Seoul" });
const rules =
  "폐가촌 평타 또는 산촌 멸겁화 사냥을 합니다. 경험치 기준과 레벨 10 이상, 체력 80% 이상, 이동력 35 이상, 최근 2분 이내 정상 측정과 미달 목표가 필요합니다. 조건을 충족하면 폐가촌 122번, 산촌 50번에서 복귀합니다. 광장 남쪽 접수계에서 영기와 꽉 찬 흡령부를 동전으로 교환하고 체질개선소와 4층 주술학원에서 수련도를 확인합니다. 동전 1,000개를 남기고 목표 대비 낮은 능력치부터 올립니다. 마지막 목표에 앞서 다리힘과 오행술 목표를 먼저 채우며, 둘 다 채울 때까지 민첩성 등 다른 능력치 수련은 보류합니다. 동전이 부족하면 은행에서 예금을 찾거나 CD·에너지볼을 팔고, 그래도 동전이 모자라면 2시간 동안 수련 복귀를 쉽니다. 이때 회차 뒤 꽉 찬 흡령부를 발견하면 교환하고 수련을 다시 시도합니다. 안내 NPC가 없거나 수련에 실패하면 광장으로 돌아와 사냥을 이어가고 30분 동안 수련 복귀를 쉽니다. 수련 목표 수치는 targets에 있습니다. 산촌 진입 기준은 오행술 40이며 수련 목표와 다릅니다. 산촌은 능력치와 오행술, 피해, 자원, 조명, 왕복 경로가 확인되어야 시험합니다. 묘지는 설정으로 켰을 때만 왕복 길을 확인하고 한 바퀴 시험합니다. 완주와 자동 복귀를 확인한 뒤 주 사냥터 설정을 켜면 묘지에서 회차를 반복하고, 회차마다 광장에서 식사와 수련을 판단합니다. 연달아 두 번 실패하면 산촌으로 돌아갑니다. NEST_HUNT를 켜면 묘지 회차를 마칠 때마다 다음 회차 전에 벌레둥지를 한 바퀴 들르고, 다른 사용자와 겹쳐 일찍 돌아오면 묘지 회차 1~4번을 둥지 없이 돕니다. 벌레둥지는 다리힘 130과 오행술 120을 채운 뒤 설정한 번호마다 한 번만 왕복 길을 확인하고 한 바퀴 시험한 뒤 묘지 사냥으로 돌아갑니다. 벌레둥지에서는 에이전트가 방마다 직접 이동하고 공격하며, 다른 사용자나 모르는 대상이 있는 방은 공격하지 않고 지나갑니다. 이동력이 모자라면 싸움이 없는 방에서 쉰 뒤 잇습니다. 마녀촌은 민첩성 240, 정확도 180, 레벨 130, 임무 1-4, 십이지신술 31과 십이지번이 있을 때 WITCH_TRIAL 번호마다 한 바퀴를 한 번 시험하고, 완주와 광장 복귀를 확인한 뒤 WITCH_HUNT를 켜면 묘지 대신 마녀촌 회차를 반복합니다. 마녀촌도 에이전트가 방마다 직접 돌며 원본처럼 118방에서만 몹을 찾고, 좀비와 흑마법사에는 삼매신수를 씁니다. 서양에서 광장으로 걸어 돌아오는 길은 확인되지 않아 오번으로 돌아오며, 오번에 쓸 정신력 1,200을 남기고 공격합니다. 카타 1층은 민첩성 300, 정확도 260, 인내 250, 레벨 200, 임무 1-5, 십이지신술 31과 십이지번이 있을 때 CATA1_TRIAL로 시험하고 CATA1_HUNT로 반복합니다. 폐허수도원에서 돌문으로 들어가 106방에서 몹을 찾고 가디너는 치지 않습니다. 카타 2층은 민첩성 340, 정확도 300, 임무 1-5, 십이지신술 31과 십이지번이 있을 때 CATA2_TRIAL로 시험하고 CATA2_HUNT로 반복합니다. 카타 1층 안을 25칸 지나 아래로 내려가 80방에서 몹을 찾고 죽음의신은 치지 않습니다. NEST_MAIN을 켠 강한 캐릭터는 산촌·묘지를 거치지 않고, 마녀촌 완주를 확인하기 전까지 광장에서 바로 벌레둥지를 한 바퀴씩 돌며, 마녀촌 완주를 확인한 뒤로는 벌레둥지로 돌아가지 않습니다. 수련 목표는 캐릭터마다 단계(TRAINING_TARGETS)로 정하고 앞 단계를 다 채우면 다음 단계로 넘어가며, 레벨 조건이 붙은 단계는 그 레벨에 닿으면 채운 것으로 봅니다. 사냥터로 떠나기 전 광장에서 무기(엑토스탭)를 확인해 빠졌으면 들고, 없거나 금이 갔으면 파랑새에게 새것을 받으며, 상태는 weapon에 있습니다. training이 false면 자동 수련을 하지 않고 오행술·십이지신술 수련도만 모를 때 읽습니다.";
export function direct(s, question) {
  const q = question.replace(/[\s?!？.]/g, "");
  if (!s.at || Date.now() - s.at > 30000)
    return "에이전트의 최신 응답이 없습니다. 잠시 후 다시 확인해 주세요.";
  const mission = /(?:임무)?(1-[1-5])(?!\d)/.exec(q)?.[1];
  if (mission && !/실행|시작해|보내/.test(q))
    return "임무 " + mission + " " + missionGuide[mission];
  if (/기념비|임무.*(확인|기록|진행|어디|조회)/.test(q)) {
    return (
      "중앙광장 → 기록실 → 임무기념비.\n" +
      Object.keys(missionGuide)
        .map((id) => id + " " + (s.missions?.[id] ?? "조회 대기"))
        .join("\n")
    );
  }
  if (/묘지/.test(q) && /시험|결과|어땠|기록/.test(q) && !/해줘|시켜|시작/.test(q))
    return trialSummary(s.trial?.nest || s.trial?.witch ? null : s.trial);
  if (/마녀촌/.test(q) && /시험|결과|어땠|기록|회차|경험치|사냥|오번|복귀/.test(q) && !/해줘|시켜|시작/.test(q))
    return s.witch
      ? witchSummary(s.witch) +
          (s.trial?.witch && !s.trial.ruin && !s.trial.cata1 && !s.trial.cata2 && !s.trial.result ? " · 지금 " + trialSummary(s.trial) : "")
      : "마녀촌 기록이 없습니다.";
  if (/폐허|수도원/.test(q) && /시험|결과|어땠|기록|회차|경험치|사냥|오번|복귀/.test(q) && !/해줘|시켜|시작/.test(q))
    return s.ruin
      ? witchSummary(s.ruin, "폐허수도원") +
          (s.trial?.ruin && !s.trial.result ? " · 지금 " + trialSummary(s.trial) : "")
      : "폐허수도원 기록이 없습니다.";
  // 층을 말하지 않으면 2층 주 사냥 중일 때만 2층 기록을 답한다.
  if (/카타/.test(q) && (/2\s*층/.test(q) || (s.cata2?.hunt && !/1\s*층/.test(q))) && /시험|결과|어땠|기록|회차|경험치|사냥|오번|복귀/.test(q) && !/해줘|시켜|시작/.test(q))
    return s.cata2
      ? witchSummary(s.cata2, "카타 2층") +
          (s.trial?.cata2 && !s.trial.result ? " · 지금 " + trialSummary(s.trial) : "")
      : "카타 2층 기록이 없습니다.";
  if (/카타/.test(q) && /시험|결과|어땠|기록|회차|경험치|사냥|오번|복귀/.test(q) && !/해줘|시켜|시작/.test(q))
    return s.cata1
      ? witchSummary(s.cata1, "카타 1층") +
          (s.trial?.cata1 && !s.trial.result ? " · 지금 " + trialSummary(s.trial) : "")
      : "카타 1층 기록이 없습니다.";
  if (/벌레(둥지|굴)/.test(q) && /시험|결과|어땠|기록|방문|비교|경험치/.test(q) && !/해줘|시켜|시작/.test(q))
    return s.nest?.hunt
      ? visitSummary(s.nest) +
          (s.trial?.nest && !s.trial.result ? " · 지금 " + trialSummary(s.trial) : "")
      : s.trial?.nest && !s.trial.result
      ? trialSummary(s.trial)
      : s.nest?.result
        ? trialSummary({ nest: s.nest.result.no, result: s.nest.result })
        : "벌레둥지 시험 · " + (s.nest?.label ?? "기록 없음") + ". " + (s.nest?.reason ?? "");
  if (/묘지/.test(q) && /주사냥터|전환|반복|왜안/.test(q) && !/해줘|시켜|바꿔/.test(q) && s.graveyard)
    return "묘지 주 사냥터 · " + s.graveyard.label + ". " + s.graveyard.reason;
  if (s.phase === "확인 필요" || s.xp == null)
    return "현재 상태는 " + s.phase + "입니다. " + s.msg;
  const hunt = ["사냥 중", "복귀 대기"].includes(s.phase);
  if (/불갈비|구휼부|부적술|식사|배고|포만감.*(낮|회복|올리|채워)/.test(q))
    return (
      "현재 포만감은 " +
      (s.fullness ?? "미확인") +
      "입니다. 자동 모드에서 포만감이 30 이하면 회차 종료 후 복귀 조건을 확인합니다. 가진 불갈비를 먼저 먹고, 없으면 광장 → 동 → 식당가 → 한식집에서 불갈비 구입 후 불갈비 먹어 순으로 진행합니다. 부적상점에서 부적을 사고 주술학원에서 부적술을 21까지 익히면 구휼부로 음식을 만들 수도 있습니다. 부적 구입과 제작은 수동입니다."
    );
  if (
    s.advisor &&
    (/다음(지역|사냥터|맵)|지역(이동|전환)|사냥터.*(이동|옮|바꿀)|넘어가|졸업|옮길/.test(
      q,
    ) ||
      (s.advisor.next &&
        q.includes(s.advisor.next.replaceAll(" ", "")) &&
        !/멸겁화|오행술/.test(q)))
  ) {
    if (/(이동해|옮겨|바꿔|보내|넘어가|가)(줘|주세요|라)$/.test(q))
      return "채팅은 조회 전용입니다. 게임 명령을 보내지 않습니다.";
    return s.advisor.summary;
  }
  if (s.mountain && /산촌|멸겁화|오행술/.test(q) && !/해줘|시켜|바꿔/.test(q))
    return (
      "오행술 " +
      (s.skill ?? "미확인") +
      (s.targets?.오행술 ? " / 목표 " + s.targets.오행술 : "") +
      ", 멸겁화 피해 " +
      (s.mountain.damage ?? "미측정") +
      " · " +
      s.mountain.reason
    );
  if (s.rates && /시간당|효율/.test(q))
    return ["폐가촌", "산촌", "묘지"]
      .map(
        (zone) =>
          zone +
          " " +
          (s.rates[zone]?.xpPerHour == null
            ? "집계 대기"
            : fmt(s.rates[zone].xpPerHour) + " XP/시간"),
      )
      .join(" · ");
  const summary =
    (hunt ? (s.region ?? "폐가촌") + " " + (s.room ?? "") + " · " : "") +
    s.phase +
    "입니다. 레벨 " +
    s.level +
    ", 경험치 " +
    fmt(s.xp) +
    "점입니다.";
  if (/어디(에서|서)?수련|수련(은|을)?어디/.test(q))
    return "체질개선소에서 능력치를 올리고 4층 주술학원에서 오행술 수련도를 확인합니다.";
  const xp =
    s.xp < s.threshold
      ? "수련 기준 " +
        fmt(s.threshold) +
        "점까지 " +
        fmt(s.threshold - s.xp) +
        "점 남았습니다."
      : "수련 기준 " + fmt(s.threshold) + "점에 도달했습니다.";
  const next = !s.active
    ? "관찰 전용이라 자동 복귀하지 않습니다."
    : !hunt
      ? s.msg
      : s.ready
        ? "이번 회차의 " +
          zones[{ 산촌: summit, 묘지: graveyard }[s.region] ?? village].last +
          "번 방을 마치면 복귀합니다."
        : s.coinWait || s.trainingWait
          ? s.reason + "합니다."
          : "회차 종료 시 경험치와 체력, 이동력 등 복귀 조건을 다시 확인합니다.";
  if (/(수련|복귀|사냥)/.test(q) && /(왜|언제|아직|안가|대기이유)/.test(q)) {
    if (!hunt || !s.active) return summary + " " + next;
    if (!s.ready && s.state !== "ok")
      return (
        summary + " 게임 상태가 정상 조회될 때까지 자동 복귀를 보류합니다."
      );
    return summary + " " + xp + " " + next;
  }
  if (
    /^(지금|현재)?(뭐해|뭐하고있어|상태|상황|진행상황|어디야|어디있어)(요|알려줘|어때|는)?$/.test(
      q,
    )
  )
    return summary + " " + next;
  if (
    /^(경험치|수련까지|복귀까지|다음수련까지)(는|가|이)?(얼마나|얼마|몇점)?(남았어|남아|야|모았어|알려줘)?(요)?$/.test(
      q,
    ) ||
    /^(언제복귀해|언제수련해|다음수련은언제)$/.test(q)
  )
    return "현재 " + fmt(s.xp) + "점입니다. " + xp + " " + next;
  if (
    /^(지금|현재)?(능력치|스탯|수련목표|목표능력치)(는|알려줘|어때)?$/.test(q)
  )
    return (
      "현재 수치와 목표입니다.\n" +
      Object.entries({
        ...s.stats,
        오행술: s.skill ?? "미확인",
        ...(s.targets?.십이지신술 && { 십이지신술: s.zodiac ?? "미확인" }),
      })
        .map(
          ([k, v]) => k + " " + v + (s.targets[k] ? " / " + s.targets[k] : ""),
        )
        .join(" · ") +
      (s.focus
        ? "\n다리힘과 오행술을 먼저 올립니다. 다른 능력치 수련은 보류 중입니다."
        : "")
    );
  if (/^(지금|현재)?(레벨|렙)(은|는|이|몇|얼마|알려줘|어때)*(이야|야|이에요|예요)?$/.test(q))
    return (
      "레벨 " +
      s.level +
      "입니다. 레벨은 여섯 능력치 합에서 120을 빼고 6으로 나눈 뒤 1을 더한 값" +
      (s.levels?.now ? "(지금 계산 " + s.levels.now + ")" : "") +
      "입니다." +
      (s.levels?.goal > s.level
        ? " 수련 목표를 모두 채우면 레벨 " + s.levels.goal + "이 됩니다."
        : "")
    );
  if (/^(최근|오늘)?(활동|기록|활동기록|최근기록)(보여줘|알려줘)?$/.test(q))
    return s.events
      .slice(0, 5)
      .map((e) => clock(e.at) + " " + e.msg)
      .join("\n");
  if (
    /^(지금|현재)?(체력|정신력|이동력|포만감)(은|는|어때|알려줘|얼마야)?$/.test(
      q,
    )
  )
    return (
      "체력 " +
      s.hp.current +
      "/" +
      s.hp.max +
      " · 정신력 " +
      s.mp.current +
      "/" +
      s.mp.max +
      " · 이동력 " +
      s.movement.current +
      "/" +
      s.movement.max +
      " · 포만감 " +
      (s.fullness ?? "미확인")
    );
  if (
    !/(어디|무엇|어떻게|왜|언제|뭐|어떤|얼마|어느|몇|어째서)/.test(q) &&
    /(중지|중단|실행|시작|바꿔|변경|멈춰|올려|보내|이동해|수련해)(해|시켜)?(줘|주세요|라)?$/.test(
      q,
    )
  )
    return "채팅은 조회 전용입니다. 게임 명령을 보내거나 자동 수련 설정을 바꿀 수 없습니다.";
}
let pending = false;
export async function answer(s, question, history, model = fetch) {
  const now = direct(s, question);
  const warning =
    s.observedAt &&
    (s.state !== "ok" || Date.now() - Date.parse(s.observedAt) > 120000)
      ? "게임 측정이 지연되어 마지막 확인값을 사용합니다.\n"
      : "";
  if (now) return { answer: warning + now, source: "에이전트" };
  if (pending)
    return {
      answer: "다른 질문에 답하고 있습니다. 잠시 후 다시 시도해 주세요.",
      source: "에이전트",
    };
  pending = true;
  try {
    const context = {
      ...s,
      events: s.events.slice(0, 8).map((e) => clock(e.at) + " " + e.msg),
      at: clock(s.at),
    };
    const messages = [
      {
        role: "system",
        content:
          "너는 " +
          (s.name ?? "전산학과") +
          " 성장 에이전트다. 한국어 존댓말로 3문장 이내로 답해라. 아래 최신 상태와 운영 규칙만 근거로 답하고 모르는 사실과 예상 시간은 확인할 수 없다고 해라. 이전 대화보다 최신 상태를 우선한다. 조회 전용이고 어떤 명령도 실행하지 못한다. 실행했다고 주장하지 마라. targets는 목표이며 현재값이 아니다. " +
          rules +
          "\n최신 상태 " +
          JSON.stringify(context),
      },
      ...history,
      { role: "user", content: question },
    ];
    const r = await model("http://host.docker.internal:11434/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        model: "qwen3:8b",
        messages,
        stream: false,
        think: false,
        options: { temperature: 0, num_predict: 300, num_ctx: 4096 },
      }),
    });
    if (!r.ok) throw Error();
    const text = (await r.json()).message.content.trim();
    if (!text) throw Error();
    return { answer: warning + text, source: "로컬 AI" };
  } catch {
    return {
      answer:
        "로컬 모델에 연결하지 못했습니다. 상태, 경험치, 능력치, 최근 활동은 바로 확인할 수 있습니다.",
      source: "에이전트",
    };
  } finally {
    pending = false;
  }
}
export function startChat(path, snapshot) {
  rmSync(path, { force: true });
  createServer(async (req, res) => {
    try {
      let body = "";
      req.setEncoding("utf8");
      for await (const part of req) {
        body += part;
        if (body.length > 6000) return res.writeHead(413).end();
      }
      const { question, history = [] } = JSON.parse(body);
      if (
        typeof question !== "string" ||
        !question.trim() ||
        question.length > 500 ||
        !Array.isArray(history) ||
        history.length > 6 ||
        history.some(
          (m) =>
            !["user", "assistant"].includes(m.role) ||
            typeof m.content !== "string" ||
            m.content.length > 600,
        )
      )
        return res.writeHead(400).end();
      const result = await answer(
        snapshot(),
        question.trim(),
        history.map(({ role, content }) => ({ role, content })),
      );
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify(result));
    } catch {
      res.writeHead(400).end();
    }
  })
    .on("error", (e) => console.error("채팅 연결 실패", e.code))
    .listen(path);
}
