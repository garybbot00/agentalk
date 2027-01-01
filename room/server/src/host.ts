import type { Ctx } from "@hatch/space-sdk";

// Everything that differs per host lives here, so `standalone/` can swap
// this one file and share the rest of the room code.

// Employees other than main-agent that this host can reach right now.
// This reference host only reaches main-agent, through ctx.agent.spawnTask.
export async function directSlugs(_ctx: Ctx): Promise<string[]> {
  return [];
}

// Fictional example employees. Replace these rows with your own team.
// Only "main-agent" is wired to the host task channel in this reference
// implementation; the rest demonstrate honest waiting/held states.
export const PARTICIPANT_SEED = [
  {
    slug: "main-agent",
    name: "메인 에이전트",
    kind: "호스트 에이전트",
    role: "조사, 문서 작성, 실행 전반",
    status: "connected" as const,
    statusLabel: "연결됨 · 바로 답해요",
    nextStep: "이 대화방에서 바로 메시지와 작업을 맡기실 수 있어요.",
    color: "#3b4cc0",
    platformType: "host" as const,
    sort: 1,
  },
  {
    slug: "advisor-agent",
    name: "자문 에이전트",
    kind: "외부 자문 서비스 예시",
    role: "검토와 조언",
    status: "connected" as const,
    statusLabel: "연결됨 · 수동 중계 필요",
    nextStep:
      "연결은 확인됐지만 이 방에서 남긴 내용은 아직 자동으로 닿지 않아 보관만 돼요. 실제 통로가 붙으면 그때부터 바로 전달돼요.",
    color: "#6d5bd0",
    platformType: "official_api" as const,
    sort: 2,
  },
  {
    slug: "research-bot",
    name: "리서치봇",
    kind: "외부 비서 서비스 예시",
    role: "자료 조사와 비교",
    status: "relay_waiting" as const,
    statusLabel: "중계 연결 대기",
    nextStep: "공식 API나 MCP 같은 연결 통로를 확인하면 이 방에 붙일 수 있어요.",
    color: "#1e9e6a",
    platformType: "official_api" as const,
    sort: 3,
  },
  {
    slug: "docs-bot",
    name: "문서봇",
    kind: "로컬 프로그램 예시",
    role: "문서 작성과 정리",
    status: "local_waiting" as const,
    statusLabel: "연결 대기 · 공유 작업함 연결 중",
    nextStep: "공유 작업함 연결이 확인되면 이 방에서 바로 맡기실 수 있어요.",
    color: "#c15f3c",
    platformType: "mcp" as const,
    sort: 4,
  },
  {
    slug: "code-bot",
    name: "코드봇",
    kind: "외부 비서 서비스 예시",
    role: "코드 작성과 검토",
    status: "not_connected" as const,
    statusLabel: "아직 연결 안 됨",
    nextStep: "서비스가 API나 MCP를 여는지 확인이 필요해요.",
    color: "#0f8a6d",
    platformType: "cli" as const,
    sort: 5,
  },
  {
    slug: "local-agent-a",
    name: "로컬 에이전트 A",
    kind: "예시 데스크톱 로컬 에이전트",
    role: "예시 데스크톱에서 도는 로컬 작업",
    status: "local_waiting" as const,
    statusLabel: "설치됨 · 연결 대기",
    nextStep: "게이트웨이 연결이 확인되면 이 방에서 바로 대화할 수 있어요.",
    color: "#5b6b82",
    platformType: "gateway" as const,
    sort: 6,
  },
  {
    slug: "local-agent-b",
    name: "로컬 에이전트 B",
    kind: "예시 노트북 로컬 에이전트",
    role: "예시 노트북에서 도는 로컬 작업",
    status: "local_waiting" as const,
    statusLabel: "설치됨 · 연결 대기",
    nextStep: "게이트웨이 연결이 확인되면 이 방에서 바로 대화할 수 있어요.",
    color: "#64748b",
    platformType: "gateway" as const,
    sort: 7,
  },
  {
    slug: "gateway-bot",
    name: "게이트웨이봇",
    kind: "에이전트 관리 도구 예시",
    role: "로컬 에이전트들을 묶는 통로 후보",
    status: "not_connected" as const,
    statusLabel: "아직 연결 안 됨",
    nextStep: "접속 방식을 확인하면 로컬 에이전트들을 묶는 통로로 붙일 수 있어요.",
    color: "#2563eb",
    platformType: "gateway" as const,
    sort: 8,
  },
];

// Fictional example computers. Replace with your own machines; every
// field is editable in the UI.
export const COMPUTER_SEED = [
  {
    name: "예시 데스크톱",
    location: "사무실 예시",
    spec: "예시 사양 — 실제 값으로 바꿔 주세요",
    agentLabel: "로컬 에이전트 A 설치됨",
    status: "waiting" as const,
    statusLabel: "설치됨 · 연결 대기",
    gatewayStatus: "unknown" as const,
    gatewayLabel: "게이트웨이 등록 확인 필요",
    nextStep: "게이트웨이 연결 통로를 확인하면 이 방에서 바로 대화할 수 있어요.",
    sort: 1,
  },
  {
    name: "예시 노트북",
    location: "이동용 예시",
    spec: "예시 사양 — 실제 값으로 바꿔 주세요",
    agentLabel: "로컬 에이전트 B 설치됨",
    status: "waiting" as const,
    statusLabel: "설치됨 · 연결 대기",
    gatewayStatus: "unknown" as const,
    gatewayLabel: "게이트웨이 등록 확인 필요",
    nextStep: "게이트웨이 연결 통로를 확인하면 이 방에서 바로 대화할 수 있어요.",
    sort: 2,
  },
];

// Why, and what happens next, when a message cannot go out right away.
export const STORED_REASON = "이 방에서 바로 전달되는 통로가 아직 없어";
export const STORED_NEXT = " 공유 작업함으로 연결된 직원은 작업함으로 맡기셔야 해요.";
