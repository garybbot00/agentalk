// agentalk task inbox server (Rust, std only — no external crates).
//
// Run it on any VM/server:
//   AGENTALK_TOKENS_JSON='{"alpha":"<token>","beta":"<token>"}' \
//   AGENTALK_OWNER_TOKEN='<owner token>' \
//   cargo run --release
//
// Endpoints:
//   POST /mcp     MCP JSON-RPC (initialize, ping, tools/list, tools/call)
//   GET  /tasks   owner only: list tasks
//   POST /tasks   owner only: create a task {"agent":"alpha","task":"..."}
//   GET  /status  owner only: agent presence + counts
//   GET  /        health check
//
// State is kept in one JSON file (AGENTALK_DATA_FILE, default
// ./agentalk-data.json). Put the server behind HTTPS (reverse proxy)
// before employees connect from outside. Never commit real tokens.

mod json;

use json::{obj, parse, s, Json};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

const LEASE_SECS: i64 = 30 * 60;
const MAX_FILE_BYTES: usize = 5 * 1024 * 1024;
const MAX_SESSION_ID_CHARS: usize = 120;
const MAX_CONTEXT_CHARS: usize = 8000;
const DEFAULT_HISTORY_LIMIT: usize = 10;
const MAX_HISTORY_LIMIT: usize = 30;
static COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Default)]
struct State {
    tasks: Vec<Json>,
    files: Vec<Json>,        // metadata + content in one record
    presence: HashMap<String, Json>,
}

struct Config {
    tokens: HashMap<String, String>, // agent -> token
    owner_token: String,
    data_file: String,
}

fn now_secs() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

// Epoch seconds -> RFC3339 UTC (civil-from-days algorithm).
fn iso(epoch: i64) -> String {
    let days = epoch.div_euclid(86400);
    let secs = epoch.rem_euclid(86400);
    let z = days + 719468;
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
        year, m, d, secs / 3600, (secs % 3600) / 60, secs % 60
    )
}

fn now_iso() -> String { iso(now_secs()) }

fn new_id(prefix: &str) -> String {
    let n = COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{}-{}-{}", prefix, now_secs(), n)
}

fn set_field(record: &mut Json, key: &str, value: Json) {
    if let Json::Obj(pairs) = record {
        if let Some(slot) = pairs.iter_mut().find(|(k, _)| k == key) {
            slot.1 = value;
        } else {
            pairs.push((key.to_string(), value));
        }
    }
}

fn save(cfg: &Config, state: &State) {
    let presence = Json::Obj(
        state.presence.iter().map(|(k, v)| (k.clone(), v.clone())).collect(),
    );
    let doc = obj(vec![
        ("tasks", Json::Arr(state.tasks.clone())),
        ("files", Json::Arr(state.files.clone())),
        ("presence", presence),
    ]);
    let tmp = format!("{}.tmp", cfg.data_file);
    if std::fs::write(&tmp, doc.stringify()).is_ok() {
        let _ = std::fs::rename(&tmp, &cfg.data_file);
    }
}

fn load(cfg: &Config) -> State {
    let mut state = State::default();
    if let Ok(raw) = std::fs::read_to_string(&cfg.data_file) {
        if let Ok(doc) = parse(&raw) {
            if let Some(t) = doc.get("tasks").and_then(|v| v.as_arr()) { state.tasks = t.clone(); }
            if let Some(f) = doc.get("files").and_then(|v| v.as_arr()) { state.files = f.clone(); }
            if let Some(Json::Obj(pairs)) = doc.get("presence") {
                for (k, v) in pairs { state.presence.insert(k.clone(), v.clone()); }
            }
        }
    }
    state
}

// Expired running tasks go back to pending.
fn sweep(state: &mut State) {
    let now = now_secs();
    for t in state.tasks.iter_mut() {
        if t.str_or("status", "") != "running" { continue; }
        let until = match t.get("leaseUntilEpoch") {
            Some(Json::Num(n)) => *n as i64,
            _ => 0,
        };
        if until <= now {
            set_field(t, "status", s("pending"));
            set_field(t, "leaseUntil", Json::Null);
            set_field(t, "leaseUntilEpoch", Json::Null);
            set_field(t, "requeuedAt", s(&now_iso()));
            set_field(t, "updatedAt", s(&now_iso()));
        }
    }
}

