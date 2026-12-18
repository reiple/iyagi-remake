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
