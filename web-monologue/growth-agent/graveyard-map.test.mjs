import test from "node:test";
import assert from "node:assert/strict";
import { roomKey } from "./growth.mjs";
import { StayedPut } from "./routes.mjs";
import { build, world } from "./graveyard.fixture.mjs";
import {
  Chart,
  den,
  end,
  forget,
  gate,
  Homeward,
  knownTrail,
  learn,
  learnRoad,
  route,
} from "./graveyard-map.mjs";

// 광장부터 n번 방까지 원본 길로 간 뒤의 상황. map을 주면 앞선 회차의 기록을 이어 쓴다.
function at(n, { options, learned = { keys: {}, links: [] }, lost } = {}) {
  const game = world(options);
  const { state } = game;
  const key = () => roomKey(game.key(state.at));
  const rooms = [{ dir: "", key: key() }];
  for (const dir of route.slice(0, n)) {
    roomKey(game.reply(dir));
    state.fighting = null;
    rooms.push({ dir, key: key() });
  }
  learnRoad(learned, rooms.slice(0, gate + 1).map((room) => room.key));
  const mismatch = learn(learned, rooms);
  // 마지막 이동의 응답을 받지 못했다. lost가 "sent"면 실제로는 이동한 상태다.
  if (lost === "sent") game.reply(route[n]);
  const walk = new Homeward(
    learned,
    Homeward.locate(rooms, lost ? { dir: route[n], kind: "go" } : null, mismatch),
  );
  state.sent.length = 0;
  const visited = [];
  const move = async (cmd) => {
    const reply = game.reply(cmd);
    if (state.fighting) state.fighting = null;
    if (reply.startsWith("그 방향")) throw new StayedPut("출구 없음");
    visited.push(state.at);
    return roomKey(reply);
  };
  return { game, state, walk, learned, visited, home: () => walk.home(move) };
}

test("가짜 지도의 13~41번 방과 벌레굴 입구는 실서버 기록과 같다", () => {
  const { keys } = new Chart();
  const game = world();
  for (let n = 13; n <= 41; n++)
    assert.equal(roomKey(game.key(game.lapRooms[n])), keys[n], n + "번 방");
  assert.equal(roomKey(game.key(den)), keys[den]);
  // 24번에서 25번으로 가는 길은 한 방향이다.
  const { rooms, lapRooms } = build();
  assert.equal(rooms[lapRooms[24]].exits.서, lapRooms[25]);
  assert(!rooms[lapRooms[25]].exits.동);
});

test("17~41번 방 어디에서든 확인된 연결만으로 광장에 돌아온다", async () => {
  for (let n = gate; n <= 41; n++) {
    const r = at(n);
    assert.equal(await r.home(), "확인된 길", n + "번 방");
    assert.equal(r.state.at, "광장", n + "번 방");
    assert.deepEqual(r.learned.links, []);
    // 23번까지는 벌레굴 입구를 지나지 않는다. 24번부터는 다른 확인된 길이 없다.
    assert.equal(r.visited.includes(den), n >= 24, n + "번 방");
  }
});

test("처음 간 42~86번 방에서도 돌아오고, 쓴 길을 다음 복귀에 남긴다", async () => {
  for (let n = 42; n <= end; n++) {
    const r = at(n);
    await r.home();
    assert.equal(r.state.at, "광장", n + "번 방");
    const again = at(n, { learned: r.learned });
    assert.equal(await again.home(), "확인된 길", n + "번 방");
    assert.equal(again.state.at, "광장");
  }
});

test("되짚는 길이 막히면 원본 길을 끝까지 가서 돌아온다", async () => {
  for (const options of [
    { oneWay: [58] },
    { oneWay: [58], endAtGate: true },
    { oneWay: [46, 58, 80] },
  ])
    for (const n of [58, 63, 80]) {
      const r = at(n, { options });
      await r.home();
      assert.equal(r.state.at, "광장", JSON.stringify([options, n]));
      assert(r.visited.includes(r.game.lapRooms[end]));
      assert(knownTrail(r.learned).length === end + 1);
    }
});

