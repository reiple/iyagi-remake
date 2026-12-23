// 광장에서 무기(엑토스탭) 착용과 내구도를 확인하고, 빠졌으면 다시 들고, 없거나 금이 갔으면 새것을
// 받는다. 응답 문구는 2026-12-23 실서버에서 본 것이다. 재활용의 응답은 아직 모른다.

export const weaponName = "엑토스탭";

const prompt = /\[\d+,\d+,\d+\]/;
export const equipmentReply = /당신이 사용하고 있는 물품[\s\S]*\[\d+,\d+,\d+\]/;
const lookReply = /(?:강도\s*:|그런 것은 보이지 않)[\s\S]*\[\d+,\d+,\d+\]/;
const bagReply = /물품의 무게/;
const clip = (text) =>
  (text ?? "").replace(/\[\d+,\d+,\d+\]/g, "").replace(/\s+/g, " ").trim().slice(-160) || "없음";

// "나 봐"의 착용 목록. 목록 제목이 없으면 null이다. 빈손이면 [오른손] 줄이 없다.
export function equipment(text = "") {
  const at = text.lastIndexOf("당신이 사용하고 있는 물품");
  if (at < 0) return null;
  const list = text.slice(at);
  const hand = /\[\s*오른손\s*\]\s*:\s*([^\n]+)/.exec(list)?.[1].trim() ?? null;
  return {
    hand,
    wielded: !!hand?.includes(weaponName),
    banner: /\]\s*:[^\n]*십이지번/.test(list),
  };
}

// "엑토스탭 봐"의 강도. 2026-12-23에 본 단계는 완전한 상태, 꽤 낡았습니다, 군데 군데 금이 갔습니다.
// 그 밖의 문구는 더 나쁜 단계로 본다. 강도 줄이 없으면 null이다.
export function condition(text = "") {
  const said = /강도\s*:\s*([^\n]+)/.exec(text)?.[1].trim();
  if (!said) return null;
  const stage = /완전한\s*상태/.test(said)
    ? "완전"
    : /금이\s*갔/.test(said)
      ? "금"
      : /낡았/.test(said)
        ? "낡음"
        : "나쁨";
  return { text: said.slice(0, 80), stage };
}

export const needsReplacement = (stage) => stage === "금" || stage === "나쁨";

// 소지품에는 들고 있지 않은 것만 나온다.
export const inBag = (items = "") => items.includes(weaponName);
// 광장 화면의 파랑새. 말하는 줄에 나온 이름은 세지 않는다.
export const birdHere = (room = "") =>
  room.split("\n").some((line) => line.includes("파랑새") && !/[:"]/.test(line));

// 광장에서 부르며 광장에서 끝난다. ask(명령, 패턴)은 응답을 확인하지 못하면 null이다.
// south와 north는 남쪽 방(접수계 앞)을 다녀오는 이동이며 도착을 확인하지 못하면 던진다.
// 결과를 book에 남기고 착용 목록에서 본 십이지번 여부를 돌려준다(못 봤으면 null).
export async function tendWeapon({ ask, south, north, square, book, now = Date.now }) {
  let banner = null;
  const record = { wielded: null, condition: null, stage: null };
  const finish = (reason = null) => {
    delete book.reason;
    Object.assign(book, record, { at: now(), ...(reason && { reason }) });
    return { banner };
  };
  const wearing = async () => {
    const seen = equipment((await ask("나 봐", equipmentReply)) ?? "");
    if (seen) {
      banner = seen.banner;
      record.wielded = seen.wielded;
    }
    return seen;
  };
  const items = () => ask("소지품", bagReply);
  const birdAtSquare = async () => {
    // 파랑새 줄은 출구 뒤에 오므로 프롬프트까지 받는다.
    const room = await ask("봐", new RegExp(square.source + "[\\s\\S]*" + prompt.source));
    return room !== null && birdHere(room);
  };
  async function wield() {
    const reply = await ask(weaponName + " 무장", prompt);
    const seen = await wearing();
    return seen?.wielded ? null : "무장 실패 · " + clip(reply);
  }
  // 새것을 받는다. 파랑새는 한 번 주면 돌아간다. 받았으면 null, 아니면 이유다.
  async function request() {
    if (!(await birdAtSquare())) return "무기 없음 · 광장에 파랑새 없음";
    const reply = await ask(weaponName + "주세요", prompt);
    const bag = await items();
    return bag !== null && inBag(bag) ? null : "새 무기 받기 미확인 · " + clip(reply);
  }
  async function inspect() {
    const look = condition((await ask(weaponName + " 봐", lookReply)) ?? "");
    record.condition = look?.text ?? null;
    record.stage = look?.stage ?? null;
    return look;
  }

  let seen = await wearing();
  if (!seen) return finish("착용 목록 확인 실패");
  if (!seen.wielded) {
    if (seen.hand) return finish("오른손에 다른 물건 · " + seen.hand);
    let bag = await items();
    // 소지품을 모르면 이미 있는 것을 또 받지 않도록 그만둔다.
    if (bag === null) return finish("소지품 확인 실패");
    if (!inBag(bag)) {
      const failed = await request();
      if (failed) return finish(failed);
    }
    const failed = await wield();
    if (failed) return finish(failed);
  }

  const look = await inspect();
  if (!look) return finish("강도 확인 실패");
  if (!needsReplacement(look.stage)) {
    delete book.recycleBlocked;
    return finish();
  }
  if (book.recycleBlocked)
    return finish("교체 보류 · 지난 재활용 결과 미확인 · " + book.recycleBlocked);
  // 새것을 받을 수 있을 때만 헌것을 없앤다.
  if (!(await birdAtSquare())) return finish("교체 대기 · 광장에 파랑새 없음");

  let reply = null;
  try {
    await south();
  } catch (error) {
    const room = await ask("봐", prompt);
    if (room === null || !square.test(room)) await north();
    return finish("교체 대기 · 남쪽 방 확인 실패 · " + error.message);
  }
  // 도중에 멈춰도 같은 재활용을 되풀이하지 않게 먼저 남긴다.
  book.recycleBlocked = "결과 확인 전 중단";
  reply = await ask(weaponName + " 재활용", prompt);
  book.recycleReply = clip(reply);
  await north();

  // 재활용 문구는 모르므로 착용 목록과 소지품에서 사라졌는지로 확인한다.
  seen = await wearing();
  const bag = await items();
  if (!seen || bag === null || seen.wielded || inBag(bag)) {
    book.recycleBlocked = clip(reply);
    if (seen && !seen.wielded && bag !== null && inBag(bag)) await wield();
    return finish("재활용 결과 미확인 · 다시 보내지 않음 · " + clip(reply));
  }
  delete book.recycleBlocked;
  record.condition = record.stage = null;
  const failed = (await request()) ?? (await wield());
  if (failed) return finish(failed);
  book.replacedAt = now();
  return finish((await inspect()) ? null : "강도 확인 실패");
}
