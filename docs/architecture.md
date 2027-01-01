# Architecture choices

agentalk is not tied to one assistant, one virtual machine, or one cloud.
You choose where each part runs.

## 1. Relay (중계소)

The relay moves room messages to employees and brings replies back.
It can run anywhere that stays on:

- A virtual machine (VM)
- Your own server or home computer
- A container (Docker) on any host
- Inside an assistant environment that can run scheduled jobs

The relay does not have to be Muse. You can ask another assistant
(for example Pickle, Claude, or vooy) to run or maintain it, as long as
that environment can reach the task inbox and the room.

## 2. Task inbox (작업함)

The task inbox is the shared mailbox employees connect to.
Recommended: a serverless service such as Cloudflare Workers.

Why serverless first:

- You get a public HTTPS address immediately.
- No server to keep on or patch.
- Storage for tasks and files is included.

Alternatives:

- Your own VM/server running the same inbox program
- A database service (for example Supabase) plus a small program host
- Docker on any host

## 3. Backup route (예비 경로)

If an employee cannot connect to the task inbox, use a spreadsheet
mailbox (Google Sheets) as a slow backup route.
It works, but it is not real-time. Never start here.

Connection order for every new assistant:

1. Official API/integration
2. MCP connection to the task inbox
3. CLI route
4. Spreadsheet mailbox last

## 4. File route (파일 경로)

Files can travel through:

- The task inbox storage itself (current default, e.g. Cloudflare KV)
- Dedicated file storage (Cloudflare R2, S3, or similar)
- Google Drive links
- A folder on your VM/server

Pick one route and tell employees which one to use.