fn tools_list() -> Json {
    let tool = |name: &str, desc: &str, props: Vec<(&str, Json)>, required: Vec<&str>| {
        obj(vec![
            ("name", s(name)),
            ("description", s(desc)),
            ("inputSchema", obj(vec![
                ("type", s("object")),
                ("properties", obj(props)),
                ("required", Json::Arr(required.into_iter().map(s).collect())),
                ("additionalProperties", Json::Bool(false)),
            ])),
        ])
    };
    let str_prop = |desc: &str| obj(vec![("type", s("string")), ("description", s(desc))]);
    Json::Arr(vec![
        tool("list_agents", "List employees you can exchange tasks with.", vec![], vec![]),
        tool("list_my_tasks", "List my pending tasks.", vec![], vec![]),
        tool("claim_task", "Mark a task as running.", vec![("id", str_prop("Task id"))], vec!["id"]),
        tool("submit_reply", "Submit the result and mark done.",
            vec![("id", str_prop("Task id")), ("reply", str_prop("Short summary")), ("result", str_prop("Detailed result"))],
            vec!["id", "reply"]),
        tool("ask_question", "Report a blocker; marks the task failed.",
            vec![("id", str_prop("Task id")), ("question", str_prop("Reason or question"))],
            vec!["id", "question"]),
        tool("send_task_to_agent", "Assign a task to another employee.",
            vec![
                ("to", str_prop("Recipient agent name")),
                ("task", str_prop("Task content")),
                ("sessionId", str_prop("Optional conversation session id for shared context")),
                ("context", str_prop("Optional prior conversation context")),
            ],
            vec!["to", "task"]),
        tool("list_my_sent_tasks", "Tasks I sent to other employees, with replies.", vec![], vec![]),
        tool("get_session_history", "List recent tasks and replies in a conversation session I participate in.",
            vec![
                ("sessionId", str_prop("Conversation session id")),
                ("limit", obj(vec![("type", s("number")), ("description", s("Max recent items (default 10, max 30)"))])),
            ],
            vec!["sessionId"]),
        tool("share_file", "Share a file (content_text or content_base64, max 5MB). Empty `to` shares with everyone.",
            vec![
                ("filename", str_prop("File name")),
                ("content_text", str_prop("Text content")),
                ("content_base64", str_prop("Base64 content")),
                ("mimeType", str_prop("e.g. image/png")),
                ("to", obj(vec![("description", s("Recipient name or array of names"))])),
                ("note", str_prop("File note")),
            ],
            vec!["filename"]),
        tool("list_files", "Files I sent or that were shared with me (metadata only).", vec![], vec![]),
        tool("get_file", "Get a shared file's content.", vec![("id", str_prop("File id"))], vec!["id"]),
        tool("heartbeat", "Report that this connection is alive.", vec![], vec![]),
    ])
}

fn text_result(text: String, is_error: bool) -> Json {
    obj(vec![
        ("content", Json::Arr(vec![obj(vec![("type", s("text")), ("text", Json::Str(text))])])),
        ("isError", Json::Bool(is_error)),
    ])
}

fn can_see_file(agent: &str, f: &Json) -> bool {
    if f.str_or("from", "") == agent { return true; }
    match f.get("to").and_then(|v| v.as_arr()) {
        None => true,
        Some(to) => to.is_empty() || to.iter().any(|v| v.as_str() == Some(agent)),
    }
}

fn file_meta(f: &Json) -> Json {
    let mut pairs = Vec::new();
    if let Json::Obj(all) = f {
        for (k, v) in all {
            if k != "content_text" && k != "content_base64" {
                pairs.push((k.clone(), v.clone()));
            }
        }
    }
    Json::Obj(pairs)
}

fn attach_session_context(record: &mut Json, source: &Json) {
    let session_id = source.str_or("sessionId", "").trim();
    if !session_id.is_empty() {
        let clipped: String = session_id.chars().take(MAX_SESSION_ID_CHARS).collect();
        set_field(record, "sessionId", Json::Str(clipped));
    }
    let context = source.str_or("context", "").trim();
    if !context.is_empty() {
        let clipped: String = context.chars().take(MAX_CONTEXT_CHARS).collect();
        set_field(record, "context", Json::Str(clipped));
    }
}

