import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { loadCatalog } from "../src/catalog";
import { compile } from "../../src/script/compiler";
import { preprocess } from "../../src/script/source";
import { Runtime } from "../../src/script/runtime";

const root = path.resolve(__dirname, "../OLD-UTF8");
const group = "MUD/MUD/퇴마요새/혼잣말/퇴마 임무";
const copies = [
  "1-1_멸겁화.scs",
  "1-2_멸겁화.scs",
  "1-3_멸겁화.scs",
  "1-4_멸겁화.scs",
  "1-4_퇴마행이후.scs",
];
const read = (name: string) => readFileSync(path.join(root, group, name), "utf8");
// 주석을 뺀 실제 코드만 본다.
const code = (name: string) => read(name).replace(/\/\/[^\n]*/g, "");

test("전산학과용 임무 사본이 웹 모노로그 목록에 실행 가능한 혼잣말로 보인다", () => {
  const { entries } = loadCatalog(root);
  for (const name of copies) {
    const entry = entries.find((e) => e.id === group + "/" + name);
    assert.ok(entry, name + " 목록에 없음");
    assert.equal(entry.error, undefined, name + " 컴파일 실패: " + entry.error);
  }
});

test("사본은 멸겁화로 싸우고 원작자의 기술 이름을 쓰지 않는다", () => {
  for (const name of copies) {
    const text = code(name);
    assert.match(text, /멸겁화\|/, name);
    assert.doesNotMatch(text, /휘안금술|화염진|진번|자번/, name);
  }
});

test("1-4 앞부분은 퇴마행을 보내지 않고 멈추며, 뒷부분은 회복 확인 뒤 시작한다", () => {
  const front = code("1-4_멸겁화.scs");
  assert.doesNotMatch(front, /퇴마행"|퇴마행\|/);
  assert.match(front, /이동길\[210\]="동\|쟁기질\|부축";/);
  assert.match(front, /중지알리기\("\[1-4 앞부분 끝\]/);
  const back = code("1-4_퇴마행이후.scs");
  assert.ok(back.indexOf("창문글월받기") < back.indexOf("두들겨"));
  assert.match(back, /화의축복\|/);
});

test("1-3과 1-4는 원본처럼 오번으로 귀환하고, 시작 전에 오번 준비를 사람이 확인한다", () => {
  for (const [name, count] of [["1-3_멸겁화.scs", 4], ["1-4_멸겁화.scs", 5]] as const) {
    const text = code(name);
    assert.equal(text.match(/나오\|/g)?.length, count, name);
    assert.equal(text.match(/글마중\("당신은 말의 기운이 사라지자"\)/g)?.length, count, name);
    assert.match(text, /줄임말 나오 [\s\S]*" 오번\|"/, name);
    assert.match(text, /십이지신술 31 이상, 십이지번을 착용/, name);
    assert.ok(text.indexOf(" 무게확인();") < text.indexOf(" 여러번 (x=0;"), name);
  }
  for (const name of copies.slice(0, 2)) {
    assert.match(code(name), / 무게확인\(\);\n/, name + " 소지품 확인");
    assert.doesNotMatch(code(name), /오번/, name);
  }
});

test("원본 임무 혼잣말은 그대로 둔다", () => {
  assert.match(code("1-1.scs"), /보내기\("휘안금술\|"\);/);
  assert.match(code("1-3.scs"), /줄임말 나오/);
  assert.match(code("1-4.scs"), /부축\|퇴마행/);
});

// 원본 헤더(I.H 등)는 내장 호환 헤더라 빈 문자열로 둔다.
const program = (text: string) => compile(preprocess(text, "test.scs", () => ""));

test("1-4 뒷부분은 회복 확인 전에는 아무것도 보내지 않는다", async () => {
  const sent: string[] = [];
  let answer!: () => void;
  const r = new Runtime(program(read("1-4_퇴마행이후.scs")), {
    send: async (s) => void sent.push(s),
    input: () => new Promise((done) => (answer = () => done(""))),
  });
  const work = r.run();
  await new Promise((x) => setTimeout(x, 50));
  assert.equal(sent.length, 0);
  answer();
  setTimeout(() => r.feed("싸움이 끝났습니다.\n"), 100);
  await work;
  const all = sent.join("").replaceAll("\r\n", "|");
  assert.match(all, /^동\|동\|동\|동\|동\|동\|동\|두들겨\|너구리영 쳐\|박카스 마셔\|멸겁화\|/);
  assert.match(all, /수의구슬\|화의축복\|$/);
});
