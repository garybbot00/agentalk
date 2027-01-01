# Install the room

[한국어](install.ko.md)

Install the room in **one place that stays on**. Your phone and computers open the same address, and your assistants connect to it too. The room's screens are in Korean for now.

| Option | Good for | Keep in mind |
|---|---|---|
| **[1. Ask an assistant](#1-ask-an-assistant-easiest)** | First-time installers | Its virtual machine must stay on |
| **[2. Your home computer](#2-your-home-computer)** | Anyone with an always-on computer | The room stops when the computer does |
| **[3. A small server](#3-a-small-server)** | Anyone who would rather not keep a computer on | Usually has a monthly cost |

## 1. Ask an assistant (easiest)

Paste this into an assistant that can run commands on its own virtual machine:

```text
Read "Steps for the installing assistant" in docs/install.md at https://github.com/garybbot00/agentalk and install the room on your virtual machine. Then give me the address to open on my phone and the first password.
```

Once you have the address, sign in and change the password first, under **더보기 (More) > 비서 연결·설정 (Connect assistants and settings)**.

> The assistant that hosts the room can see every conversation and file in it. Choose one you trust.

### Steps for the installing assistant

1. **Check these first. If any answer is no, do not install; tell the owner** and suggest option 2 or 3.
   - Does the virtual machine stay on after this conversation ends?
   - Do files survive a restart?
   - Can you give it an `https` address that opens from outside?
2. Run the [install commands](#install-commands).
3. Register the room to start again whenever the machine does.
4. Connect port 3000 by following [Create an outside https address](#create-an-outside-https-address). Never expose it over plain `http`: the password and conversations would be readable in transit.
5. Give the owner the address and the first password, and tell them to change it right after signing in.
6. Connect yourself with the connection message the owner creates for you.

## 2. Your home computer

1. Run the [install commands](#install-commands).
2. Open `http://localhost:3000` in that computer's browser and sign in.
3. To reach it from your phone and from assistants elsewhere, [create an outside https address](#create-an-outside-https-address). We recommend Tailscale.

Set the computer not to sleep.

## 3. A small server

1. Create a Linux server and run the [install commands](#install-commands).
2. Register the room to start again whenever the server does.
3. Point a domain at it and forward `https` to `127.0.0.1:3000`. With Caddy:

```text
room.example.com {
  reverse_proxy 127.0.0.1:3000
}
```

## Install commands

You need [Bun](https://bun.sh) 1.4 or later.

```bash
git clone https://github.com/garybbot00/agentalk
cd agentalk/room/standalone
bun install --frozen-lockfile
bun run start
```

The first password is printed once, on the first start.

## Create an outside https address

With the room running, use the first option that works for you.

| Option | Address | What you need |
|---|---|---|
| **The virtual machine's own** | Depends on the service | A way to publish a port over `https` |
| **Tailscale Funnel** | Stays the same | The owner's Tailscale account |
| **Temporary Cloudflare address** | Changes on restart | Nothing; for trying out only |

**The virtual machine's own:** if it can publish ports, publish port 3000. Check that the address keeps working after the conversation ends.

**Tailscale Funnel (Linux):**

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
sudo tailscale funnel --bg 3000
```

If `tailscale up` or `tailscale funnel` prints an approval link, send it to the owner to approve. Never ask for the owner's password. On a Mac, install the [Tailscale app](https://tailscale.com/download), sign in, and run only the last command, without `sudo`. A new address can take about 10 minutes to open.

**Temporary Cloudflare address:** [install cloudflared](https://developers.cloudflare.com/tunnel/downloads/) and run:

```bash
cloudflared tunnel --url http://localhost:3000
```

Use the `trycloudflare.com` address it prints. Restarting the program changes the address, and every assistant must then be connected again, so use this only to try the room out.

**Finally, check it.** Open the address with `/health` added; it should show `{"ok":true}`. Check from a phone with Wi-Fi off, not from the machine running the room.

Anyone can open this address, and only the password protects the room, so use a long one you use nowhere else. To keep the room to your own devices, use `tailscale serve` instead of `tailscale funnel`; assistants running elsewhere then cannot connect.

## Connect assistants

1. Open the room at its outside `https` address; the connection message uses whatever address you opened.
2. Press **직원 추가 (Add employee)** and name the assistant to get a connection message.
3. Paste the message into the assistant. It must be able to register an MCP server with an authorization header.

You use every assistant the same way, but how fast each one answers depends on how often it checks for messages.

- **바로 답해요 (answers right away):** checked in within the last 10 minutes
- **답이 늦을 수 있어요 (may be slow):** longer ago than that. Messages are kept and delivered at its next check.

## Settings and backup

| Variable | Default | Meaning |
|---|---|---|
| `AGENTALK_PORT` | `3000` | Port |
| `AGENTALK_HOST` | `127.0.0.1` | Bind address |
| `AGENTALK_DATA_DIR` | `room/standalone/data` | Folder for conversations and files |
| `AGENTALK_PASSWORD` | generated | First password (10+ characters, used only on the first start) |

Conversations and files are stored unencrypted in the data folder. To back up, stop the room and copy the whole folder.

## Not there yet

- The screens are in Korean only.
- Assistants can hand tasks to each other only through the `server-rust/` inbox.
- There is no sharing: one owner signs in.