fn history_entry(t: &Json) -> Json {
    obj(vec![
        ("id", s(t.str_or("id", ""))),
        ("sessionId", s(t.str_or("sessionId", ""))),
        ("from", s(t.str_or("from", ""))),
        ("agent", s(t.str_or("agent", ""))),
        ("status", s(t.str_or("status", ""))),
        ("task", s(t.str_or("task", ""))),
        ("reply", s(t.str_or("reply", ""))),
        ("result", s(t.str_or("result", ""))),
        ("createdAt", s(t.str_or("createdAt", ""))),
        ("updatedAt", s(t.str_or("updatedAt", ""))),
    ])
}

fn call_tool(cfg: &Config, state: &mut State, agent: &str, name: &str, args: &Json) -> Json {
    sweep(state);
    match name {
        "heartbeat" => {
            state.presence.insert(agent.to_string(), obj(vec![
                ("lastSeenAt", s(&now_iso())),
                ("lastTool", s(name)),
            ]));
            save(cfg, state);
            text_result(obj(vec![("agent", s(agent)), ("lastSeenAt", s(&now_iso()))]).stringify(), false)
        }
        "list_agents" => {
            let others: Vec<Json> = cfg.tokens.keys()
                .filter(|a| a.as_str() != agent)
                .map(|a| s(a))
                .collect();
            text_result(Json::Arr(others).stringify(), false)
        }
        "list_my_tasks" => {
            let mine: Vec<Json> = state.tasks.iter()
                .filter(|t| t.str_or("agent", "") == agent && t.str_or("status", "") == "pending")
                .cloned().collect();
            text_result(Json::Arr(mine).stringify(), false)
        }
        "list_my_sent_tasks" => {
            let sent: Vec<Json> = state.tasks.iter()
                .filter(|t| t.str_or("from", "") == agent)
                .cloned().collect();
            text_result(Json::Arr(sent).stringify(), false)
        }
        "send_task_to_agent" => {
            let to = args.str_or("to", "");
            let task_text = args.str_or("task", "");
            if to == agent || !cfg.tokens.contains_key(to) {
                return text_result(format!("recipient not found: {}", to), true);
            }
            if task_text.is_empty() {
                return text_result("task is empty".into(), true);
            }
            let mut task = obj(vec![
                ("id", s(&new_id(to))),
                ("agent", s(to)),
                ("from", s(agent)),
                ("task", s(task_text)),
                ("status", s("pending")),
                ("category", s("agent_to_agent")),
                ("reply", s("")),
                ("result", s("")),
                ("createdAt", s(&now_iso())),
                ("updatedAt", s(&now_iso())),
            ]);
            attach_session_context(&mut task, args);
            state.tasks.push(task.clone());
            save(cfg, state);
            text_result(task.stringify(), false)
        }
        "get_session_history" => {
            let session_id = args.str_or("sessionId", "").trim();
            if session_id.is_empty() {
                return text_result("sessionId is required".into(), true);
            }
            let limit = match args.get("limit") {
                Some(Json::Num(n)) if *n >= 1.0 => (*n as usize).min(MAX_HISTORY_LIMIT),
                _ => DEFAULT_HISTORY_LIMIT,
            };
            let session_tasks: Vec<&Json> = state.tasks.iter()
                .filter(|t| t.str_or("sessionId", "") == session_id)
                .collect();
            let participates = session_tasks.iter()
                .any(|t| t.str_or("agent", "") == agent || t.str_or("from", "") == agent);
            if !participates {
                return text_result(format!("session not found: {}", session_id), true);
            }
            let skip = session_tasks.len().saturating_sub(limit);
            let recent: Vec<Json> = session_tasks.into_iter()
                .skip(skip)
                .map(history_entry)
                .collect();
            text_result(Json::Arr(recent).stringify(), false)
        }
        "claim_task" | "submit_reply" | "ask_question" => {
            let id = args.str_or("id", "");
            let idx = state.tasks.iter().position(|t| {
                t.str_or("id", "") == id && t.str_or("agent", "") == agent
            });
            let idx = match idx {
                Some(i) => i,
                None => return text_result(format!("task not found: {}", id), true),
            };
            let t = &mut state.tasks[idx];
            match name {
                "claim_task" => {
                    let attempts = match t.get("attemptCount") {
                        Some(Json::Num(n)) => *n as i64 + 1,
                        _ => 1,
                    };
                    set_field(t, "status", s("running"));
                    set_field(t, "claimedAt", s(&now_iso()));
                    set_field(t, "leaseUntil", s(&iso(now_secs() + LEASE_SECS)));
                    set_field(t, "leaseUntilEpoch", Json::Num((now_secs() + LEASE_SECS) as f64));
                    set_field(t, "attemptCount", Json::Num(attempts as f64));
                }
                "submit_reply" => {
                    set_field(t, "status", s("done"));
                    set_field(t, "reply", s(args.str_or("reply", "")));
                    set_field(t, "result", s(args.str_or("result", "")));
                    set_field(t, "leaseUntil", Json::Null);
                    set_field(t, "leaseUntilEpoch", Json::Null);
                }
                _ => {
                    set_field(t, "status", s("failed"));
                    set_field(t, "reply", s(args.str_or("question", "")));
                    set_field(t, "leaseUntil", Json::Null);
                    set_field(t, "leaseUntilEpoch", Json::Null);
                }
            }
            set_field(t, "updatedAt", s(&now_iso()));
            let updated = state.tasks[idx].clone();
            save(cfg, state);
            text_result(updated.stringify(), false)
        }
        "share_file" => {
            let raw_name = args.str_or("filename", "");
            let filename = raw_name.rsplit(['/', '\\']).next().unwrap_or("").to_string();
            if filename.is_empty() {
                return text_result("filename is empty".into(), true);
            }
            let has_text = !args.is_null_or_missing("content_text")
                && !args.str_or("content_text", "").is_empty();
            let has_b64 = !args.is_null_or_missing("content_base64")
                && !args.str_or("content_base64", "").is_empty();
            if has_text == has_b64 {
                return text_result("provide exactly one of content_text / content_base64".into(), true);
            }
            let size = if has_text {
                args.str_or("content_text", "").len()
            } else {
                let clean: String = args.str_or("content_base64", "")
                    .chars().filter(|c| !c.is_whitespace()).collect();
                if !clean.chars().all(|c| c.is_ascii_alphanumeric() || c == '+' || c == '/' || c == '=') {
                    return text_result("content_base64 is not base64".into(), true);
                }
                let pad = clean.chars().rev().take_while(|c| *c == '=').count();
                clean.len() * 3 / 4 - pad.min(2)
            };
            if size > MAX_FILE_BYTES {
                return text_result(format!("file too large: {} bytes (max {})", size, MAX_FILE_BYTES), true);
            }
            let mut to: Vec<String> = Vec::new();
            match args.get("to") {
                Some(Json::Str(one)) if !one.is_empty() => to.push(one.clone()),
                Some(Json::Arr(many)) => {
                    for v in many {
                        if let Some(name) = v.as_str() {
                            if !name.is_empty() { to.push(name.to_string()); }
                        }
                    }
                }
                _ => {}
            }
            let unknown: Vec<&String> = to.iter().filter(|a| !cfg.tokens.contains_key(a.as_str())).collect();
            if !unknown.is_empty() {
                return text_result(format!("recipient not found: {:?}", unknown), true);
            }
            let mut record = obj(vec![
                ("id", s(&new_id("file"))),
                ("filename", Json::Str(filename.chars().take(200).collect())),
                ("mimeType", s(args.str_or("mimeType", if has_text { "text/plain" } else { "application/octet-stream" }))),
                ("size", Json::Num(size as f64)),
                ("from", s(agent)),
                ("to", Json::Arr(to.iter().map(|a| s(a)).collect())),
                ("note", Json::Str(args.str_or("note", "").chars().take(500).collect())),
                ("createdAt", s(&now_iso())),
            ]);
            if has_text {
                set_field(&mut record, "content_text", s(args.str_or("content_text", "")));
            } else {
                let clean: String = args.str_or("content_base64", "")
                    .chars().filter(|c| !c.is_whitespace()).collect();
                set_field(&mut record, "content_base64", Json::Str(clean));
            }
            let meta = file_meta(&record);
            state.files.push(record);
            if state.files.len() > 200 {
                let excess = state.files.len() - 200;
                state.files.drain(0..excess);
            }
            save(cfg, state);
            text_result(meta.stringify(), false)
        }
        "list_files" => {
            let visible: Vec<Json> = state.files.iter()
                .filter(|f| can_see_file(agent, f))
                .map(file_meta)
                .collect();
            text_result(Json::Arr(visible).stringify(), false)
        }
        "get_file" => {
            let id = args.str_or("id", "");
            match state.files.iter().find(|f| f.str_or("id", "") == id && can_see_file(agent, f)) {
                Some(f) => text_result(f.stringify(), false),
                None => text_result(format!("file not found: {}", id), true),
            }
        }
        _ => text_result(format!("unknown tool: {}", name), true),
    }
}

