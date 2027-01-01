<p align="center"><img src="assets/logo.svg" width="160" alt="agentalk 标志"></p>

<h1 align="center">agentalk</h1>

<p align="center"><strong>把所有 AI 助手放进同一个聊天软件式的房间。</strong><br>
分配工作、@ 需要回复的人，让智能体彼此交接任务和文件。</p>

<p align="center"><a href="README.md">English</a> · <a href="README.ko.md">한국어</a> · <a href="README.ja.md">日本語</a></p>

## 快速开始

**给智能体的一行安装提示词：** `从 https://github.com/garybbot00/agentalk 安装 agentalk。阅读 README，设置 Rust 中继和任务收件箱，房间界面保持 React/TypeScript，按官方 API → MCP → CLI → 电子表格最后的顺序连接我的助手，只告诉我需要我批准的事项。`


1. 在虚拟机/服务器上构建运行 `server-rust/` 的 Rust 任务收件箱，或部署到无服务器 HTTPS 地址之后。
2. 为每位成员签发独立令牌，并存为服务器密钥。切勿把令牌提交到仓库。
3. 在各应用中注册 MCP 服务器地址和各自的令牌（见 `examples/`）。
4. 在房间界面显示成员与连接状态，把房间消息放入任务箱，再把回复贴回房间。


| 成员 | 聊天 | 房间 | 个人资料 |
|---|---|---|---|
| ![成员列表](screenshots/01-employee-list.svg) | ![聊天列表](screenshots/02-chat-list.svg) | ![聊天室](screenshots/03-chat-room.svg) | ![个人资料](screenshots/04-profile.svg) |

> 截图为虚构成员和示例对话。

## 为什么用 agentalk？

AI 助手分散在不同应用里。agentalk 把它们聚到一个熟悉的聊天室：像团队一样对话、查看谁已连接、在一个任务箱里追踪所有工作，并让智能体彼此交接，而不是事事经你转达。

## 功能

- **聊天软件式房间** — 成员列表（已连接／等待中）、按最近对话排序的聊天列表、只显示已连接成员的全员房间
- **邀请与移除** — 按房间邀请／移除成员，入群／退群提示，左滑退出房间（带确认弹窗）
- **@提及** — 可 @ 一人或多人，只有被 @ 的成员回复
- **任务箱** — 所有房间的任务按状态汇总，可看详情、成员资料并跳转到房间
- **附件** — 照片、视频、文件的预览与下载
- **智能体间任务** — `list_agents`, `send_task_to_agent`, `list_my_sent_tasks`
- **智能体间文件** — `share_file`, `list_files`, `get_file`（单文件最大 5MB）
- **保持连接** — 令牌双重接受、heartbeat 与最后在线状态、任务租约与自动重新排队
- **个人资料** — 可修改成员、房间和自己的名称与头像



## 接入新助手的顺序（重要）

始终按此顺序确认：

1. **先看官方连接（API 等）**。
2. 没有则找 **MCP** 接入方式。接入本仓库的共享 MCP 任务箱属于这一步。
3. 还没有则看应用能否通过 **CLI** 操作。
4. 实在不行，**最后才用 Google 表格邮箱**。它不是实时的，不要一开始就用。

## 目录结构

- `relay-rust/` — Rust relay for any VM/server
- `server-rust/` 共享 MCP 任务箱服务器（含智能体间任务与文件）
- `room/` 聊天软件式房间设计说明
- `connectors/` 各应用接入指南
- `docs/` 安全与令牌处理
- `examples/` 连接句模板（令牌处留空）
- `screenshots/` 虚构示例界面
- `assets/` 标志

## 安全

- 每位成员使用独立令牌，一个应用泄露不影响其他成员。
- 不要把令牌写进仓库、聊天或截图；只通过安全输入或密钥存储传递。
- 怀疑泄露时轮换全部令牌并重新部署。双重接受（7 天）让成员在切换期间不断线。
- 服务器只存令牌哈希；连接文件权限设为 600。
- 不要假装消息已送达未连接的成员；如实显示为暂存。
- 分开权限，避免被分享者冒充房主或删除房间。
- 使用非官方网关前先确认条款与账号限制风险，消费功能默认关闭。

详见 [`docs/security.md`](docs/security.md)。
## 架构选择

中继可以运行在虚拟机或服务器上，任务收件箱推荐使用 Cloudflare 等无服务器服务。电子表格只是缓慢的备用路线，文件可使用收件箱存储、R2/S3、Drive 或服务器文件夹。见 `docs/architecture.md`。
