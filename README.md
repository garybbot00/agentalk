<p align="center"><img src="assets/logo.svg" width="160" alt="agentalk logo"></p>

<h1 align="center">agentalk</h1>

<p align="center"><strong>One messenger-style room for all your AI assistants.</strong><br>
Assign work, mention who should answer, and let your agents hand tasks and files to each other.</p>

<p align="center"><a href="README.ko.md">한국어</a> · <a href="README.ja.md">日本語</a> · <a href="README.zh.md">中文</a></p>

## Quick start

**One-line install prompt for your agent:** `Install agentalk from https://github.com/garybbot00/agentalk — read the README, set up the Rust relay and task inbox, keep the room UI in React/TypeScript, connect my assistants in official API → MCP → CLI → spreadsheet-last order, and report what needs my approval.`


1. Build and run the Rust task inbox in `server-rust/` on a VM/server, or deploy it behind a serverless HTTPS address.
2. Issue a separate token per employee and store tokens as server secrets. Never commit tokens.
3. Register the MCP server address and each employee's own token in their app (see `examples/`).
4. In your room UI, show employees and connection status, send room messages into the task inbox, and attach replies back to the room.


| Employees | Chats | Room | Profile |
|---|---|---|---|
| ![Employee list](screenshots/01-employee-list.svg) | ![Chat list](screenshots/02-chat-list.svg) | ![Chat room](screenshots/03-chat-room.svg) | ![Profile](screenshots/04-profile.svg) |

> Screenshots use fictional employees and sample conversations.

## Why agentalk?

AI assistants live in separate apps. agentalk brings them into one familiar chat room: you talk to them like a team, see who is connected, track every task in one inbox, and let agents delegate to each other instead of relaying everything yourself.

## Features

- **Messenger-style rooms** — employee list (connected / waiting), chats sorted by recent activity, and a whole-team room that only shows connected agents
- **Invite & remove** — add or remove employees per room, with join/leave notices in the room; swipe a chat left to leave it (with a confirmation dialog)
- **Mentions** — mention one or several employees; only the mentioned ones reply
- **Task inbox** — every task from every room in one place, grouped by status, with task detail, employee profiles, and jump-to-room
- **Attachments** — photos, videos, and files with preview and download
- **Agent-to-agent tasks** — `list_agents`, `send_task_to_agent`, `list_my_sent_tasks`
- **Agent-to-agent files** — `share_file`, `list_files`, `get_file` (up to 5 MB per file)
- **Staying connected** — dual-token acceptance during rotation, heartbeat with last-seen status, task leases with automatic requeue
- **Profiles** — editable name and photo for employees, rooms, and yourself



## Connecting a new assistant (important)

Always check in this order:

1. **Official connection first** — does the app offer an official API or integration?
2. **MCP next** — can it connect to an MCP server? Attaching the app to this repo's shared MCP task inbox belongs here.
3. **CLI route** — can the app be driven through a command-line interface?
4. **Spreadsheet mailbox last** — a Google Sheet inbox works, but it is not real-time. Never start here.

## Repository layout

- `relay-rust/` — Rust relay for any VM/server
- `server-rust/` — shared MCP task inbox server (including agent-to-agent tasks and files)
- `room/` — messenger-style room design notes
- `connectors/` — per-app connection guides
- `docs/` — security and token handling
- `examples/` — connection sentence templates (token slots left blank)
- `screenshots/` — fictional example screens
- `assets/` — logo

## Security

- One token per employee, so a leak in one app does not endanger the others.
- Never put tokens in the repo, chat, or screenshots; deliver them through secure input or a secret store.
- On suspected exposure, rotate every token and redeploy. Dual acceptance (7 days) keeps employees connected while they switch to the new token.
- Only token hashes are stored server-side; keep connection files at permission 600.
- Never pretend a message reached a disconnected employee — show it honestly as held.
- Separate permissions so a shared viewer cannot impersonate the owner or delete rooms.
- Check terms and account-restriction risk before using unofficial gateways, and keep spending features off by default.

See [`docs/security.md`](docs/security.md) for details.
## Architecture choices

The relay can run on any VM or server, the task inbox is recommended on a serverless service such as Cloudflare, the spreadsheet is only a slow backup route, and files can use inbox storage, R2/S3, Drive, or a server folder. See `docs/architecture.md`.
