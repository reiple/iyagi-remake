import test from "node:test";
import assert from "node:assert/strict";
import {
  inspectMonument,
  missionForScript,
  recordMissions,
} from "./mission.mjs";

test("임무 스크립트 실행 중 사냥과 구분하고 1-5 두 파일을 같은 임무로 처리", () => {
  for (const file of ["1-5_측백산장.scs", "1-5_나무뿌리잘라.scs"])
    assert.equal(missionForScript(file), "1-5");
  assert.equal(missionForScript("1-1.scs"), "1-1");
  for (const n of [1, 2, 3, 4])
    assert.equal(missionForScript(`1-${n}_멸겁화.scs`), `1-${n}`);
  assert.equal(missionForScript("1-4_퇴마행이후.scs"), "1-4");
  assert.equal(missionForScript("(80)산촌_멸겁화.scs"), undefined);
  assert.equal(missionForScript("1-4_멸겁화_복사본.scs"), undefined);
});

const plaza = "<< 광 장 >>\n갈수 있는 곳은 승강기 게시판 기록실 이다.\n[1,2,3]";
const archive = "\t기록실\n갈수 있는 곳은 밖 이다.\n *임무기념비\n[1,2,3]";
const name = "전산학과";
const entry = "->전산학과님께서 목의축복을 얻으셨습니다.";
const listing = "/로그/임무기념비1-1\n";
const page = "--계속-- [1%] 다음페이지는 Enter, 중단은 q";
test("실제 기록실 방 형식과 이름 검색, 페이지 종료, 광장 복귀", async () => {
  const turns = [
    ["봐", plaza],
    ["기록실", archive],
    ["임무1-1", listing + page],
    ["/", "\n/"],
    [name, "\nPattern not found\n"],
    ["q", "[1,2,3]"],
    ["밖", plaza],
  ];
  const records = Object.fromEntries(
    ["1-2", "1-3", "1-4", "1-5"].map((id) => [id, "완료"]),
  );
  let saved = 0;
  await inspectMonument(
    async (cmd, re) => {
      const [wanted, reply] = turns.shift();
      assert.equal(cmd, wanted);
      assert.match(reply, re);
      return reply;
    },
    name,
    records,
    () => saved++,
  );
  assert.equal(saved, 1);
  assert.equal(turns.length, 0);
  assert.equal(records["1-1"], "명단 검색 결과 없음");
});
test("대상 이름·축복·명단 제목이 모두 일치하는 완료 기록만 보존", () => {
  const records = {};
  const frame = "\n> 임무1-1\n" + listing;
  for (const text of [
    entry,
    frame + entry.replace(name, "타" + name),
    frame + entry.replace("목", "토"),
    frame + page + "\n> 말\n" + entry,
    frame.replace("기념비1-1", "기념비1-5") + entry,
  ])
    recordMissions(text, name, records);
  assert.deepEqual(records, {});
  const search = frame + page + "\n> /\n\n/\n> 전산학과\n";
  recordMissions(search + "Pattern not found", name, records);
  assert.equal(records["1-1"], "명단 검색 결과 없음");
  recordMissions(search + entry, name, records);
  recordMissions(search + "Pattern not found", name, records);
  assert.equal(records["1-1"], "완료");
});

// 차례로 정해 둔 명령과 응답을 주고받는다. 응답은 sendOnce처럼 기다리는 형식과 맞아야 한다.
function script(turns) {
  return async (cmd, re) => {
    assert(turns.length, "남은 응답 없음 · " + cmd);
    const [wanted, reply] = turns.shift();
    assert.equal(cmd, wanted);
    assert.match(reply, re);
    return reply;
  };
}
const stuckReply = "모르는 명령입니다. 다음페이지는 Enter, 중단은 q :";
const done = (except) =>
  Object.fromEntries(
    ["1-1", "1-2", "1-3", "1-4", "1-5"].filter((id) => id !== except).map((id) => [id, "완료"]),
  );

test("1-5 검색이 Pattern not found로 끝나고 상태 줄이 붙어 와도 q로 페이저를 닫고 광장으로 나온다", async () => {
  // 2026-12-19 영문학과: 상태 줄을 보고 페이저가 닫혔다고 여겨 q를 보내지 않아 갇혔다.
  const who = "영문학과";
  const turns = [
    ["봐", plaza],
    ["기록실", archive],
    ["임무1-5", "/로그/임무기념비1-5\n" + page],
    ["/", "\n/"],
    [who, "\nPattern not found\n[18000,1220,700]"],
    ["q", "[18000,1220,700]"],
    ["밖", plaza],
  ];
  const records = done("1-5");
  await inspectMonument(script(turns), who, records, () => {});
  assert.equal(turns.length, 0);
  assert.equal(records["1-5"], "명단 검색 결과 없음");
  assert.equal(records["1-4"], "완료");
});

test("검색으로 찾은 뒤 페이지가 남아 있어도 q로 닫는다", async () => {
  const turns = [
    ["봐", plaza],
    ["기록실", archive],
    ["임무1-1", listing + page],
    ["/", "\n/"],
    [name, "\n" + entry + "\n--계속-- [40%] 다음페이지는 Enter, 중단은 q"],
    ["q", "[1,2,3]"],
    ["밖", plaza],
  ];
  const records = done("1-1");
  await inspectMonument(script(turns), name, records, () => {});
  assert.equal(turns.length, 0);
  assert.equal(records["1-1"], "완료");
});

test("밖이 페이저에 막히면 q로 닫고 다시 나와 광장을 확인한다", async () => {
  const turns = [
    ["봐", plaza],
    ["기록실", archive],
    ["임무1-1", listing + page],
    ["/", "\n/"],
    [name, "\nPattern not found\n"],
    ["q", stuckReply],
    ["q", "[1,2,3]"],
    ["밖", stuckReply],
    ["q", "[1,2,3]"],
    ["밖", plaza],
  ];
  await inspectMonument(script(turns), name, done("1-1"), () => {});
  assert.equal(turns.length, 0);
});

test("도중에 실패해도 읽은 결과는 남기고 페이저를 닫아 광장으로 나온 뒤 오류를 알린다", async () => {
  const turns = [
    ["봐", plaza],
    ["기록실", archive],
    ["임무1-4", "/로그/임무기념비1-4\n" + "->전산학과님께서 수의축복을 얻으셨습니다.\n[1,2,3]"],
    ["임무1-5", "/로그/엉뚱한명단\n" + page],
    ["q", "[1,2,3]"],
    ["밖", plaza],
  ];
  const records = { "1-1": "완료", "1-2": "완료", "1-3": "완료" };
  await assert.rejects(
    inspectMonument(script(turns), name, records, () => {}),
    /명단 제목 불일치/,
  );
  assert.equal(turns.length, 0);
  assert.equal(records["1-4"], "완료");
});
