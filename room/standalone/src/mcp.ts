// The address every assistant connects to. Each one signs in with its own
// token and only ever sees messages addressed to it.
import { readFileSync } from "node:fs";
import { Actions } from "../.build/server/src/actions";
import type { Store } from "./store";

type Json = Record<string, unknown>;
type Task = {
  id: number;
  claimed: number;
  kind: string;
  body: string;
  room: string | null;
  session: string | null;
  messageId: number;
  createdAt: number;
};
type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

const str = { type: "string" };
const TOOLS = [
  { name: "list_my_tasks", description: "나에게 온, 아직 답하지 않은 메시지와 작업을 봅니다.", props: {}, required: [] },
  {
    name: "wait_for_tasks",
    description: "새 메시지나 작업이 올 때까지 최대 50초 기다립니다. 반복해서 부르면 바로 답할 수 있습니다.",
    props: { seconds: { type: "number", description: "기다릴 시간(초), 최대 50" } },
    required: [],
  },
  { name: "claim_task", description: "작업을 시작했다고 알립니다.", props: { id: str }, required: ["id"] },
  {
    name: "submit_reply",
    description: "답을 대화방에 남깁니다. 한 건에 한 번만 남길 수 있습니다.",
    props: {
      id: str,
      reply: { type: "string", description: "답 내용, 최대 8000자" },
      files: {
        type: "array",
        description: "함께 보낼 파일, 최대 5개",
        items: {
          type: "object",
          properties: { name: str, mimeType: str, dataBase64: str },
          required: ["name", "dataBase64"],
        },
      },
    },
    required: ["id", "reply"],
  },
  {
    name: "ask_question",
    description: "작업을 하기 전에 주인에게 물어볼 것을 답으로 남깁니다.",
    props: { id: str, question: str },
    required: ["id", "question"],
  },
  {
    name: "get_attachment",
    description: "나에게 온 메시지의 첨부 파일을 받습니다.",
    props: { id: { type: "string", description: "list_my_tasks에 나온 첨부 파일 id" } },
    required: ["id"],
  },
].map(({ name, description, props, required }) => ({
  name,
  description,
  inputSchema: { type: "object", properties: props, required },
}));

const OPEN = "d.state IN ('stored_waiting', 'sent_working')";

function openTasks(store: Store, slug: string) {
  const rows = store.sql
    .query(
      `SELECT d.id, c.delivery_id IS NOT NULL AS claimed, d.created_at AS createdAt, m.id AS messageId, m.kind, m.body, r.name AS room, s.name AS session
       FROM deliveries d JOIN messages m ON m.id = d.message_id
       LEFT JOIN standalone_claims c ON c.delivery_id = d.id
       LEFT JOIN rooms r ON r.id = m.room_id LEFT JOIN sessions s ON s.id = m.session_id
       WHERE d.participant_slug = ? AND ${OPEN} ORDER BY d.id LIMIT 50`,
    )
    .all(slug) as Task[];
  return rows.map((t) => ({
    id: String(t.id),
    kind: t.kind,
    status: t.claimed ? "working" : "waiting",
    room: t.room,
    session: t.session,
    body: t.body,
    createdAt: new Date(t.createdAt).toISOString(),
    attachments: (
      store.sql
        .query("SELECT id, name, mime_type AS mimeType, size FROM attachments WHERE message_id = ?")
        .all(t.messageId) as { id: number; name: string; mimeType: string; size: number }[]
    ).map((a) => ({ ...a, id: String(a.id) })),
  }));
}

