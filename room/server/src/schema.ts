import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const designSettings = sqliteTable("design_settings", {
  id: integer("id").primaryKey(),
  variant: text("variant", { enum: ["radio", "slip", "night"] })
    .notNull()
    .default("radio"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// 방 주인 프로필이에요. 행은 id=1 하나만 쓰고, 없으면 기본 이름
// '사용자'와 기본 그림으로 보여 줘요.
export const ownerProfile = sqliteTable("owner_profile", {
  id: integer("id").primaryKey(),
  name: text("name").notNull().default("사용자"),
  statusMessage: text("status_message").notNull().default(""),
  imageBlobKey: text("image_blob_key"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const participants = sqliteTable("participants", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  role: text("role").notNull(),
  status: text("status", {
    enum: ["connected", "relay_waiting", "local_waiting", "not_connected"],
  }).notNull(),
  statusLabel: text("status_label").notNull(),
  nextStep: text("next_step").notNull(),
  color: text("color").notNull(),
  // 플랫폼 연결 정보예요. 비밀값 자체는 저장하지 않고, 호스트 비밀
  // 저장소에 둔 비밀값의 이름(secret_ref)만 적어요.
  platformType: text("platform_type", {
    enum: ["host", "official_api", "mcp", "cli", "gateway", "spreadsheet", "manual"],
  })
    .notNull()
    .default("manual"),
  connectionTarget: text("connection_target").notNull().default(""),
  authType: text("auth_type", {
    enum: ["none", "api_key", "oauth", "bearer", "basic", "custom"],
  })
    .notNull()
    .default("none"),
  secretRef: text("secret_ref").notNull().default(""),
  connectionNotes: text("connection_notes").notNull().default(""),
  lastTestedAt: integer("last_tested_at", { mode: "timestamp_ms" }),
  lastTestStatus: text("last_test_status", {
    enum: ["not_tested", "passed", "reachable_auth_needed", "needs_manual_check", "failed"],
  })
    .notNull()
    .default("not_tested"),
  lastTestMessage: text("last_test_message").notNull().default(""),
  // 사용자님이 직접 올린 프로필 사진. 없으면 기본 그림을 써요.
  imageBlobKey: text("image_blob_key"),
  sort: integer("sort").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const computers = sqliteTable("computers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  location: text("location").notNull().default("미확인"),
  spec: text("spec").notNull(),
  agentLabel: text("agent_label").notNull(),
  status: text("status", { enum: ["connected", "waiting", "unknown"] }).notNull(),
  statusLabel: text("status_label").notNull(),
  gatewayStatus: text("gateway_status", {
    enum: ["registered", "unknown", "not_registered"],
  })
    .notNull()
    .default("unknown"),
  gatewayLabel: text("gateway_label").notNull().default("게이트웨이 등록 확인 필요"),
  nextStep: text("next_step").notNull(),
  sort: integer("sort").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const rooms = sqliteTable("rooms", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  // 사용자님이 직접 올린 방 사진. 없으면 참여자 사진으로 만든 기본 그림을 써요.
  imageBlobKey: text("image_blob_key"),
  isAll: integer("is_all", { mode: "boolean" }).notNull().default(false),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const roomParticipants = sqliteTable(
  "room_participants",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    roomId: integer("room_id").notNull(),
    participantSlug: text("participant_slug").notNull(),
  },
  (t) => [uniqueIndex("room_participants_room_slug").on(t.roomId, t.participantSlug)],
);

export const sessions = sqliteTable("sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  roomId: integer("room_id").notNull(),
  name: text("name").notNull(),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  lastOpenedAt: integer("last_opened_at", { mode: "timestamp_ms" }),
});

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // "system"은 초대·내보내기 같은 방 안내문이에요. 누구의 말도 아니라
  // 가운데 안내로만 표시되고, 전달 건이 붙지 않아요.
  kind: text("kind", { enum: ["message", "task", "system"] }).notNull(),
  body: text("body").notNull(),
  roomId: integer("room_id"),
  sessionId: integer("session_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// 주고받는 첨부 파일(사진·동영상·작업물)이에요. 사용자님이 보낸 파일은
// message_id에, 직원 답에 붙은 파일은 delivery_id에 매달리고, 실제
// 바이트는 ctx.blobs에 보관해요.
export const attachments = sqliteTable("attachments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  messageId: integer("message_id"),
  deliveryId: integer("delivery_id"),
  blobKey: text("blob_key").notNull(),
  name: text("name").notNull(),
  mimeType: text("mime_type").notNull(),
  size: integer("size").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const deliveries = sqliteTable("deliveries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  messageId: integer("message_id").notNull(),
  participantSlug: text("participant_slug").notNull(),
  state: text("state", {
    enum: ["sent_working", "stored_waiting", "replied", "done", "canceled"],
  }).notNull(),
  replyText: text("reply_text"),
  replySource: text("reply_source", { enum: ["agent", "recorded"] }),
  // 답이 도착한 시각. 완료·취소로 updated_at이 바뀌어도 대화 순서가 흔들리지 않게 따로 둔다.
  repliedAt: integer("replied_at", { mode: "timestamp_ms" }),
  readAt: integer("read_at", { mode: "timestamp_ms" }),
  // 오래 기다리는 일을 다시 재촉한 횟수와 마지막 재촉 시각이에요.
  // 재촉을 남발하지 않게 서버에서 간격을 두고, 화면에도 몇 번 재촉했는지 보여 줘요.
  nudgeCount: integer("nudge_count").notNull().default(0),
  lastNudgedAt: integer("last_nudged_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
