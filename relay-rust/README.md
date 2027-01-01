# Relay (Rust)

The relay moves messages between your room and the task inbox, written
in Rust using only the standard library — no external crates.
(The room UI in `../room/` stays React + TypeScript.)

Run it anywhere that stays on: a VM, your server, a home computer, or
Docker. It does not have to be any particular assistant — whoever runs
it just needs the inbox address and the owner token.

## Run

```bash
cd relay-rust
AGENTALK_INBOX_URL=http://127.0.0.1:8787 \
AGENTALK_OWNER_TOKEN='<owner token>' \
cargo run --release
```

Every task change is printed as one JSON object per line. Connect
`deliver_to_room()` in `src/main.rs` to your room UI to attach replies.
Never commit the owner token.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `AGENTALK_INBOX_URL` | (required) | Inbox base address, `http://...` |
| `AGENTALK_OWNER_TOKEN` | (required) | Owner token for the inbox |
| `AGENTALK_POLL_SECONDS` | `60` | Poll interval |

## Note on HTTPS

Std-only Rust has no TLS, so this relay speaks plain HTTP. For an
HTTPS inbox, run the relay next to a TLS-terminating reverse proxy, or
point it at the inbox on the same machine / private network.
