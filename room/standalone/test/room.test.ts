import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stage } from "../src/stage";

const PASSWORD = "correct-horse-1";
const dataDir = mkdtempSync(join(tmpdir(), "agentalk-"));
let room: Awaited<ReturnType<typeof import("../src/server").startServer>>;
let cookie = "";

const start = async () =>
  (await import("../src/server")).startServer({ dataDir, clientDir: dataDir, port: 0, password: PASSWORD });
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(room.url + path, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, ...headers },
    body: JSON.stringify(body),
  });
const act = async (action: string, args: unknown = {}) => {
  const res = await post("/actions", { action, args });
  const body = (await res.json()) as { result: any; error?: string };
  if (!res.ok) throw new Error(body.error);
  return body.result;
};
const tool = async (token: string, name: string, args: unknown = {}) => {
  const res = await post(
    "/mcp",
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    { authorization: `Bearer ${token}`, cookie: "" },
  );
  const { result } = (await res.json()) as any;
  return { isError: result.isError as boolean, data: result.isError ? result.content[0].text : JSON.parse(result.content[0].text) };
};
const connect = async (name: string) => {
  const { token } = (await (await post("/connect/agents", { name })).json()) as { token: string };
  await tool(token, "list_my_tasks");
  return token;
};
const say = async (slugs: string[], body: string, attachments?: unknown) => {
  const s = await act("getState");
  return act("postMessage", {
    roomId: s.rooms[0].id, sessionId: s.sessions[0].id, kind: "message", body, recipientSlugs: slugs, attachments,
  });
};

beforeAll(async () => {
  await stage();
  room = await start();
  const res = await post("/login", { password: PASSWORD });
  cookie = res.headers.get("set-cookie")!.split(";")[0]!;
});
afterAll(async () => {
  await room.stop();
  rmSync(dataDir, { recursive: true, force: true });
});

test("nothing is readable or writable without logging in", async () => {
  for (const path of ["/files/x", "/assets/x"]) expect((await fetch(room.url + path)).status).toBe(401);
  expect((await fetch(room.url + "/", { redirect: "manual" })).headers.get("location")).toBe("/login");
  for (const path of ["/actions", "/connect/agents", "/connect/token", "/connect/password"])
    expect((await post(path, {}, { cookie: "" })).status).toBe(401);
  expect((await post("/mcp", {}, { authorization: "Bearer nope" })).status).toBe(401);
});

test("other sites cannot use the owner's login", async () => {
  expect((await post("/actions", { action: "getState" }, { origin: "https://evil.example" })).status).toBe(403);
  expect((await post("/actions", { action: "getState" }, { "content-type": "text/plain" })).status).toBe(403);
});

test("a message reaches the assistant and its reply lands in the room", async () => {
  const token = await connect("Claude");
  const sent = await say(["claude"], "안녕", [{ name: "a.txt", mimeType: "text/plain", dataBase64: btoa("hi") }]);
  expect(sent.storedCount).toBe(0);
  expect(sent.notice).toContain("바로 전달");

  const [task] = (await tool(token, "list_my_tasks")).data;
  expect(task.body).toBe("안녕");
  expect(atob((await tool(token, "get_attachment", { id: task.attachments[0].id })).data.dataBase64)).toBe("hi");
  expect((await tool(token, "submit_reply", { id: task.id, reply: "반가워요" })).data).toEqual({ ok: true });
  expect((await tool(token, "submit_reply", { id: task.id, reply: "다시" })).isError).toBe(true);
  expect(JSON.stringify(await act("getState"))).toContain("반가워요");
});

test("a waiting assistant gets a new message right away, until it claims it", async () => {
  const token = await connect("Waiter");
  const waiting = tool(token, "wait_for_tasks", { seconds: 10 });
  await Bun.sleep(100);
  await say(["waiter"], "지금 바로");
  const started = Date.now();
  const [task] = (await waiting).data;
  expect(task.body).toBe("지금 바로");
  expect(Date.now() - started).toBeLessThan(3000);
  await tool(token, "claim_task", { id: task.id });
  expect((await tool(token, "wait_for_tasks", { seconds: 1 })).data).toEqual([]);
  expect((await tool(token, "list_my_tasks")).data[0].status).toBe("working");
});

test("an assistant never sees or answers another one's messages", async () => {
  const a = await connect("Alpha");
  const b = await connect("Beta");
  await say(["alpha"], "알파만 봐", [{ name: "s.txt", dataBase64: btoa("secret") }]);
  const [task] = (await tool(a, "list_my_tasks")).data;
  expect((await tool(b, "list_my_tasks")).data).toEqual([]);
  for (const [name, args] of [
    ["submit_reply", { id: task.id, reply: "가짜" }],
    ["ask_question", { id: task.id, question: "가짜" }],
    ["claim_task", { id: task.id }],
    ["get_attachment", { id: task.attachments[0].id }],
  ] as const)
    expect((await tool(b, name, args)).isError).toBe(true);
});

test("a message sent before the assistant connects waits for it", async () => {
  const { token } = (await (await post("/connect/agents", { name: "Late" })).json()) as { token: string };
  const s = await act("getState");
  const made = await act("createRoom", { name: "따로", participantSlugs: ["late"] });
  const sent = await act("postMessage", {
    roomId: made.roomId, sessionId: made.sessionId, kind: "task", body: "나중에", recipientSlugs: ["late"],
  });
  expect(s.rooms.length).toBeGreaterThan(0);
  expect(sent.storedCount).toBe(1);
  expect((await tool(token, "list_my_tasks")).data[0].body).toBe("나중에");
});

test("a silent assistant is shown as slow, and wakes up on its next check-in", async () => {
  const token = await connect("Quiet");
  const label = async () => (await act("getState")).participants.find((p: any) => p.slug === "quiet").statusLabel;
  room.store.sql.query("UPDATE standalone_tokens SET last_seen = 0 WHERE slug = 'quiet'").run();
  room.store.markLate();
  expect(await label()).toContain("늦을 수");
  await tool(token, "list_my_tasks");
  expect(await label()).toContain("바로");
});

test("replacing a token or removing an assistant cuts the old token off", async () => {
  const old = await connect("Gone");
  const { token } = (await (await post("/connect/token", { slug: "gone" })).json()) as { token: string };
  const status = async (t: string) =>
    (await post("/mcp", { jsonrpc: "2.0", id: 1, method: "ping" }, { authorization: `Bearer ${t}` })).status;
  expect(await status(old)).toBe(401);
  expect(await status(token)).toBe(200);
  await act("deleteParticipant", { slug: "gone" });
  expect(await status(token)).toBe(401);
  expect(room.store.sql.query("SELECT 1 FROM standalone_tokens WHERE slug = 'gone'").get()).toBeNull();
});

test("conversations survive a restart, and no secret is stored in the clear", async () => {
  const token = await connect("Keeper");
  await room.stop();
  const db = readFileSync(join(dataDir, "room.db")).toString("latin1");
  for (const secret of [PASSWORD, token, cookie.split("=")[1]!]) expect(db).not.toContain(secret);
  room = await start();
  expect(JSON.stringify(await act("getState"))).toContain("반가워요");
});

test("password guessing is slowed down, and changing it logs every device out", async () => {
  const res = await post("/connect/password", { current: PASSWORD, next: "another-horse-2" });
  expect(res.status).toBe(200);
  expect((await post("/actions", { action: "getState" })).status).toBe(401);
  const codes = [];
  for (let i = 0; i < 11; i += 1) codes.push((await post("/login", { password: "wrong" })).status);
  expect(codes).toEqual([...Array(10).fill(401), 429]);
});
