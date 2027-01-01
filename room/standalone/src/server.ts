import { join } from "node:path";
import { Actions } from "../.build/server/src/actions";
import type { ActionsModule, Viewer } from "../.build/sdk/index";
import { handleMcp } from "./mcp";
import { connectPage, loginPage } from "./pages";
import { openStore } from "./store";

const COOKIE = "agentalk_login";
const MAX_BODY = 32 * 1024 * 1024; // 20 MB of attachments, base64-encoded
const LOGIN_TRIES = 10;
const LOGIN_WINDOW_MS = 10 * 60_000;
const OWNER: Viewer = { isOwner: true, source: "local", role: null };
const publicDir = join(import.meta.dir, "../public");
const PUBLIC = ["manifest.webmanifest", "icon-192.png", "icon-512.png", "style.css", "login.js", "connect.js"];

const CSP = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

export async function startServer(opts: {
  dataDir: string;
  clientDir: string;
  hostname?: string;
  port?: number;
  password?: string;
}) {
  const store = await openStore(opts.dataDir, opts.password);
  const failures = new Map<string, { count: number; since: number }>();
  const timer = setInterval(() => store.markLate(), 30_000);
  store.markLate();

  const secure = (body: BodyInit | null, init: ResponseInit & { headers?: Record<string, string> } = {}) =>
    new Response(body, {
      ...init,
      headers: {
        "content-security-policy": CSP,
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "cache-control": "no-store",
        ...init.headers,
      },
    });
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    secure(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  const html = (body: string) => secure(body, { headers: { "content-type": "text/html; charset=utf-8" } });
  const redirect = (to: string) => secure(null, { status: 303, headers: { location: to } });

  const isHttps = (req: Request) =>
    req.headers.get("x-forwarded-proto") === "https" || new URL(req.url).protocol === "https:";
  const publicHost = (req: Request) => req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
  // Only this site's own pages may change anything with the login cookie.
  const fromThisSite = (req: Request) => {
    if (!req.headers.get("content-type")?.startsWith("application/json")) return false;
    const origin = req.headers.get("origin");
    if (!origin) return true;
    try {
      return new URL(origin).host === publicHost(req);
    } catch {
      return false;
    }
  };
  const loginToken = (req: Request) =>
    req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]+)`))?.[1];
  const cookie = (req: Request, value: string, maxAge: number) =>
    `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? "; Secure" : ""}`;

  async function readJson(req: Request): Promise<Record<string, unknown> | null> {
    const body: unknown = await req.json().catch(() => null);
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  }

  async function login(req: Request, address: string) {
    const now = Date.now();
    for (const [k, f] of failures) if (now - f.since > LOGIN_WINDOW_MS) failures.delete(k);
    const f = failures.get(address) ?? { count: 0, since: now };
    if (f.count >= LOGIN_TRIES) return json({ error: "여러 번 틀렸어요. 10분 뒤에 다시 해 주세요." }, 429);
    // Count before checking, so parallel guesses cannot slip past the limit.
    f.count += 1;
    failures.set(address, f);
    const body = await readJson(req);
    const ok = typeof body?.password === "string" ? await store.login(body.password) : null;
    if (!ok) return json({ error: "비밀번호가 맞지 않아요." }, 401);
    failures.delete(address);
    return json({ ok: true }, 200, { "set-cookie": cookie(req, ok.token, ok.maxAge) });
  }

  async function runAction(req: Request) {
    const body = await readJson(req);
    const name = String(body?.action ?? "");
    if (!Object.hasOwn(Actions, name)) return json({ error: "없는 기능이에요." }, 404);
    const action = (Actions as ActionsModule)[name]!;
    const args = action.request.safeParse(body?.args ?? {});
    if (!args.success) return json({ error: args.error.issues[0]?.message ?? "입력을 확인해 주세요." }, 400);
    try {
      return json({ result: await action.handler(store.ctx(OWNER), args.data) });
    } catch (e) {
      // Room code throws plain Errors written for the owner; hide the rest.
      const known = e instanceof Error && e.constructor === Error && /[가-힣]/.test(e.message);
      if (!known) console.error(`[${name}]`, e);
      return json({ error: known ? (e as Error).message : "처리하지 못했어요." }, known ? 400 : 500);
    }
  }

  async function settings(req: Request, path: string) {
    const body = (await readJson(req)) ?? {};
    const text = (key: string, max: number) => String(body[key] ?? "").trim().slice(0, max);
    try {
      if (path === "/connect/agents") {
        const name = text("name", 40);
        if (!name) return json({ error: "비서 이름을 적어 주세요." }, 400);
        const slug = store.addAgent(name, text("role", 200) || "무엇이든 도와줘요");
        return json({ name, token: store.newToken(slug) });
      }
      if (path === "/connect/token") return json({ token: store.newToken(text("slug", 60)) });
      if (path === "/connect/password") {
        if (!(await store.login(String(body.current ?? "")))) return json({ error: "지금 비밀번호가 맞지 않아요." }, 400);
        await store.setPassword(String(body.next ?? ""));
        return json({ ok: true });
      }
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : "처리하지 못했어요." }, 400);
    }
    return json({ error: "not found" }, 404);
  }

  async function mcp(req: Request) {
    if (req.method !== "POST") return secure(null, { status: 405, headers: { allow: "POST" } });
    const token = req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    const slug = token && store.agentFor(token);
    if (!slug) return json({ error: "unauthorized" }, 401, { "www-authenticate": "Bearer" });
    const msg = await readJson(req);
    if (!msg) return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "bad json" } }, 400);
    const out = await handleMcp(store, slug, msg);
    return out ? json(out) : secure(null, { status: 202 });
  }

  function file(key: string) {
    const blob = store.blob(key);
    if (!blob) return json({ error: "not found" }, 404);
    const inline = /^(image\/(?!svg)|audio\/|video\/|application\/pdf$)/.test(blob.contentType);
    return secure(Bun.file(blob.path) as unknown as BodyInit, {
      headers: {
        "content-type": blob.contentType,
        "content-disposition": inline ? "inline" : "attachment",
        "cache-control": "private, max-age=86400",
      },
    });
  }

  const server = Bun.serve({
    hostname: opts.hostname ?? "127.0.0.1",
    port: opts.port ?? 3000,
    idleTimeout: 90, // wait_for_tasks holds a request for up to 50 seconds
    maxRequestBodySize: MAX_BODY,
    async fetch(req, srv) {
      const path = new URL(req.url).pathname;
      if (path === "/mcp") return mcp(req);
      if (PUBLIC.includes(path.slice(1)))
        return secure(Bun.file(join(publicDir, path.slice(1))) as unknown as BodyInit, {
          headers: { "cache-control": "public, max-age=3600" },
        });
      if (path === "/health") return json({ ok: true });
      const token = loginToken(req);
      const loggedIn = store.isLoggedIn(token);

      if (req.method === "POST") {
        if (!fromThisSite(req)) return json({ error: "이 주소에서 보낸 요청이 아니에요." }, 403);
        if (path === "/login") return login(req, srv.requestIP(req)?.address ?? "unknown");
        if (!loggedIn) return json({ error: "다시 로그인해 주세요." }, 401);
        if (path === "/actions") return runAction(req);
        if (path === "/logout") {
          store.logout(token!);
          return json({ ok: true }, 200, { "set-cookie": cookie(req, "", 0) });
        }
        return settings(req, path);
      }
      if (req.method !== "GET") return json({ error: "method not allowed" }, 405);
      if (path === "/login") return loggedIn ? redirect("/") : html(loginPage());
      if (!loggedIn) return path === "/" || path === "/connect" ? redirect("/login") : json({ error: "unauthorized" }, 401);
      if (path === "/") return html(await Bun.file(join(opts.clientDir, "index.html")).text());
      if (path === "/connect")
        return html(connectPage(store.agents(), `${isHttps(req) ? "https" : "http"}://${publicHost(req)}`));
      if (path.startsWith("/files/")) return file(path.slice(7));
      const asset = path.match(/^\/assets\/([A-Za-z0-9._-]+)$/)?.[1];
      if (asset && !asset.startsWith(".")) {
        const f = Bun.file(join(opts.clientDir, "assets", asset));
        if (await f.exists())
          return secure(f as unknown as BodyInit, { headers: { "cache-control": "private, max-age=31536000, immutable" } });
      }
      return json({ error: "not found" }, 404);
    },
    error(e) {
      console.error(e);
      return new Response("error", { status: 500 });
    },
  });

  return {
    store,
    server,
    url: `http://${server.hostname}:${server.port}`,
    async stop() {
      clearInterval(timer);
      await server.stop(true);
      store.close();
    },
  };
}
