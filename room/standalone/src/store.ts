// Everything the room keeps: SQLite for data, a folder for files.
import { Database } from "bun:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import * as schema from "../.build/server/src/schema";
import type { Ctx, Viewer } from "../.build/sdk/index";

const SESSION_MS = 90 * 24 * 3600_000;
export const ANSWERS_SOON_MS = 10 * 60_000;
const LABEL_NEW = "연결 대기 · 연결 문장을 붙여넣어 주세요";
const LABEL_SOON = "연결됨 · 바로 답해요";
const LABEL_LATE = "연결됨 · 답이 늦을 수 있어요";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const secret = () => randomBytes(32).toString("base64url");

export type Store = Awaited<ReturnType<typeof openStore>>;

export async function openStore(dir: string, givenPassword?: string) {
  const blobDir = join(dir, "blobs");
  mkdirSync(blobDir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const file = join(dir, "room.db");
  const sql = new Database(file, { create: true });
  chmodSync(file, 0o600);
  sql.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  const version = (sql.query("PRAGMA user_version").get() as { user_version: number }).user_version;
  if (version < 1) {
    const ddl = readFileSync(join(import.meta.dir, "../../drizzle/0001_initial.sql"), "utf8");
    sql.transaction(() => {
      for (const part of ddl.split("--> statement-breakpoint")) if (part.trim()) sql.exec(part);
      sql.exec(`
        CREATE TABLE standalone_blobs (key TEXT PRIMARY KEY, content_type TEXT NOT NULL);
        CREATE TABLE standalone_logins (hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
        CREATE TABLE standalone_tokens (slug TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, last_seen INTEGER);
        CREATE TABLE standalone_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE standalone_claims (delivery_id INTEGER PRIMARY KEY);
        CREATE TRIGGER standalone_forget_token AFTER DELETE ON participants
          BEGIN DELETE FROM standalone_tokens WHERE slug = OLD.slug; END;
        PRAGMA user_version = 1;
      `);
    })();
  }
  const db = drizzle(sql, { schema });

  // --- owner password and logins ---
  const passwordHash = () =>
    (sql.query("SELECT value FROM standalone_settings WHERE key = 'password'").get() as { value: string } | null)
      ?.value;
  const setPassword = async (password: string) => {
    if (password.length < 10) throw new Error("비밀번호는 10자 이상으로 정해 주세요.");
    const hash = await Bun.password.hash(password);
    sql.query("INSERT OR REPLACE INTO standalone_settings VALUES ('password', ?)").run(hash);
    sql.query("DELETE FROM standalone_logins").run();
  };
  let firstPassword: string | null = null;
  if (!passwordHash()) {
    const password = givenPassword || randomBytes(12).toString("base64url");
    await setPassword(password);
    if (!givenPassword) firstPassword = password;
  }

  // --- files ---
  // Keys are made by the room code; refuse anything that could leave the folder.
  const blobPath = (key: string) => {
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(key)) throw new Error("bad blob key");
    return join(blobDir, key);
  };
  const blobs: Ctx["blobs"] = {
    async put(key, bytes, { contentType }) {
      writeFileSync(blobPath(key), bytes, { mode: 0o600 });
      sql.query("INSERT OR REPLACE INTO standalone_blobs VALUES (?, ?)").run(key, contentType);
    },
    async delete(key) {
      sql.query("DELETE FROM standalone_blobs WHERE key = ?").run(key);
      unlinkSync(blobPath(key));
    },
    async getUrl(key) {
      return `/files/${encodeURIComponent(key)}`;
    },
  };

  return {
    sql,
    db,
    firstPassword,
    setPassword,
    ctx(viewer?: Viewer): Ctx {
      return {
        viewer,
        db: (() => db) as unknown as Ctx["db"],
        blobs,
        // Assistants collect their own tasks over MCP, so nothing is pushed.
        agent: { spawnTask: async () => ({ ok: false }) },
        // The browser polls for changes.
        invalidateQueries() {},
      };
    },
    blob(key: string) {
      const row = sql.query("SELECT content_type FROM standalone_blobs WHERE key = ?").get(key) as {
        content_type: string;
      } | null;
      return row ? { path: blobPath(key), contentType: row.content_type } : null;
    },
    async login(password: string) {
      const hash = passwordHash();
      if (!hash || !(await Bun.password.verify(password, hash))) return null;
      const token = secret();
      sql.query("DELETE FROM standalone_logins WHERE expires_at < ?").run(Date.now());
      sql.query("INSERT INTO standalone_logins VALUES (?, ?)").run(sha(token), Date.now() + SESSION_MS);
      return { token, maxAge: SESSION_MS / 1000 };
    },
    isLoggedIn(token: string | undefined) {
      return Boolean(
        token &&
          sql.query("SELECT 1 FROM standalone_logins WHERE hash = ? AND expires_at > ?").get(sha(token), Date.now()),
      );
    },
    logout(token: string) {
      sql.query("DELETE FROM standalone_logins WHERE hash = ?").run(sha(token));
    },

    // --- connected assistants ---
    addAgent(name: string, role: string) {
      const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "agent";
      const taken = (s: string) => sql.query("SELECT 1 FROM participants WHERE slug = ?").get(s);
      let slug = base;
      for (let i = 2; taken(slug); i += 1) slug = `${base}-${i}`;
      const colors = ["#3b4cc0", "#1e9e6a", "#c2185b", "#c15f3c", "#5b6b82", "#6d5bd0"];
      const { n } = sql.query("SELECT COALESCE(MAX(sort), 0) AS n FROM participants").get() as { n: number };
      db.insert(schema.participants)
        .values({
          slug,
          name,
          kind: "AI 비서",
          role,
          status: "relay_waiting",
          statusLabel: LABEL_NEW,
          nextStep: "더보기의 '비서 연결·설정'에서 연결 문장을 만들어 비서에게 붙여넣어 주세요.",
          color: colors[n % colors.length] ?? "#3b4cc0",
          platformType: "mcp",
          authType: "bearer",
          sort: n + 1,
        })
        .run();
      return slug;
    },
    // Only the hash is kept, so a token is shown once and a new one replaces it.
    newToken(slug: string) {
      if (!sql.query("SELECT 1 FROM participants WHERE slug = ?").get(slug)) throw new Error("그 비서를 찾지 못했어요.");
      const token = secret();
      sql
        .query("INSERT INTO standalone_tokens VALUES (?, ?, NULL) ON CONFLICT(slug) DO UPDATE SET hash = excluded.hash")
        .run(slug, sha(token));
      return token;
    },
    agentFor(token: string) {
      const row = sql
        .query(
          "SELECT t.slug FROM standalone_tokens t JOIN participants p ON p.slug = t.slug WHERE t.hash = ?",
        )
        .get(sha(token)) as { slug: string } | null;
      return row?.slug ?? null;
    },
    checkIn(slug: string) {
      const now = Date.now();
      sql.query("UPDATE standalone_tokens SET last_seen = ? WHERE slug = ?").run(now, slug);
      sql
        .query(
          `UPDATE participants SET status = 'connected', status_label = ?, next_step = '채팅에서 바로 말을 걸어 보세요.', updated_at = ?
           WHERE slug = ? AND (status <> 'connected' OR status_label = ?)`,
        )
        .run(LABEL_SOON, now, slug, LABEL_LATE);
    },
    // An assistant that stops checking in still gets its messages, just later.
    markLate() {
      sql
        .query(
          `UPDATE participants SET status_label = ? WHERE status_label = ?
           AND slug NOT IN (SELECT slug FROM standalone_tokens WHERE last_seen > ?)`,
        )
        .run(LABEL_LATE, LABEL_SOON, Date.now() - ANSWERS_SOON_MS);
    },
    agents() {
      return sql
        .query(
          `SELECT p.slug, p.name, p.role, p.status_label AS label, t.hash IS NOT NULL AS hasToken, t.last_seen AS lastSeen
           FROM participants p LEFT JOIN standalone_tokens t ON t.slug = p.slug ORDER BY p.sort`,
        )
        .all() as { slug: string; name: string; role: string; label: string; hasToken: number; lastSeen: number | null }[];
    },
    close: () => sql.close(),
  };
}
