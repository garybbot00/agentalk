// agentalk relay (Rust, std only — no external crates).
//
// Polls the task inbox owner endpoint and prints every task change
// (one JSON object per line). Run it anywhere that stays on: a VM,
// your server, a home computer, or Docker. It does not have to be
// any particular assistant — whoever runs it just needs the inbox
// address and the owner token.
//
//   AGENTALK_INBOX_URL=http://127.0.0.1:8787 \
//   AGENTALK_OWNER_TOKEN='<owner token>' \
//   cargo run --release
//
// Optional: AGENTALK_POLL_SECONDS (default 60).
//
// Note: std has no TLS, so this relay speaks plain HTTP. For an
// HTTPS inbox, run it next to a TLS-terminating reverse proxy, or
// point it at the inbox on the same machine / private network.
// Connect deliver_to_room() to your room UI to attach replies.

mod json;

use json::{parse, Json};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::Duration;

struct Url {
    host: String,
    port: u16,
    base_path: String,
}

fn parse_url(raw: &str) -> Result<Url, String> {
    let rest = raw.strip_prefix("http://").ok_or_else(|| {
        "AGENTALK_INBOX_URL must start with http:// (std has no TLS; \
         use a local address or a TLS-terminating reverse proxy)"
            .to_string()
    })?;
    let (authority, path) = match rest.find('/') {
        Some(i) => (&rest[..i], &rest[i..]),
        None => (rest, ""),
    };
    let (host, port) = match authority.rsplit_once(':') {
        Some((h, p)) => (
            h.to_string(),
            p.parse::<u16>().map_err(|_| "bad port in AGENTALK_INBOX_URL")?,
        ),
        None => (authority.to_string(), 80),
    };
    if host.is_empty() {
        return Err("empty host in AGENTALK_INBOX_URL".into());
    }
    Ok(Url { host, port, base_path: path.trim_end_matches('/').to_string() })
}

fn fetch_tasks(url: &Url, token: &str) -> Result<Json, String> {
    let mut stream = TcpStream::connect((url.host.as_str(), url.port))
        .map_err(|e| format!("connect: {}", e))?;
    stream.set_read_timeout(Some(Duration::from_secs(30))).ok();
    let request = format!(
        "GET {}/tasks HTTP/1.1\r\nhost: {}\r\nauthorization: Bearer {}\r\naccept: application/json\r\nconnection: close\r\n\r\n",
        url.base_path, url.host, token
    );
    stream.write_all(request.as_bytes()).map_err(|e| format!("write: {}", e))?;
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).map_err(|e| format!("read: {}", e))?;
    let text = String::from_utf8_lossy(&raw).to_string();
    let (head, body) = text.split_once("\r\n\r\n").ok_or("bad HTTP response")?;
    let status: u16 = head
        .lines().next().unwrap_or("")
        .split_whitespace().nth(1)
        .and_then(|v| v.parse().ok())
        .ok_or("bad HTTP status")?;
    if status != 200 {
        return Err(format!("inbox returned HTTP {}", status));
    }
    // Minimal chunked-transfer decoding, if the server used it.
    let chunked = head.to_ascii_lowercase().contains("transfer-encoding: chunked");
    let body = if chunked { decode_chunked(body) } else { body.to_string() };
    parse(&body).map_err(|e| format!("bad JSON from inbox: {}", e))
}

fn decode_chunked(body: &str) -> String {
    let mut out = String::new();
    let mut rest = body;
    loop {
        let Some(nl) = rest.find("\r\n") else { break };
        let size = usize::from_str_radix(rest[..nl].trim(), 16).unwrap_or(0);
        if size == 0 { break; }
        let start = nl + 2;
        let end = (start + size).min(rest.len());
        out.push_str(&rest[start..end]);
        rest = &rest[(end + 2).min(rest.len())..];
    }
    out
}

fn deliver_to_room(task: &Json) {
    // Replace with your room integration (chat UI, webhook, file, ...).
    println!("{}", task.stringify());
    let _ = std::io::stdout().flush();
}

fn main() {
    let inbox = std::env::var("AGENTALK_INBOX_URL")
        .expect("set AGENTALK_INBOX_URL, e.g. http://127.0.0.1:8787");
    let token = std::env::var("AGENTALK_OWNER_TOKEN")
        .expect("set AGENTALK_OWNER_TOKEN");
    let interval: u64 = std::env::var("AGENTALK_POLL_SECONDS")
        .ok().and_then(|v| v.parse().ok()).unwrap_or(60);
    let url = parse_url(inbox.trim_end_matches('/')).unwrap_or_else(|e| panic!("{}", e));

    let mut seen: HashMap<String, (String, String, String)> = HashMap::new();
    loop {
        match fetch_tasks(&url, &token) {
            Ok(doc) => {
                let tasks: Vec<Json> = match doc.get("tasks").and_then(|v| v.as_arr()) {
                    Some(list) => list.clone(),
                    None => match &doc {
                        Json::Arr(list) => list.clone(),
                        _ => Vec::new(),
                    },
                };
                for task in &tasks {
                    let id = task.str_or("id", "").to_string();
                    if id.is_empty() { continue; }
                    let stamp = (
                        task.str_or("status", "").to_string(),
                        task.str_or("reply", "").to_string(),
                        task.str_or("updatedAt", "").to_string(),
                    );
                    if seen.get(&id) != Some(&stamp) {
                        seen.insert(id, stamp);
                        deliver_to_room(task);
                    }
                }
            }
            Err(e) => eprintln!("relay error: {}", e),
        }
        std::thread::sleep(Duration::from_secs(interval.max(1)));
    }
}