async function callTool(store: Store, slug: string, name: string, args: Json): Promise<Content[]> {
  const text = (value: unknown): Content[] => [{ type: "text", text: JSON.stringify(value) }];
  const reply = async (replyText: unknown, files?: unknown) => {
    const id = Number(args.id);
    const mine = store.sql
      .query(`SELECT 1 FROM deliveries d WHERE d.id = ? AND d.participant_slug = ? AND ${OPEN}`)
      .get(id, slug);
    if (!mine) throw new Error("답을 기다리는 작업 중에 그 id가 없어요.");
    const parsed = Actions.recordAgentReply.request.safeParse({ deliveryId: id, replyText, attachments: files });
    if (!parsed.success) throw new Error("답은 1~8000자, 파일은 최대 5개로 보내 주세요.");
    return text(await Actions.recordAgentReply.handler(store.ctx(), parsed.data));
  };
  switch (name) {
    case "list_my_tasks":
      return text(openTasks(store, slug));
    case "wait_for_tasks": {
      const seconds = Math.min(50, Math.max(1, Number(args.seconds) || 50));
      const until = Date.now() + seconds * 1000;
      for (;;) {
        const waiting = openTasks(store, slug).filter((t) => t.status === "waiting");
        if (waiting.length > 0 || Date.now() >= until) return text(waiting);
        await Bun.sleep(Math.min(1000, Math.max(0, until - Date.now())));
      }
    }
    case "claim_task": {
      const done = store.sql
        .query(
          `UPDATE deliveries SET state = 'sent_working', updated_at = ?
           WHERE id = ? AND participant_slug = ? AND state IN ('stored_waiting', 'sent_working') RETURNING id`,
        )
        .get(Date.now(), Number(args.id), slug);
      if (!done) throw new Error("답을 기다리는 작업 중에 그 id가 없어요.");
      // The room marks a message as working as soon as it is sent, so the
      // assistant's own claim is kept apart.
      store.sql.query("INSERT OR IGNORE INTO standalone_claims VALUES (?)").run(Number(args.id));
      return text({ ok: true });
    }
    case "submit_reply":
      return reply(args.reply, args.files);
    case "ask_question":
      return reply(args.question);
    case "get_attachment": {
      const a = store.sql
        .query(
          `SELECT a.blob_key AS key, a.name, a.mime_type AS mimeType FROM attachments a
           JOIN deliveries d ON d.message_id = a.message_id WHERE a.id = ? AND d.participant_slug = ?`,
        )
        .get(Number(args.id), slug) as { key: string; name: string; mimeType: string } | null;
      const blob = a && store.blob(a.key);
      if (!a || !blob) throw new Error("그 첨부 파일을 찾지 못했어요.");
      const data = readFileSync(blob.path).toString("base64");
      return a.mimeType.startsWith("image/")
        ? [{ type: "image", data, mimeType: a.mimeType }]
        : text({ name: a.name, mimeType: a.mimeType, dataBase64: data });
    }
    default:
      throw new Error(`없는 도구예요: ${name}`);
  }
}

export async function handleMcp(store: Store, slug: string, msg: Json): Promise<Json | null> {
  const { id, method } = msg;
  const params = (msg.params ?? {}) as Json;
  if (id === undefined) return null; // notification
  const ok = (result: unknown): Json => ({ jsonrpc: "2.0", id, result });
  store.checkIn(slug);
  switch (method) {
    case "initialize":
      return ok({
        protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "agentalk", version: "0.1.0" },
        instructions:
          "대화방 주인이 보낸 메시지에 답하는 작업함입니다. list_my_tasks로 온 것을 보고, 오래 걸리면 claim_task로 시작을 알린 뒤 submit_reply로 답하세요. 물어볼 것이 있으면 ask_question을 쓰세요. 계속 켜져 있을 수 있으면 wait_for_tasks를 반복하세요.",
      });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS });
    case "tools/call":
      try {
        return ok({
          content: await callTool(store, slug, String(params.name), (params.arguments ?? {}) as Json),
          isError: false,
        });
      } catch (e) {
        return ok({ content: [{ type: "text", text: e instanceof Error ? e.message : "처리하지 못했어요." }], isError: true });
      }
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${String(method)}` } };
  }
}
