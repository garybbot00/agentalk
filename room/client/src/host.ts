// Everything that differs per host lives here, so `standalone/` can swap
// this one file and share the rest of the room UI.

// Where the owner connects employees. Null when the host app handles it.
export const CONNECT_URL: string | null = null;

// This reference host only reaches main-agent directly.
export function canReachDirectly(p: { slug: string; status: string; statusLabel: string } | undefined): boolean {
  return p?.slug === "main-agent";
}

export const HOST_TEXT = {
  waiting: "연결 시험과 실제 답 확인 전까지 보낸 내용은 보관만 돼요.",
  assignWaiting: "지금 보내시면 전달되지 않고 이 방에 보관만 돼요. 연결 시험과 실제 답 확인 뒤 맡기실 수 있어요.",
  employees:
    "위 직원 추가에서 플랫폼별 연결 안내를 따라 새 직원을 넣을 수 있어요. 직원을 누르면 역할·연결 정보·시험 결과와 삭제까지 관리할 수 있어요, 사용자님. 연결 대기 직원에게 보낸 내용은 전달되지 않고 보관만 돼요.",
  allRoom:
    "전체방에는 연결된 직원만 보여요. 메인 에이전트에게는 바로 전달돼 답이 여기로 돌아오고, 연결됐지만 이 방에서 바로 닿지 않는 직원 몫은 전달된 척하지 않고 보관해 둘게요.",
  partialRoom:
    "메인 에이전트에게는 바로 전달돼 답이 여기로 돌아오고, 나머지 직원에게는 이 방에서 바로 전달되는 통로가 아직 없어 전달된 척하지 않고 보관해 둘게요.",
  willStore: "이 방에서 바로 전달되는 통로가 아직 없어, 전달하지 않고 보관만 해요.",
  connections:
    "메인 에이전트는 이 방에서 바로 답해요. 연결됐지만 자동 전달 통로가 없는 직원은 보관만 되고, 공유 작업함으로 연결된 직원은 작업함으로 일을 맡기실 수 있어요.",
};
