import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import http from "node:http";
import iconv from "iconv-lite";
import { createApp } from "../src/server";

const requestWithHost = (
  url: string,
  host: string,
  body?: unknown,
  origin?: string,
) =>
  new Promise<{ status: number; text: string }>((resolve, reject) => {
    const request = http.request(
      url,
      {
        method: body === undefined ? "GET" : "POST",
        headers: {
          Host: host,
          "Content-Type": "application/json",
          "X-Iyagi-Request": "1",
          ...(origin ? { Origin: origin } : {}),
        },
      },
      (response) => {
        let text = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          text += chunk;
        });
        response.on("end", () =>
          resolve({ status: response.statusCode!, text }),
        );
      },
    );
    request.on("error", reject);
    request.end(body === undefined ? undefined : JSON.stringify(body));
  });

test("자동 접속은 로그인 전 끊김과 시간 초과를 재시도하며 로그인 성공·거부와 수동 끊기를 존중한다", async (t) => {
  let flow = "drop";
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (callback: () => void, delay?: number) =>
    schedule(callback, flow === "timeout" && delay === 20_000 ? 600 : delay));
  const listen = (server: net.Server, port = 0) =>
    new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", resolve);
    });
  const close = (server: net.Server) =>
    new Promise<void>((resolve) => server.close(() => resolve()));
  let gameSocket: net.Socket | undefined;
  let signedIn = false;
  const mud = net.createServer((socket) => {
    gameSocket = socket;
    if (flow === "drop") return socket.end();
    if (flow === "timeout") return;
    let buffer = "";
    const lines: string[] = [];
    socket.write(iconv.encode("이름을 입력하세요: ", "cp949"));
    socket.on("data", (chunk) => {
      buffer += typeof chunk === "string" ? chunk : iconv.decode(chunk, "cp949");
      let end: number;
      while ((end = buffer.indexOf("\r\n")) >= 0) {
        lines.push(buffer.slice(0, end));
        buffer = buffer.slice(end + 2);
        if (lines.length === 1) socket.write(iconv.encode("암호를 입력하세요: ", "cp949"));
        if (lines.length === 2)
          socket.write(iconv.encode(flow === "reject" ? "암호가 틀렸습니다." : "[리턴을 누르세요]", "cp949"));
        if (lines.length === 4)
          signedIn = lines.join("/") === "영문학과/fixture//광장";
      }
    });
  });
  await listen(mud);
  const port = (mud.address() as net.AddressInfo).port;
  await close(mud);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "iyagi-cold-"));
  const start = async () => {
    const app = createApp({
      dataDir, workerPath: "unused", publicDir: path.resolve(__dirname, "../public"),
      host: "127.0.0.1", port,
    });
    await listen(app.server);
    return app;
  };
  let app = await start();
  const request = (route: string, body?: unknown) => {
    const host = `127.0.0.1:${(app.server.address() as net.AddressInfo).port}`;
    return requestWithHost(`http://${host}/api/characters${route}`, host, body);
  };
  const until = async (check: () => boolean) => {
    const deadline = Date.now() + 5000;
    while (!check()) {
      if (Date.now() >= deadline) throw Error("접속 상태 변경 시간 초과");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };
  const englishCharacter = () => app.manager.list().find((c) => c.name === "영문학과")!;
  const offline = () => !englishCharacter().connected && !englishCharacter().connecting;
  try {
    const add = async (name: string) => {
      const response = await request("", { name, password: "fixture" });
      assert.equal(response.status, 201);
      return "/" + JSON.parse(response.text).character.id;
    };
    const english = await add("영문학과");
    const other = await add("심리학과");
    assert.equal((await request(other + "/connect-cold", {})).status, 409);
    const before = JSON.parse((await request(english + "/output")).text).character;
    assert.equal(before.connectionGeneration, 0);
    assert.equal(before.coldConnectAvailable, true);
    assert.equal((await request(english + "/disconnect", {})).status, 200);
    assert.equal((await request(english + "/connect-cold", {})).status, 409);

    await app.close();
    app = await start();
    assert.equal((await request(english + "/connect-cold", {})).status, 200);
    await until(offline);
    const failed = englishCharacter();
    assert.equal(failed.connectionGeneration, 1);
    assert.equal(failed.coldConnectAvailable, true);
    await listen(mud, port);
    assert.equal((await request(english + "/connect-cold", {})).status, 200);
    await until(offline);
    assert.equal(englishCharacter().coldConnectAvailable, true);
    flow = "timeout";
    assert.equal((await request(english + "/connect-cold", {})).status, 200);
    await until(() => englishCharacter().connected);
    assert.equal((await request(english + "/connect-cold", {})).status, 409);
    await until(offline);
    assert.equal(englishCharacter().coldConnectAvailable, true);

    flow = "login";
    assert.equal((await request(english + "/connect-cold", {})).status, 200);
    await until(() => signedIn && englishCharacter().loginState === "ready");
    assert.equal((await request(english + "/connect-cold", {})).status, 409);
    gameSocket!.end();
    await until(offline);
    const connectedThenClosed = englishCharacter();
    assert.equal(connectedThenClosed.connectionGeneration, 4);
    assert.equal(connectedThenClosed.coldConnectAvailable, false);
    assert.equal((await request(english + "/connect-cold", {})).status, 409);

    await app.close();
    app = await start();
    flow = "reject";
    assert.equal((await request(english + "/connect-cold", {})).status, 200);
    await until(() => englishCharacter().loginState === "failed");
    assert.equal(englishCharacter().coldConnectRejected, true);
    gameSocket!.end();
    await until(offline);
    assert.equal(englishCharacter().coldConnectRejected, true);
    assert.equal((await request(english + "/connect-cold", {})).status, 409);

    await app.close();
    app = await start();
    flow = "timeout";
    assert.equal((await request(english + "/connect-cold", {})).status, 200);
    await until(() => englishCharacter().connected);
    assert.equal((await request(english + "/disconnect", {})).status, 200);
    await until(offline);
    assert.equal((await request(english + "/connect-cold", {})).status, 409);
  } finally {
    await app.close();
    gameSocket?.destroy();
    if (mud.listening) await close(mud);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("텍스트 화면 도움말을 UTF-8 Markdown으로 제공한다", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "iyagi-help-"));
  const app = createApp({
    dataDir,
    workerPath: "unused",
    publicDir: path.resolve(__dirname, "../public"),
  });
  try {
    await new Promise<void>((resolve) =>
      app.server.listen(0, "127.0.0.1", resolve),
    );
    const port = (app.server.address() as net.AddressInfo).port;
    const response = await fetch(`http://127.0.0.1:${port}/tip.md`);
    assert.equal(response.status, 200);
    assert.match(
      response.headers.get("content-type") ?? "",
      /^text\/markdown; charset=utf-8$/,
    );
    const guide = await response.text();
    assert.match(guide, /^# 캐릭터 육성 팁/m);
    assert.match(guide, /정령계레벨 100정도부터/);
  } finally {
    await app.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("HTTP API는 암호를 반환하지 않고 외부 Origin과 잘못된 요청을 거부한다", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "iyagi-http-"));
  const app = createApp({
    dataDir,
    workerPath: "unused",
    publicDir: path.resolve(__dirname, "../public"),
  });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(app.server.address() as net.AddressInfo).port}`;
  const post = (
    url: string,
    body: unknown,
    headers: Record<string, string> = {},
  ) =>
    fetch(base + url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Iyagi-Request": "1",
        ...headers,
      },
      body: JSON.stringify(body),
    });
  try {
    assert.equal(
      (
        await post(
          "/api/characters",
          { name: "테스트", password: "super-secret" },
          { Origin: "https://evil.example" },
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(base + "/api/characters", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await post("/api/characters", {
          name: "테스트",
          password: "super-secret",
        })
      ).status,
      201,
    );
    const list = await (await fetch(base + "/api/characters")).text();
    assert.ok(!list.includes("super-secret"));
    assert.ok(!list.includes('"password"'));
    const character = JSON.parse(list).characters[0];
    assert.equal(character.name, "테스트");
    assert.equal(
      (await post("/api/characters", { name: "테스트", password: "duplicate" }))
        .status,
      400,
    );
    assert.equal(
      (await post(`/api/characters/${character.id}/run`, {})).status,
      400,
    );
    assert.equal(
      (await post(`/api/characters/${character.id}/unknown`, {})).status,
      404,
    );
    assert.equal(
      (
        await fetch(base + "/api/characters", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Iyagi-Request": "1",
          },
          body: "{broken",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await fetch(base + "/api/characters", {
          headers: { Origin: "https://evil.example" },
        })
      ).status,
      403,
    );
    assert.equal((await fetch(base + "/health")).status, 200);
  } finally {
    await app.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("LAN 주소는 명시적으로 허용하고 같은 Origin의 API 요청만 처리한다", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "iyagi-lan-"));
  const app = createApp({
    dataDir,
    workerPath: "unused",
    publicDir: path.resolve(__dirname, "../public"),
    allowedHosts: ["192.168.50.7", "MUD-PC"],
  });
  await new Promise<void>((resolve) =>
    app.server.listen(0, "127.0.0.1", resolve),
  );
  const port = (app.server.address() as net.AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  const lanHost = `192.168.50.7:${port}`;
  const request = (host: string, origin?: string) =>
    requestWithHost(
      base + "/api/characters",
      host,
      { name: "LAN검증", password: "synthetic-password" },
      origin,
    );
  try {
    assert.equal((await requestWithHost(base + "/", lanHost)).status, 200);
    assert.equal(
      (await requestWithHost(base + "/health", `mud-pc:${port}`)).status,
      200,
    );
    assert.equal(
      (await request(lanHost, "http://outside.example")).status,
      403,
    );
    assert.equal((await request(`192.168.50.8:${port}`)).status, 403);
    assert.equal((await request(`outside.example:${port}`)).status, 403);
    assert.equal(
      (await request(`192.168.50.7.outside.example:${port}`)).status,
      403,
    );
    assert.equal((await request(lanHost, `http://${lanHost}`)).status, 201);
    const response = await requestWithHost(base + "/api/characters", lanHost);
    const { characters } = JSON.parse(response.text);
    assert.equal(characters[0].name, "LAN검증");
    assert.ok(!JSON.stringify(characters).includes("synthetic-password"));
    assert.equal((await fetch(base + "/health")).status, 200);
  } finally {
    await app.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("기본 설정은 LAN Host와 비정상 Host를 거부한다", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "iyagi-local-host-"));
  const app = createApp({
    dataDir,
    workerPath: "unused",
    publicDir: path.resolve(__dirname, "../public"),
  });
  await new Promise<void>((resolve) =>
    app.server.listen(0, "127.0.0.1", resolve),
  );
  const base = `http://127.0.0.1:${(app.server.address() as net.AddressInfo).port}`;
  try {
    for (const host of [
      "192.168.50.7:3000",
      "localhost.outside.example",
      "user@localhost",
      "localhost/path",
    ]) {
      assert.equal((await requestWithHost(base + "/health", host)).status, 403);
    }
  } finally {
    await app.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test(
  "HTTP 관찰 없이 Worker가 계속 실행되고 재접속 후 출력과 입력 대기를 복구한다",
  { timeout: 12000 },
  async () => {
    let sent = 0;
    const sockets = new Set<net.Socket>();
    const mud = net.createServer((socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      const decoder = iconv.getDecoder("cp949");
      let buffer = "";
      socket.on("data", (bytes) => {
        buffer += decoder.write(
          Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes),
        );
        let end: number;
        while ((end = buffer.indexOf("\r\n")) >= 0) {
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          if (line === "계속") sent++;
        }
        socket.write(iconv.encode("응답\r\n", "cp949"));
      });
    });
    await new Promise<void>((r) => mud.listen(0, "127.0.0.1", r));
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "iyagi-detach-"));
    const app = createApp({
      dataDir,
      workerPath: path.resolve(__dirname, "../dist/script-worker.cjs"),
      publicDir: path.resolve(__dirname, "../public"),
      host: "127.0.0.1",
      port: (mud.address() as net.AddressInfo).port,
    });
    await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(app.server.address() as net.AddressInfo).port}`;
    const request = async (url: string, body: unknown) => {
      const response = await fetch(base + url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Iyagi-Request": "1" },
        body: JSON.stringify(body),
      });
      assert.ok(response.ok, await response.clone().text());
      return response.json();
    };
    const until = async (check: () => boolean) => {
      const deadline = Date.now() + 5000;
      while (!check()) {
        if (Date.now() > deadline) throw Error("상태 변경 시간 초과");
        await new Promise((r) => setTimeout(r, 20));
      }
    };
    try {
      const { character } = await request("/api/characters", {
        name: "계속실행",
        password: "private-pass",
      });
      const route = `/api/characters/${character.id}`;
      await request(route + "/connect", {});
      await until(() => app.manager.list()[0].connected);
      await request(route + "/confirm-login", {});
      const source = '여기부터(){맴돌이(1){보내기("계속|");지연(5);}}';
      await request(route + "/script", {
        name: "loop.scs",
        data: Buffer.from(source).toString("base64"),
        headers: [],
      });
      assert.equal(app.manager.list()[0].loginState, "waiting-return");
      assert.throws(() => app.manager.run(character.id), /로그인/);
      for (const socket of sockets)
        socket.write(iconv.encode("[리턴을 누르세요]", "cp949"));
      await until(() => app.manager.list()[0].loginState === "ready");
      await request(route + "/run", {});
      await until(() => sent >= 2);
      const before = sent;
      // No HTTP requests or subscriptions during these three transmissions.
      await until(() => sent >= before + 3);
      const output = await (await fetch(base + route + "/output")).json();
      assert.equal(output.character.scriptState, "running");
      const { scriptToken } = await request(route + "/stop", {
        scriptToken: output.character.scriptToken,
      });
      assert.equal(typeof scriptToken, "string");
      const manual = await request(route + "/stop", {});
      assert.notEqual(manual.scriptToken, scriptToken);
      for (const action of ["run", "stop", "send"]) {
        await assert.rejects(request(route + "/" + action, { scriptToken, text: "봐" }), /혼잣말 상태 변경/);
      }
      assert.equal(app.manager.list()[0].scriptState, "stopped");
      assert.ok(output.text.length > 0);
      const inputSource = "여기부터(){글월 a;글월받기(0,0,a,20);글월쓰기(a);}";
      await request(route + "/script", {
        name: "input.scs",
        data: Buffer.from(inputSource).toString("base64"),
        headers: [],
      });
      await request(route + "/run", {});
      await until(() => !!app.manager.list()[0].pendingInput);
      const waiting = await (await fetch(base + route + "/output")).json();
      assert.equal(waiting.character.pendingInput.prompt, "혼잣말 입력");
      await request(route + "/answer", {
        id: waiting.character.pendingInput.id,
        text: "입력완료",
      });
      await until(() => app.manager.list()[0].scriptState === "completed");
      assert.match(
        (await (await fetch(base + route + "/output")).json()).text,
        /입력완료/,
      );
    } finally {
      await app.close();
      sockets.forEach((s) => s.destroy());
      await new Promise<void>((r) => mud.close(() => r()));
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  },
);