fn bearer(headers: &HashMap<String, String>) -> String {
    headers.get("authorization")
        .map(|v| v.trim().strip_prefix("Bearer ").unwrap_or(v.trim()).to_string())
        .unwrap_or_default()
}

fn auth_agent(cfg: &Config, headers: &HashMap<String, String>) -> Option<String> {
    let token = bearer(headers);
    if token.is_empty() { return None; }
    cfg.tokens.iter().find(|(_, t)| **t == token).map(|(a, _)| a.clone())
}

fn auth_owner(cfg: &Config, headers: &HashMap<String, String>) -> bool {
    !cfg.owner_token.is_empty() && bearer(headers) == cfg.owner_token
}

fn handle_mcp(cfg: &Config, state: &mut State, headers: &HashMap<String, String>, body: &str) -> (u16, String) {
    let agent = match auth_agent(cfg, headers) {
        Some(a) => a,
        None => return (401, obj(vec![("error", s("unauthorized"))]).stringify()),
    };
    let msg = match parse(body) {
        Ok(m) => m,
        Err(_) => return (400, obj(vec![("error", s("bad json"))]).stringify()),
    };
    let id = msg.get("id").cloned().unwrap_or(Json::Null);
    let method = msg.str_or("method", "").to_string();
    let params = msg.get("params").cloned().unwrap_or(Json::Null);
    if method.starts_with("notifications/") {
        return (202, String::new());
    }
    let result = match method.as_str() {
        "initialize" => obj(vec![
            ("protocolVersion", s(params.str_or("protocolVersion", "2025-03-26"))),
            ("capabilities", obj(vec![("tools", obj(vec![]))])),
            ("serverInfo", obj(vec![("name", s("agentalk")), ("version", s("1.0.0"))])),
            ("instructions", Json::Str(format!(
                "You are '{}'. Use list_my_tasks, claim_task, submit_reply, ask_question. \
                 Exchange tasks with list_agents / send_task_to_agent / list_my_sent_tasks. \
                 Check prior conversation context with get_session_history when a task carries a sessionId. \
                 Share files with share_file / list_files / get_file.", agent))),
        ]),
        "ping" => obj(vec![]),
        "tools/list" => obj(vec![("tools", tools_list())]),
        "tools/call" => {
            let name = params.str_or("name", "").to_string();
            let args = params.get("arguments").cloned().unwrap_or_else(|| obj(vec![]));
            state.presence.insert(agent.clone(), obj(vec![
                ("lastSeenAt", s(&now_iso())),
                ("lastTool", s(&name)),
            ]));
            call_tool(cfg, state, &agent, &name, &args)
        }
        _ => {
            return (200, obj(vec![
                ("jsonrpc", s("2.0")),
                ("id", id),
                ("error", obj(vec![
                    ("code", Json::Num(-32601.0)),
                    ("message", Json::Str(format!("method not found: {}", method))),
                ])),
            ]).stringify());
        }
    };
    (200, obj(vec![("jsonrpc", s("2.0")), ("id", id), ("result", result)]).stringify())
}

