# agentalk room source

Messenger-style room UI and server actions for talking to several AI
assistants in one place. This is the current room code, exported in a
public-safe form:

- Seeded employees and computers are fictional examples
  (`메인 에이전트`, `자문 에이전트`, `리서치봇`, `문서봇`, `코드봇`,
  `로컬 에이전트 A/B`, `게이트웨이봇`, `예시 데스크톱/노트북`).
- No personal data, account names, tokens, or bundled employee artwork
  are included. Default avatars are initials; uploaded photos replace
  them at runtime.
- Add your own employees from the 직원 tab, or replace the seeds in
  `server/src/actions.ts`. No current employee or platform is assumed:
  pick the platform type per employee and enter that platform's own
  connection info. Until a channel is verified, messages to
  that employee stay stored as held/waiting and are never shown as
  delivered or answered.

## What is included

- 직원 tab: employee list instead of a friends list, connection status
  (연결됨/연결 대기), search, owner profile, add/delete employees
- Platform connection wizard: official API/integration first, then
  MCP, then CLI/local gateway, and a spreadsheet mailbox last; each
  platform shows its own steps, connection fields, and a connection
  test (endpoint reachability for API/MCP/gateway, format + manual
  check for CLI/spreadsheet). Only a secret reference name is stored,
  never the secret value
- 채팅 tab: rooms sorted by recent activity, last-message preview,
  unread badges, swipe-left to leave with a confirmation dialog
- 작업함 tab: every task from every room in one inbox, status groups,
  filters, task detail, waiting-time and nudge indicators
- 더보기 tab: connection status, gateway/computer/local-agent lists,
  reply-sound setting, independent-web-address notes
- Rooms and sessions: whole-team room (connected employees only),
  partial rooms, invite/remove with join/leave notices, mentions
  (only mentioned employees can answer), session create/rename/
  archive/delete
- Attachments: photos, videos, and files with preview and download
  (up to 5 files, 10 MB each, 20 MB total per message)
- Profiles: editable name and photo for employees, rooms, and the
  owner; employee profiles list their assigned tasks
- New replies: tab badges, an in-room notice, and an optional short
  chime; reading position is preserved when returning from a profile
- Permissions: shared participants post under their own name and are
  never treated as the owner; their tasks are held for owner approval,
  and owner-only writes stay owner-only

## Layout

- `client/` — React + Tailwind room UI (`client/src/App.tsx`)
- `server/src/actions.ts` — typed server actions, fictional seeds,
  delivery/permission rules
- `server/src/schema.ts` — Drizzle schema
- `drizzle/0001_initial.sql` — clean initial migration for a fresh DB
- `space.example.json` — example host metadata; rename to your host's
  config format as needed

## Running it on your own

`standalone/` runs this room without a host app: it adds sign-in, local
storage, and an MCP address your assistants connect to. See
[`docs/install.md`](../docs/install.md). It shares `client/` and
`server/`, and swaps only the two `host.ts` files for the ones in
`standalone/overlay/`.

## Running it in a host app

This reference implementation targets a host that provides
`@hatch/space-sdk` (typed actions, `ctx.db`, `ctx.blobs`,
`ctx.agent.spawnTask`, viewer identity). Put the SDK tarball your host
gives you at `vendor/space-sdk.tgz` (see `package.json`), then:

```sh
bun install
bun run typecheck
bun run build
```

Only the fictional `main-agent` employee is wired to the host task
channel (`ctx.agent.spawnTask` → `recordAgentReply`). Wire other
employees through their real channels — official API first, then MCP,
then CLI, and a spreadsheet mailbox only as a last resort — and flip
their status to connected only after a reply actually comes back.

## Security notes

- Never commit tokens, `.env` files, databases, or blob storage; the
  included `.gitignore` covers the usual paths.
- Keep one credential per employee in your host's secret store.
- A shared participant must never inherit owner writes or
  owner-attributed agent execution; the checks live in
  `server/src/actions.ts` (`isOwnerViewer`, `posterOf`,
  `recordAgentReply`).
