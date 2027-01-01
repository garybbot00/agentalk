CREATE TABLE design_settings (
  id INTEGER PRIMARY KEY,
  variant TEXT NOT NULL DEFAULT 'radio',
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE owner_profile (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '사용자',
  status_message TEXT NOT NULL DEFAULT '',
  image_blob_key TEXT,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE participants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  role TEXT NOT NULL,
  status TEXT NOT NULL,
  status_label TEXT NOT NULL,
  next_step TEXT NOT NULL,
  color TEXT NOT NULL,
  platform_type TEXT NOT NULL DEFAULT 'manual',
  connection_target TEXT NOT NULL DEFAULT '',
  auth_type TEXT NOT NULL DEFAULT 'none',
  secret_ref TEXT NOT NULL DEFAULT '',
  connection_notes TEXT NOT NULL DEFAULT '',
  last_tested_at INTEGER,
  last_test_status TEXT NOT NULL DEFAULT 'not_tested',
  last_test_message TEXT NOT NULL DEFAULT '',
  image_blob_key TEXT,
  sort INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE computers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '미확인',
  spec TEXT NOT NULL,
  agent_label TEXT NOT NULL,
  status TEXT NOT NULL,
  status_label TEXT NOT NULL,
  gateway_status TEXT NOT NULL DEFAULT 'unknown',
  gateway_label TEXT NOT NULL DEFAULT '게이트웨이 등록 확인 필요',
  next_step TEXT NOT NULL,
  sort INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  image_blob_key TEXT,
  is_all INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE room_participants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id INTEGER NOT NULL,
  participant_slug TEXT NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX room_participants_room_slug
  ON room_participants (room_id, participant_slug);
--> statement-breakpoint
CREATE TABLE sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_opened_at INTEGER
);
--> statement-breakpoint
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  room_id INTEGER,
  session_id INTEGER,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id INTEGER,
  delivery_id INTEGER,
  blob_key TEXT NOT NULL,
  name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id INTEGER NOT NULL,
  participant_slug TEXT NOT NULL,
  state TEXT NOT NULL,
  reply_text TEXT,
  reply_source TEXT,
  replied_at INTEGER,
  read_at INTEGER,
  nudge_count INTEGER NOT NULL DEFAULT 0,
  last_nudged_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