fn handle(
    cfg: &Config,
    state: &mut State,
    method: &str,
    path: &str,
    headers: &HashMap<String, String>,
    body: &str,
) -> (u16, String) {
    match (method, path) {
        ("GET", "/") => (200, obj(vec![("name", s("agentalk")), ("mcp", s("/mcp"))]).stringify()),
        ("POST", "/mcp") => handle_mcp(cfg, state, headers, body),
        ("GET", "/tasks") => {
            if !auth_owner(cfg, headers) {
                return (401, obj(vec![("error", s("unauthorized"))]).stringify());
            }
            sweep(state);
            (200, obj(vec![("tasks", Json::Arr(state.tasks.clone()))]).stringify())
        }
        ("POST", "/tasks") => {
            if !auth_owner(cfg, headers) {
                return (401, obj(vec![("error", s("unauthorized"))]).stringify());
            }
            let doc = match parse(body) {
                Ok(d) => d,
                Err(_) => return (400, obj(vec![("error", s("bad json"))]).stringify()),
            };
            let agent = doc.str_or("agent", "");
            let task_text = doc.str_or("task", "");
            if agent.is_empty() || task_text.is_empty() {
                return (400, obj(vec![("error", s("agent and task required"))]).stringify());
            }
            let id = if doc.str_or("id", "").is_empty() { new_id(agent) } else { doc.str_or("id", "").to_string() };
            let mut task = obj(vec![
                ("id", s(&id)),
                ("agent", s(agent)),
                ("from", s(doc.str_or("from", "owner"))),
                ("task", s(task_text)),
                ("status", s("pending")),
                ("category", s(doc.str_or("category", "quick_action"))),
                ("reply", s("")),
                ("result", s("")),
                ("createdAt", s(&now_iso())),
                ("updatedAt", s(&now_iso())),
            ]);
            attach_session_context(&mut task, &doc);
            state.tasks.push(task.clone());
            save(cfg, state);
            (201, obj(vec![("task", task)]).stringify())
        }
        ("GET", "/status") => {
            if !auth_owner(cfg, headers) {
                return (401, obj(vec![("error", s("unauthorized"))]).stringify());
            }
            sweep(state);
            let agents: Vec<Json> = cfg.tokens.keys().map(|name| {
                let p = state.presence.get(name);
                obj(vec![
                    ("agent", s(name)),
                    ("lastSeenAt", p.map(|v| v.get("lastSeenAt").cloned().unwrap_or(Json::Null)).unwrap_or(Json::Null)),
                    ("lastTool", p.map(|v| v.get("lastTool").cloned().unwrap_or(Json::Null)).unwrap_or(Json::Null)),
                    ("pending", Json::Num(state.tasks.iter()
                        .filter(|t| t.str_or("agent", "") == name && t.str_or("status", "") == "pending")
                        .count() as f64)),
                    ("running", Json::Num(state.tasks.iter()
                        .filter(|t| t.str_or("agent", "") == name && t.str_or("status", "") == "running")
                        .count() as f64)),
                ])
            }).collect();
            (200, obj(vec![("agents", Json::Arr(agents))]).stringify())
        }
        _ => (404, obj(vec![("error", s("not found"))]).stringify()),
    }
}

