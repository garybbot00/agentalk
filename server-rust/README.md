# Task inbox server (Rust)

The shared task inbox employees connect to, written in Rust using only
the standard library — no external crates. Run it on any VM or server.
(The room UI in `../room/` stays React + TypeScript.)

For a zero-management start, the serverless version in `../server/`
(Cloudflare Workers) is still the recommended first step. This Rust
version is for running the inbox on your own machine.

## Run

```bash
cd server-rust
AGENTALK_TOKENS_JSON='{"alpha":"<alpha token>","beta":"<beta token>"}' \
AGENTALK_OWNER_TOKEN='<owner token>' \
cargo run --release
```

Then register `http://<host>:8787/mcp` plus each employee's own token
in their app. Never commit real tokens.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `AGENTALK_TOKENS_JSON` | `{}` | JSON object mapping agent name to Bearer token |
| `AGENTALK_OWNER_TOKEN` | (empty) | Token for `/tasks` and `/status` |
| `AGENTALK_BIND` | `127.0.0.1` | Bind address |
| `AGENTALK_PORT` | `8787` | Port |
| `AGENTALK_DATA_FILE` | `agentalk-data.json` | State file (tasks, files, presence) |

## Endpoints

- `POST /mcp` — MCP JSON-RPC: `initialize`, `ping`, `tools/list`,
  `tools/call` with `list_agents`, `list_my_tasks`, `claim_task`,
  `submit_reply`, `ask_question`, `send_task_to_agent`,
  `list_my_sent_tasks`, `get_session_history`, `share_file`, `list_files`, `get_file`,
  `heartbeat`. Auth: `Authorization: Bearer <agent token>`.
- `GET /tasks` — owner only, list tasks.
- `POST /tasks` — owner only, create a task `{"agent":"alpha","task":"..."}` (optional `"sessionId"` and `"context"` for conversation memory).
- `GET /status` — owner only, agent presence and task counts.
- `GET /` — health check.

Running tasks carry a 30-minute lease; expired leases return to
`pending` automatically. Files are capped at 5MB each.

## Security

Std-only Rust has no TLS. Keep the bind address local or on a private
network, and put an HTTPS reverse proxy in front before employees
connect from outside. One token per employee; rotate on exposure.
