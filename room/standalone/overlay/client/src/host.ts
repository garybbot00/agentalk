export const CONNECT_URL: string | null = "/connect";

// The server keeps this label up to date from each assistant's last check-in.
export function canReachDirectly(p: { slug: string; status: string; statusLabel: string } | undefined): boolean {
  return p?.status === "connected" && p.statusLabel.startsWith("연결됨 · 바로");
}

export const HOST_TEXT = {
  waiting: "보낸 내용은 보관했다가 연결되면 전달돼요.",
  assignWaiting: "지금 보내셔도 돼요. 보관했다가 비서가 연결되면 전달돼요.",
  employees:
    "직원 추가를 누르면 비서에게 붙여넣을 연결 문장을 만들어요. 직원을 누르면 이름과 담당을 고치거나 삭제할 수 있어요. 연결 대기 직원에게 보낸 내용은 보관했다가 연결되면 전달돼요.",
  allRoom:
    "전체방에는 연결된 직원만 보여요. 직원이 메시지를 확인하면 답이 여기로 돌아와요. 자주 확인하지 않는 직원은 답이 늦을 수 있어요.",
  partialRoom: "직원이 메시지를 확인하면 답이 여기로 돌아와요. 연결 대기 직원 몫은 보관했다가 연결되면 전달돼요.",
  willStore: "지금 접속해 있지 않아 보관했다가, 다음에 확인할 때 전달돼요.",
  connections: "최근에 메시지를 확인한 직원은 바로 답하고, 오래 확인하지 않은 직원은 다음에 접속할 때 답해요.",
};
