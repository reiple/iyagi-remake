import test from "node:test";
import assert from "node:assert/strict";
import { roomKey } from "./growth.mjs";
import { nest, StayedPut, zones } from "./routes.mjs";
import { build, nestRoute, world } from "./graveyard.fixture.mjs";
import {
  Chart,
  denAt,
  denKey,
  end,
  gate,
  Homeward,
  knownTrail,
  learn,
  learnRoad,
  roomAt,
  route,
} from "./nest-map.mjs";

// 광장부터 n번 방까지 원본 길로 간 뒤의 상황.
function at(n, { options, learned = { keys: {}, links: [] }, lost } = {}) {
  const game = world(options);
  const { state } = game;
  const key = () => roomKey(game.key(state.at));
  const rooms = [{ dir: "", key: key() }];
  for (const dir of route.slice(0, n)) {
    game.reply(dir);
    rooms.push({ dir, key: key() });
  }
  assert.equal(learnRoad(learned, rooms.slice(0, gate + 1).map((room) => room.key)), null);
  const mismatch = learn(learned, rooms);
  if (lost === "sent") game.reply(route[n]);
  const walk = new Homeward(
    learned,
    Homeward.locate(rooms, lost ? { dir: route[n], kind: "go" } : null, mismatch),
  );
  state.sent.length = 0;
  const visited = [];
  const move = async (cmd) => {
    const reply = game.reply(cmd);
    if (reply.startsWith("그 방향")) throw new StayedPut("출구 없음");
    visited.push(state.at);
    return roomKey(reply);
  };
  return { game, state, walk, learned, visited, home: () => walk.home(move) };
}
const out = ["위", "동", "동", "동"];

test("벌레둥지의 길은 원본 방목록, 매뉴얼 지도와 모두 같고 땅속 첫 방으로 돌아온다", () => {
  assert.deepEqual(route, nestRoute.flat());
  assert.deepEqual(zones[nest].outward, nestRoute.slice(0, 3).flat());
  assert.equal(nestRoute.length - 1, zones[nest].last);
  assert.equal(zones[nest].outward.at(-1), "땅속");
  assert.equal(roomAt[end], "1");
  assert.deepEqual(new Set(Object.values(roomAt)).size, 24);
  const { nestRooms } = build();
  for (let n = gate; n <= end; n++) assert.equal(nestRooms[n], "둥지 " + roomAt[n]);
  const game = world();
  const { keys } = new Chart();
  for (const n of [13, 14, 15, 16, 17, 18, 19, denAt])
    assert.equal(roomKey(game.key(nestRooms[n])), keys[n], n + "번 방");
  assert.equal(keys[denAt], denKey);
});

test("첫 회차의 어느 방에서 멈춰도 광장에 돌아온다", async () => {
  for (let n = gate; n <= end; n++) {
    const r = at(n);
    await r.home();
    assert.equal(r.state.at, "광장", n + "번 방");
    const moves = r.state.sent.slice(1);
    assert.deepEqual(moves.slice(-21, -17), out, n + "번 방 " + moves.join(" "));
    // 이미 지나온 길로 돌아갈 수 있으면 처음 가는 방에 들어가지 않는다.
    const room = Number(roomAt[n]);
    const ahead = n < end && [8, 9, 10, 11, 12, 19, 20, 21, 22, 23].includes(room);
    assert.equal(r.walk.state.guessed, ahead, n + "번 방");
  }
});

test("한 바퀴를 확인한 뒤에는 지나 본 길로만 돌아온다", async () => {
  const { learned } = at(end);
  assert.equal(knownTrail(learned).length, end + 1);
  for (let n = gate; n <= end; n++) {
    const r = at(n, { learned: structuredClone(learned) });
    assert.equal(await r.home(), "확인된 길", n + "번 방");
    assert.equal(r.state.at, "광장");
    assert.deepEqual(r.learned, learned);
  }
});

test("한 방향 길을 거꾸로 가지 않고 매뉴얼에만 있는 길을 쓰지 않는다", async () => {
  const { exits } = new Chart(at(end).learned);
  const ways = (room) =>
    Object.keys(exits[Object.keys(roomAt).find((n) => roomAt[n] === String(room))]).join("");
  assert.equal(ways(8), "동");
  assert.equal(ways(13), "서");
  assert.equal(ways(19), "서");
  assert.equal(ways(24), "동");
  assert.equal(ways(5), "남서");
  assert.equal(ways(16), "남동");
});

test("매뉴얼과 출구가 달라도 아는 길로 돌아오고, 모르는 길이면 멈춘다", async () => {
  // 숨은방으로 가는 출구가 보이지 않으면 7번에서 온 길로 나온다.
  const hidden = at(27, { options: { sealed: "7 북" } });
  await hidden.home();
  assert.equal(hidden.state.at, "광장");
  // 8번에서 이어지는 출구가 없으면 움직이지 않는다.
  const stuck = at(28, { options: { sealed: "8 동" } });
  await assert.rejects(stuck.home(), /광장으로 가는 길 없음/);
  assert.deepEqual(stuck.state.sent, ["봐"]);
  stuck.state.sent.length = 0;
  await assert.rejects(stuck.home());
  assert.deepEqual(stuck.state.sent, []);
});

test("기록과 다른 방이면 더 움직이지 않는다", async () => {
  const moved = at(24);
  moved.state.at = "둥지 10";
  await assert.rejects(moved.home(), /기록과 다른 방/);
  assert.deepEqual(moved.state.sent, ["봐"]);
  // 지도에서 같은 방인데 이름과 출구가 다르게 나오면 지도를 믿지 않는다.
  const { learned } = at(26);
  learned.keys[23] = "다른 방/동 서 북/";
  const twin = at(34, { learned });
  await assert.rejects(twin.home(), /기록과 다른 방 · 23번/);
  assert.deepEqual(twin.state.sent, []);
  // 그래도 한 바퀴를 마친 땅속 첫 방은 위로 나가는 출구로 알아본다.
  learned.keys[23] = "다른 방/동 서 북/";
  const done = at(end, { learned });
  await done.home();
  assert.equal(done.state.at, "광장");
});

test("응답을 못 받은 마지막 이동은 방의 출구로 가리고, 가릴 수 없으면 멈춘다", async () => {
  let stopped = 0;
  for (let n = denAt; n < end; n++)
    for (const lost of ["sent", "stayed"]) {
      const r = at(n, { lost });
      try {
        await r.home();
        assert.equal(r.state.at, "광장", n + lost);
      } catch (error) {
        assert.match(error.message, /가릴 수 없음|결과 불명/, n + lost);
        assert.deepEqual(r.state.sent, ["봐"], n + lost);
        stopped++;
      }
    }
  assert(stopped <= 8, String(stopped));
});