test("한 바퀴를 확인한 뒤에는 벌레굴 입구보다 조금 먼 길을 고른다", async () => {
  // 47번에서 되짚어 본 길과 한 바퀴 길을 모두 안다.
  const back = at(47);
  await back.home();
  assert(back.visited.includes(den));
  const { learned } = back;
  await at(end, { learned }).home();
  const near = at(30, { learned: structuredClone(learned) });
  await near.home();
  assert(near.visited.includes(den));
  const far = at(47, { learned: structuredClone(learned) });
  assert.equal(await far.home(), "확인된 길");
  assert(!far.visited.includes(den));
});

test("마지막 방이 입구와 같아 보여도 다음 방이 다르면 물러나 되짚는다", async () => {
  // 끝 방의 이름과 출구는 입구와 같지만 북쪽과 남쪽에 다른 방이 있다.
  const r = at(end, { options: { strangeEnd: true } });
  const { rooms, lapRooms } = r.game;
  const last = rooms[lapRooms[end]];
  last.title = "잔디밭";
  for (const [dir, back] of [["북", "남"], ["남", "북"], ["서", "동"]]) {
    rooms["딴 방 " + dir] = { title: "딴 방", exits: { [back]: lapRooms[end] }, extra: [] };
    last.exits[dir] = "딴 방 " + dir;
  }
  const key = roomKey(r.game.key(lapRooms[end]));
  assert.equal(key, new Chart().keys[gate]);
  r.walk.state.keys[end] = r.learned.keys[end] = key;
  await r.home();
  assert.deepEqual(r.state.sent.slice(0, 6), ["봐", "북", "남", "남", "북", "동"]);
  assert.equal(r.state.at, "광장");
  // 물러난 이동은 확인된 연결로 남기지 않는다.
  assert(!r.learned.links.some(([from, dir]) => from === String(end) && dir !== "동"));
});

test("기록과 다른 방이 나오면 추측하지 않고 멈춘다", async () => {
  // 저장한 방과 처음부터 다르다.
  const moved = at(30);
  moved.state.at = moved.game.lapRooms[33];
  await assert.rejects(moved.home(), /기록과 다른 방/);
  assert.deepEqual(moved.state.sent, ["봐"]);
  // 이름과 출구가 같은 다른 방에 있으면 다음 방에서 알아채고 멈춘다.
  const { keys } = new Chart();
  assert.equal(keys[26], keys[35]);
  const twin = at(26);
  twin.state.at = twin.game.lapRooms[35];
  await assert.rejects(twin.home(), /기록과 다른 방|출구 없음/);
  assert(twin.state.sent.length <= 3, twin.state.sent.join(" "));
  // 다시 불러도 움직이지 않는다.
  twin.state.sent.length = 0;
  await assert.rejects(twin.home());
  assert.deepEqual(twin.state.sent, []);
});

test("응답을 못 받은 마지막 이동은 양쪽 방의 기록으로 가린다", async () => {
  for (let n = gate; n < 41; n++)
    for (const lost of ["sent", "stayed"]) {
      const r = at(n, { lost });
      const label = n + "번 " + lost;
      const { keys } = new Chart(r.learned);
      try {
        await r.home();
        assert.equal(r.state.at, "광장", label);
      } catch (error) {
        // 같은 방이 이어지고 갈림길까지 같을 때만 멈출 수 있다.
        assert.match(error.message, /가릴 수 없음/, label);
        assert.equal(keys[n], keys[n + 1], label);
      }
    }
  const stayed = at(50, { lost: "stayed" });
  await assert.rejects(stayed.home(), /결과 불명/);
  assert.deepEqual(stayed.state.sent, ["봐"]);
});

test("회차에서 기록과 다른 방이 나오면 직전 방으로 물러나고 그 뒤 기록을 지운다", async () => {
  const first = at(end);
  await first.home();
  const { learned } = first;
  learned.keys[50] = "없는 방/동 서/";

  const r = at(50, { learned });
  assert.equal(r.walk.state.strayed, true);
  await r.home();
  assert.equal(r.state.at, "광장");
  forget(learned, 50);
  assert.equal(knownTrail(learned).length, 50);
  assert(learned.links.every(([from, , to]) => !(from >= 50 || to >= 50)));
});