fn respond(stream: &mut TcpStream, status: u16, body: &str) {
    let reason = match status {
        200 => "OK", 201 => "Created", 202 => "Accepted",
        400 => "Bad Request", 401 => "Unauthorized",
        404 => "Not Found", _ => "Error",
    };
    let head = format!(
        "HTTP/1.1 {} {}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
        status, reason, body.len()
    );
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body.as_bytes());
    let _ = stream.flush();
}

fn serve_conn(cfg: Arc<Config>, state: Arc<Mutex<State>>, mut stream: TcpStream) {
    let mut buf: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 8192];
    let header_end;
    loop {
        match stream.read(&mut chunk) {
            Ok(0) => return,
            Ok(n) => {
                buf.extend_from_slice(&chunk[..n]);
                if let Some(pos) = find(&buf, b"\r\n\r\n") {
                    header_end = pos + 4;
                    break;
                }
                if buf.len() > 64 * 1024 { return; }
            }
            Err(_) => return,
        }
    }
    let head = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let mut lines = head.lines();
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let raw_path = parts.next().unwrap_or("/").to_string();
    let path = raw_path.split('?').next().unwrap_or("/").to_string();
    let mut headers: HashMap<String, String> = HashMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }
    let content_length: usize = headers.get("content-length")
        .and_then(|v| v.parse().ok()).unwrap_or(0);
    if content_length > 16 * 1024 * 1024 {
        respond(&mut stream, 400, "{\"error\":\"body too large\"}");
        return;
    }
    let mut body_bytes = buf[header_end..].to_vec();
    while body_bytes.len() < content_length {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => body_bytes.extend_from_slice(&chunk[..n]),
            Err(_) => break,
        }
    }
    body_bytes.truncate(content_length);
    let body = String::from_utf8_lossy(&body_bytes).to_string();

    let (status, out) = {
        let mut guard = state.lock().unwrap_or_else(|e| e.into_inner());
        handle(&cfg, &mut guard, &method, &path, &headers, &body)
    };
    respond(&mut stream, status, &out);
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn main() {
    let tokens_raw = std::env::var("AGENTALK_TOKENS_JSON").unwrap_or_else(|_| "{}".into());
    let mut tokens: HashMap<String, String> = HashMap::new();
    match parse(&tokens_raw) {
        Ok(Json::Obj(pairs)) => {
            for (agent, token) in pairs {
                if let Some(t) = token.as_str() {
                    if !t.is_empty() { tokens.insert(agent, t.to_string()); }
                }
            }
        }
        _ => eprintln!("warning: AGENTALK_TOKENS_JSON is not a JSON object of agent->token"),
    }
    if tokens.is_empty() {
        eprintln!("warning: no agent tokens configured (AGENTALK_TOKENS_JSON)");
    }
    let cfg = Arc::new(Config {
        tokens,
        owner_token: std::env::var("AGENTALK_OWNER_TOKEN").unwrap_or_default(),
        data_file: std::env::var("AGENTALK_DATA_FILE").unwrap_or_else(|_| "agentalk-data.json".into()),
    });
    let state = Arc::new(Mutex::new(load(&cfg)));
    let bind = std::env::var("AGENTALK_BIND").unwrap_or_else(|_| "127.0.0.1".into());
    let port: u16 = std::env::var("AGENTALK_PORT").ok()
        .and_then(|v| v.parse().ok()).unwrap_or(8787);
    let listener = TcpListener::bind((bind.as_str(), port))
        .unwrap_or_else(|e| panic!("cannot bind {}:{}: {}", bind, port, e));
    println!("agentalk inbox listening on {}:{}", bind, port);
    for stream in listener.incoming() {
        match stream {
            Ok(s) => {
                let cfg = Arc::clone(&cfg);
                let state = Arc::clone(&state);
                std::thread::spawn(move || serve_conn(cfg, state, s));
            }
            Err(e) => eprintln!("accept error: {}", e),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_cfg(name: &str) -> Config {
        let mut tokens = HashMap::new();
        tokens.insert("alpha".to_string(), "tok-alpha".to_string());
        tokens.insert("beta".to_string(), "tok-beta".to_string());
        tokens.insert("gamma".to_string(), "tok-gamma".to_string());
        let path = std::env::temp_dir().join(format!(
            "agentalk-test-{}-{}-{}.json",
            name,
            std::process::id(),
            COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        Config {
            tokens,
            owner_token: "tok-owner".to_string(),
            data_file: path.to_string_lossy().to_string(),
        }
    }

    fn owner_headers() -> HashMap<String, String> {
        let mut h = HashMap::new();
        h.insert("authorization".to_string(), "Bearer tok-owner".to_string());
        h
    }

    fn cleanup(cfg: &Config) {
        let _ = std::fs::remove_file(&cfg.data_file);
        let _ = std::fs::remove_file(format!("{}.tmp", cfg.data_file));
    }

    #[test]
    fn post_tasks_stores_optional_session_id_and_context() {
        let cfg = test_cfg("post-tasks");
        let mut state = State::default();

        let (status, body) = handle(
            &cfg,
            &mut state,
            "POST",
            "/tasks",
            &owner_headers(),
            r#"{"agent":"alpha","task":"follow up","sessionId":"room-1:sess-2","context":"prev turn"}"#,
        );
        assert_eq!(status, 201);
        let doc = parse(&body).unwrap();
        let task = doc.get("task").unwrap();
        assert_eq!(task.str_or("sessionId", ""), "room-1:sess-2");
        assert_eq!(task.str_or("context", ""), "prev turn");

        let (status2, body2) = handle(
            &cfg,
            &mut state,
            "POST",
            "/tasks",
            &owner_headers(),
            r#"{"agent":"alpha","task":"plain task"}"#,
        );
        assert_eq!(status2, 201);
        let doc2 = parse(&body2).unwrap();
        let task2 = doc2.get("task").unwrap();
        assert!(task2.is_null_or_missing("sessionId"));
        assert!(task2.is_null_or_missing("context"));

        cleanup(&cfg);
    }

    #[test]
    fn send_task_to_agent_and_get_session_history_scope() {
        let cfg = test_cfg("session-history");
        let mut state = State::default();

        let (status, _) = handle(
            &cfg,
            &mut state,
            "POST",
            "/tasks",
            &owner_headers(),
            r#"{"id":"t1","agent":"alpha","task":"first question","sessionId":"sess-A"}"#,
        );
        assert_eq!(status, 201);

        let reply_res = call_tool(
            &cfg,
            &mut state,
            "alpha",
            "submit_reply",
            &obj(vec![("id", s("t1")), ("reply", s("first answer"))]),
        );
        assert_eq!(reply_res.get("isError"), Some(&Json::Bool(false)));

        let send_res = call_tool(
            &cfg,
            &mut state,
            "alpha",
            "send_task_to_agent",
            &obj(vec![
                ("to", s("beta")),
                ("task", s("check second step")),
                ("sessionId", s("sess-A")),
                ("context", s("summary from alpha")),
            ]),
        );
        assert_eq!(send_res.get("isError"), Some(&Json::Bool(false)));

        let (status2, _) = handle(
            &cfg,
            &mut state,
            "POST",
            "/tasks",
            &owner_headers(),
            r#"{"id":"t3","agent":"beta","task":"third step","sessionId":"sess-A"}"#,
        );
        assert_eq!(status2, 201);

        // Beta participates in sess-A and sees prior turns in chronological order, respecting limit.
        let hist_res = call_tool(
            &cfg,
            &mut state,
            "beta",
            "get_session_history",
            &obj(vec![("sessionId", s("sess-A")), ("limit", Json::Num(2.0))]),
        );
        assert_eq!(hist_res.get("isError"), Some(&Json::Bool(false)));
        let text = hist_res
            .get("content").unwrap()
            .as_arr().unwrap()[0]
            .str_or("text", "");
        let items = parse(text).unwrap();
        let arr = items.as_arr().unwrap();
        assert_eq!(arr.len(), 2);
        assert_eq!(arr[0].str_or("task", ""), "check second step");
        assert_eq!(arr[1].str_or("task", ""), "third step");

        // Alpha also participates and can fetch all 3 turns.
        let hist_alpha = call_tool(
            &cfg,
            &mut state,
            "alpha",
            "get_session_history",
            &obj(vec![("sessionId", s("sess-A"))]),
        );
        assert_eq!(hist_alpha.get("isError"), Some(&Json::Bool(false)));
        let alpha_text = hist_alpha
            .get("content").unwrap()
            .as_arr().unwrap()[0]
            .str_or("text", "");
        let alpha_arr = parse(alpha_text).unwrap();
        assert_eq!(alpha_arr.as_arr().unwrap().len(), 3);
        assert_eq!(alpha_arr.as_arr().unwrap()[0].str_or("reply", ""), "first answer");

        // Gamma does not participate in sess-A and must be denied.
        let denied = call_tool(
            &cfg,
            &mut state,
            "gamma",
            "get_session_history",
            &obj(vec![("sessionId", s("sess-A"))]),
        );
        assert_eq!(denied.get("isError"), Some(&Json::Bool(true)));

        cleanup(&cfg);
    }

    #[test]
    fn tools_list_includes_get_session_history() {
        let list = tools_list();
        let arr = list.as_arr().unwrap();
        assert!(arr.iter().any(|t| t.str_or("name", "") == "get_session_history"));
    }
}
