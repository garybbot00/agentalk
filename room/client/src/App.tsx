import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, bytesToBase64 } from "@hatch/space-sdk/client";
import { PdfViewer } from "@hatch/space-sdk/pdf";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
  Archive,
  ArrowDown,
  BellRing,
  Copy,
  ArrowUp,
  AtSign,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  LogOut,
  Music,
  Paperclip,
  Menu,
  MessageCircle,
  Monitor,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { CONNECT_URL, HOST_TEXT, canReachDirectly } from "./host";

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
type Participant = State["participants"][number];
type OwnerProfile = State["ownerProfile"];
type Computer = State["computers"][number];
type Room = State["rooms"][number];
type Session = State["sessions"][number];
type Message = State["messages"][number];
type Delivery = Message["deliveries"][number];
type TaskItem = State["tasks"][number];
type Attachment = Message["attachments"][number];
type Tab = "employees" | "chats" | "tasks" | "more";

// Public example avatars are initials on each employee's color. Uploaded
// profile photos replace them; no employee artwork is bundled.
const LOCAL_AGENT_BADGE: Record<string, { label: string }> = {
  "local-agent-a": { label: "A" },
  "local-agent-b": { label: "B" },
};

function placeholderAvatar(label: string, background: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="44" fill="${background}"/><text x="64" y="82" text-anchor="middle" font-family="sans-serif" font-size="52" font-weight="700" fill="#ffffff">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
const avatarOwner = placeholderAvatar("사", "#3b4cc0");
const avatarTeam = placeholderAvatar("팀", "#f2c94c");

const STATUS_DOT: Record<Participant["status"], string> = {
  connected: "var(--ok)",
  relay_waiting: "var(--wait)",
  local_waiting: "var(--wait)",
  not_connected: "#b6b6bc",
};

const DELIVERY_LABEL: Record<Delivery["state"], string> = {
  sent_working: "전달됨 · 답 기다리는 중",
  stored_waiting: "보관 중 · 이 방 전달 대기",
  replied: "답 도착",
  done: "완료",
  canceled: "취소됨",
};

type PlatformType = Exclude<Participant["platformType"], "host">;
type ConnectionConfig = {
  platformType: PlatformType;
  connectionTarget: string;
  authType: Participant["authType"];
  secretRef: string;
  connectionNotes: string;
};

// 연결 순서는 공식 → MCP → CLI/로컬 게이트웨이 → 스프레드시트 마지막이에요.
// 특정 플랫폼 이름을 코드에 박지 않고, 사용자가 쓰는 플랫폼의 공식
// 문서에서 확인한 주소·명령만 입력하게 해요.
const PLATFORM_GUIDES: {
  id: PlatformType;
  order: string;
  label: string;
  summary: string;
  targetLabel: string;
  targetPlaceholder: string;
  steps: string[];
  caution: string;
}[] = [
  {
    id: "official_api",
    order: "1순위",
    label: "공식 API·공식 연동",
    summary: "플랫폼이 공식으로 여는 API, 웹훅, 앱 연동이 있으면 가장 먼저 써요.",
    targetLabel: "공식 API 주소",
    targetPlaceholder: "https://api.example.com/v1/...",
    steps: [
      "플랫폼 공식 문서에서 API·웹훅·앱 연동이 있는지 확인해요.",
      "공식 주소와 인증 방식을 입력하고, 비밀값은 호스트 비밀 저장소에 넣어요.",
      "여기에는 비밀값 이름만 적고 연결 시험을 해요.",
      "시험 메시지에 실제 답이 돌아오면 연결됨으로 바꿔요.",
    ],
    caution: "비공식 우회보다 계정 제한 위험이 낮아요. 공식 통로가 있으면 다른 방식은 쓰지 마세요.",
  },
  {
    id: "mcp",
    order: "2순위",
    label: "MCP 서버",
    summary: "공식 연동이 없을 때, 플랫폼이나 중계 서버가 MCP를 열면 붙여요.",
    targetLabel: "MCP 서버 주소",
    targetPlaceholder: "https://example.com/mcp",
    steps: [
      "플랫폼이 MCP 클라이언트인지, MCP 서버를 여는지 확인해요.",
      "공유 작업함 MCP 서버 주소를 플랫폼 설정에 등록해요.",
      "직원별 비밀값을 따로 발급해 비밀 저장소에 넣고 이름만 적어요.",
      "연결 시험 뒤 시험 작업을 넣어 답이 돌아오는지 확인해요.",
    ],
    caution: "직원마다 다른 비밀값을 써야 한 곳이 새어도 나머지가 안전해요.",
  },
  {
    id: "cli",
    order: "3순위",
    label: "CLI 프로그램",
    summary: "공식 API와 MCP가 없을 때, 컴퓨터에서 명령으로 부를 수 있는지 살펴봐요.",
    targetLabel: "CLI 명령",
    targetPlaceholder: "example-agent --help",
    steps: [
      "프로그램 도움말에서 비대화형 실행과 결과 출력 방식을 확인해요.",
      "셸 기호 없이 프로그램 이름과 안전한 옵션만 적어요.",
      "호스트 컴퓨터에서 버전 확인 명령으로 설치 여부를 확인해요.",
      "작업 전달·답 회수 방식을 붙인 뒤 실제 답으로 확인해요.",
    ],
    caution: "보안상 이 화면에서 임의 명령을 실행하지 않아요. 자동 실행 전 권한 범위를 좁혀 주세요.",
  },
  {
    id: "gateway",
    order: "3순위 보조",
    label: "로컬 게이트웨이",
    summary: "컴퓨터 안 에이전트를 게이트웨이 주소로 묶어 연결해요.",
    targetLabel: "게이트웨이 주소",
    targetPlaceholder: "https://gateway.example.com/agent",
    steps: [
      "게이트웨이에 컴퓨터와 에이전트를 등록해요.",
      "게이트웨이 주소와 인증 방식을 입력해요.",
      "비밀값은 비밀 저장소에 넣고 이름만 적어요.",
      "연결 시험 뒤 세션 동기화와 실제 답을 확인해요.",
    ],
    caution: "로컬 주소를 외부에 열 때는 HTTPS와 인증을 꼭 걸어 주세요.",
  },
  {
    id: "spreadsheet",
    order: "마지막",
    label: "스프레드시트 우편함",
    summary: "위 통로가 모두 없을 때만 쓰는 느린 우편함 방식이에요.",
    targetLabel: "스프레드시트 주소 또는 문서 ID",
    targetPlaceholder: "https://docs.example.com/spreadsheets/...",
    steps: [
      "작업 행과 답 행의 열 이름을 정해요.",
      "직원 앱이 주기적으로 pending 행을 확인하게 해요.",
      "시험 행을 넣어 답과 done 상태가 돌아오는지 확인해요.",
      "실시간이 아니라는 점을 직원 상태 문구에 적어요.",
    ],
    caution: "실시간 대화가 아니에요. 공식·MCP·CLI 통로가 생기면 바로 옮겨 주세요.",
  },
  {
    id: "manual",
    order: "기록만",
    label: "수동 기록만",
    summary: "아직 연결하지 않고 직원 정보와 보관 메시지만 남겨요.",
    targetLabel: "메모용 연결 정보",
    targetPlaceholder: "아직 없음",
    steps: ["연결 통로를 확인하면 위 순서대로 다시 골라 주세요."],
    caution: "보낸 내용은 전달되지 않고 보관만 돼요.",
  },
];

function platformLabel(platformType: Participant["platformType"]): string {
  if (platformType === "host") return "호스트 에이전트";
  return PLATFORM_GUIDES.find((g) => g.id === platformType)?.label ?? platformType;
}

function connectionMethod(p: Participant): string {
  if (p.platformType === "host")
    return "이 대화방에서 바로 연결돼 있어요. 보내시면 메인 에이전트에게 곧장 전달돼요.";
  const label = platformLabel(p.platformType);
  const target = p.connectionTarget ? ` 연결 정보: ${p.connectionTarget}` : " 연결 정보는 아직 입력되지 않았어요.";
  if (p.status === "connected")
    return `${label}으로 연결이 확인됐어요 (${p.statusLabel}).${target}`;
  return `${label} 연결 대기예요.${target} ${HOST_TEXT.waiting}`;
}

function assignableText(p: Participant): string {
  if (p.platformType === "host")
    return "메시지와 작업을 바로 맡기실 수 있어요. 조사, 문서 작성, 실행 전반을 맡아요.";
  if (p.status === "connected")
    return `${p.role} — ${platformLabel(p.platformType)} 통로로 일을 맡기실 수 있어요.`;
  return HOST_TEXT.assignWaiting;
}

function bubbleTime(iso: string) {
  return new Date(iso).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
}
function chatListTime(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return bubbleTime(iso);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "어제";
  if (d.getFullYear() === now.getFullYear())
    return d.toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });
  return d.toLocaleDateString("ko-KR", { year: "numeric", month: "numeric", day: "numeric" });
}
function dateLabel(iso: string) {
  return new Date(iso).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  });
}
function timeLabel(iso: string) {
  return new Date(iso).toLocaleString("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
function fullTimeLabel(iso: string) {
  return new Date(iso).toLocaleString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

// 기다린 시간은 화면이 열려 있는 동안 30초마다 다시 계산해요. 오래
// 기다리는 일이 자동으로 눈에 띄게요, 사용자님.
function useNow(stepMs = 30000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), stepMs);
    return () => clearInterval(t);
  }, [stepMs]);
  return now;
}

// 재촉 기준이에요. 메인 에이전트에게 전달돼 답을 기다리는 일은 10분이 넘으면
// 재촉 필요, 1시간이 넘으면 오래 대기로 표시해요. 아직 닿지 않은 보관
// 중인 일은 재촉이 닿지 않으니, 하루가 넘으면 오래 보관 중으로 표시하고
// 그 직원에게 직접 전할 재촉 문장을 복사할 수 있게 해요.
const NUDGE_DUE_MS = 10 * 60 * 1000;
const NUDGE_OVERDUE_MS = 60 * 60 * 1000;
const STORED_OLD_MS = 24 * 60 * 60 * 1000;

type NudgeLevel = "none" | "due" | "overdue" | "stored-old";

function isOpenTask(t: TaskItem) {
  return t.state === "sent_working" || t.state === "stored_waiting";
}
function taskWaitMs(t: TaskItem, now: number) {
  return Math.max(0, now - new Date(t.createdAt).getTime());
}
function nudgeLevel(t: TaskItem, now: number): NudgeLevel {
  const waited = taskWaitMs(t, now);
  if (t.state === "sent_working") {
    if (waited >= NUDGE_OVERDUE_MS) return "overdue";
    if (waited >= NUDGE_DUE_MS) return "due";
  }
  if (t.state === "stored_waiting" && waited >= STORED_OLD_MS) return "stored-old";
  return "none";
}
function waitLabel(ms: number) {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "방금";
  if (minutes < 60) return `${minutes}분`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours}시간 ${minutes % 60}분` : `${hours}시간`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days}일 ${hours % 24}시간` : `${days}일`;
}

// 전달 실패를 알리는 안내문은 직원 답이 아니에요.
function isNoticeReply(text: string | null) {
  return (
    !!text &&
    (text.startsWith("안내") ||
      text.includes("아직 답을 받지 못했어요") ||
      text.includes("전달하지 못했습니다"))
  );
}

function NudgeBadge({ task, now }: { task: TaskItem; now: number }) {
  const level = nudgeLevel(task, now);
  if (level === "none") return null;
  const waited = waitLabel(taskWaitMs(task, now));
  const label =
    level === "overdue"
      ? `오래 대기 중 · ${waited}째`
      : level === "due"
        ? `재촉 필요 · ${waited}째`
        : `오래 보관 중 · ${waited}째`;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-px text-[11px] font-bold text-white"
      style={{ background: level === "overdue" ? "var(--badge)" : "var(--wait)" }}
    >
      <BellRing size={11} aria-hidden /> {label}
    </span>
  );
}

// 새 답 알림음이에요. 브라우저 정책상 사용자님이 화면을 한 번 누른 뒤부터만
// 소리가 나요. 누르기 전에는 배지와 알림으로만 알려 드려요.
let replyAudioCtx: AudioContext | null = null;
function unlockReplySound() {
  try {
    if (!replyAudioCtx) {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return;
      replyAudioCtx = new AC();
    }
    if (replyAudioCtx.state === "suspended") void replyAudioCtx.resume();
  } catch {
    // 소리를 못 켜도 배지·알림은 그대로 동작해요.
  }
}
function playReplyChime() {
  const ctx = replyAudioCtx;
  if (!ctx || ctx.state !== "running") return;
  try {
    [880, 1174.66].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + i * 0.15;
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.12, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.4);
    });
  } catch {
    // 소리 실패가 화면을 막으면 안 돼요.
  }
}

// 사용자님이 올린 사진이 있으면 그 사진을, 없으면 기본 그림을 써요.
function participantImageSrc(p: Participant): string | undefined {
  return p.imageUrl ?? undefined;
}

function Avatar({
  p,
  size = 48,
  showStatus = true,
}: {
  p: Participant;
  size?: number;
  showStatus?: boolean;
}) {
  const localAgent = LOCAL_AGENT_BADGE[p.slug];
  const src = participantImageSrc(p);
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      <span className="squircle block" style={{ width: size, height: size, background: p.color }}>
        {src ? (
          <img
            src={src}
            alt=""
            decoding="async"
            draggable={false}
          />
        ) : (
          <span
            className="flex h-full w-full items-center justify-center font-bold text-white"
            style={{ fontSize: size * 0.36 }}
          >
            {p.name.slice(0, 1)}
          </span>
        )}
      </span>
      {localAgent && size >= 40 && (
        <span className="absolute -right-1 -bottom-1 rounded-full bg-[#191919] px-1.5 py-px text-[10px] font-bold whitespace-nowrap text-white">
          {localAgent.label}
        </span>
      )}
      {showStatus && (
        <span
          aria-hidden
          className="absolute right-0 bottom-0 rounded-full border-2 border-[var(--surface)]"
          style={{
            width: Math.max(10, size * 0.26),
            height: Math.max(10, size * 0.26),
            background: STATUS_DOT[p.status],
          }}
        />
      )}
    </span>
  );
}

function RoomAvatar({ room, bySlug, size = 48 }: { room: Room; bySlug: Map<string, Participant>; size?: number }) {
  if (room.imageUrl) {
    return (
      <span className="squircle block shrink-0" style={{ width: size, height: size }}>
        <img src={room.imageUrl} alt="" />
      </span>
    );
  }
  if (room.isAll) {
    return (
      <span className="squircle block" style={{ width: size, height: size }}>
        <img src={avatarTeam} alt="" />
      </span>
    );
  }
  const parts = room.participantSlugs
    .map((s) => bySlug.get(s))
    .filter((p): p is Participant => Boolean(p));
  const first = parts[0];
  if (parts.length <= 1 && first) return <Avatar p={first} size={size} showStatus={false} />;
  const shown = parts.slice(0, 4);
  return (
    <span
      className="squircle grid shrink-0 grid-cols-2 bg-[var(--surface-alt)]"
      style={{ width: size, height: size }}
      aria-hidden
    >
      {shown.map((p) => {
        const src = participantImageSrc(p);
        return src ? (
          <img
            key={p.slug}
            src={src}
            alt=""
            style={{
              width: size / 2,
              height: size / 2,
              objectFit: "cover",
            }}
          />
        ) : (
          <span
            key={p.slug}
            className="flex items-center justify-center font-bold text-white"
            style={{ width: size / 2, height: size / 2, background: p.color, fontSize: size * 0.22 }}
          >
            {p.name.slice(0, 1)}
          </span>
        );
      })}
    </span>
  );
}

// 올린 사진을 가운데 정사각형으로 잘라 512px JPEG로 줄여요. 프로필·방
// 사진은 작게 보이니 원본을 그대로 올릴 필요가 없어요.
async function fileToSquareImage(
  file: File,
): Promise<{ dataBase64: string; mimeType: "image/jpeg" }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () =>
        reject(new Error("이 사진은 읽지 못했어요, 사용자님. 다른 사진으로 골라 주세요."));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error("이 사진은 읽지 못했어요, 사용자님. 다른 사진으로 골라 주세요.");
    const size = Math.min(512, side);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) throw new Error("사진을 줄이지 못했어요, 사용자님. 다시 골라 주세요.");
    ctx2d.drawImage(
      img,
      (img.naturalWidth - side) / 2,
      (img.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      size,
      size,
    );
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    if (!blob) throw new Error("사진을 줄이지 못했어요, 사용자님. 다시 골라 주세요.");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { dataBase64: bytesToBase64(bytes), mimeType: "image/jpeg" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// 사진 바꾸기·기본 사진으로 되돌리기 단추예요. 고르면 바로 저장돼요.
function PhotoPicker({
  label,
  hasCustom,
  pending,
  onPick,
  onReset,
}: {
  label: string;
  hasCustom: boolean;
  pending: boolean;
  onPick: (file: File) => void;
  onReset: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        aria-label={`${label} 사진 파일 고르기`}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onPick(f);
        }}
      />
      <button
        type="button"
        aria-label={`${label} 사진 바꾸기`}
        disabled={pending}
        onClick={() => inputRef.current?.click()}
        className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-medium disabled:opacity-50"
      >
        {pending ? "올리는 중이에요…" : "사진 바꾸기"}
      </button>
      {hasCustom && (
        <button
          type="button"
          aria-label={`${label} 기본 사진으로 되돌리기`}
          disabled={pending}
          onClick={onReset}
          className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--dim)] disabled:opacity-50"
        >
          기본 사진으로
        </button>
      )}
    </span>
  );
}

// 작업함 배지는 안 읽음이 아니라 아직 끝나지 않은 일 수라 주황으로 구분해요.
// 재촉할 일이 있으면 빨갛게 바뀌어 바로 눈에 띄어요, 사용자님.
function OpenTaskBadge({
  count,
  urgent = false,
  pulse = false,
}: {
  count: number;
  urgent?: boolean;
  pulse?: boolean;
}) {
  if (count <= 0) return null;
  return (
    <span
      className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-px text-xs font-bold text-white ${
        pulse ? "badge-pop" : ""
      }`}
      style={{ background: urgent ? "var(--badge)" : "var(--wait)" }}
    >
      {count}
    </span>
  );
}

function UnreadBadge({ count, pulse = false }: { count: number; pulse?: boolean }) {
  if (count <= 0) return null;
  return (
    <span
      className={`inline-flex min-w-5 items-center justify-center rounded-full bg-[var(--badge)] px-1.5 py-px text-xs font-bold text-white ${
        pulse ? "badge-pop" : ""
      }`}
    >
      {count}
    </span>
  );
}

// 첨부 파일 크기 표시예요.
function formatBytes(size: number): string {
  if (size < 1024) return `${size}B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)}KB`;
  return `${(size / (1024 * 1024)).toFixed(1)}MB`;
}

function AttachmentIcon({ mimeType }: { mimeType: string }) {
  if (mimeType.startsWith("image/")) return <ImageIcon size={20} aria-hidden />;
  if (mimeType.startsWith("video/")) return <Film size={20} aria-hidden />;
  if (mimeType.startsWith("audio/")) return <Music size={20} aria-hidden />;
  return <FileText size={20} aria-hidden />;
}

// 첨부 파일 한 개: 사진은 눌러 크게 보고, 동영상·소리는 바로 재생하고,
// PDF는 미리보기 단추로 펼쳐 보고, 모든 파일은 내려받을 수 있어요.
function AttachmentView({ a }: { a: Attachment }) {
  const [zoom, setZoom] = useState(false);
  const [showPdf, setShowPdf] = useState(false);
  if (!a.url) {
    return (
      <p className="rounded-xl bg-[var(--surface)] px-3 py-2 text-sm">
        {a.name} · 파일을 불러오지 못했어요, 사용자님.
      </p>
    );
  }
  const download = (
    <a
      href={a.url}
      download={a.name}
      target="_blank"
      rel="noreferrer"
      aria-label={`${a.name} 다운로드`}
      className="inline-flex items-center gap-1 rounded-full bg-[#191919]/80 px-2.5 py-1 text-xs font-bold text-white"
    >
      <Download size={13} aria-hidden /> 다운로드
    </a>
  );
  if (a.mimeType.startsWith("image/")) {
    return (
      <div className="flex flex-col items-start gap-1">
        <button
          type="button"
          aria-label={`${a.name} 사진 크게 보기`}
          onClick={() => setZoom(true)}
          className="block overflow-hidden rounded-2xl"
        >
          <img
            src={a.url}
            alt={a.name}
            className="max-h-64 w-auto max-w-full object-contain"
            loading="lazy"
          />
        </button>
        <span className="flex items-center gap-2 text-xs opacity-80">
          {a.name} · {formatBytes(a.size)} {download}
        </span>
        {zoom && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${a.name} 크게 보기`}
            className="fixed inset-0 z-[70] flex flex-col items-center justify-center gap-3 bg-black/90 p-4"
            onClick={() => setZoom(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setZoom(false);
            }}
          >
            <img
              src={a.url}
              alt={a.name}
              className="max-h-[80vh] w-auto max-w-full object-contain"
            />
            <span className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
              {download}
              <button
                type="button"
                autoFocus
                aria-label="크게 보기 닫기"
                onClick={() => setZoom(false)}
                className="rounded-full bg-white px-3 py-1 text-xs font-bold text-[#191919]"
              >
                닫기
              </button>
            </span>
          </div>
        )}
      </div>
    );
  }
  if (a.mimeType.startsWith("video/")) {
    return (
      <div className="flex flex-col items-start gap-1">
        <video
          src={a.url}
          controls
          preload="metadata"
          aria-label={`${a.name} 동영상`}
          className="max-h-72 w-full max-w-md rounded-2xl bg-black"
        />
        <span className="flex items-center gap-2 text-xs opacity-80">
          {a.name} · {formatBytes(a.size)} {download}
        </span>
      </div>
    );
  }
  if (a.mimeType.startsWith("audio/")) {
    return (
      <div className="flex flex-col items-start gap-1">
        <audio src={a.url} controls preload="metadata" aria-label={`${a.name} 소리`} className="w-full max-w-md" />
        <span className="flex items-center gap-2 text-xs opacity-80">
          {a.name} · {formatBytes(a.size)} {download}
        </span>
      </div>
    );
  }
  return (
    <div className="w-full max-w-md rounded-2xl bg-[var(--surface)] p-3 text-[var(--text)] shadow-sm">
      <div className="flex items-center gap-2.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-alt)]">
          <AttachmentIcon mimeType={a.mimeType} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{a.name}</span>
          <span className="block text-xs text-[var(--dim)]">{formatBytes(a.size)}</span>
        </span>
        {a.mimeType === "application/pdf" && (
          <button
            type="button"
            aria-label={`${a.name} PDF 미리보기 ${showPdf ? "닫기" : "열기"}`}
            aria-expanded={showPdf}
            onClick={() => setShowPdf(!showPdf)}
            className="shrink-0 rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-bold"
          >
            {showPdf ? "미리보기 닫기" : "미리보기"}
          </button>
        )}
        {download}
      </div>
      {showPdf && a.mimeType === "application/pdf" && (
        <PdfViewer
          src={a.url}
          ariaLabel={`${a.name} PDF 미리보기`}
          className="mt-3 max-h-[70vh] w-full overflow-auto rounded-xl border border-[var(--border)]"
          labels={{
            loading: "PDF를 불러오고 있어요, 사용자님…",
            loadError: "PDF를 열지 못했어요, 사용자님. 다운로드해서 열어 보세요.",
            pageError: "이 페이지를 보여 주지 못했어요, 사용자님.",
            previousPage: "이전 페이지",
            nextPage: "다음 페이지",
            pageIndicator: (page, total) => `${page} / ${total}쪽`,
            navigationAriaLabel: "PDF 페이지 이동",
            pageAriaLabel: (page, total) => `PDF ${page}쪽, 모두 ${total}쪽`,
          }}
        />
      )}
    </div>
  );
}

function AttachmentList({ attachments }: { attachments: Attachment[] }) {
  if (attachments.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {attachments.map((a) => (
        <AttachmentView key={a.id} a={a} />
      ))}
    </div>
  );
}

// 채팅방 목록 한 줄이에요. 왼쪽으로 끌면(휴대폰 손가락·PC 마우스 모두)
// 오른쪽에 빨간 나가기 상자가 드러나고, 나가기를 누르면 바로 지워지지
// 않고 확인창이 먼저 떠요. 전체방은 나갈 수 없어 끌리지 않아요.
const LEAVE_BOX_WIDTH = 88;

function SwipeableRoomRow({
  room,
  bySlug,
  selected,
  open,
  onOpenChange,
  onSelect,
  onLeave,
}: {
  room: Room;
  bySlug: Map<string, Participant>;
  selected: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: () => void;
  onLeave: () => void;
}) {
  const canLeave = !room.isAll;
  const [dragX, setDragX] = useState<number | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    base: number;
    axis: "x" | "y" | null;
  } | null>(null);
  // 끌고 난 직후 따라오는 클릭이 방을 열어 버리지 않게 잠깐만 막아요.
  // 포인터 캡처 때문에 그 클릭이 버튼까지 안 닿을 수도 있어, 시간이 지나면
  // 저절로 풀리게 해 다음 클릭이 무시되지 않게 해요.
  const suppressClickUntilRef = useRef(0);
  const offset = dragX ?? (open && canLeave ? -LEAVE_BOX_WIDTH : 0);

  function endDrag(commit: boolean) {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.axis !== "x") {
      setDragX(null);
      return;
    }
    suppressClickUntilRef.current = Date.now() + 350;
    if (commit) onOpenChange(offset < -LEAVE_BOX_WIDTH / 2);
    setDragX(null);
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!canLeave || (e.pointerType === "mouse" && e.button !== 0)) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      base: open ? -LEAVE_BOX_WIDTH : 0,
      axis: null,
    };
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (drag.axis === null) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
      // 세로로 끌면 목록 스크롤이니 손을 떼고, 가로로 끌 때만 방을 밀어요.
      drag.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (drag.axis === "y") {
        dragRef.current = null;
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setDragX(Math.min(0, Math.max(-LEAVE_BOX_WIDTH, drag.base + dx)));
  }

  function onRowClick() {
    if (Date.now() < suppressClickUntilRef.current) {
      suppressClickUntilRef.current = 0;
      return;
    }
    // 나가기가 드러난 상태에서 줄을 누르면 방을 열지 않고 닫기만 해요.
    if (open) {
      onOpenChange(false);
      return;
    }
    onSelect();
  }

  function onRowKeyDown(e: ReactKeyboardEvent<HTMLButtonElement>) {
    if (!canLeave) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      onOpenChange(true);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      onOpenChange(false);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      onLeave();
    }
  }

  return (
    <li className="relative overflow-hidden">
      {canLeave && (
        <button
          type="button"
          aria-label={`${room.name} 방 나가기`}
          aria-hidden={!open}
          tabIndex={open ? 0 : -1}
          onClick={onLeave}
          className="absolute top-0 right-0 flex h-full flex-col items-center justify-center gap-1 bg-red-600 text-sm font-bold text-white"
          style={{ width: LEAVE_BOX_WIDTH }}
        >
          <LogOut size={20} aria-hidden />
          나가기
        </button>
      )}
      <div
        className="relative touch-pan-y bg-[var(--surface)] select-none [&_img]:pointer-events-none"
        style={{
          transform: `translateX(${offset}px)`,
          transition: dragX === null ? "transform 0.2s ease-out" : "none",
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => endDrag(true)}
        onPointerCancel={() => endDrag(false)}
        onDragStart={(e) => e.preventDefault()}
      >
        <button
          type="button"
          aria-label={`${room.name} 채팅방 열기, 참여자 ${room.participantSlugs.length}명, 안 읽음 ${room.unreadCount}건${canLeave ? ". 왼쪽으로 끌면 나가기가 나와요" : ""}`}
          aria-pressed={selected}
          onClick={onRowClick}
          onKeyDown={onRowKeyDown}
          className={`flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-[var(--surface-alt)] ${
            selected ? "bg-[var(--surface-alt)]" : ""
          }`}
        >
          <RoomAvatar room={room} bySlug={bySlug} size={52} />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-1.5">
              <strong className="truncate font-medium">{room.name}</strong>
              {room.participantSlugs.length > 1 && (
                <span className="shrink-0 text-sm text-[var(--dim)]">
                  {room.participantSlugs.length}
                </span>
              )}
            </span>
            <span className="mt-0.5 block truncate text-sm text-[var(--dim)]">
              {room.lastMessageBody
                ? `${room.lastMessageKind === "task" ? "[작업] " : ""}${room.lastMessageBody}`
                : `아직 대화가 없어요 · 세션 ${room.sessionCount}개`}
            </span>
          </span>
          <span className="flex shrink-0 flex-col items-end gap-1">
            <span className="text-xs text-[var(--dim)]">{chatListTime(room.lastActivityAt)}</span>
            <UnreadBadge count={room.unreadCount} />
            {room.waitingCount > 0 && (
              <span className="text-xs text-[var(--dim)]">대기 {room.waitingCount}</span>
            )}
          </span>
        </button>
      </div>
    </li>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("employees");
  // detail: 상세(작업·프로필)가 대화 칸 자리에 열린 상태예요. 휴대폰에서는
  // 목록을 덮는 전체 화면이 되고, 넓은 창에서는 목록 옆 칸에 떠요.
  const [screen, setScreen] = useState<"list" | "room" | "new" | "detail">("list");
  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [initialized, setInitialized] = useState(false);
  // 상세는 떠다니는 창이 아니라 대화 칸 자리에 열려요. 프로필에서 일을
  // 누르고 그 일에서 직원을 누르는 식으로 겹쳐 열릴 수 있어 쌓아 두고,
  // 뒤로 가면 바로 앞 상세가 다시 보여요. id만 들고 있어 자동 확인 때마다
  // 상태·답이 최신으로 따라와요.
  const [detailStack, setDetailStack] = useState<
    (
      | { type: "profile"; slug: string }
      | { type: "task"; deliveryId: number }
      | { type: "owner" }
      | { type: "addEmployee" }
    )[]
  >([]);
  const [showRoomMenu, setShowRoomMenu] = useState(false);
  const [showComposerOptions, setShowComposerOptions] = useState(false);
  const [employeeQuery, setEmployeeQuery] = useState("");
  const [chatQuery, setChatQuery] = useState("");
  const [newQuery, setNewQuery] = useState("");
  const [showArchivedChats, setShowArchivedChats] = useState(false);

  const state = useQuery({
    queryKey: ["state", selectedSessionId],
    queryFn: () => api.getState(selectedSessionId ? { sessionId: selectedSessionId } : {}),
    refetchInterval: 4000,
    // 새 대화가 와도 화면을 비우지 않고 이전 화면 위에 그대로 얹어요.
    // 창에 다시 들어올 때의 자동 새로고침도 꺼서 깜빡임을 없애요.
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const [lastStatusCheckedAt, setLastStatusCheckedAt] = useState<number | null>(null);
  const [statusRefreshing, setStatusRefreshing] = useState(false);
  const [statusRefreshError, setStatusRefreshError] = useState("");

  useEffect(() => {
    if (lastStatusCheckedAt === null && state.dataUpdatedAt > 0) {
      setLastStatusCheckedAt(state.dataUpdatedAt);
    }
  }, [lastStatusCheckedAt, state.dataUpdatedAt]);

  async function refreshConnectionStatus() {
    setStatusRefreshing(true);
    setStatusRefreshError("");
    try {
      const result = await state.refetch();
      if (result.error) throw result.error;
      setLastStatusCheckedAt(Date.now());
      setNotice("연결 상태를 다시 확인했어요, 사용자님.");
    } catch (e) {
      setStatusRefreshError(
        `연결 상태를 다시 읽지 못했어요, 사용자님. ${e instanceof Error ? e.message : "잠시 뒤 다시 눌러 주세요."}`,
      );
    } finally {
      setStatusRefreshing(false);
    }
  }

  const [body, setBody] = useState("");
  // 보내기 전에 골라 둔 첨부 파일이에요. 미리보기 주소(object URL)를
  // 함께 들고 있다가 지우거나 보낸 뒤에 놓아 줘요.
  const [pendingFiles, setPendingFiles] = useState<
    { id: number; file: File; url: string }[]
  >([]);
  const pendingFileIdRef = useRef(0);
  const attachInputRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<"message" | "task">("message");
  const [recipients, setRecipients] = useState<string[]>(["main-agent"]);
  // 멘션한 직원들. 한 명 이상 멘션하면 받는 직원 선택 대신 멘션한
  // 직원들에게만 전달돼, 그 직원들만 답해요.
  const [mentions, setMentions] = useState<string[]>([]);
  // 입력칸에서 @ 뒤에 쓰고 있는 글자. null이면 멘션 목록이 닫힌 상태예요.
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionHighlight, setMentionHighlight] = useState(0);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [notice, setNotice] = useState("");
  // 새 답 알림음 켜기/끄기예요. 더보기에서 바꾸실 수 있고, 이 기기에 기억해요.
  const [soundOn, setSoundOn] = useState<boolean>(() => {
    try {
      return localStorage.getItem("agentalk-reply-sound") !== "off";
    } catch {
      return true;
    }
  });
  function toggleSound() {
    setSoundOn((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("agentalk-reply-sound", next ? "on" : "off");
      } catch {
        // 기억하지 못해도 이번 화면에서는 그대로 적용돼요.
      }
      if (next) {
        unlockReplySound();
        // 켜는 순간 짧게 들려 드려서 소리가 나는지 바로 확인하실 수 있게 해요.
        setTimeout(playReplyChime, 60);
      }
      return next;
    });
  }
  // 브라우저 정책상 화면을 한 번 누르거나 키를 누른 뒤부터 소리가 나요.
  useEffect(() => {
    const unlock = () => unlockReplySound();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);
  const [bodyError, setBodyError] = useState("");
  const feedRef = useRef<HTMLDivElement>(null);
  const feedInnerRef = useRef<HTMLDivElement>(null);
  // 맨 아래에 붙어 있는지 여부. 붙어 있을 때만 새 대화를 따라 내려가고,
  // 위를 읽고 계실 때는 화면을 건드리지 않아요.
  const pinnedToBottomRef = useRef(true);
  const [showNewBelow, setShowNewBelow] = useState(false);
  const lastTimelineKeyRef = useRef<string | null>(null);
  const lastReadStampRef = useRef<string | null>(null);

  const [newRoomName, setNewRoomName] = useState("");
  const [newRoomSlugs, setNewRoomSlugs] = useState<string[]>([]);
  const [roomFormError, setRoomFormError] = useState("");
  const [editRoomName, setEditRoomName] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteSlugs, setInviteSlugs] = useState<string[]>([]);
  const [inviteQuery, setInviteQuery] = useState("");
  const [confirmRemoveSlug, setConfirmRemoveSlug] = useState<string | null>(null);
  const [confirmDeleteRoom, setConfirmDeleteRoom] = useState(false);
  // 목록에서 왼쪽으로 끌어 나가기가 드러난 방이에요. 한 번에 한 방만 열려요.
  const [swipedRoomId, setSwipedRoomId] = useState<number | null>(null);
  // 나가기를 눌러 확인창이 떠 있는 방이에요. 확인을 눌러야 실제로 지워져요.
  const [leaveTarget, setLeaveTarget] = useState<{ id: number; name: string } | null>(null);
  const [leaveError, setLeaveError] = useState("");
  const [newSessionName, setNewSessionName] = useState("");
  const [renamingSessionId, setRenamingSessionId] = useState<number | null>(null);
  const [renameSessionText, setRenameSessionText] = useState("");
  const [confirmDeleteSessionId, setConfirmDeleteSessionId] = useState<number | null>(null);
  const [expandedInstanceSlug, setExpandedInstanceSlug] = useState<string | null>(null);

  const ownerProfile = state.data?.ownerProfile ?? {
    name: "사용자",
    statusMessage: "",
    imageUrl: null,
  };
  const ownerImageSrc = ownerProfile.imageUrl ?? avatarOwner;
  const participants = state.data?.participants ?? [];
  const computers = state.data?.computers ?? [];
  const rooms = state.data?.rooms ?? [];
  const sessions = state.data?.sessions ?? [];
  const messages = state.data?.messages ?? [];
  const tasks = state.data?.tasks ?? [];
  const bySlug = useMemo(() => new Map(participants.map((p) => [p.slug, p])), [participants]);
  const connected = participants.filter((p) => p.status === "connected");
  const waitingEmployees = participants.filter((p) => p.status !== "connected");
  const unreadTotal = participants.reduce((n, p) => n + p.unreadCount, 0);
  // 작업함 탭 배지: 아직 끝나지 않은 일(전달돼 답 기다리는 중 + 보관 중) 수예요.
  const openTaskTotal = participants.reduce((n, p) => n + p.pendingCount + p.storedCount, 0);
  // 기다린 시간은 30초마다 다시 계산해서, 오래 기다리는 일이 자동으로
  // 재촉 표시로 바뀌어요, 사용자님.
  const now = useNow();
  const nudgeTasks = tasks.filter((t) => {
    const level = nudgeLevel(t, now);
    return level === "due" || level === "overdue";
  });
  const storedOldTasks = tasks.filter((t) => nudgeLevel(t, now) === "stored-old");
  const room = rooms.find((r) => r.id === selectedRoomId);
  const session = sessions.find((s) => s.id === selectedSessionId);
  const roomSessions = sessions.filter((s) => s.roomId === selectedRoomId && !s.archived);
  const archivedRoomSessions = sessions.filter((s) => s.roomId === selectedRoomId && s.archived);
  const activeRooms = rooms.filter((r) => !r.archived);
  const archivedRooms = rooms.filter((r) => r.archived);
  // 채팅방 목록은 최근에 대화한 방이 위로 와요. 직원 답이 도착한 시각도
  // 대화로 쳐서, 답이 늦게 온 방도 위로 올라와요.
  const byRecentActivity = (a: Room, b: Room) =>
    b.lastActivityAt.localeCompare(a.lastActivityAt) || b.id - a.id;
  const sortedRooms = [...activeRooms].sort(byRecentActivity);
  const sortedArchivedRooms = [...archivedRooms].sort(byRecentActivity);
  const filteredRooms = sortedRooms.filter(
    (r) =>
      !chatQuery.trim() ||
      r.name.includes(chatQuery.trim()) ||
      (r.lastMessageBody ?? "").includes(chatQuery.trim()),
  );
  const detailView = detailStack[detailStack.length - 1];
  const profileParticipant =
    detailView?.type === "profile" ? bySlug.get(detailView.slug) : undefined;
  const detailTask =
    detailView?.type === "task"
      ? tasks.find((t) => t.deliveryId === detailView.deliveryId)
      : undefined;
  const ownerDetailOpen = detailView?.type === "owner";
  const addEmployeeOpen = detailView?.type === "addEmployee";
  const detailOpen = Boolean(
    detailTask || profileParticipant || ownerDetailOpen || addEmployeeOpen,
  );
  // 새 답이 오면 배지가 튀고 알림음이 나며, 답 도착 알림이 떠요. 처음
  // 불러올 때 이미 있던 답은 기준선으로만 삼아 소리 내지 않아요. 지금
  // 보고 계신 방·상세의 답은 이미 보이니 알리지 않아요.
  const seenRepliesRef = useRef<Set<string> | null>(null);
  const [replyToast, setReplyToast] = useState<{ task: TaskItem; count: number } | null>(null);
  const [badgePulse, setBadgePulse] = useState(false);
  useEffect(() => {
    if (!state.data) return;
    const replies = tasks
      .filter(
        (t) =>
          t.state === "replied" &&
          t.replyText &&
          t.replySource !== "recorded" &&
          !isNoticeReply(t.replyText) &&
          t.repliedAt,
      )
      .map((t) => ({ key: `${t.deliveryId}:${t.repliedAt}`, task: t }));
    const seen = seenRepliesRef.current;
    if (!seen) {
      seenRepliesRef.current = new Set(replies.map((r) => r.key));
      return;
    }
    const fresh = replies.filter((r) => !seen.has(r.key));
    for (const r of replies) seen.add(r.key);
    if (fresh.length === 0) return;
    const visible = fresh.filter(
      ({ task }) =>
        !(screen === "room" && task.sessionId === selectedSessionId) &&
        !(detailView?.type === "task" && detailView.deliveryId === task.deliveryId),
    );
    if (visible.length === 0) return;
    const latest = [...visible].sort((a, b) =>
      (a.task.repliedAt ?? "").localeCompare(b.task.repliedAt ?? ""),
    )[visible.length - 1]?.task;
    if (!latest) return;
    setReplyToast({ task: latest, count: visible.length });
    setBadgePulse(true);
    if (soundOn) playReplyChime();
  }, [state.data, tasks, screen, selectedSessionId, detailView, soundOn]);
  useEffect(() => {
    if (!replyToast) return;
    const t = setTimeout(() => setReplyToast(null), 9000);
    return () => clearTimeout(t);
  }, [replyToast]);
  useEffect(() => {
    if (!badgePulse) return;
    const t = setTimeout(() => setBadgePulse(false), 4200);
    return () => clearTimeout(t);
  }, [badgePulse]);

  const roomParticipants = (room?.participantSlugs ?? [])
    .map((s) => bySlug.get(s))
    .filter((p): p is Participant => Boolean(p));
  // 전체방은 연결된 직원만 자동으로 들고나서, 방에서 빠진 직원이 받는
  // 직원 선택에 남아 있을 수 있어요. 그런 직원은 조용히 빼요.
  const inRoomRecipients = recipients.filter((slug) =>
    (room?.participantSlugs ?? []).includes(slug),
  );
  const localInstances = participants.filter(
    (p) => p.platformType === "cli" || p.platformType === "gateway",
  );
  // 방에서 나간 직원이 멘션에 남아 있으면 조용히 빼요.
  const effectiveMentions = mentions.filter((slug) =>
    (room?.participantSlugs ?? []).includes(slug),
  );
  const mentionCandidates =
    mentionQuery === null
      ? []
      : roomParticipants.filter(
          (p) =>
            !effectiveMentions.includes(p.slug) &&
            (mentionQuery === "" ||
              p.name.toLowerCase().includes(mentionQuery.toLowerCase()) ||
              p.slug.toLowerCase().includes(mentionQuery.toLowerCase())),
        );
  const inviteCandidates = participants.filter(
    (p) =>
      !(room?.participantSlugs ?? []).includes(p.slug) &&
      (!inviteQuery.trim() ||
        p.name.includes(inviteQuery.trim()) ||
        p.role.includes(inviteQuery.trim())),
  );

  // 대화는 시간순 한 줄로 펼쳐요: 사용자님 메시지와 직원 답이 각자 도착한
  // 시각 자리에 놓여, 맨 아래가 항상 최신 대화예요. (답을 원래 메시지
  // 아래에 묶어 두면 늦게 온 답이 위쪽에 숨어 안 붙은 것처럼 보여요.)
  const timeline = useMemo(() => {
    type Entry =
      | { key: string; at: string; seq: number; type: "message"; m: Message }
      | { key: string; at: string; seq: number; type: "delivery"; m: Message; d: Delivery };
    const entries: Entry[] = [];
    for (const m of messages) {
      entries.push({ key: `m-${m.id}`, at: m.createdAt, seq: m.id * 1000, type: "message", m });
      for (const [i, d] of m.deliveries.entries()) {
        entries.push({
          key: `d-${d.id}`,
          at: d.replyText ? (d.repliedAt ?? d.updatedAt) : d.createdAt,
          seq: m.id * 1000 + 1 + i,
          type: "delivery",
          m,
          d,
        });
      }
    }
    entries.sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);
    return entries;
  }, [messages]);
  const lastTimelineKey = timeline[timeline.length - 1]?.key ?? null;
  const latestReplyStamp = useMemo(() => {
    let stamp: string | null = null;
    for (const m of messages)
      for (const d of m.deliveries)
        if (d.replyText && d.repliedAt && (!stamp || d.repliedAt > stamp)) stamp = d.repliedAt;
    return stamp;
  }, [messages]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 7000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (initialized || !state.data) return;
    const roomId = state.data.activeRoomId ?? state.data.rooms[0]?.id ?? null;
    setSelectedRoomId(roomId);
    setSelectedSessionId(state.data.activeSessionId);
    const r = state.data.rooms.find((x) => x.id === roomId);
    if (r) setRecipients(r.participantSlugs);
    setInitialized(true);
  }, [initialized, state.data]);

  const scrollFeedToBottom = useCallback(() => {
    const el = feedRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  // 새 대화가 맨 아래에 붙을 때: 맨 아래를 보고 계시면 그리기 전에 바로
  // 따라 내려가 깜빡임 없이 이어지고, 위를 읽고 계시면 건드리지 않고
  // "새 메시지" 단추만 띄워요.
  useLayoutEffect(() => {
    const prev = lastTimelineKeyRef.current;
    lastTimelineKeyRef.current = lastTimelineKey;
    if (!lastTimelineKey || prev === lastTimelineKey) return;
    if (pinnedToBottomRef.current) {
      scrollFeedToBottom();
      setShowNewBelow(false);
    } else if (prev !== null) {
      setShowNewBelow(true);
    }
  }, [lastTimelineKey, scrollFeedToBottom]);

  // 창 크기를 조절하거나 입력칸이 커져 대화 칸 높이가 바뀌어도, 맨 아래를
  // 보고 계셨으면 맨 아래에 붙은 채로 따라가요.
  useEffect(() => {
    const feed = feedRef.current;
    if (!feed || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (pinnedToBottomRef.current) scrollFeedToBottom();
    });
    observer.observe(feed);
    if (feedInnerRef.current) observer.observe(feedInnerRef.current);
    return () => observer.disconnect();
  }, [screen, room?.id, scrollFeedToBottom]);

  const openSession = useMutation({
    mutationFn: (sessionId: number) => api.openSession({ sessionId }),
    // 읽음 표시 뒤 곧바로 다시 불러오면 화면이 한 번 더 바뀌어 깜빡여요.
    // 안 읽음 숫자는 다음 자동 확인 때 맞춰져요.
  });

  const currentUnread = session?.unreadCount ?? 0;
  useEffect(() => {
    if (!initialized || !selectedSessionId || currentUnread === 0 || openSession.isPending) return;
    const stamp = `${selectedSessionId}:${latestReplyStamp ?? ""}:${currentUnread}`;
    if (lastReadStampRef.current === stamp) return;
    lastReadStampRef.current = stamp;
    openSession.mutate(selectedSessionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialized, selectedSessionId, currentUnread, latestReplyStamp]);

  function selectSession(s: Session) {
    pinnedToBottomRef.current = true;
    setShowNewBelow(false);
    setSelectedSessionId(s.id);
    setConfirmDeleteSessionId(null);
    setRenamingSessionId(null);
    openSession.mutate(s.id);
  }

  function selectRoom(r: Room, goToRoom = true) {
    pinnedToBottomRef.current = true;
    setShowNewBelow(false);
    setSelectedRoomId(r.id);
    setRecipients(r.participantSlugs);
    setMentions([]);
    setMentionQuery(null);
    setInviteOpen(false);
    setInviteSlugs([]);
    setConfirmRemoveSlug(null);
    setConfirmDeleteRoom(false);
    setEditRoomName(r.name);
    const first =
      sessions
        .filter((s) => s.roomId === r.id && !s.archived)
        .sort((a, b) => (b.lastOpenedAt ?? b.updatedAt).localeCompare(a.lastOpenedAt ?? a.updatedAt))[0] ??
      sessions.find((s) => s.roomId === r.id && !s.archived);
    if (first) {
      setSelectedSessionId(first.id);
      openSession.mutate(first.id);
    } else {
      setSelectedSessionId(null);
    }
    if (goToRoom) {
      setScreen("room");
      // 같은 방을 다시 여는 경우(프로필에서 1:1 채팅 등) 대화창이 그대로
      // 남아 있어 새 대화가 붙지 않으므로, 맨 아래로 직접 내려 줘요.
      requestAnimationFrame(scrollFeedToBottom);
    }
  }

  // 작업 상세창의 "대화방으로 이동"을 누르면 그 일이 맡겨진 방·세션으로 가요.
  function openTaskRoom(task: TaskItem) {
    setDetailStack([]);
    const r = rooms.find((x) => x.id === task.roomId);
    if (!r) {
      setNotice("그 방을 찾지 못했어요, 사용자님. 삭제된 방의 일일 수 있어요.");
      return;
    }
    pinnedToBottomRef.current = true;
    setShowNewBelow(false);
    setSelectedRoomId(r.id);
    setRecipients(r.participantSlugs);
    setMentions([]);
    setMentionQuery(null);
    setInviteOpen(false);
    setInviteSlugs([]);
    setConfirmRemoveSlug(null);
    setConfirmDeleteRoom(false);
    setEditRoomName(r.name);
    const s =
      sessions.find((x) => x.id === task.sessionId) ??
      sessions.find((x) => x.roomId === r.id && !x.archived);
    if (s) selectSession(s);
    else setSelectedSessionId(null);
    setTab("chats");
    setScreen("room");
    requestAnimationFrame(scrollFeedToBottom);
  }

  function fallbackToAllRoom() {
    const all = rooms.find((r) => r.isAll);
    if (all) selectRoom(all, false);
    setScreen("list");
    setTab("chats");
  }

  // 첨부 파일 고르기: 한 번에 최대 5개, 파일 하나 10MB, 합쳐서 20MB까지
  // 서버 제한과 같게 먼저 확인해 알려 드려요.
  function addPendingFiles(files: FileList | File[]) {
    const picked = Array.from(files);
    if (picked.length === 0) return;
    const next = [...pendingFiles];
    let total = next.reduce((n, f) => n + f.file.size, 0);
    for (const file of picked) {
      if (next.length >= 5) {
        setBodyError("첨부 파일은 한 번에 5개까지예요, 사용자님. 나눠서 보내 주세요.");
        break;
      }
      if (file.size === 0) {
        setBodyError(`‘${file.name}’ 파일이 비어 있어요, 사용자님.`);
        continue;
      }
      if (file.size > 10_000_000) {
        setBodyError(`‘${file.name}’ 파일이 10MB를 넘어요, 사용자님. 더 작은 파일로 보내 주세요.`);
        continue;
      }
      if (total + file.size > 20_000_000) {
        setBodyError("첨부 파일 합계가 20MB를 넘어요, 사용자님. 나눠서 보내 주세요.");
        break;
      }
      total += file.size;
      pendingFileIdRef.current += 1;
      next.push({ id: pendingFileIdRef.current, file, url: URL.createObjectURL(file) });
    }
    if (next.length > pendingFiles.length) setBodyError("");
    setPendingFiles(next);
  }

  function removePendingFile(id: number) {
    setPendingFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((f) => f.id !== id);
    });
  }

  const post = useMutation({
    mutationFn: async () =>
      api.postMessage({
        body: body.trim(),
        kind,
        roomId: selectedRoomId ?? 0,
        sessionId: selectedSessionId ?? 0,
        // 멘션하면 멘션한 직원들에게만 가요. 서버에서도 같은 규칙으로
        // 한 번 더 좁혀서, 멘션 안 된 직원은 답할 수 없어요.
        recipientSlugs: effectiveMentions.length > 0 ? effectiveMentions : inRoomRecipients,
        mentionedSlugs: effectiveMentions,
        attachments: await Promise.all(
          pendingFiles.map(async ({ file }) => ({
            name: file.name,
            mimeType: file.type || "application/octet-stream",
            dataBase64: bytesToBase64(new Uint8Array(await file.arrayBuffer())),
          })),
        ),
      }),
    onSuccess: (r) => {
      pinnedToBottomRef.current = true;
      setShowNewBelow(false);
      setBody("");
      for (const f of pendingFiles) URL.revokeObjectURL(f.url);
      setPendingFiles([]);
      setMentions([]);
      setMentionQuery(null);
      setBodyError("");
      setShowComposerOptions(false);
      setNotice(r.notice);
    },
    onError: (e) => setNotice(`앗, 보내지 못했어요, 사용자님. ${e.message}`),
    onSettled: invalidate,
  });

  const updateDelivery = useMutation({
    mutationFn: (args: {
      deliveryId: number;
      state?: "done" | "canceled" | "stored_waiting";
      recordedReply?: string;
    }) => api.updateDelivery(args),
    onError: (e) => setNotice(`처리하지 못했어요, 사용자님. ${e.message}`),
    onSettled: invalidate,
  });
  const { mutate: mutateDelivery } = updateDelivery;
  const handleDelivery = useCallback(
    (args: {
      deliveryId: number;
      state?: "done" | "canceled" | "stored_waiting";
      recordedReply?: string;
    }) => mutateDelivery(args),
    [mutateDelivery],
  );
  // 오래 기다리는 일을 메인 에이전트에게 실제로 다시 재촉해요. 보관 중인 일은
  // 여기서 재촉해도 닿지 않으니, 그 직원에게 직접 전할 문장을 복사해 드려요.
  const [nudgingId, setNudgingId] = useState<number | null>(null);
  const nudge = useMutation({
    mutationFn: (deliveryId: number) => api.nudgeDelivery({ deliveryId }),
    onMutate: (deliveryId) => setNudgingId(deliveryId),
    onSuccess: (r) => setNotice(r.notice),
    onError: (e) => setNotice(e.message),
    onSettled: () => {
      setNudgingId(null);
      invalidate();
    },
  });
  const { mutate: mutateNudge } = nudge;
  const handleNudge = useCallback(
    (task: TaskItem) => mutateNudge(task.deliveryId),
    [mutateNudge],
  );
  async function copyNudgeSentence(task: TaskItem) {
    const name = bySlug.get(task.participantSlug)?.name ?? task.participantSlug;
    const roomName = rooms.find((r) => r.id === task.roomId)?.name ?? "대화방";
    const waited = waitLabel(taskWaitMs(task, now));
    const sentence =
      `${name}님, agentalk 작업함에 맡긴 일이 ${waited}째 기다리고 있어요. ` +
      `공유 작업함에서 담당자가 ${name}인 pending 작업(room-delivery-${task.deliveryId}-${task.participantSlug})을 확인해 답을 적고 상태를 done으로 바꿔 주세요. ` +
      `(${roomName} · 맡김 ${timeLabel(task.messageCreatedAt)}) 내용: ${task.body.replace(/\s+/g, " ").slice(0, 200)}`;
    try {
      await navigator.clipboard.writeText(sentence);
      setNotice(`${name}에게 보낼 재촉 문장을 복사했어요, 사용자님. 붙여 넣어 전해 주세요.`);
      return;
    } catch {
      // 클립보드가 막힌 화면에서는 옛 방식으로 한 번 더 시도해요.
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = sentence;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      setNotice(
        ok
          ? `${name}에게 보낼 재촉 문장을 복사했어요, 사용자님. 붙여 넣어 전해 주세요.`
          : `복사가 막혔어요, 사용자님. 이 문장을 직접 전해 주세요: ${sentence}`,
      );
    } catch {
      setNotice(`복사가 막혔어요, 사용자님. 이 문장을 직접 전해 주세요: ${sentence}`);
    }
  }
  // 상세 열기: 목록에서 열면 휴대폰에서는 전체 화면(detail)으로, 대화방에서
  // 열면 방 화면 그대로 대화 칸 자리만 상세로 바뀌어요. 뒤로 가면 앞 화면으로
  // 돌아가요.
  const openProfile = useCallback((slug: string) => {
    setDetailStack((s) => [
      ...s.filter((v) => !(v.type === "profile" && v.slug === slug)),
      { type: "profile" as const, slug },
    ]);
    setScreen((s) => (s === "list" ? "detail" : s));
  }, []);
  const handleProfile = openProfile;
  const openAddEmployee = useCallback(() => {
    if (CONNECT_URL) {
      window.location.href = CONNECT_URL;
      return;
    }
    setDetailStack((s) => [
      ...s.filter((v) => v.type !== "addEmployee"),
      { type: "addEmployee" as const },
    ]);
    setScreen((s) => (s === "list" ? "detail" : s));
  }, []);
  const openOwnerProfile = useCallback(() => {
    setDetailStack((s) => [
      ...s.filter((v) => v.type !== "owner"),
      { type: "owner" as const },
    ]);
    setScreen((s) => (s === "list" ? "detail" : s));
  }, []);
  const openTaskDetail = useCallback((task: TaskItem) => {
    setDetailStack((s) => [
      ...s.filter((v) => !(v.type === "task" && v.deliveryId === task.deliveryId)),
      { type: "task" as const, deliveryId: task.deliveryId },
    ]);
    setScreen((s) => (s === "list" ? "detail" : s));
  }, []);
  function closeDetail() {
    setDetailStack((s) => s.slice(0, -1));
    if (detailStack.length <= 1 && screen === "detail") setScreen("list");
  }
  // 탭을 바꾸면 목록부터 보여요, 사용자님. 휴대폰이든 PC든 맨 위 방·작업이
  // 저절로 열리지 않고, 사용자님이 목록에서 누르신 것만 열려요. 오른쪽 빈
  // 자리에는 그 탭이 채팅인지 작업함인지 알 수 있게 안내가 떠요. 이전
  // 대화창이나 상세가 남아 있으면 옮겨진 느낌이 안 들어서 함께 비워요.
  function switchTab(id: Tab) {
    setTab(id);
    setSwipedRoomId(null);
    setDetailStack([]);
    setSelectedRoomId(null);
    setSelectedSessionId(null);
    setScreen("list");
  }

  const createRoom = useMutation({
    mutationFn: (args: { name: string; slugs: string[] }) =>
      api.createRoom({ name: args.name, participantSlugs: args.slugs }),
    onSuccess: (r, args) => {
      setSelectedRoomId(r.roomId);
      setSelectedSessionId(r.sessionId);
      setRecipients(args.slugs);
      setMentions([]);
      setMentionQuery(null);
      setEditRoomName(args.name);
      setNewRoomName("");
      setNewRoomSlugs([]);
      setNewQuery("");
      setRoomFormError("");
      setDetailStack([]);
      setTab("chats");
      setScreen("room");
      setNotice("새 채팅방을 만들었어요, 사용자님.");
    },
    onError: (e) => setRoomFormError(e.message),
    onSettled: invalidate,
  });

  function startDirectChat(p: Participant) {
    const existing = rooms.find(
      (r) => !r.archived && r.participantSlugs.length === 1 && r.participantSlugs[0] === p.slug,
    );
    setDetailStack([]);
    setTab("chats");
    if (existing) {
      selectRoom(existing);
    } else {
      createRoom.mutate({ name: p.name, slugs: [p.slug] });
    }
  }

  function submitNewChat() {
    if (newRoomSlugs.length === 0) {
      setRoomFormError("대화 상대를 한 명 이상 골라 주세요, 사용자님.");
      return;
    }
    if (newRoomSlugs.length === 1) {
      const p = bySlug.get(newRoomSlugs[0] ?? "");
      if (p && !newRoomName.trim()) {
        startDirectChat(p);
        setScreen("room");
        return;
      }
    }
    const names = newRoomSlugs.map((s) => bySlug.get(s)?.name ?? s);
    const autoName =
      names.length <= 3 ? names.join(", ") : `${names.slice(0, 2).join(", ")} 외 ${names.length - 2}명`;
    createRoom.mutate({ name: (newRoomName.trim() || autoName).slice(0, 60), slugs: newRoomSlugs });
  }

  const updateRoom = useMutation({
    mutationFn: (args: {
      roomId: number;
      name?: string;
      participantSlugs?: string[];
      archived?: boolean;
    }) => api.updateRoom(args),
    onError: (e) => setNotice(`방을 고치지 못했어요, 사용자님. ${e.message}`),
    onSettled: invalidate,
  });

  // 방 사진은 고르는 즉시 저장돼요. 방 이름 저장은 방 설정 저장하기 단추예요.
  const saveRoomPhoto = useMutation({
    mutationFn: async (file: File | null) =>
      api.setRoomImage({
        roomId: selectedRoomId ?? 0,
        image: file ? await fileToSquareImage(file) : null,
      }),
    onSuccess: (_r, file) =>
      setNotice(
        file
          ? "방 사진을 바꿨어요, 사용자님."
          : "방 사진을 기본 그림으로 되돌렸어요, 사용자님.",
      ),
    onError: (e) => setNotice(`방 사진을 바꾸지 못했어요, 사용자님. ${e.message}`),
    onSettled: invalidate,
  });

  const inviteParticipants = useMutation({
    mutationFn: (slugs: string[]) =>
      api.inviteRoomParticipants({ roomId: selectedRoomId ?? 0, participantSlugs: slugs }),
    onSuccess: (r, slugs) => {
      setInviteSlugs([]);
      setInviteQuery("");
      setInviteOpen(false);
      // 새로 들어온 직원도 기본 받는 직원에 넣어 둬요.
      setRecipients((prev) => [...new Set([...prev, ...slugs])]);
      setNotice(r.notice);
    },
    onError: (e) => setNotice(`초대하지 못했어요, 사용자님. ${e.message}`),
    onSettled: invalidate,
  });

  const removeParticipant = useMutation({
    mutationFn: (slug: string) =>
      api.removeRoomParticipant({ roomId: selectedRoomId ?? 0, participantSlug: slug }),
    onSuccess: (r, slug) => {
      setConfirmRemoveSlug(null);
      setRecipients((prev) => prev.filter((x) => x !== slug));
      setMentions((prev) => prev.filter((x) => x !== slug));
      setNotice(r.notice);
    },
    onError: (e) => setNotice(`내보내지 못했어요, 사용자님. ${e.message}`),
    onSettled: invalidate,
  });

  const deleteRoom = useMutation({
    mutationFn: (args: { roomId: number; roomName: string }) =>
      api.deleteRoom({ roomId: args.roomId }),
    onSuccess: (_r, args) => {
      setConfirmDeleteRoom(false);
      setShowRoomMenu(false);
      setLeaveTarget(null);
      setLeaveError("");
      setSwipedRoomId(null);
      setNotice(`‘${args.roomName}’ 방에서 나갔어요, 사용자님. 방과 대화 기록이 지워졌어요.`);
      // 지운 방을 보고 계셨을 때만 전체방으로 물러나고, 목록에서 다른 방을
      // 지우셨으면 보고 계신 화면은 그대로 둬요.
      if (detailTask?.roomId === args.roomId) setDetailStack([]);
      if (selectedRoomId === args.roomId) fallbackToAllRoom();
    },
    onError: (e) => {
      // 확인창에서 눌렀으면 창을 닫지 않고 창 안에 이유를 보여 드려요.
      if (leaveTarget) setLeaveError(`방을 지우지 못했어요, 사용자님. ${e.message}`);
      else setNotice(`방을 삭제하지 못했어요, 사용자님. ${e.message}`);
    },
    onSettled: invalidate,
  });

  const createSession = useMutation({
    mutationFn: () =>
      api.createSession({ roomId: selectedRoomId ?? 0, name: newSessionName.trim() || undefined }),
    onSuccess: (r) => {
      setSelectedSessionId(r.sessionId);
      setNewSessionName("");
      setShowRoomMenu(false);
      setNotice("새 세션을 열었어요, 사용자님.");
    },
    onError: (e) => setNotice(`세션을 만들지 못했어요, 사용자님. ${e.message}`),
    onSettled: invalidate,
  });

  const updateSession = useMutation({
    mutationFn: (args: { sessionId: number; name?: string; archived?: boolean }) =>
      api.updateSession(args),
    onError: (e) => setNotice(`세션을 고치지 못했어요, 사용자님. ${e.message}`),
    onSettled: invalidate,
  });

  const deleteSession = useMutation({
    mutationFn: (sessionId: number) => api.deleteSession({ sessionId }),
    onSuccess: (_r, sessionId) => {
      setConfirmDeleteSessionId(null);
      setNotice("세션을 삭제했어요, 사용자님.");
      if (selectedSessionId === sessionId) {
        const next = roomSessions.find((s) => s.id !== sessionId);
        if (next) selectSession(next);
        else setSelectedSessionId(null);
      }
    },
    onError: (e) => setNotice(`세션을 삭제하지 못했어요, 사용자님. ${e.message}`),
    onSettled: invalidate,
  });

  const startInstanceSession = useMutation({
    mutationFn: async (instance: Participant) => {
      const existing = rooms.find(
        (r) =>
          !r.archived &&
          r.participantSlugs.length === 1 &&
          r.participantSlugs[0] === instance.slug,
      );
      if (existing) {
        const s = await api.createSession({ roomId: existing.id });
        return { roomId: existing.id, sessionId: s.sessionId, slug: instance.slug };
      }
      const created = await api.createRoom({
        name: instance.name,
        participantSlugs: [instance.slug],
      });
      return { roomId: created.roomId, sessionId: created.sessionId, slug: instance.slug };
    },
    onSuccess: (r) => {
      setSelectedRoomId(r.roomId);
      setSelectedSessionId(r.sessionId);
      setRecipients([r.slug]);
      setScreen("room");
      setNotice("로컬 연결 직원 전용 세션을 열었어요, 사용자님. 연결이 확인되기 전까지 남긴 내용은 보관만 돼요.");
    },
    onError: (e) => setNotice(`세션을 열지 못했어요, 사용자님. ${e.message}`),
    onSettled: invalidate,
  });

  function toggleIn(list: string[], slug: string, set: (v: string[]) => void) {
    set(list.includes(slug) ? list.filter((s) => s !== slug) : [...list, slug]);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!body.trim() && pendingFiles.length === 0) {
      setBodyError("메시지를 입력하거나 첨부 파일을 골라 주세요, 사용자님.");
      return;
    }
    if (effectiveMentions.length === 0 && inRoomRecipients.length === 0) {
      setBodyError("받는 직원을 한 명 이상 골라 주세요, 사용자님. @로 멘션하셔도 돼요.");
      return;
    }
    post.mutate();
  }

  function saveRoomSettings(e: FormEvent) {
    e.preventDefault();
    if (!room) return;
    if (!editRoomName.trim()) {
      setNotice("방 이름을 적어 주세요, 사용자님.");
      return;
    }
    updateRoom.mutate(
      { roomId: room.id, name: editRoomName.trim() },
      { onSuccess: () => setNotice("방 이름을 저장했어요, 사용자님.") },
    );
  }

  // 입력칸에서 @ 뒤 글자를 읽어 멘션 목록을 열거나 닫아요.
  function syncMentionQuery(value: string, cursor: number) {
    const before = value.slice(0, cursor);
    const match = before.match(/(?:^|\s)@([^\s@]*)$/);
    if (match) {
      setMentionQuery(match[1] ?? "");
      setMentionHighlight(0);
    } else {
      setMentionQuery(null);
    }
  }

  function pickMention(p: Participant) {
    const el = bodyRef.current;
    const cursor = el?.selectionStart ?? body.length;
    const before = body.slice(0, cursor);
    const after = body.slice(cursor);
    const replaced = before.replace(/@[^\s@]*$/, `@${p.name} `);
    const next = replaced + after;
    setBody(next);
    setMentions((prev) => (prev.includes(p.slug) ? prev : [...prev, p.slug]));
    setMentionQuery(null);
    setBodyError("");
    requestAnimationFrame(() => {
      const node = bodyRef.current;
      if (!node) return;
      node.focus();
      node.setSelectionRange(replaced.length, replaced.length);
    });
  }

  function removeMention(slug: string) {
    const p = bySlug.get(slug);
    setMentions((prev) => prev.filter((x) => x !== slug));
    if (p) setBody((prev) => prev.replace(`@${p.name} `, "").replace(`@${p.name}`, ""));
  }

  function openMentionPicker() {
    const el = bodyRef.current;
    const cursor = el?.selectionStart ?? body.length;
    const needsSpace = cursor > 0 && !/\s/.test(body[cursor - 1] ?? "");
    const insert = needsSpace ? " @" : "@";
    const next = body.slice(0, cursor) + insert + body.slice(cursor);
    setBody(next);
    setMentionQuery("");
    setMentionHighlight(0);
    requestAnimationFrame(() => {
      const node = bodyRef.current;
      if (!node) return;
      node.focus();
      const pos = cursor + insert.length;
      node.setSelectionRange(pos, pos);
    });
  }

  const effectiveRecipients = effectiveMentions.length > 0 ? effectiveMentions : inRoomRecipients;
  const willReach = effectiveRecipients.filter((s) => canReachDirectly(bySlug.get(s)));
  const willStore = effectiveRecipients.filter((s) => !canReachDirectly(bySlug.get(s)));
  const composerBlocked = !room || !session || room.archived || session.archived;

  const resizeBody = useCallback(() => {
    const input = bodyRef.current;
    if (!input || CSS.supports("field-sizing", "content")) return;
    // Reset the height so the textarea can shrink in browsers without field-sizing support.
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }, []);

  useLayoutEffect(() => {
    resizeBody();
  }, [body, composerBlocked, screen, detailOpen, resizeBody]);

  useEffect(() => {
    const input = bodyRef.current;
    if (!input || CSS.supports("field-sizing", "content") || typeof ResizeObserver === "undefined") return;
    let width = input.clientWidth;
    const observer = new ResizeObserver(() => {
      if (input.clientWidth === width) return;
      width = input.clientWidth;
      resizeBody();
    });
    observer.observe(input);
    return () => observer.disconnect();
  }, [composerBlocked, screen, detailOpen, resizeBody]);
  const recipientsAreAll =
    room !== undefined &&
    inRoomRecipients.length === room.participantSlugs.length &&
    room.participantSlugs.every((s) => inRoomRecipients.includes(s));

  const filteredEmployees = (list: Participant[]) =>
    list.filter(
      (p) =>
        !employeeQuery.trim() ||
        p.name.includes(employeeQuery.trim()) ||
        p.role.includes(employeeQuery.trim()) ||
        p.kind.includes(employeeQuery.trim()),
    );
  const newChatEmployees = participants.filter(
    (p) => !newQuery.trim() || p.name.includes(newQuery.trim()) || p.kind.includes(newQuery.trim()),
  );

  const tabAriaLabel = (id: Tab, label: string) =>
    id === "chats" && unreadTotal > 0
      ? `${label} 탭, 안 읽은 답 ${unreadTotal}건`
      : id === "tasks" && openTaskTotal > 0
        ? `${label} 탭, 안 끝난 일 ${openTaskTotal}건${nudgeTasks.length > 0 ? `, 재촉할 일 ${nudgeTasks.length}건` : ""}`
        : `${label} 탭`;
  const tabButtons: { id: Tab; label: string; icon: typeof Users }[] = [
    { id: "employees", label: "직원", icon: Users },
    { id: "chats", label: "채팅", icon: MessageCircle },
    { id: "tasks", label: "작업함", icon: ClipboardList },
    { id: "more", label: "더보기", icon: MoreHorizontal },
  ];

  function openNewChat() {
    setNewRoomSlugs([]);
    setNewRoomName("");
    setNewQuery("");
    setRoomFormError("");
    setScreen("new");
  }

  const employeeRow = (p: Participant) => (
    <li
      key={p.slug}
      className={`flex items-center gap-3 px-4 py-2 hover:bg-[var(--surface-alt)] ${
        detailView?.type === "profile" && detailView.slug === p.slug
          ? "bg-[var(--surface-alt)]"
          : ""
      }`}
    >
      <button
        type="button"
        aria-label={`${p.name} 프로필 보기, ${p.statusLabel}`}
        aria-pressed={detailView?.type === "profile" && detailView.slug === p.slug}
        onClick={() => openProfile(p.slug)}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <Avatar p={p} size={48} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <strong className="truncate text-base font-medium">{p.name}</strong>
            <span
              className="shrink-0 rounded-full px-1.5 py-px text-[11px] font-bold"
              style={{
                color: p.status === "connected" ? "#0a7a3d" : "var(--wait)",
                background: p.status === "connected" ? "#e2f6e9" : "#fdf0dc",
              }}
            >
              {p.status === "connected" ? "연결됨" : "연결 대기"}
            </span>
          </span>
          <span className="mt-0.5 block truncate text-sm text-[var(--dim)]">
            {p.statusLabel} · {p.role}
          </span>
        </span>
      </button>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <UnreadBadge count={p.unreadCount} />
        {p.pendingCount + p.storedCount > 0 && (
          <span className="text-xs text-[var(--dim)]">대기 {p.pendingCount + p.storedCount}</span>
        )}
      </span>
      <button
        type="button"
        aria-label={`${p.name}와 1:1 채팅`}
        onClick={() => startDirectChat(p)}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface-alt)] text-[var(--dim)]"
      >
        <MessageCircle size={18} aria-hidden />
      </button>
    </li>
  );

  return (
    <div className="kakao-root flex h-dvh w-full bg-[var(--bg)] text-[var(--text)]">
      {/* 데스크톱 왼쪽 아이콘 레일 (카톡 PC 느낌) */}
      <nav
        aria-label="주 메뉴"
        className="hidden w-[72px] shrink-0 flex-col items-center gap-1 bg-[var(--rail-bg)] pt-4 md:flex"
      >
        <button
          type="button"
          aria-label="내 프로필 보기·고치기"
          onClick={openOwnerProfile}
          className="mb-4 rounded-[38%]"
        >
          <span className="squircle block" style={{ width: 44, height: 44 }}>
            <img src={ownerImageSrc} alt={`${ownerProfile.name} 프로필`} />
          </span>
        </button>
        {tabButtons.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-label={tabAriaLabel(id, label)}
            aria-pressed={tab === id && screen !== "new"}
            onClick={() => switchTab(id)}
            className={`relative flex w-14 flex-col items-center gap-0.5 rounded-xl py-2 text-[11px] ${
              tab === id && screen !== "new" ? "font-bold text-[var(--text)]" : "text-[var(--dim)]"
            }`}
          >
            <Icon size={24} aria-hidden strokeWidth={tab === id ? 2.4 : 1.8} />
            {label}
            {id === "chats" && unreadTotal > 0 && (
              <span className="absolute top-0.5 right-1">
                <UnreadBadge count={unreadTotal} pulse={badgePulse} />
              </span>
            )}
            {id === "tasks" && openTaskTotal > 0 && (
              <span className="absolute top-0.5 right-1">
                <OpenTaskBadge
                  count={openTaskTotal}
                  urgent={nudgeTasks.length > 0}
                  pulse={badgePulse}
                />
              </span>
            )}
          </button>
        ))}
      </nav>

      {/* 목록 칸: 직원 / 채팅 / 더보기 / 새 채팅 */}
      <section
        aria-label="목록"
        className={`w-full shrink-0 flex-col bg-[var(--surface)] md:w-[320px] md:border-r md:border-[var(--border)] lg:w-[360px] xl:w-[400px] ${
          screen === "room" || screen === "detail" ? "hidden md:flex" : "flex"
        }`}
      >
        <SafeAreaTopScrim backgroundColor="var(--surface)" />
        {screen === "new" ? (
          <>
            <header className="flex items-center gap-2 px-3 pt-3 pb-2">
              <button
                type="button"
                aria-label="새 채팅 닫기"
                onClick={() => setScreen("list")}
                className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--surface-alt)]"
              >
                <X size={22} aria-hidden />
              </button>
              <h2 className="flex-1 text-lg font-bold">대화 상대 선택</h2>
              <button
                type="button"
                aria-label="선택한 직원으로 채팅방 만들기"
                disabled={newRoomSlugs.length === 0 || createRoom.isPending}
                onClick={submitNewChat}
                className="rounded-full bg-[#fee500] px-4 py-1.5 text-sm font-bold text-[#191919] disabled:opacity-40"
              >
                확인{newRoomSlugs.length > 0 ? ` ${newRoomSlugs.length}` : ""}
              </button>
            </header>
            <div className="px-4">
              <label className="flex items-center gap-2 rounded-full bg-[var(--surface-alt)] px-3 py-2">
                <Search size={16} aria-hidden className="shrink-0 text-[var(--dim)]" />
                <span className="sr-only">직원 검색</span>
                <input
                  value={newQuery}
                  onChange={(e) => setNewQuery(e.target.value)}
                  placeholder="직원 이름 검색"
                  className="w-full bg-transparent text-sm outline-none"
                />
              </label>
              {newRoomSlugs.length > 0 && (
                <div className="mt-3 flex gap-2 overflow-x-auto pb-1" aria-label="선택한 직원">
                  {newRoomSlugs.map((slug) => {
                    const p = bySlug.get(slug);
                    if (!p) return null;
                    return (
                      <span key={slug} className="flex shrink-0 flex-col items-center gap-1">
                        <span className="relative">
                          <Avatar p={p} size={44} showStatus={false} />
                          <button
                            type="button"
                            aria-label={`${p.name} 선택 해제`}
                            onClick={() => toggleIn(newRoomSlugs, slug, setNewRoomSlugs)}
                            className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#191919] text-white"
                          >
                            <X size={12} aria-hidden />
                          </button>
                        </span>
                        <span className="max-w-14 truncate text-xs">{p.name}</span>
                      </span>
                    );
                  })}
                </div>
              )}
              <label htmlFor="new-room-name" className="mt-3 block text-sm font-medium">
                채팅방 이름 <span className="font-normal text-[var(--dim)]">(비워 두면 직원 이름으로 만들어요)</span>
              </label>
              <input
                id="new-room-name"
                aria-label="채팅방 이름"
                {...FIELDS.createRoom.name}
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                placeholder="예: 메인 에이전트·리서치봇만"
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2.5 text-base"
              />
              {roomFormError && (
                <p role="alert" className="mt-2 text-sm font-medium text-red-600">
                  {roomFormError}
                </p>
              )}
            </div>
            <ul className="mt-2 flex-1 overflow-y-auto pb-4" aria-label="직원 선택 목록">
              {newChatEmployees.map((p) => {
                const on = newRoomSlugs.includes(p.slug);
                return (
                  <li key={p.slug}>
                    <button
                      type="button"
                      aria-label={`새 채팅 상대 ${p.name} ${on ? "선택됨" : "선택 안 됨"}, ${p.statusLabel}`}
                      aria-pressed={on}
                      onClick={() => toggleIn(newRoomSlugs, p.slug, setNewRoomSlugs)}
                      className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-[var(--surface-alt)]"
                    >
                      <Avatar p={p} size={48} />
                      <span className="min-w-0 flex-1">
                        <strong className="block truncate font-medium">{p.name}</strong>
                        <span className="block truncate text-sm text-[var(--dim)]">{p.statusLabel}</span>
                      </span>
                      <span
                        aria-hidden
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
                          on ? "border-[#fee500] bg-[#fee500] text-[#191919]" : "border-[var(--border)] text-transparent"
                        }`}
                      >
                        <Check size={15} strokeWidth={3} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-[var(--border)] p-3 pb-safe">
              <button
                type="button"
                disabled={newRoomSlugs.length === 0 || createRoom.isPending}
                onClick={submitNewChat}
                className="w-full rounded-xl bg-[#fee500] py-3 font-bold text-[#191919] disabled:opacity-40"
              >
                {createRoom.isPending
                  ? "만드는 중이에요…"
                  : newRoomSlugs.length > 0
                    ? `${newRoomSlugs.length}명과 채팅방 만들기`
                    : "대화 상대를 골라 주세요"}
              </button>
            </div>
          </>
        ) : tab === "employees" ? (
          <>
            <header className="flex items-center px-4 pt-3 pb-1">
              <h2 className="flex-1 text-[22px] font-bold">직원</h2>
              <button
                type="button"
                aria-label="직원 추가"
                onClick={openAddEmployee}
                className="flex h-10 items-center gap-1 rounded-full bg-[#fee500] px-3 text-sm font-bold text-[#191919]"
              >
                <UserPlus size={18} aria-hidden /> 직원 추가
              </button>
              <button
                type="button"
                aria-label="새 채팅 만들기"
                onClick={openNewChat}
                className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--surface-alt)]"
              >
                <MessageCircle size={22} aria-hidden />
                <Plus size={14} aria-hidden className="-ml-2 mt-3" />
              </button>
            </header>
            <div className="px-4 pb-2">
              <label className="flex items-center gap-2 rounded-full bg-[var(--surface-alt)] px-3 py-2">
                <Search size={16} aria-hidden className="shrink-0 text-[var(--dim)]" />
                <span className="sr-only">직원 검색</span>
                <input
                  value={employeeQuery}
                  onChange={(e) => setEmployeeQuery(e.target.value)}
                  placeholder="직원 이름·담당 검색"
                  className="w-full bg-transparent text-sm outline-none"
                />
              </label>
            </div>
            <div className="flex-1 overflow-y-auto pb-4">
              {state.isPending && <p className="px-4 py-6 text-sm text-[var(--dim)]">직원 목록을 불러오고 있어요…</p>}
              {state.error && (
                <p className="px-4 py-6 text-sm">목록을 불러오지 못했어요, 사용자님. {state.error.message}</p>
              )}
              <button
                type="button"
                aria-label="내 프로필 보기·고치기"
                onClick={openOwnerProfile}
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--surface-alt)]"
              >
                <span className="squircle block" style={{ width: 56, height: 56 }}>
                  <img src={ownerImageSrc} alt={`${ownerProfile.name} 프로필`} />
                </span>
                <span className="min-w-0 flex-1">
                  <strong className="block truncate text-lg">{ownerProfile.name}</strong>
                  <span className="block truncate text-sm text-[var(--dim)]">
                    {ownerProfile.statusMessage ||
                      `직원 ${participants.length}명 · 연결됨 ${connected.length}명 · 연결 대기 ${waitingEmployees.length}명`}
                  </span>
                </span>
                <ChevronRight size={18} aria-hidden className="shrink-0 text-[var(--dim)]" />
              </button>
              <div className="mx-4 border-t border-[var(--border)]" />
              <h3 className="px-4 pt-3 pb-1 text-sm text-[var(--dim)]">연결됨 {connected.length}</h3>
              <ul>{filteredEmployees(connected).map(employeeRow)}</ul>
              <h3 className="px-4 pt-4 pb-1 text-sm text-[var(--dim)]">연결 대기 {waitingEmployees.length}</h3>
              <ul>{filteredEmployees(waitingEmployees).map(employeeRow)}</ul>
              <p className="px-4 pt-4 text-sm text-[var(--dim)]">
                {HOST_TEXT.employees}
              </p>
            </div>
          </>
        ) : tab === "chats" ? (
          <>
            <header className="flex items-center px-4 pt-3 pb-1">
              <h2 className="flex-1 text-[22px] font-bold">채팅</h2>
              <button
                type="button"
                aria-label="새 채팅 만들기"
                onClick={openNewChat}
                className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--surface-alt)]"
              >
                <MessageCircle size={22} aria-hidden />
                <Plus size={14} aria-hidden className="-ml-2 mt-3" />
              </button>
            </header>
            <div className="px-4 pb-2">
              <label className="flex items-center gap-2 rounded-full bg-[var(--surface-alt)] px-3 py-2">
                <Search size={16} aria-hidden className="shrink-0 text-[var(--dim)]" />
                <span className="sr-only">채팅방 검색</span>
                <input
                  value={chatQuery}
                  onChange={(e) => {
                    setChatQuery(e.target.value);
                    setSwipedRoomId(null);
                  }}
                  placeholder="채팅방 이름·내용 검색"
                  className="w-full bg-transparent text-sm outline-none"
                />
              </label>
            </div>
            <div className="flex-1 overflow-y-auto pb-4">
              {state.isPending && <p className="px-4 py-6 text-sm text-[var(--dim)]">채팅 목록을 불러오고 있어요…</p>}
              <p className="px-4 pb-1 text-xs text-[var(--dim)]">
                채팅방을 왼쪽으로 밀면 나가기가 나와요, 사용자님. 전체방은 나갈 수 없어요.
              </p>
              <ul aria-label="채팅방 목록">
                {filteredRooms.map((r) => (
                  <SwipeableRoomRow
                    key={r.id}
                    room={r}
                    bySlug={bySlug}
                    selected={selectedRoomId === r.id}
                    open={swipedRoomId === r.id}
                    onOpenChange={(open) => setSwipedRoomId(open ? r.id : null)}
                    onSelect={() => {
                      setSwipedRoomId(null);
                      selectRoom(r);
                    }}
                    onLeave={() => {
                      setLeaveError("");
                      setLeaveTarget({ id: r.id, name: r.name });
                    }}
                  />
                ))}
              </ul>
              {filteredRooms.length === 0 && !state.isPending && (
                <p className="px-4 py-8 text-center text-sm text-[var(--dim)]">
                  찾는 채팅방이 없어요, 사용자님. 오른쪽 위 버튼으로 새로 만들어 보세요.
                </p>
              )}
              {archivedRooms.length > 0 && (
                <div className="px-4 pt-4">
                  <button
                    type="button"
                    aria-label={`보관된 채팅방 ${archivedRooms.length}개 ${showArchivedChats ? "숨기기" : "보기"}`}
                    aria-expanded={showArchivedChats}
                    onClick={() => setShowArchivedChats(!showArchivedChats)}
                    className="flex items-center gap-1.5 text-sm text-[var(--dim)]"
                  >
                    <Archive size={15} aria-hidden /> 보관된 채팅방 {archivedRooms.length}개
                  </button>
                  {showArchivedChats && (
                    <ul className="mt-2 flex flex-col gap-2">
                      {sortedArchivedRooms.map((r) => (
                        <li key={r.id} className="flex items-center gap-2 rounded-xl bg-[var(--surface-alt)] p-3 text-sm">
                          <strong className="min-w-0 flex-1 truncate">{r.name}</strong>
                          <button
                            type="button"
                            aria-label={`${r.name} 보관된 방 열어 보기`}
                            onClick={() => selectRoom(r)}
                            className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3"
                          >
                            열어 보기
                          </button>
                          <button
                            type="button"
                            aria-label={`${r.name} 방 복원`}
                            onClick={() =>
                              updateRoom.mutate(
                                { roomId: r.id, archived: false },
                                { onSuccess: () => setNotice(`${r.name} 방을 복원했어요, 사용자님.`) },
                              )
                            }
                            className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3"
                          >
                            복원
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </>
        ) : tab === "tasks" ? (
          <TasksPane
            tasks={tasks}
            participants={participants}
            bySlug={bySlug}
            rooms={rooms}
            sessions={sessions}
            isPending={state.isPending}
            error={state.error}
            selectedTaskId={detailView?.type === "task" ? detailView.deliveryId : null}
            now={now}
            nudgingId={nudgingId}
            onOpenTask={openTaskDetail}
            onDelivery={handleDelivery}
            onProfile={handleProfile}
            onNudge={handleNudge}
            onCopyNudge={copyNudgeSentence}
          />
        ) : (
          <MorePane
            ownerProfile={ownerProfile}
            onOwnerProfile={openOwnerProfile}
            participants={participants}
            computers={computers}
            localInstances={localInstances}
            sessions={sessions}
            rooms={rooms}
            connectedCount={connected.length}
            statusRefreshing={statusRefreshing}
            statusRefreshError={statusRefreshError}
            lastStatusCheckedAt={lastStatusCheckedAt}
            onRefresh={refreshConnectionStatus}
            onProfile={openProfile}
            expandedInstanceSlug={expandedInstanceSlug}
            setExpandedInstanceSlug={setExpandedInstanceSlug}
            onStartInstance={(p) => startInstanceSession.mutate(p)}
            startInstancePending={startInstanceSession.isPending}
            onOpenSession={(r, s) => {
              setDetailStack([]);
              setTab("chats");
              setSelectedRoomId(r.id);
              setRecipients(r.participantSlugs);
              selectSession(s);
              setScreen("room");
            }}
            onRestoreSession={(s) =>
              updateSession.mutate(
                { sessionId: s.id, archived: false },
                { onSuccess: () => setNotice(`${s.name} 세션을 복원했어요, 사용자님.`) },
              )
            }
            onArchiveSession={(s) =>
              updateSession.mutate(
                { sessionId: s.id, archived: true },
                { onSuccess: () => setNotice(`${s.name} 세션을 보관했어요, 사용자님.`) },
              )
            }
            soundOn={soundOn}
            onToggleSound={toggleSound}
            nudgeCount={nudgeTasks.length}
            storedOldCount={storedOldTasks.length}
            onOpenTasks={() => switchTab("tasks")}
            onSaved={(m) => {
              setNotice(m);
              invalidate();
            }}
            onError={setNotice}
          />
        )}

        {/* 모바일 하단 탭바 */}
        {screen !== "new" && (
          <nav
            aria-label="주 메뉴"
            className="flex border-t border-[var(--border)] bg-[var(--surface)] pb-safe md:hidden"
          >
            {tabButtons.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-label={tabAriaLabel(id, label)}
                aria-pressed={tab === id}
                onClick={() => switchTab(id)}
                className={`relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] ${
                  tab === id ? "font-bold" : "text-[var(--dim)]"
                }`}
              >
                <Icon size={24} aria-hidden strokeWidth={tab === id ? 2.4 : 1.8} />
                {label}
                {id === "chats" && unreadTotal > 0 && (
                  <span className="absolute top-1 right-[calc(50%-22px)]">
                    <UnreadBadge count={unreadTotal} pulse={badgePulse} />
                  </span>
                )}
                {id === "tasks" && openTaskTotal > 0 && (
                  <span className="absolute top-1 right-[calc(50%-22px)]">
                    <OpenTaskBadge
                      count={openTaskTotal}
                      urgent={nudgeTasks.length > 0}
                      pulse={badgePulse}
                    />
                  </span>
                )}
              </button>
            ))}
          </nav>
        )}
      </section>

      {/* 오른쪽 칸: 탭마다 내용이 바뀌어요. 채팅 탭에서는 대화방, 작업함·직원·
          더보기 탭에서는 그 탭 안내가 뜨고, 작업·직원을 누르면 상세가 이
          자리에 열려요. 이전 대화창이 다른 탭에 남아 있지 않아요. */}
      <section
        aria-label={
          detailTask
            ? "작업 상세"
            : ownerDetailOpen
              ? "내 프로필"
              : profileParticipant
                ? "직원 프로필"
              : screen === "list" && tab === "chats"
                ? "채팅 안내"
                : screen === "list" && tab === "tasks"
                  ? "작업함 안내"
                  : screen === "list" && tab === "employees"
                    ? "직원 안내"
                    : screen === "list" && tab === "more"
                      ? "더보기 안내"
                      : "대화방"
        }
        className={`relative min-w-0 flex-1 flex-col ${
          detailOpen || screen === "list"
            ? "bg-[var(--surface)]"
            : "bg-[var(--chat-bg)]"
        } ${screen === "room" || screen === "detail" ? "flex" : "hidden md:flex"}`}
      >
        {addEmployeeOpen ? (
          <AddEmployeePane
            onClose={closeDetail}
            onAdded={(slug, notice) => {
              setNotice(notice);
              invalidate();
              setDetailStack([{ type: "profile", slug }]);
              setScreen("detail");
            }}
            onError={setNotice}
          />
        ) : detailTask ? (
          <TaskDetailPane
            key={detailTask.deliveryId}
            task={detailTask}
            p={bySlug.get(detailTask.participantSlug)}
            roomLabel={rooms.find((r) => r.id === detailTask.roomId)?.name ?? "삭제된 방"}
            sessionLabel={
              sessions.find((s) => s.id === detailTask.sessionId)?.name ?? "세션 없음"
            }
            now={now}
            nudging={nudgingId === detailTask.deliveryId}
            onClose={closeDetail}
            onOpenRoom={() => openTaskRoom(detailTask)}
            onProfile={openProfile}
            onDelivery={handleDelivery}
            onNudge={handleNudge}
            onCopyNudge={copyNudgeSentence}
          />
        ) : profileParticipant ? (
          <ProfilePane
            key={profileParticipant.slug}
            p={profileParticipant}
            tasks={tasks.filter((t) => t.participantSlug === profileParticipant.slug)}
            now={now}
            rooms={rooms}
            sessions={sessions}
            onOpenTask={openTaskDetail}
            onClose={closeDetail}
            onChat={() => startDirectChat(profileParticipant)}
            onSaved={() => {
              setNotice(`${profileParticipant.name} 정보를 고쳤어요, 사용자님.`);
              invalidate();
            }}
            onPhotoSaved={(m) => {
              setNotice(m);
              invalidate();
            }}
            onError={setNotice}
            onDeleted={(notice) => {
              setNotice(notice);
              setRecipients((prev) => prev.filter((slug) => slug !== profileParticipant.slug));
              setMentions((prev) => prev.filter((slug) => slug !== profileParticipant.slug));
              setDetailStack([]);
              setScreen("list");
              invalidate();
            }}
          />
        ) : ownerDetailOpen ? (
          <OwnerProfilePane
            ownerProfile={ownerProfile}
            participantCount={participants.length}
            connectedCount={connected.length}
            openTaskCount={openTaskTotal}
            onClose={closeDetail}
            onSaved={(m) => {
              setNotice(m);
              invalidate();
            }}
            onError={setNotice}
          />
        ) : screen === "list" && tab === "chats" ? (
          <PanePlaceholder
            icon={MessageCircle}
            title="채팅"
            hint="왼쪽 채팅 목록에서 방을 누르시면 대화가 이 자리에 열려요, 사용자님. 새 채팅 만들기로 직원을 골라 새 방도 여실 수 있어요."
            stats={[
              { label: "채팅방", value: rooms.filter((r) => !r.archived).length },
              { label: "안 읽은 답", value: unreadTotal },
              { label: "연결된 직원", value: connected.length },
              { label: "안 끝난 일", value: openTaskTotal },
            ]}
          />
        ) : screen === "list" && tab === "tasks" ? (
          <PanePlaceholder
            icon={ClipboardList}
            title="작업함"
            hint="왼쪽 목록에서 작업을 누르시면 상세가 이 자리에 떠요, 사용자님. 직원을 누르시면 프로필과 맡은 일이 보여요."
            stats={[
              {
                label: "답 기다리는 중",
                value: tasks.filter((t) => t.state === "sent_working").length,
              },
              {
                label: "보관 중",
                value: tasks.filter((t) => t.state === "stored_waiting").length,
              },
              { label: "재촉할 일", value: nudgeTasks.length },
              { label: "안 읽음", value: tasks.filter((t) => t.unread).length },
            ]}
          />
        ) : screen === "list" && tab === "employees" ? (
          <PanePlaceholder
            icon={Users}
            title="직원"
            hint="왼쪽 목록에서 직원을 누르시면 프로필과 맡은 일이 이 자리에 떠요, 사용자님."
            stats={[
              { label: "연결됨", value: connected.length },
              { label: "연결 대기", value: waitingEmployees.length },
              { label: "안 읽은 답", value: unreadTotal },
              { label: "안 끝난 일", value: openTaskTotal },
            ]}
          />
        ) : screen === "list" && tab === "more" ? (
          <PanePlaceholder
            icon={MoreHorizontal}
            title="더보기"
            hint="왼쪽 더보기에서 연결 현황, 컴퓨터 목록, 로컬 연결 직원을 확인하실 수 있어요, 사용자님."
            stats={[
              { label: "연결됨", value: connected.length },
              { label: "연결 대기", value: waitingEmployees.length },
              {
                label: "게이트웨이 등록 컴퓨터",
                value: computers.filter((c) => c.gatewayStatus === "registered").length,
              },
              { label: "안 끝난 일", value: openTaskTotal },
            ]}
          />
        ) : null}
        {/* 대화창은 프로필·작업 상세를 열어도 화면에서 내려놓지 않고 뒤에
            그대로 둬요. 내려놓으면 뒤로 돌아올 때 맨 위부터 다시 그려져서
            보던 자리를 잃어요. 상세가 열리면 보이지 않게만 가리고, 뒤로
            가면 스크롤 위치까지 원래 보던 자리 그대로예요. */}
        {room && (screen === "room" || screen === "new") ? (
          <div
            aria-hidden={detailOpen || undefined}
            inert={detailOpen || undefined}
            className={
              detailOpen
                ? "pointer-events-none invisible absolute inset-0 flex flex-col bg-[var(--chat-bg)]"
                : "flex min-h-0 flex-1 flex-col"
            }
          >
            <header className="flex items-center gap-1 bg-[var(--chat-bg)] px-2 pt-2 pb-2 lg:px-4 2xl:px-6">
              <button
                type="button"
                aria-label="채팅 목록으로 돌아가기"
                onClick={() => {
                  setScreen("list");
                  setTab("chats");
                }}
                className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-black/5 md:hidden"
              >
                <ChevronLeft size={26} aria-hidden />
              </button>
              <RoomAvatar room={room} bySlug={bySlug} size={40} />
              <div className="min-w-0 flex-1 px-1">
                <h2 className="flex items-baseline gap-1.5 truncate text-base font-bold">
                  <span className="truncate">{room.name}</span>
                  {room.participantSlugs.length > 1 && (
                    <span className="shrink-0 text-sm font-normal opacity-60">{room.participantSlugs.length}</span>
                  )}
                  {room.archived && <span className="shrink-0 text-xs font-normal opacity-60">보관됨</span>}
                </h2>
                <p className="truncate text-xs opacity-70">
                  {session ? `${session.name} · ` : ""}
                  {room.isAll
                    ? `연결된 직원 ${roomParticipants.length}명만 보여요`
                    : `연결됨 ${roomParticipants.filter((p) => p.status === "connected").length}명 / 전체 ${roomParticipants.length}명`}
                </p>
              </div>
              <button
                type="button"
                aria-label="채팅방 메뉴 열기 (참여 직원·세션·방 설정)"
                aria-expanded={showRoomMenu}
                onClick={() => {
                  setEditRoomName(room.name);
                  setInviteOpen(false);
                  setInviteSlugs([]);
                  setConfirmRemoveSlug(null);
                  setShowRoomMenu(true);
                }}
                className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-black/5"
              >
                <Menu size={24} aria-hidden />
              </button>
            </header>

            <div className="relative flex min-h-[min(4.5rem,20%)] flex-1">
            <div
              ref={feedRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
                pinnedToBottomRef.current = nearBottom;
                if (nearBottom) setShowNewBelow(false);
              }}
              className="w-full flex-1 overflow-y-auto px-3 py-3 sm:px-4 lg:px-6 2xl:px-8"
            >
              {state.isPending && <p className="text-center text-sm opacity-70">대화를 불러오고 있어요…</p>}
              {state.error && (
                <p className="text-center text-sm">대화를 불러오지 못했어요, 사용자님. {state.error.message}</p>
              )}
              {state.data && !session && (
                <div className="mx-auto mt-10 max-w-sm rounded-2xl bg-[var(--surface)] p-5 text-center">
                  <p className="font-bold">열린 세션이 없어요, 사용자님.</p>
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    오른쪽 위 메뉴에서 세션을 이어서 열거나 새로 만들어 주세요.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowRoomMenu(true)}
                    className="mt-3 rounded-full bg-[#fee500] px-4 py-2 text-sm font-bold text-[#191919]"
                  >
                    세션 열기
                  </button>
                </div>
              )}
              {state.data && session && messages.length === 0 && (
                <div className="mx-auto mt-10 max-w-sm rounded-2xl bg-[var(--surface)] p-5 text-center">
                  <span className="squircle mx-auto block" style={{ width: 64, height: 64 }}>
                    <img src={avatarTeam} alt="" />
                  </span>
                  <p className="mt-3 font-bold">아직 대화가 없어요, 사용자님.</p>
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    아래에서 첫 메시지를 보내 보세요.{" "}
                    {room.isAll
                      ? HOST_TEXT.allRoom
                      : HOST_TEXT.partialRoom}
                  </p>
                </div>
              )}
              {/* 가운데 좁은 칸에 가두지 않고 창 너비를 그대로 써요.
                  사용자님 말풍선은 오른쪽 끝에, 직원 답은 왼쪽 끝에 붙어요. */}
              <div ref={feedInnerRef} className="flex w-full flex-col gap-4">
                {session &&
                  timeline.map((entry, i) => {
                    const prev = timeline[i - 1];
                    const showDate =
                      !prev || new Date(prev.at).toDateString() !== new Date(entry.at).toDateString();
                    const dateDivider = showDate ? (
                      <p className="mb-4 text-center">
                        <span className="rounded-full bg-black/25 px-3 py-1 text-xs text-white">
                          {dateLabel(entry.at)}
                        </span>
                      </p>
                    ) : null;
                    if (entry.type === "message") {
                      return (
                        <div key={entry.key}>
                          {dateDivider}
                          <MessageBlock m={entry.m} mentionNames={participants.map((x) => x.name)} />
                        </div>
                      );
                    }
                    const p = bySlug.get(entry.d.participantSlug);
                    if (!p) return null;
                    // 답이 원래 메시지 바로 아래가 아닐 때만 원문을 짧게 붙여요.
                    const followsOwnMessage =
                      prev?.type === "message" && prev.m.id === entry.m.id;
                    return (
                      <div key={entry.key}>
                        {dateDivider}
                        <DeliveryRow
                          d={entry.d}
                          p={p}
                          context={
                            entry.d.replyText && !followsOwnMessage ? entry.m.body : undefined
                          }
                          onDelivery={handleDelivery}
                          onProfile={handleProfile}
                        />
                      </div>
                    );
                  })}
              </div>
            </div>
            {showNewBelow && (
              <button
                type="button"
                aria-label="새 메시지 보러 맨 아래로 가기"
                onClick={() => {
                  pinnedToBottomRef.current = true;
                  setShowNewBelow(false);
                  scrollFeedToBottom();
                }}
                className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-[#191919]/85 px-3.5 py-1.5 text-sm font-bold whitespace-nowrap text-white shadow-lg"
              >
                <ArrowDown size={15} aria-hidden /> 새 메시지
              </button>
            )}
            </div>

            {composerBlocked ? (
              <div className="bg-[var(--surface)] px-4 py-4 pb-safe text-center text-sm">
                {!session
                  ? "세션을 열면 여기서 메시지를 보내실 수 있어요, 사용자님."
                  : "보관된 방이나 세션이라 지금은 보낼 수 없어요, 사용자님. 메뉴에서 복원하시면 이어서 대화하실 수 있어요."}
              </div>
            ) : (
              <form
                onSubmit={submit}
                className="min-h-0 overflow-y-auto bg-[var(--surface)] pb-safe"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  addPendingFiles(e.dataTransfer.files);
                }}
              >
                {showComposerOptions && (
                  <div className="max-h-64 overflow-y-auto border-b border-[var(--border)] px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold">보내는 방식</span>
                      <div className="flex rounded-full bg-[var(--surface-alt)] p-0.5" role="group" aria-label="메시지 종류">
                        {(
                          [
                            ["message", "메시지"],
                            ["task", "작업 맡기기"],
                          ] as const
                        ).map(([k, label]) => (
                          <button
                            key={k}
                            type="button"
                            aria-label={`${label}로 보내기`}
                            aria-pressed={kind === k}
                            onClick={() => setKind(k)}
                            className={`rounded-full px-3 py-1 text-sm ${
                              kind === k ? "bg-[#fee500] font-bold text-[#191919]" : "text-[var(--dim)]"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        aria-label={room.isAll ? "연결된 직원 전체 선택" : "이 방 전체 직원 선택"}
                        onClick={() => setRecipients(room.participantSlugs)}
                        className="ml-auto rounded-full border border-[var(--border)] px-3 py-1 text-sm"
                      >
                        {room.isAll ? "연결된 직원 전체" : "방 전체"}
                      </button>
                    </div>
                    <p className="mt-3 text-sm font-bold">받는 직원</p>
                    {effectiveMentions.length > 0 && (
                      <p className="mt-1 text-sm font-medium text-[#2456a6]">
                        지금은 {effectiveMentions.map((slug) => bySlug.get(slug)?.name).join(", ")}{" "}
                        님을 멘션해서, 멘션한 직원들만 답해요. 아래 선택은 멘션을 지우면 다시 적용돼요.
                      </p>
                    )}
                    <ul className="mt-1 grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                      {roomParticipants.map((p) => {
                        const on = recipients.includes(p.slug);
                        return (
                          <li key={p.slug}>
                            <button
                              type="button"
                              aria-label={`받는 직원 ${p.name} ${on ? "선택됨" : "선택 안 됨"}, ${p.statusLabel}`}
                              aria-pressed={on}
                              onClick={() => toggleIn(recipients, p.slug, setRecipients)}
                              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--surface-alt)]"
                            >
                              <Avatar p={p} size={32} />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium">{p.name}</span>
                                <span className="block truncate text-xs text-[var(--dim)]">{p.statusLabel}</span>
                              </span>
                              <span
                                aria-hidden
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                                  on ? "border-[#fee500] bg-[#fee500] text-[#191919]" : "border-[var(--border)] text-transparent"
                                }`}
                              >
                                <Check size={12} strokeWidth={3} />
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    <p className="mt-2 text-sm text-[var(--dim)]">
                      {willReach.length > 0 &&
                        `${willReach.map((s) => bySlug.get(s)?.name).join(", ")}에게는 지금 바로 전달돼요. `}
                      {willStore.length > 0 &&
                        `${willStore.map((s) => bySlug.get(s)?.name).join(", ")}은(는) ${HOST_TEXT.willStore}`}
                      {effectiveRecipients.includes("advisor-agent") &&
                        " 연결됐지만 이 방에서 바로 닿지 않는 직원 몫은 보관해 둬요."}
                    </p>
                  </div>
                )}
                {mentionQuery !== null && (
                  <div
                    className="max-h-56 overflow-y-auto border-b border-[var(--border)] px-2 py-2"
                    role="listbox"
                    aria-label="멘션할 직원 고르기"
                  >
                    <p className="px-2 pb-1 text-xs text-[var(--dim)]">
                      멘션할 직원을 골라 주세요. 여러 명 멘션하면 멘션한 직원들만 답해요.
                    </p>
                    {mentionCandidates.length === 0 ? (
                      <p className="px-2 py-2 text-sm text-[var(--dim)]">
                        이 방에서 멘션할 직원이 없어요, 사용자님. 이미 멘션했거나 방에 없는 직원이에요.
                      </p>
                    ) : (
                      <ul>
                        {mentionCandidates.map((p, i) => (
                          <li key={p.slug}>
                            <button
                              type="button"
                              role="option"
                              aria-selected={i === mentionHighlight}
                              aria-label={`${p.name} 멘션하기, ${p.statusLabel}`}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => pickMention(p)}
                              className={`flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left ${
                                i === mentionHighlight ? "bg-[var(--surface-alt)]" : ""
                              }`}
                            >
                              <Avatar p={p} size={34} />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium">@{p.name}</span>
                                <span className="block truncate text-xs text-[var(--dim)]">
                                  {p.statusLabel}
                                </span>
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {effectiveMentions.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 px-4 pt-2">
                    <span className="text-xs font-bold text-[#2456a6]">
                      멘션한 직원만 답해요:
                    </span>
                    {effectiveMentions.map((slug) => {
                      const p = bySlug.get(slug);
                      if (!p) return null;
                      return (
                        <span
                          key={slug}
                          className="inline-flex items-center gap-1 rounded-full bg-[#e8edfb] py-0.5 pr-1 pl-2.5 text-xs font-bold text-[#2456a6]"
                        >
                          @{p.name}
                          <button
                            type="button"
                            aria-label={`${p.name} 멘션 지우기`}
                            onClick={() => removeMention(slug)}
                            className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-white/70"
                          >
                            <X size={12} aria-hidden />
                          </button>
                        </span>
                      );
                    })}
                    <button
                      type="button"
                      aria-label="멘션 모두 지우기"
                      onClick={() => {
                        for (const slug of effectiveMentions) removeMention(slug);
                      }}
                      className="text-xs text-[var(--dim)] underline"
                    >
                      모두 지우기
                    </button>
                  </div>
                ) : (
                  (!recipientsAreAll || kind === "task") && (
                    <p className="px-4 pt-2 text-xs text-[var(--dim)]">
                      {kind === "task" ? "작업 맡기기 · " : ""}받는 직원:{" "}
                      {recipientsAreAll
                        ? room?.isAll
                          ? `연결된 직원 전체 ${inRoomRecipients.length}명`
                          : `방 전체 ${inRoomRecipients.length}명`
                        : inRoomRecipients.map((slug) => bySlug.get(slug)?.name).join(", ") || "없음"}
                      {" · @를 입력하면 멘션한 직원만 답하게 할 수 있어요"}
                    </p>
                  )
                )}
                {pendingFiles.length > 0 && (
                  <div className="px-4 pt-2">
                    <p className="text-xs font-bold text-[var(--dim)]">
                      첨부 파일 {pendingFiles.length}개 · 보내기 전에 미리 봐요
                    </p>
                    <ul className="mt-1.5 flex flex-wrap gap-2" aria-label="보낼 첨부 파일 미리보기">
                      {pendingFiles.map(({ id, file, url }) => (
                        <li
                          key={id}
                          className="relative flex max-w-44 items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-alt)] p-1.5 pr-2"
                        >
                          {file.type.startsWith("image/") ? (
                            <img src={url} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover" />
                          ) : file.type.startsWith("video/") ? (
                            <video src={url} muted preload="metadata" aria-hidden className="h-11 w-11 shrink-0 rounded-xl bg-black object-cover" />
                          ) : (
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--surface)]">
                              <AttachmentIcon mimeType={file.type} />
                            </span>
                          )}
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-medium">{file.name}</span>
                            <span className="block text-[11px] text-[var(--dim)]">{formatBytes(file.size)}</span>
                          </span>
                          <button
                            type="button"
                            aria-label={`${file.name} 첨부 빼기`}
                            onClick={() => removePendingFile(id)}
                            className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#191919] text-white"
                          >
                            <X size={12} aria-hidden />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {bodyError && (
                  <p role="alert" className="px-4 pt-2 text-sm font-medium text-red-600">
                    {bodyError}
                  </p>
                )}
                <div className="sticky bottom-0 flex items-end gap-1.5 bg-[var(--surface)] px-2 py-2 max-[300px]:gap-0 max-[300px]:px-1 lg:px-4 2xl:px-6">
                  <button
                    type="button"
                    aria-label="받는 직원과 보내는 방식 고르기"
                    aria-expanded={showComposerOptions}
                    onClick={() => setShowComposerOptions(!showComposerOptions)}
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-transform ${
                      showComposerOptions ? "rotate-45 bg-[var(--surface-alt)]" : "hover:bg-[var(--surface-alt)]"
                    }`}
                  >
                    <Plus size={24} aria-hidden />
                  </button>
                  <input
                    ref={attachInputRef}
                    type="file"
                    multiple
                    aria-label="첨부 파일 고르기"
                    className="sr-only"
                    onChange={(e) => {
                      if (e.target.files) addPendingFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    aria-label="사진·동영상·파일 첨부하기"
                    onClick={() => attachInputRef.current?.click()}
                    className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-[var(--surface-alt)]"
                  >
                    <Paperclip size={21} aria-hidden />
                    {pendingFiles.length > 0 && (
                      <span className="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                        {pendingFiles.length}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="직원 멘션하기"
                    aria-expanded={mentionQuery !== null}
                    onClick={openMentionPicker}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-[var(--surface-alt)]"
                  >
                    <AtSign size={21} aria-hidden />
                  </button>
                  <label htmlFor="room-body" className="sr-only">
                    {kind === "task" ? "맡길 일" : "메시지"}
                  </label>
                  <textarea
                    id="room-body"
                    ref={bodyRef}
                    {...FIELDS.postMessage.body}
                    value={body}
                    onChange={(e) => {
                      setBody(e.target.value);
                      syncMentionQuery(e.target.value, e.target.selectionStart ?? e.target.value.length);
                    }}
                    onClick={(e) =>
                      syncMentionQuery(body, e.currentTarget.selectionStart ?? body.length)
                    }
                    onPaste={(e) => {
                      if (e.clipboardData.files.length > 0) {
                        e.preventDefault();
                        addPendingFiles(e.clipboardData.files);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                      if (e.key === "Enter" && (e.altKey || e.shiftKey)) {
                        setMentionQuery(null);
                        return;
                      }
                      if (mentionQuery !== null && mentionCandidates.length > 0) {
                        if (e.key === "ArrowDown") {
                          e.preventDefault();
                          setMentionHighlight((i) => (i + 1) % mentionCandidates.length);
                          return;
                        }
                        if (e.key === "ArrowUp") {
                          e.preventDefault();
                          setMentionHighlight(
                            (i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length,
                          );
                          return;
                        }
                        if (e.key === "Enter" || e.key === "Tab") {
                          e.preventDefault();
                          const picked = mentionCandidates[mentionHighlight] ?? mentionCandidates[0];
                          if (picked) pickMention(picked);
                          return;
                        }
                      }
                      if (e.key === "Escape" && mentionQuery !== null) {
                        setMentionQuery(null);
                        return;
                      }
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if ((body.trim() || pendingFiles.length > 0) && effectiveRecipients.length > 0) post.mutate();
                        else if (!body.trim() && pendingFiles.length === 0)
                          setBodyError("메시지를 입력하거나 첨부 파일을 골라 주세요, 사용자님.");
                        else setBodyError("받는 직원을 한 명 이상 골라 주세요, 사용자님. @로 멘션하셔도 돼요.");
                      }
                    }}
                    rows={1}
                    placeholder={
                      kind === "task"
                        ? "맡길 일 입력"
                        : "메시지 입력"
                    }
                    className="room-message-input min-h-10 min-w-0 flex-1 resize-none overflow-y-auto rounded-[20px] bg-[var(--surface-alt)] px-4 text-base outline-none"
                  />
                  <button
                    type="submit"
                    aria-label={kind === "task" ? "작업 보내기" : "메시지 보내기"}
                    disabled={(!body.trim() && pendingFiles.length === 0) || post.isPending}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#fee500] text-[#191919] disabled:bg-[var(--surface-alt)] disabled:text-[var(--dim)]"
                  >
                    <ArrowUp size={20} aria-hidden strokeWidth={2.6} />
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : !detailOpen && screen !== "list" ? (
          <div className="flex flex-1 items-center justify-center p-8 text-center">
            <div>
              <span className="squircle mx-auto block" style={{ width: 88, height: 88 }}>
                <img src={avatarTeam} alt="" />
              </span>
              <p className="mt-4 font-bold">채팅방을 골라 주세요, 사용자님.</p>
              <p className="mt-1 text-sm opacity-70">왼쪽 채팅 목록에서 방을 누르거나, 직원을 눌러 1:1 채팅을 시작하실 수 있어요.</p>
            </div>
          </div>
        ) : null}
      </section>

      {/* 채팅방 메뉴 서랍 */}
      {showRoomMenu && room && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/40" role="dialog" aria-label="채팅방 메뉴">
          <button type="button" aria-label="채팅방 메뉴 닫기" className="flex-1" onClick={() => setShowRoomMenu(false)} />
          <aside className="drawer-in flex w-[min(360px,88vw)] flex-col overflow-y-auto bg-[var(--surface)] pb-safe">
            <header className="flex items-center px-4 pt-4 pb-2">
              <h3 className="flex-1 text-lg font-bold">{room.name}</h3>
              <button
                type="button"
                aria-label="채팅방 메뉴 닫기"
                onClick={() => setShowRoomMenu(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--surface-alt)]"
              >
                <X size={20} aria-hidden />
              </button>
            </header>

            <div className="flex items-center px-4 pt-2 pb-1">
              <h4 className="flex-1 text-sm text-[var(--dim)]">
                참여 직원 {roomParticipants.length}명
              </h4>
              {!room.isAll && !room.archived && (
                <button
                  type="button"
                  aria-label="이 방에 직원 초대하기"
                  aria-expanded={inviteOpen}
                  onClick={() => setInviteOpen(!inviteOpen)}
                  className="flex items-center gap-1 rounded-full bg-[#fee500] px-3 py-1 text-sm font-bold text-[#191919]"
                >
                  <UserPlus size={15} aria-hidden /> 직원 초대
                </button>
              )}
            </div>
            {room.isAll && (
              <p className="px-4 pb-1 text-xs text-[var(--dim)]">
                전체방에는 연결된 직원만 자동으로 들어와서 초대·내보내기가 없어요. 직원이
                연결되면 알아서 들어오고, 연결이 끊기면 빠져요. 연결 대기 중인 직원까지
                모으려면 새 채팅을 만들어 주세요, 사용자님.
              </p>
            )}
            {inviteOpen && !room.isAll && (
              <div className="mx-4 mb-2 rounded-2xl border border-[var(--border)] p-3">
                <p className="text-sm font-bold">초대할 직원 고르기</p>
                <label htmlFor="invite-query" className="sr-only">
                  초대할 직원 검색
                </label>
                <input
                  id="invite-query"
                  value={inviteQuery}
                  onChange={(e) => setInviteQuery(e.target.value)}
                  placeholder="이름으로 찾기"
                  className="mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 text-sm"
                />
                {inviteCandidates.length === 0 ? (
                  <p className="py-3 text-sm text-[var(--dim)]">
                    초대할 직원이 없어요, 사용자님. 이미 모두 이 방에 들어와 있어요.
                  </p>
                ) : (
                  <ul className="mt-1 max-h-64 overflow-y-auto">
                    {inviteCandidates.map((p) => {
                      const on = inviteSlugs.includes(p.slug);
                      return (
                        <li key={p.slug}>
                          <button
                            type="button"
                            aria-label={`초대할 직원 ${p.name} ${on ? "선택됨" : "선택 안 됨"}, ${p.statusLabel}`}
                            aria-pressed={on}
                            onClick={() => toggleIn(inviteSlugs, p.slug, setInviteSlugs)}
                            className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--surface-alt)]"
                          >
                            <Avatar p={p} size={34} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">{p.name}</span>
                              <span className="block truncate text-xs text-[var(--dim)]">
                                {p.statusLabel}
                              </span>
                            </span>
                            <span
                              aria-hidden
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                                on
                                  ? "border-[#fee500] bg-[#fee500] text-[#191919]"
                                  : "border-[var(--border)] text-transparent"
                              }`}
                            >
                              <Check size={12} strokeWidth={3} />
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <button
                  type="button"
                  aria-label={
                    inviteSlugs.length > 0
                      ? `고른 직원 ${inviteSlugs.length}명 초대하기`
                      : "초대할 직원을 먼저 골라 주세요"
                  }
                  disabled={inviteSlugs.length === 0 || inviteParticipants.isPending}
                  onClick={() => inviteParticipants.mutate(inviteSlugs)}
                  className="mt-2 w-full rounded-xl bg-[#fee500] py-2.5 font-bold text-[#191919] disabled:opacity-50"
                >
                  {inviteParticipants.isPending
                    ? "초대하고 있어요…"
                    : inviteSlugs.length > 0
                      ? `${inviteSlugs.length}명 초대하기`
                      : "초대할 직원을 골라 주세요"}
                </button>
              </div>
            )}
            <ul>
              {roomParticipants.map((p) => (
                <li key={p.slug} className="px-2">
                  <div className="flex items-center">
                    <button
                      type="button"
                      aria-label={`${p.name} 프로필 보기, ${p.statusLabel}`}
                      onClick={() => {
                        setShowRoomMenu(false);
                        openProfile(p.slug);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-[var(--surface-alt)]"
                    >
                      <Avatar p={p} size={40} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{p.name}</span>
                        <span className="block truncate text-xs text-[var(--dim)]">{p.statusLabel}</span>
                      </span>
                    </button>
                    {!room.isAll && roomParticipants.length > 1 && (
                      <button
                        type="button"
                        aria-label={`${p.name} 이 방에서 내보내기`}
                        aria-expanded={confirmRemoveSlug === p.slug}
                        onClick={() =>
                          setConfirmRemoveSlug(confirmRemoveSlug === p.slug ? null : p.slug)
                        }
                        className="flex shrink-0 items-center gap-1 rounded-full border border-red-300 px-2.5 py-1 text-xs font-medium text-red-600"
                      >
                        <UserMinus size={13} aria-hidden /> 내보내기
                      </button>
                    )}
                  </div>
                  {confirmRemoveSlug === p.slug && (
                    <div className="mx-2 mb-2 rounded-xl bg-red-50 p-3 text-sm">
                      <p className="font-medium">
                        {p.name} 님을 이 방에서 내보낼까요, 사용자님?
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--dim)]">
                        아직 답이 없던 건은 취소되고, 지난 대화는 기록으로 남아요. 나중에 다시
                        초대하실 수 있어요.
                      </p>
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          aria-label={`${p.name} 내보내기 확인`}
                          disabled={removeParticipant.isPending}
                          onClick={() => removeParticipant.mutate(p.slug)}
                          className="rounded-full bg-red-600 px-3.5 py-1.5 text-sm font-bold text-white disabled:opacity-50"
                        >
                          {removeParticipant.isPending ? "내보내는 중…" : "내보내기"}
                        </button>
                        <button
                          type="button"
                          aria-label={`${p.name} 내보내기 취소`}
                          onClick={() => setConfirmRemoveSlug(null)}
                          className="rounded-full border border-[var(--border)] bg-white px-3.5 py-1.5 text-sm"
                        >
                          취소
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>

            <div className="mx-4 mt-3 border-t border-[var(--border)]" />
            <h4 className="px-4 pt-3 pb-1 text-sm text-[var(--dim)]">대화 세션</h4>
            <form
              className="flex gap-2 px-4"
              onSubmit={(e) => {
                e.preventDefault();
                createSession.mutate();
              }}
            >
              <label htmlFor="new-session-name" className="sr-only">
                새 세션 이름 (비워 두면 자동으로 붙어요)
              </label>
              <input
                id="new-session-name"
                {...FIELDS.createSession.name}
                value={newSessionName}
                onChange={(e) => setNewSessionName(e.target.value)}
                placeholder="새 세션 이름 (비워도 돼요)"
                className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={createSession.isPending || room.archived}
                aria-label="새 세션 만들기"
                className="shrink-0 rounded-xl bg-[#fee500] px-3 text-sm font-bold text-[#191919] disabled:opacity-50"
              >
                + 새 세션
              </button>
            </form>
            <ul className="mt-2 flex flex-col gap-2 px-4">
              {[...roomSessions, ...archivedRoomSessions].map((s) => (
                <SessionRow
                  key={s.id}
                  s={s}
                  active={selectedSessionId === s.id}
                  bySlug={bySlug}
                  renaming={renamingSessionId === s.id}
                  renameText={renameSessionText}
                  onRenameText={setRenameSessionText}
                  confirmingDelete={confirmDeleteSessionId === s.id}
                  onOpen={() => {
                    selectSession(s);
                    setShowRoomMenu(false);
                  }}
                  onStartRename={() => {
                    setRenamingSessionId(s.id);
                    setRenameSessionText(s.name);
                  }}
                  onCancelRename={() => setRenamingSessionId(null)}
                  onSaveRename={() => {
                    if (!renameSessionText.trim()) {
                      setNotice("세션 이름을 적어 주세요, 사용자님.");
                      return;
                    }
                    updateSession.mutate(
                      { sessionId: s.id, name: renameSessionText.trim() },
                      {
                        onSuccess: () => {
                          setRenamingSessionId(null);
                          setNotice("세션 이름을 바꿨어요, 사용자님.");
                        },
                      },
                    );
                  }}
                  onArchive={() =>
                    updateSession.mutate(
                      { sessionId: s.id, archived: true },
                      {
                        onSuccess: () => {
                          setNotice(`${s.name} 세션을 보관했어요, 사용자님.`);
                          if (selectedSessionId === s.id) {
                            const next = roomSessions.find((x) => x.id !== s.id);
                            if (next) selectSession(next);
                            else setSelectedSessionId(null);
                          }
                        },
                      },
                    )
                  }
                  onRestore={() =>
                    updateSession.mutate(
                      { sessionId: s.id, archived: false },
                      { onSuccess: () => setNotice(`${s.name} 세션을 복원했어요, 사용자님.`) },
                    )
                  }
                  onAskDelete={() => setConfirmDeleteSessionId(s.id)}
                  onCancelDelete={() => setConfirmDeleteSessionId(null)}
                  onConfirmDelete={() => deleteSession.mutate(s.id)}
                />
              ))}
              {roomSessions.length + archivedRoomSessions.length === 0 && (
                <li className="text-sm text-[var(--dim)]">아직 세션이 없어요, 사용자님. 위에서 새로 만들어 주세요.</li>
              )}
            </ul>

            <div className="mx-4 mt-4 border-t border-[var(--border)]" />
            <h4 className="px-4 pt-3 pb-1 text-sm text-[var(--dim)]">방 설정</h4>
            <form onSubmit={saveRoomSettings} className="px-4 pb-6">
              <div className="flex items-center gap-3 pb-3">
                <RoomAvatar room={room} bySlug={bySlug} size={56} />
                <div>
                  <p className="text-sm font-medium">방 사진</p>
                  <div className="mt-1">
                    <PhotoPicker
                      label={`${room.name} 방`}
                      hasCustom={Boolean(room.imageUrl)}
                      pending={saveRoomPhoto.isPending}
                      onPick={(f) => saveRoomPhoto.mutate(f)}
                      onReset={() => saveRoomPhoto.mutate(null)}
                    />
                  </div>
                </div>
              </div>
              <label htmlFor="edit-room-name" className="text-sm font-medium">
                방 이름
              </label>
              <input
                id="edit-room-name"
                aria-label="방 이름"
                {...FIELDS.updateRoom.name}
                value={editRoomName}
                onChange={(e) => setEditRoomName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2.5 text-base"
              />
              <p className="mt-2 text-sm text-[var(--dim)]">
                {room.isAll
                  ? "전체방에는 연결된 직원만 자동으로 들어오고, 보관·삭제할 수 없어요. 연결 대기 중인 직원까지 모으려면 새 채팅을 만들어 주세요, 사용자님."
                  : "직원 초대와 내보내기는 위 참여 직원 목록에서 바로 하실 수 있어요, 사용자님."}
              </p>
              <button
                type="submit"
                disabled={updateRoom.isPending}
                className="mt-3 w-full rounded-xl bg-[#fee500] py-2.5 font-bold text-[#191919] disabled:opacity-50"
              >
                방 설정 저장하기
              </button>
              {!room.isAll && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {room.archived ? (
                    <button
                      type="button"
                      aria-label={`${room.name} 방 복원`}
                      onClick={() =>
                        updateRoom.mutate(
                          { roomId: room.id, archived: false },
                          { onSuccess: () => setNotice(`${room.name} 방을 복원했어요, 사용자님.`) },
                        )
                      }
                      className="rounded-full border border-[var(--border)] px-3 text-sm"
                    >
                      방 복원
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={`${room.name} 방 보관`}
                      onClick={() =>
                        updateRoom.mutate(
                          { roomId: room.id, archived: true },
                          {
                            onSuccess: () => {
                              setShowRoomMenu(false);
                              setNotice(`${room.name} 방을 보관했어요, 사용자님. 채팅 목록 아래 보관된 방에서 복원하실 수 있어요.`);
                              fallbackToAllRoom();
                            },
                          },
                        )
                      }
                      className="flex items-center gap-1 rounded-full border border-[var(--border)] px-3 text-sm"
                    >
                      <Archive size={14} aria-hidden /> 방 보관
                    </button>
                  )}
                  {confirmDeleteRoom ? (
                    <>
                      <span className="w-full text-sm font-medium">세션과 메시지까지 모두 지워져요. 정말 삭제할까요?</span>
                      <button
                        type="button"
                        aria-label={`${room.name} 방 삭제 확인`}
                        onClick={() => deleteRoom.mutate({ roomId: room.id, roomName: room.name })}
                        className="rounded-full bg-red-600 px-3 text-sm font-bold text-white"
                      >
                        삭제 확인
                      </button>
                      <button
                        type="button"
                        aria-label="방 삭제 취소"
                        onClick={() => setConfirmDeleteRoom(false)}
                        className="rounded-full border border-[var(--border)] px-3 text-sm"
                      >
                        취소
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      aria-label={`${room.name} 방 삭제`}
                      onClick={() => setConfirmDeleteRoom(true)}
                      className="flex items-center gap-1 rounded-full border border-red-300 px-3 text-sm text-red-600"
                    >
                      <Trash2 size={14} aria-hidden /> 방 삭제
                    </button>
                  )}
                </div>
              )}
            </form>
          </aside>
        </div>
      )}

      {replyToast && (
        <div
          role="status"
          className="toast-in fixed right-4 bottom-36 left-4 z-50 mx-auto flex max-w-md items-center gap-2.5 rounded-2xl bg-[#191919]/95 px-4 py-3 text-sm text-white shadow-lg md:bottom-24"
        >
          {(() => {
            const tp = bySlug.get(replyToast.task.participantSlug);
            return tp ? <Avatar p={tp} size={36} showStatus={false} /> : null;
          })()}
          <button
            type="button"
            aria-label={`${bySlug.get(replyToast.task.participantSlug)?.name ?? "직원"} 답 도착, 대화방에서 보기`}
            onClick={() => {
              const t = replyToast.task;
              setReplyToast(null);
              openTaskRoom(t);
            }}
            className="min-w-0 flex-1 text-left"
          >
            <strong className="block truncate">
              {bySlug.get(replyToast.task.participantSlug)?.name ?? "직원"} 답이 도착했어요
              {replyToast.count > 1 ? ` · 새 답 ${replyToast.count}건` : ""}
            </strong>
            <span className="block truncate text-white/70">
              {(replyToast.task.replyText ?? "").replace(/\s+/g, " ").slice(0, 60)}
            </span>
            <span className="mt-0.5 block text-xs font-bold text-[#fee500]">
              눌러서 대화방에서 보기
            </span>
          </button>
          <button
            type="button"
            aria-label="답 도착 알림 닫기"
            onClick={() => setReplyToast(null)}
            className="shrink-0"
          >
            <X size={16} aria-hidden />
          </button>
        </div>
      )}

      {/* 목록에서 나가기를 누르면 바로 지워지지 않고 이 확인창이 먼저 떠요.
          확인을 눌러야 방이 지워지고, 취소하면 방은 그대로 남아요. */}
      {leaveTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-4 sm:items-center"
          onClick={() => {
            if (!deleteRoom.isPending) setLeaveTarget(null);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="leave-room-title"
            aria-describedby="leave-room-desc"
            className="sheet-up w-full max-w-sm rounded-2xl bg-[var(--surface)] p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !deleteRoom.isPending) setLeaveTarget(null);
            }}
          >
            <h3 id="leave-room-title" className="text-lg font-bold">
              ‘{leaveTarget.name}’ 방에서 나갈까요?
            </h3>
            <p id="leave-room-desc" className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
              나가면 이 방이 지워져요, 사용자님. 방 안의 세션과 메시지, 맡긴 일 기록까지 모두
              삭제되고 되돌릴 수 없어요.
            </p>
            {leaveError && (
              <p role="alert" className="mt-3 text-sm font-medium text-red-600">
                {leaveError}
              </p>
            )}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                autoFocus
                aria-label="방 나가기 취소"
                disabled={deleteRoom.isPending}
                onClick={() => setLeaveTarget(null)}
                className="flex-1 rounded-xl border border-[var(--border)] py-2.5 font-medium disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                aria-label={`${leaveTarget.name} 방 나가기 확인, 방 삭제`}
                disabled={deleteRoom.isPending}
                onClick={() =>
                  deleteRoom.mutate({ roomId: leaveTarget.id, roomName: leaveTarget.name })
                }
                className="flex-1 rounded-xl bg-red-600 py-2.5 font-bold text-white disabled:opacity-50"
              >
                {deleteRoom.isPending ? "지우는 중이에요…" : "나가기"}
              </button>
            </div>
          </div>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="fixed right-4 bottom-20 left-4 z-50 mx-auto flex max-w-md items-center gap-2 rounded-2xl bg-[#191919]/92 px-4 py-3 text-sm text-white shadow-lg md:bottom-6"
        >
          <span className="flex-1">{notice}</span>
          <button type="button" aria-label="알림 닫기" onClick={() => setNotice("")} className="shrink-0">
            <X size={16} aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}

// 직원 프로필은 떠다니는 창이 아니라 오른쪽 칸(대화 칸 자리)에 열려요.
// 사용자님 본인 프로필이에요. 직원 프로필과 같은 모양으로, 이름·상태메시지·
// 사진을 고칠 수 있어요. 고친 내용은 직원 탭·더보기·왼쪽 레일에 바로
// 반영돼요.
function OwnerProfilePane({
  ownerProfile,
  participantCount,
  connectedCount,
  openTaskCount,
  onClose,
  onSaved,
  onError,
}: {
  ownerProfile: OwnerProfile;
  participantCount: number;
  connectedCount: number;
  openTaskCount: number;
  onClose: () => void;
  onSaved: (message: string) => void;
  onError: (m: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const src = ownerProfile.imageUrl ?? avatarOwner;
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--surface)]" aria-label="내 프로필">
      <SafeAreaTopScrim backgroundColor="var(--surface)" />
      <header className="flex items-center gap-1 border-b border-[var(--border)] px-2 py-2">
        <button
          type="button"
          aria-label="프로필 닫기"
          onClick={onClose}
          className="flex h-10 items-center gap-0.5 rounded-full pr-2 pl-1 font-medium hover:bg-[var(--surface-alt)]"
        >
          <ChevronLeft size={24} aria-hidden /> 뒤로
        </button>
        <h3 className="flex-1 truncate text-base font-bold">내 프로필</h3>
      </header>
      <div className="flex-1 overflow-y-auto pb-safe">
        <div className="mx-auto w-full max-w-[560px]">
          <div
            className="relative h-40 overflow-hidden sm:rounded-b-3xl"
            style={{ background: "linear-gradient(135deg, #fee500, #f5c40099)" }}
          >
            <img
              src={src}
              alt={`${ownerProfile.name} 프로필 이미지`}
              className="h-full w-full object-cover object-[50%_22%]"
            />
          </div>
          <div className="px-5 pb-6">
            <div className="relative z-10 -mt-10 flex items-end gap-3">
              <span className="rounded-[38%] border-4 border-[var(--surface)]">
                <span className="squircle block" style={{ width: 76, height: 76 }}>
                  <img src={src} alt={`${ownerProfile.name} 프로필`} />
                </span>
              </span>
              <div className="min-w-0 pb-1">
                <h3 className="truncate text-xl font-bold">{ownerProfile.name}</h3>
                <p className="truncate text-sm text-[var(--dim)]">
                  {ownerProfile.statusMessage || "상태메시지가 없어요"}
                </p>
              </div>
            </div>

            <dl className="mt-4 flex flex-col gap-3 text-sm">
              <div>
                <dt className="font-bold">직원</dt>
                <dd className="mt-0.5">
                  {participantCount}명 중 {connectedCount}명 연결됨 · 연결 대기{" "}
                  {participantCount - connectedCount}명
                </dd>
              </div>
              <div>
                <dt className="font-bold">안 끝난 일</dt>
                <dd className="mt-0.5">
                  {openTaskCount > 0
                    ? `${openTaskCount}건이 답을 기다리거나 보관 중이에요.`
                    : "대기 중인 건은 없어요."}
                </dd>
              </div>
            </dl>

            <div className="mt-5">
              <button
                type="button"
                aria-label="내 프로필 고치기"
                aria-expanded={editing}
                onClick={() => setEditing(!editing)}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#fee500] py-3 font-bold text-[#191919]"
              >
                <Pencil size={16} aria-hidden /> 프로필 고치기
              </button>
            </div>

            {editing && (
              <OwnerProfileEditForm
                ownerProfile={ownerProfile}
                onSaved={() => {
                  setEditing(false);
                  onSaved("내 프로필을 고쳤어요, 사용자님.");
                }}
                onPhotoSaved={onSaved}
                onError={onError}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function OwnerProfileEditForm({
  ownerProfile,
  onSaved,
  onPhotoSaved,
  onError,
}: {
  ownerProfile: OwnerProfile;
  onSaved: () => void;
  onPhotoSaved: (message: string) => void;
  onError: (m: string) => void;
}) {
  const [name, setName] = useState(ownerProfile.name);
  const [nameError, setNameError] = useState("");
  const [statusMessage, setStatusMessage] = useState(ownerProfile.statusMessage);
  const save = useMutation({
    mutationFn: () =>
      api.updateOwnerProfile({ name: name.trim(), statusMessage: statusMessage.trim() }),
    onSuccess: onSaved,
    onError: (e) => onError(`고치지 못했어요, 사용자님. ${e.message}`),
  });
  // 사진은 고르는 즉시 저장돼요. 이름·상태메시지 저장은 아래 저장하기 단추예요.
  const savePhoto = useMutation({
    mutationFn: async (file: File | null) =>
      api.setOwnerImage({ image: file ? await fileToSquareImage(file) : null }),
    onSuccess: (_r, file) =>
      onPhotoSaved(
        file
          ? "내 프로필 사진을 바꿨어요, 사용자님."
          : "내 프로필을 기본 사진으로 되돌렸어요, 사용자님.",
      ),
    onError: (e) => onError(`사진을 바꾸지 못했어요, 사용자님. ${e.message}`),
  });
  return (
    <form
      className="mt-4 flex flex-col gap-2 border-t border-[var(--border)] pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) {
          setNameError("이름을 적어 주세요, 사용자님.");
          return;
        }
        setNameError("");
        save.mutate();
      }}
    >
      <div className="flex items-center gap-3">
        <span className="squircle block" style={{ width: 56, height: 56 }}>
          <img
            src={ownerProfile.imageUrl ?? avatarOwner}
            alt={`${ownerProfile.name} 프로필`}
          />
        </span>
        <div>
          <p className="text-sm font-medium">프로필 사진</p>
          <div className="mt-1">
            <PhotoPicker
              label="내 프로필"
              hasCustom={Boolean(ownerProfile.imageUrl)}
              pending={savePhoto.isPending}
              onPick={(f) => savePhoto.mutate(f)}
              onReset={() => savePhoto.mutate(null)}
            />
          </div>
        </div>
      </div>
      <label className="text-sm font-medium">
        이름
        <input
          {...FIELDS.updateOwnerProfile.name}
          aria-label="내 이름"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2"
        />
      </label>
      {nameError && (
        <p role="alert" className="text-sm font-medium text-red-600">
          {nameError}
        </p>
      )}
      <label className="text-sm font-medium">
        상태메시지
        <input
          {...FIELDS.updateOwnerProfile.statusMessage}
          aria-label="내 상태메시지"
          value={statusMessage}
          onChange={(e) => setStatusMessage(e.target.value)}
          placeholder="예: 오늘도 직원들과 열심히"
          className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2"
        />
      </label>
      <button
        type="submit"
        aria-label="내 프로필 저장하기"
        disabled={save.isPending}
        className="mt-1 rounded-xl bg-[#fee500] py-3 font-bold text-[#191919] disabled:opacity-50"
      >
        {save.isPending ? "저장하는 중이에요…" : "저장하기"}
      </button>
    </form>
  );
}

function ConnectionFields({
  config,
  onChange,
  fields,
  slug,
  onTested,
}: {
  config: ConnectionConfig;
  onChange: (config: ConnectionConfig) => void;
  fields: {
    connectionTarget: Record<string, unknown>;
    secretRef: Record<string, unknown>;
    connectionNotes: Record<string, unknown>;
  };
  slug?: string;
  onTested?: (message: string) => void;
}) {
  const [testResult, setTestResult] = useState<{
    status: string;
    message: string;
  } | null>(null);
  const guide =
    PLATFORM_GUIDES.find((g) => g.id === config.platformType) ?? PLATFORM_GUIDES[0]!;
  const test = useMutation({
    mutationFn: () => api.testParticipantConnection({ slug, ...config }),
    onSuccess: (result) => {
      setTestResult(result);
      onTested?.(result.message);
    },
    onError: (e) =>
      setTestResult({ status: "failed", message: e.message }),
  });
  const inputCls =
    "mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2";
  const update = (patch: Partial<ConnectionConfig>) => {
    setTestResult(null);
    onChange({ ...config, ...patch });
  };
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-sm font-bold">플랫폼 연결 방식</legend>
      <p className="text-sm text-[var(--dim)]">
        공식 API·공식 연동을 먼저 확인하고, 없으면 MCP, 그다음 CLI·로컬
        게이트웨이, 스프레드시트 우편함은 마지막으로 골라 주세요, 사용자님.
      </p>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="플랫폼 연결 방식">
        {PLATFORM_GUIDES.map((g) => {
          const selected = config.platformType === g.id;
          return (
            <button
              key={g.id}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`${g.order} ${g.label}`}
              onClick={() => update({ platformType: g.id })}
              className={`rounded-2xl border p-3 text-left ${
                selected
                  ? "border-[#3b4cc0] bg-[#eef1ff]"
                  : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              <span className="text-xs font-bold text-[#3b4cc0]">{g.order}</span>
              <strong className="block text-sm">{g.label}</strong>
              <span className="mt-0.5 block text-xs text-[var(--dim)]">{g.summary}</span>
            </button>
          );
        })}
      </div>
      <div className="rounded-2xl bg-[var(--surface-alt)] p-3 text-sm">
        <strong>{guide.label} 연결 순서</strong>
        <ol className="mt-1 list-decimal space-y-1 pl-5">
          {guide.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="mt-2 text-[var(--dim)]">{guide.caution}</p>
      </div>
      <label className="text-sm font-medium">
        {guide.targetLabel}
        <input
          {...fields.connectionTarget}
          aria-label={guide.targetLabel}
          value={config.connectionTarget}
          onChange={(e) => update({ connectionTarget: e.target.value })}
          placeholder={guide.targetPlaceholder}
          autoComplete="off"
          className={inputCls}
        />
      </label>
      <label className="text-sm font-medium">
        인증 방식
        <select
          aria-label="인증 방식"
          value={config.authType}
          onChange={(e) =>
            update({ authType: e.target.value as Participant["authType"] })
          }
          className={inputCls}
        >
          <option value="none">인증 없음</option>
          <option value="api_key">API 키</option>
          <option value="oauth">OAuth</option>
          <option value="bearer">Bearer 토큰</option>
          <option value="basic">기본 인증</option>
          <option value="custom">그 밖의 방식</option>
        </select>
      </label>
      <label className="text-sm font-medium">
        비밀값 이름 (값이 아니에요)
        <input
          {...fields.secretRef}
          aria-label="비밀값 이름"
          value={config.secretRef}
          onChange={(e) => update({ secretRef: e.target.value })}
          placeholder="예: RESEARCH_BOT_API_KEY"
          autoComplete="off"
          className={inputCls}
        />
        <span className="mt-1 block text-xs font-normal text-[var(--dim)]">
          토큰·비밀번호 자체는 여기에 넣지 마세요. 호스트 비밀 저장소에 넣고
          그 이름만 적어 주세요.
        </span>
      </label>
      <label className="text-sm font-medium">
        연결 메모
        <textarea
          {...fields.connectionNotes}
          aria-label="연결 메모"
          value={config.connectionNotes}
          onChange={(e) => update({ connectionNotes: e.target.value })}
          rows={2}
          placeholder="공식 문서에서 확인한 경로, 권한 범위, 다음 확인 사항"
          className={inputCls}
        />
      </label>
      <button
        type="button"
        aria-label={slug ? "연결 정보 저장하고 시험하기" : "연결 정보 시험하기"}
        disabled={test.isPending}
        onClick={() => test.mutate()}
        className="rounded-xl border border-[#3b4cc0] px-4 py-2.5 font-bold text-[#3b4cc0] disabled:opacity-50"
      >
        {test.isPending
          ? "시험 중이에요…"
          : slug
            ? "연결 정보 저장하고 시험하기"
            : "연결 정보 시험하기"}
      </button>
      {testResult && (
        <p
          role={testResult.status === "failed" ? "alert" : "status"}
          className={`rounded-xl p-3 text-sm ${
            testResult.status === "passed"
              ? "bg-[#e2f6e9] text-[#0a7a3d]"
              : testResult.status === "failed"
                ? "bg-red-50 text-red-700"
                : "bg-[#fdf0dc] text-[#7a4a00]"
          }`}
        >
          {testResult.message}
        </p>
      )}
    </fieldset>
  );
}

function AddEmployeePane({
  onClose,
  onAdded,
  onError,
}: {
  onClose: () => void;
  onAdded: (slug: string, notice: string) => void;
  onError: (m: string) => void;
}) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [kind, setKind] = useState("");
  const [role, setRole] = useState("");
  const [color, setColor] = useState("#3b4cc0");
  const [formError, setFormError] = useState("");
  const [config, setConfig] = useState<ConnectionConfig>({
    platformType: "official_api",
    connectionTarget: "",
    authType: "none",
    secretRef: "",
    connectionNotes: "",
  });
  const add = useMutation({
    mutationFn: () =>
      api.addParticipant({
        name: name.trim(),
        slug: slug.trim() || undefined,
        kind: kind.trim(),
        role: role.trim(),
        color,
        ...config,
      }),
    onSuccess: (result) => onAdded(result.slug, result.notice),
    onError: (e) => setFormError(e.message),
  });
  const inputCls =
    "mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2";
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--surface)]" aria-label="직원 추가">
      <SafeAreaTopScrim backgroundColor="var(--surface)" />
      <header className="flex items-center gap-1 border-b border-[var(--border)] px-2 py-2">
        <button
          type="button"
          aria-label="직원 추가 닫기"
          onClick={onClose}
          className="flex h-10 items-center gap-0.5 rounded-full pr-2 pl-1 font-medium hover:bg-[var(--surface-alt)]"
        >
          <ChevronLeft size={24} aria-hidden /> 뒤로
        </button>
        <h3 className="flex-1 truncate text-base font-bold">직원 추가</h3>
      </header>
      <form
        className="flex-1 overflow-y-auto px-5 py-4 pb-safe"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || !role.trim()) {
            setFormError("직원 이름과 담당을 적어 주세요, 사용자님.");
            return;
          }
          setFormError("");
          add.mutate();
        }}
      >
        <div className="mx-auto flex w-full max-w-[560px] flex-col gap-3">
          <p className="text-sm text-[var(--dim)]">
            쓰는 플랫폼을 골라 연결 정보를 입력해 주세요. 연결 시험과 실제
            답 확인 전까지는 연결 대기로 표시돼요.
          </p>
          <label className="text-sm font-medium">
            직원 이름
            <input
              {...FIELDS.addParticipant.name}
              aria-label="새 직원 이름"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 리서치 담당"
              className={inputCls}
            />
          </label>
          <label className="text-sm font-medium">
            직원 ID (비우면 자동으로 만들어요)
            <input
              {...FIELDS.addParticipant.slug}
              aria-label="새 직원 ID"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="예: research-helper"
              autoComplete="off"
              className={inputCls}
            />
          </label>
          <label className="text-sm font-medium">
            종류
            <input
              {...FIELDS.addParticipant.kind}
              aria-label="새 직원 종류"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              placeholder="예: 외부 비서 서비스"
              className={inputCls}
            />
          </label>
          <label className="text-sm font-medium">
            담당
            <input
              {...FIELDS.addParticipant.role}
              aria-label="새 직원 담당"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="예: 자료 조사와 비교"
              className={inputCls}
            />
          </label>
          <label className="text-sm font-medium">
            프로필 색상
            <select
              aria-label="새 직원 프로필 색상"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className={inputCls}
            >
              <option value="#3b4cc0">파랑</option>
              <option value="#1e9e6a">초록</option>
              <option value="#c15f3c">주황</option>
              <option value="#6d5bd0">보라</option>
              <option value="#d14d72">분홍</option>
              <option value="#5b6b82">회색</option>
            </select>
          </label>
          <ConnectionFields
            config={config}
            onChange={setConfig}
            fields={FIELDS.addParticipant}
            onTested={(message) => onError(message)}
          />
          {formError && (
            <p role="alert" className="text-sm font-medium text-red-600">
              {formError}
            </p>
          )}
          <button
            type="submit"
            disabled={add.isPending}
            className="rounded-xl bg-[#fee500] py-3 font-bold text-[#191919] disabled:opacity-50"
          >
            {add.isPending ? "추가 중이에요…" : "직원 추가하기"}
          </button>
        </div>
      </form>
    </div>
  );
}

function ProfilePane({
  p,
  tasks,
  now,
  rooms,
  sessions,
  onOpenTask,
  onClose,
  onChat,
  onSaved,
  onPhotoSaved,
  onError,
  onDeleted,
}: {
  p: Participant;
  tasks: TaskItem[];
  now: number;
  rooms: Room[];
  sessions: Session[];
  onOpenTask: (task: TaskItem) => void;
  onClose: () => void;
  onChat: () => void;
  onSaved: () => void;
  onPhotoSaved: (message: string) => void;
  onError: (m: string) => void;
  onDeleted: (notice: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleteEmployee = useMutation({
    mutationFn: () => api.deleteParticipant({ slug: p.slug }),
    onSuccess: (result) => onDeleted(result.notice),
    onError: (e) => onError(`삭제하지 못했어요, 사용자님. ${e.message}`),
  });
  const src = participantImageSrc(p);
  // 맡은 일: 아직 안 끝난 일을 먼저(오래 기다린 순), 답 도착·완료·취소는
  // 최근 순으로 보여 줘요. 누르면 그 일의 상세창이 열려요.
  const stateOrder: Record<TaskItem["state"], number> = {
    sent_working: 0,
    stored_waiting: 1,
    replied: 2,
    done: 3,
    canceled: 4,
  };
  const sortedTasks = [...tasks].sort((a, b) => {
    const byState = stateOrder[a.state] - stateOrder[b.state];
    if (byState !== 0) return byState;
    if (a.state === "sent_working" || a.state === "stored_waiting")
      return a.createdAt.localeCompare(b.createdAt);
    if (a.state === "replied")
      return (b.repliedAt ?? b.updatedAt).localeCompare(a.repliedAt ?? a.updatedAt);
    return b.updatedAt.localeCompare(a.updatedAt);
  });
  const shownTasks = sortedTasks.slice(0, 20);
  const roomName = (id: number | null) => rooms.find((r) => r.id === id)?.name ?? "삭제된 방";
  const sessionName = (id: number | null) =>
    sessions.find((s) => s.id === id)?.name ?? "세션 없음";
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--surface)]" aria-label={`${p.name} 프로필`}>
      <SafeAreaTopScrim backgroundColor="var(--surface)" />
      <header className="flex items-center gap-1 border-b border-[var(--border)] px-2 py-2">
        <button
          type="button"
          aria-label="프로필 닫기"
          onClick={onClose}
          className="flex h-10 items-center gap-0.5 rounded-full pr-2 pl-1 font-medium hover:bg-[var(--surface-alt)]"
        >
          <ChevronLeft size={24} aria-hidden /> 뒤로
        </button>
        <h3 className="flex-1 truncate text-base font-bold">직원 프로필</h3>
      </header>
      <div className="flex-1 overflow-y-auto pb-safe">
        <div className="mx-auto w-full max-w-[560px]">
          <div
            className="relative h-40 overflow-hidden sm:rounded-b-3xl"
            style={{ background: `linear-gradient(135deg, ${p.color}, ${p.color}99)` }}
          >
            {src && (
              <img
                src={src}
                alt={`${p.name} 프로필 이미지`}
                className="h-full w-full object-cover object-[50%_22%]"
              />
            )}
          </div>
          <div className="px-5 pb-6">
          <div className="relative z-10 -mt-10 flex items-end gap-3">
            <span className="rounded-[38%] border-4 border-[var(--surface)]">
              <Avatar p={p} size={76} />
            </span>
            <div className="min-w-0 pb-1">
              <h3 className="truncate text-xl font-bold">{p.name}</h3>
              <p className="truncate text-sm text-[var(--dim)]">{p.kind}</p>
            </div>
          </div>

          <p
            className="mt-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-bold"
            style={{
              color: p.status === "connected" ? "#0a7a3d" : "var(--wait)",
              background: p.status === "connected" ? "#e2f6e9" : "#fdf0dc",
            }}
          >
            <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: STATUS_DOT[p.status] }} />
            {p.statusLabel}
          </p>

          <dl className="mt-4 flex flex-col gap-3 text-sm">
            <div>
              <dt className="font-bold">역할 · 담당</dt>
              <dd className="mt-0.5">{p.role}</dd>
            </div>
            <div>
              <dt className="font-bold">연결 방식</dt>
              <dd className="mt-0.5">{connectionMethod(p)}</dd>
            </div>
            <div>
              <dt className="font-bold">플랫폼 연결 정보</dt>
              <dd className="mt-0.5">
                {platformLabel(p.platformType)}
                {p.connectionTarget ? ` · ${p.connectionTarget}` : " · 연결 정보 미입력"}
                {p.authType !== "none" ? ` · 인증 ${p.authType}` : ""}
                {p.secretRef ? ` · 비밀값 이름 ${p.secretRef}` : ""}
              </dd>
              <dd className="mt-0.5 text-[var(--dim)]">
                {p.lastTestedAt
                  ? `마지막 시험 ${timeLabel(p.lastTestedAt)} · ${p.lastTestMessage}`
                  : "아직 연결 시험을 하지 않았어요."}
              </dd>
              {p.connectionNotes && (
                <dd className="mt-0.5 text-[var(--dim)]">{p.connectionNotes}</dd>
              )}
            </div>
            <div>
              <dt className="font-bold">맡길 수 있는 일</dt>
              <dd className="mt-0.5">{assignableText(p)}</dd>
            </div>
            <div>
              <dt className="font-bold">다음 단계 · 확인 기록</dt>
              <dd className="mt-0.5 text-[var(--dim)]">{p.nextStep}</dd>
            </div>
            <div>
              <dt className="font-bold">지금 상태</dt>
              <dd className="mt-0.5">
                {p.unreadCount > 0 && `안 읽은 답 ${p.unreadCount}건 · `}
                {p.pendingCount > 0 && `답 기다리는 중 ${p.pendingCount}건 · `}
                {p.storedCount > 0 && `연결 대기 보관 ${p.storedCount}건 · `}
                {p.unreadCount + p.pendingCount + p.storedCount === 0 && "대기 중인 건은 없어요."}
              </dd>
            </div>
          </dl>

          <div className="mt-5 flex gap-2">
            <button
              type="button"
              aria-label={`${p.name}와 1:1 채팅 시작`}
              onClick={onChat}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#fee500] py-3 font-bold text-[#191919]"
            >
              <MessageCircle size={18} aria-hidden /> 1:1 채팅
            </button>
            <button
              type="button"
              aria-label={`${p.name} 정보 고치기`}
              aria-expanded={editing}
              onClick={() => setEditing(!editing)}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] px-4 font-medium"
            >
              <Pencil size={16} aria-hidden /> 고치기
            </button>
          </div>
          <div className="mt-6">
            <h4 className="flex items-center gap-1.5 font-bold">
              <ClipboardList size={17} aria-hidden /> 맡은 일 {tasks.length}건
            </h4>
            {tasks.length === 0 ? (
              <p className="mt-1.5 text-sm text-[var(--dim)]">
                아직 맡은 일이 없어요, 사용자님.
              </p>
            ) : (
              <>
                <ul aria-label={`${p.name} 맡은 일 목록`} className="mt-2 flex flex-col gap-1.5">
                  {shownTasks.map((t) => (
                    <li key={t.deliveryId}>
                      <button
                        type="button"
                        aria-label={`${p.name} 맡은 일 상세 보기: ${t.body.replace(/\s+/g, " ").slice(0, 24)}`}
                        onClick={() => onOpenTask(t)}
                        className="w-full rounded-2xl border border-[var(--border)] p-3 text-left"
                      >
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="shrink-0 rounded-full px-1.5 py-px text-[11px] font-bold"
                            style={TASK_STATE_STYLE[t.state]}
                          >
                            {DELIVERY_LABEL[t.state]}
                          </span>
                          <span className="shrink-0 rounded-full bg-[var(--surface-alt)] px-1.5 py-px text-[11px] font-bold text-[var(--dim)]">
                            {t.kind === "task" ? "작업 맡기기" : "메시지"}
                          </span>
                          {t.unread && (
                            <span className="shrink-0 rounded-full bg-[var(--badge)] px-1.5 py-px text-[11px] font-bold text-white">
                              안 읽음
                            </span>
                          )}
                          <NudgeBadge task={t} now={now} />
                          <span className="min-w-0 truncate text-xs text-[var(--dim)]">
                            {roomName(t.roomId)} · {sessionName(t.sessionId)} · 맡김{" "}
                            {timeLabel(t.messageCreatedAt)}
                            {isOpenTask(t)
                              ? ` · 기다린 지 ${waitLabel(taskWaitMs(t, now))}`
                              : ""}
                          </span>
                        </span>
                        <span className="mt-1 line-clamp-2 block text-sm whitespace-pre-wrap">
                          {t.body}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {tasks.length > shownTasks.length && (
                  <p className="mt-2 text-xs text-[var(--dim)]">
                    최근·진행 중인 일 {shownTasks.length}건만 보여 줘요. 나머지는 작업함
                    탭에서 직원으로 걸러 보실 수 있어요, 사용자님.
                  </p>
                )}
              </>
            )}
          </div>

            {editing && (
              <ParticipantEditForm
                p={p}
                onSaved={() => {
                  setEditing(false);
                  onSaved();
                }}
                onPhotoSaved={onPhotoSaved}
                onError={onError}
              />
            )}
            <div className="mt-8 border-t border-[var(--border)] pt-4">
              <h4 className="font-bold">직원 삭제</h4>
              {p.platformType === "host" ? (
                <p className="mt-1 text-sm text-[var(--dim)]">
                  메인 에이전트는 이 방의 호스트 통로라 삭제할 수 없어요.
                </p>
              ) : confirmDelete ? (
                <div className="mt-2 rounded-2xl bg-red-50 p-3 text-sm">
                  <p>
                    {p.name} 직원을 삭제할까요? 방 참여와 맡은 일 기록, 답
                    첨부 파일도 함께 지워지고 되돌릴 수 없어요.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      aria-label="직원 삭제 취소"
                      onClick={() => setConfirmDelete(false)}
                      className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2.5 font-medium"
                    >
                      취소
                    </button>
                    <button
                      type="button"
                      aria-label={`${p.name} 직원 삭제 확인`}
                      disabled={deleteEmployee.isPending}
                      onClick={() => deleteEmployee.mutate()}
                      className="flex-1 rounded-xl bg-red-600 py-2.5 font-bold text-white disabled:opacity-50"
                    >
                      {deleteEmployee.isPending ? "삭제 중이에요…" : "삭제하기"}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  aria-label={`${p.name} 직원 삭제`}
                  onClick={() => setConfirmDelete(true)}
                  className="mt-2 flex items-center gap-1.5 rounded-xl border border-red-200 px-4 py-2.5 font-medium text-red-700"
                >
                  <Trash2 size={16} aria-hidden /> 이 직원 삭제하기
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ParticipantEditForm({
  p,
  onSaved,
  onPhotoSaved,
  onError,
}: {
  p: Participant;
  onSaved: () => void;
  onPhotoSaved: (message: string) => void;
  onError: (m: string) => void;
}) {
  const [name, setName] = useState(p.name);
  const [nameError, setNameError] = useState("");
  const [kind, setKind] = useState(p.kind);
  const [role, setRole] = useState(p.role);
  const [config, setConfig] = useState<ConnectionConfig>({
    platformType: p.platformType === "host" ? "manual" : p.platformType,
    connectionTarget: p.connectionTarget,
    authType: p.authType,
    secretRef: p.secretRef,
    connectionNotes: p.connectionNotes,
  });
  const [status, setStatus] = useState<Participant["status"]>(p.status);
  const [statusLabel, setStatusLabel] = useState(p.statusLabel);
  const [nextStep, setNextStep] = useState(p.nextStep);
  const save = useMutation({
    mutationFn: () =>
      api.updateParticipant({
        slug: p.slug,
        name: name.trim(),
        kind,
        role,
        status,
        statusLabel,
        nextStep,
        ...config,
      }),
    onSuccess: onSaved,
    onError: (e) => onError(`고치지 못했어요, 사용자님. ${e.message}`),
  });
  // 사진은 고르는 즉시 저장돼요. 이름·담당 저장은 아래 저장하기 단추예요.
  const savePhoto = useMutation({
    mutationFn: async (file: File | null) =>
      api.setParticipantImage({
        slug: p.slug,
        image: file ? await fileToSquareImage(file) : null,
      }),
    onSuccess: (_r, file) =>
      onPhotoSaved(
        file
          ? `${p.name} 프로필 사진을 바꿨어요, 사용자님.`
          : `${p.name} 프로필을 기본 사진으로 되돌렸어요, 사용자님.`,
      ),
    onError: (e) => onError(`사진을 바꾸지 못했어요, 사용자님. ${e.message}`),
  });
  return (
    <form
      className="mt-4 flex flex-col gap-2 border-t border-[var(--border)] pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) {
          setNameError("이름을 적어 주세요, 사용자님.");
          return;
        }
        setNameError("");
        save.mutate();
      }}
    >
      <div className="flex items-center gap-3">
        <Avatar p={p} size={56} showStatus={false} />
        <div>
          <p className="text-sm font-medium">프로필 사진</p>
          <div className="mt-1">
            <PhotoPicker
              label={`${p.name} 프로필`}
              hasCustom={Boolean(p.imageUrl)}
              pending={savePhoto.isPending}
              onPick={(f) => savePhoto.mutate(f)}
              onReset={() => savePhoto.mutate(null)}
            />
          </div>
        </div>
      </div>
      <label className="text-sm font-medium">
        이름
        <input
          {...FIELDS.updateParticipant.name}
          aria-label={`${p.name} 이름`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2"
        />
      </label>
      {nameError && (
        <p role="alert" className="text-sm font-medium text-red-600">
          {nameError}
        </p>
      )}
      <label className="text-sm font-medium">
        종류
        <input
          {...FIELDS.updateParticipant.kind}
          aria-label={`${p.name} 종류`}
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2"
        />
      </label>
      <label className="text-sm font-medium">
        담당
        <input
          {...FIELDS.updateParticipant.role}
          aria-label={`${p.name} 담당`}
          value={role}
          onChange={(e) => setRole(e.target.value)}
          className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2"
        />
      </label>
      <label className="text-sm font-medium">
        연결 상태
        <select
          aria-label={`${p.name} 연결 상태`}
          value={status}
          onChange={(e) => setStatus(e.target.value as Participant["status"])}
          className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2"
        >
          <option value="connected">연결됨 (실시간 대화 가능)</option>
          <option value="relay_waiting">중계소 연결 대기</option>
          <option value="local_waiting">로컬 연결 대기</option>
          <option value="not_connected">아직 연결 안 됨</option>
        </select>
      </label>
      <label className="text-sm font-medium">
        상태 표시 문구
        <input
          {...FIELDS.updateParticipant.statusLabel}
          aria-label={`${p.name} 상태 표시 문구`}
          value={statusLabel}
          onChange={(e) => setStatusLabel(e.target.value)}
          className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2"
        />
      </label>
      <label className="text-sm font-medium">
        다음 연결 단계
        <textarea
          {...FIELDS.updateParticipant.nextStep}
          aria-label={`${p.name} 다음 연결 단계`}
          value={nextStep}
          onChange={(e) => setNextStep(e.target.value)}
          rows={2}
          className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2"
        />
      </label>
      {p.platformType === "host" ? (
        <p className="rounded-2xl bg-[var(--surface-alt)] p-3 text-sm">
          메인 에이전트는 호스트 통로로 연결돼 있어 플랫폼 연결 정보를
          따로 입력하지 않아요.
        </p>
      ) : (
        <ConnectionFields
          config={config}
          onChange={setConfig}
          fields={FIELDS.updateParticipant}
          slug={p.slug}
          onTested={(message) => onPhotoSaved(message)}
        />
      )}
      <button
        type="submit"
        disabled={save.isPending}
        className="rounded-xl bg-[#fee500] py-2.5 font-bold text-[#191919] disabled:opacity-50"
      >
        저장하기
      </button>
    </form>
  );
}

// 작업함: 방마다 맡긴 일이 달라서, 모든 방의 일을 한곳에 모아 상태별로
// 보여 줘요. 방·직원·검색으로 거르면 그 방(직원)의 작업만 볼 수 있어요.
type TaskFilter = "all" | TaskItem["state"];

const TASK_FILTERS: { id: TaskFilter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "sent_working", label: "진행 중" },
  { id: "stored_waiting", label: "보관 중" },
  { id: "replied", label: "답 도착" },
  { id: "done", label: "완료" },
  { id: "canceled", label: "취소" },
];

// 진행·보관 중인 일은 오래 기다린 순, 끝난 일은 최근 순으로 보여 줘요.
function sortTaskGroup(list: TaskItem[], state: TaskItem["state"]) {
  return [...list].sort((a, b) => {
    if (state === "sent_working" || state === "stored_waiting")
      return a.createdAt.localeCompare(b.createdAt);
    if (state === "replied")
      return (b.repliedAt ?? b.updatedAt).localeCompare(a.repliedAt ?? a.updatedAt);
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

const TASK_STATE_STYLE: Record<TaskItem["state"], { color: string; background: string }> = {
  sent_working: { color: "#2456a6", background: "#e3ebfb" },
  stored_waiting: { color: "#9a5b00", background: "#fdf0dc" },
  replied: { color: "#0a7a3d", background: "#e2f6e9" },
  done: { color: "#0a7a3d", background: "#e2f6e9" },
  canceled: { color: "var(--dim)", background: "var(--surface-alt)" },
};

function TasksPane({
  tasks,
  participants,
  bySlug,
  rooms,
  sessions,
  isPending,
  error,
  selectedTaskId,
  now,
  nudgingId,
  onOpenTask,
  onDelivery,
  onProfile,
  onNudge,
  onCopyNudge,
}: {
  tasks: TaskItem[];
  participants: Participant[];
  bySlug: Map<string, Participant>;
  rooms: Room[];
  sessions: Session[];
  isPending: boolean;
  error: Error | null;
  selectedTaskId: number | null;
  now: number;
  nudgingId: number | null;
  onOpenTask: (task: TaskItem) => void;
  onDelivery: (args: {
    deliveryId: number;
    state?: "done" | "canceled" | "stored_waiting";
    recordedReply?: string;
  }) => void;
  onProfile: (slug: string) => void;
  onNudge: (task: TaskItem) => void;
  onCopyNudge: (task: TaskItem) => void;
}) {
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [roomFilter, setRoomFilter] = useState<string>("all");
  const [employeeFilter, setEmployeeFilter] = useState<string>("all");
  const [query, setQuery] = useState("");

  const roomName = (id: number | null) => rooms.find((r) => r.id === id)?.name ?? "삭제된 방";
  const sessionName = (id: number | null) =>
    sessions.find((s) => s.id === id)?.name ?? "세션 없음";
  const roomsWithTasks = rooms.filter((r) => tasks.some((t) => t.roomId === r.id));
  const employeesWithTasks = participants.filter((p) =>
    tasks.some((t) => t.participantSlug === p.slug),
  );

  const q = query.trim();
  const base = tasks.filter(
    (t) =>
      (roomFilter === "all" || t.roomId === Number(roomFilter)) &&
      (employeeFilter === "all" || t.participantSlug === employeeFilter) &&
      (!q ||
        t.body.includes(q) ||
        (t.replyText ?? "").includes(q) ||
        (bySlug.get(t.participantSlug)?.name ?? t.participantSlug).includes(q) ||
        roomName(t.roomId).includes(q)),
  );
  const countOf = (id: TaskFilter) =>
    id === "all" ? base.length : base.filter((t) => t.state === id).length;
  const shown = filter === "all" ? base : base.filter((t) => t.state === filter);

  const sortGroup = sortTaskGroup;
  const groups: { state: TaskItem["state"]; label: string; list: TaskItem[] }[] =
    filter === "all"
      ? TASK_FILTERS.filter(
          (f): f is { id: TaskItem["state"]; label: string } => f.id !== "all",
        ).map((f) => ({
          state: f.id,
          label: f.label,
          list: sortGroup(
            shown.filter((t) => t.state === f.id),
            f.id,
          ),
        })).filter((g) => g.list.length > 0)
      : [{ state: filter, label: "", list: sortGroup(shown, filter) }];

  const openCount = tasks.filter(
    (t) => t.state === "sent_working" || t.state === "stored_waiting",
  ).length;
  // 오래 기다리는 일은 자동으로 골라 맨 위에 알려 드려요, 사용자님.
  const nudgeList = tasks
    .filter((t) => {
      const level = nudgeLevel(t, now);
      return level === "due" || level === "overdue";
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const storedOldList = tasks.filter((t) => nudgeLevel(t, now) === "stored-old");
  const oldestNudge = nudgeList[0];

  return (
    <>
      <header className="flex items-center px-4 pt-3 pb-1">
        <h2 className="flex-1 text-[22px] font-bold">작업함</h2>
        {openCount > 0 && (
          <span className="text-sm text-[var(--dim)]">아직 안 끝난 일 {openCount}건</span>
        )}
      </header>
      <p className="px-4 pb-2 text-sm text-[var(--dim)]">
        방마다 맡긴 일이 달라서, 작업함은 모든 방의 일을 한곳에 모았어요, 사용자님. 작업을
        누르면 상세창이 열리고, 직원을 누르면 프로필과 맡은 일이 보여요. 메인 에이전트에게 전달된
        일은 10분이 넘으면 재촉 필요, 1시간이 넘으면 오래 대기로 표시돼요.
      </p>
      {(nudgeList.length > 0 || storedOldList.length > 0) && (
        <div
          role="status"
          className="mx-4 mb-2 rounded-2xl px-3.5 py-3 text-sm"
          style={{
            background: nudgeList.some((t) => nudgeLevel(t, now) === "overdue")
              ? "#fde8e8"
              : "#fdf0dc",
            color: "#191919",
          }}
        >
          {nudgeList.length > 0 && oldestNudge && (
            <p className="flex items-start gap-1.5">
              <BellRing size={16} aria-hidden className="mt-0.5 shrink-0" />
              <span>
                <strong>재촉할 일이 {nudgeList.length}건 있어요, 사용자님.</strong> 가장 오래
                기다린 일은 {bySlug.get(oldestNudge.participantSlug)?.name ?? "직원"} ·{" "}
                {waitLabel(taskWaitMs(oldestNudge, now))}째예요. 아래 카드에서 재촉하기를
                누르시면 메인 에이전트에게 다시 전달돼요.
              </span>
            </p>
          )}
          {storedOldList.length > 0 && (
            <p className={nudgeList.length > 0 ? "mt-1.5" : ""}>
              하루 넘게 보관 중인 일도 {storedOldList.length}건 있어요. 아직 그 직원에게
              닿지 않은 일이라, 카드에서 재촉 문장을 복사해 직접 전해 주세요.
            </p>
          )}
        </div>
      )}
      <div className="px-4 pb-2">
        <label className="flex items-center gap-2 rounded-full bg-[var(--surface-alt)] px-3 py-2">
          <Search size={16} aria-hidden className="shrink-0 text-[var(--dim)]" />
          <span className="sr-only">작업 검색</span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="작업 내용·직원·방 검색"
            className="w-full bg-transparent text-sm outline-none"
          />
        </label>
        <div className="mt-2 flex gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">방으로 거르기</span>
            <select
              aria-label="방으로 거르기"
              value={roomFilter}
              onChange={(e) => setRoomFilter(e.target.value)}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-sm"
            >
              <option value="all">모든 방</option>
              {roomsWithTasks.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.archived ? " (보관됨)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-0 flex-1">
            <span className="sr-only">직원으로 거르기</span>
            <select
              aria-label="직원으로 거르기"
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-sm"
            >
              <option value="all">모든 직원</option>
              {employeesWithTasks.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="작업 상태로 거르기">
          {TASK_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-label={`${f.label} 작업만 보기, ${countOf(f.id)}건`}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`rounded-full px-3 py-1.5 text-sm ${
                filter === f.id
                  ? "bg-[#191919] font-bold text-white"
                  : "bg-[var(--surface-alt)] text-[var(--dim)]"
              }`}
            >
              {f.label} {countOf(f.id)}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto pb-4">
        {isPending && (
          <p className="px-4 py-6 text-sm text-[var(--dim)]">작업함을 불러오고 있어요…</p>
        )}
        {error && (
          <p className="px-4 py-6 text-sm">작업함을 불러오지 못했어요, 사용자님. {error.message}</p>
        )}
        {!isPending && tasks.length === 0 && (
          <p className="px-4 py-8 text-center text-sm text-[var(--dim)]">
            아직 맡긴 일이 없어요, 사용자님. 채팅방에서 메시지나 작업을 보내시면 여기에
            모여요.
          </p>
        )}
        {!isPending && tasks.length > 0 && shown.length === 0 && (
          <p className="px-4 py-8 text-center text-sm text-[var(--dim)]">
            이 조건에 맞는 일이 없어요, 사용자님. 방·직원·상태 필터를 바꿔 보세요.
          </p>
        )}
        {groups.map((g) => (
          <div key={g.state}>
            {g.label && (
              <h3 className="px-4 pt-3 pb-1 text-sm text-[var(--dim)]">
                {g.label} {g.list.length}건
              </h3>
            )}
            <ul aria-label={g.label ? `${g.label} 작업 목록` : "작업 목록"} className="flex flex-col gap-2 px-3">
              {g.list.map((t) => (
                <TaskCard
                  key={t.deliveryId}
                  task={t}
                  p={bySlug.get(t.participantSlug)}
                  roomLabel={roomName(t.roomId)}
                  sessionLabel={sessionName(t.sessionId)}
                  selected={selectedTaskId === t.deliveryId}
                  now={now}
                  nudging={nudgingId === t.deliveryId}
                  onOpen={() => onOpenTask(t)}
                  onDelivery={onDelivery}
                  onProfile={onProfile}
                  onNudge={onNudge}
                  onCopyNudge={onCopyNudge}
                />
              ))}
            </ul>
          </div>
        ))}
        {tasks.length > 0 && (
          <p className="px-4 pt-4 text-xs text-[var(--dim)]">
            완료·취소된 일은 최근 200건까지 보여 줘요. 보관 중인 일은 아직 그 직원에게
            닿지 않은 일이에요, 사용자님.
          </p>
        )}
      </div>
    </>
  );
}

function TaskCard({
  task: t,
  p,
  roomLabel,
  sessionLabel,
  selected,
  now,
  nudging,
  onOpen,
  onDelivery,
  onProfile,
  onNudge,
  onCopyNudge,
}: {
  task: TaskItem;
  p: Participant | undefined;
  roomLabel: string;
  sessionLabel: string;
  selected: boolean;
  now: number;
  nudging: boolean;
  onOpen: () => void;
  onDelivery: (args: {
    deliveryId: number;
    state?: "done" | "canceled" | "stored_waiting";
    recordedReply?: string;
  }) => void;
  onProfile: (slug: string) => void;
  onNudge: (task: TaskItem) => void;
  onCopyNudge: (task: TaskItem) => void;
}) {
  const [recording, setRecording] = useState(false);
  const [recordText, setRecordText] = useState("");
  const name = p?.name ?? t.participantSlug;
  const snippet = t.body.replace(/\s+/g, " ").slice(0, 24);
  const isNotice = isNoticeReply(t.replyText);
  const style = TASK_STATE_STYLE[t.state];
  const level = nudgeLevel(t, now);
  return (
    <li
      className={`relative rounded-2xl border p-3 ${
        selected
          ? "border-[#191919] bg-[var(--surface-alt)]"
          : level === "overdue"
            ? "border-[var(--badge)]"
            : level === "due" || level === "stored-old"
              ? "border-[var(--wait)]"
              : "border-[var(--border)]"
      }`}
    >
      {/* 카드 어디를 눌러도 상세가 오른쪽 칸에 열려요. 직원·빠른 처리 단추만 따로 눌려요. */}
      <button
        type="button"
        aria-label={`${name} 작업 상세 보기: ${snippet}`}
        aria-pressed={selected}
        onClick={onOpen}
        className="absolute inset-0 rounded-2xl"
      />
      <div className="pointer-events-none relative">
      <div className="flex items-center gap-2.5">
        {p ? (
          <button
            type="button"
            aria-label={`${name} 프로필 보기`}
            onClick={() => onProfile(p.slug)}
            className="pointer-events-auto relative shrink-0"
          >
            <Avatar p={p} size={40} />
          </button>
        ) : (
          <span
            aria-hidden
            className="squircle flex shrink-0 items-center justify-center bg-[var(--surface-alt)] font-bold"
            style={{ width: 40, height: 40 }}
          >
            {name.slice(0, 1)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5">
            {p ? (
              <button
                type="button"
                aria-label={`${name} 프로필과 맡은 일 보기`}
                onClick={() => onProfile(p.slug)}
                className="pointer-events-auto relative min-w-0"
              >
                <strong className="block truncate">{name}</strong>
              </button>
            ) : (
              <strong className="truncate">{name}</strong>
            )}
            <span
              className="shrink-0 rounded-full px-1.5 py-px text-[11px] font-bold"
              style={style}
            >
              {DELIVERY_LABEL[t.state]}
            </span>
            <span className="shrink-0 rounded-full bg-[var(--surface-alt)] px-1.5 py-px text-[11px] font-bold text-[var(--dim)]">
              {t.kind === "task" ? "작업 맡기기" : "메시지"}
            </span>
            {t.unread && (
              <span className="shrink-0 rounded-full bg-[var(--badge)] px-1.5 py-px text-[11px] font-bold text-white">
                안 읽음
              </span>
            )}
            <NudgeBadge task={t} now={now} />
          </p>
          <p className="mt-0.5 truncate text-xs text-[var(--dim)]">
            {roomLabel} · {sessionLabel} · 맡김 {timeLabel(t.messageCreatedAt)}
            {isOpenTask(t) ? ` · 기다린 지 ${waitLabel(taskWaitMs(t, now))}` : ""}
            {t.nudgeCount > 0 ? ` · 재촉 ${t.nudgeCount}회` : ""}
            {t.attachmentCount > 0 ? ` · 첨부 ${t.attachmentCount}개` : ""}
            {t.repliedAt ? ` · 답 ${timeLabel(t.repliedAt)}` : ""}
          </p>
        </div>
      </div>
      <p className="mt-2 line-clamp-3 text-sm whitespace-pre-wrap">
        {t.body}
        {t.bodyTruncated && " …(전문은 상세창에서 확인해 주세요)"}
      </p>
      {t.replyText && (
        <div className="mt-2 rounded-xl bg-[var(--surface-alt)] p-2.5">
          <p className="text-xs font-bold text-[var(--dim)]">
            {isNotice
              ? "전달 안내 · 직원 답이 아니에요"
              : t.replySource === "recorded"
                ? `${name}의 답 · 사용자님이 직접 기록한 답`
                : `${name}의 답`}
          </p>
          <p className="mt-1 line-clamp-3 text-sm whitespace-pre-wrap">
            {t.replyText}
            {t.replyTruncated && " …(긴 답 전문은 상세창에서 확인해 주세요)"}
          </p>
        </div>
      )}
      </div>
      <div className="relative mt-2 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-label={`${name} 작업 상세창 열기: ${snippet}`}
          onClick={onOpen}
          className="rounded-full bg-[#fee500] px-3 py-1 text-sm font-bold text-[#191919]"
        >
          상세 보기
        </button>
        {t.state === "sent_working" && (
          <button
            type="button"
            aria-label={`${name}에게 다시 재촉하기: ${snippet}`}
            disabled={nudging}
            onClick={() => onNudge(t)}
            className={`flex items-center gap-1 rounded-full px-3 py-1 text-sm font-bold disabled:opacity-50 ${
              level === "none"
                ? "border border-[var(--border)]"
                : "text-white"
            }`}
            style={
              level === "none"
                ? undefined
                : { background: level === "overdue" ? "var(--badge)" : "var(--wait)" }
            }
          >
            <BellRing size={14} aria-hidden />
            {nudging ? "재촉하는 중이에요…" : "재촉하기"}
          </button>
        )}
        {t.state === "stored_waiting" && (
          <button
            type="button"
            aria-label={`${name}에게 보낼 재촉 문장 복사: ${snippet}`}
            onClick={() => onCopyNudge(t)}
            className={`flex items-center gap-1 rounded-full px-3 py-1 text-sm ${
              level === "stored-old" ? "font-bold text-white" : "border border-[var(--border)]"
            }`}
            style={level === "stored-old" ? { background: "var(--wait)" } : undefined}
          >
            <Copy size={14} aria-hidden /> 재촉 문장 복사
          </button>
        )}
        {t.state !== "done" && t.state !== "canceled" && (
          <button
            type="button"
            aria-label={`${name} 작업 완료로 표시: ${snippet}`}
            onClick={() => onDelivery({ deliveryId: t.deliveryId, state: "done" })}
            className="rounded-full border border-[var(--border)] px-3 py-1 text-sm"
          >
            완료로 표시
          </button>
        )}
        {t.state === "stored_waiting" && (
          <>
            <button
              type="button"
              aria-label={`${name}에게서 받은 답 직접 기록: ${snippet}`}
              onClick={() => setRecording(!recording)}
              className="rounded-full border border-[var(--border)] px-3 py-1 text-sm"
            >
              받은 답 직접 기록
            </button>
            <button
              type="button"
              aria-label={`${name} 작업 취소: ${snippet}`}
              onClick={() => onDelivery({ deliveryId: t.deliveryId, state: "canceled" })}
              className="rounded-full border border-[var(--border)] px-3 py-1 text-sm"
            >
              취소
            </button>
          </>
        )}
      </div>
      {recording && (
        <form
          className="relative mt-2 rounded-2xl bg-[var(--surface-alt)] p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (recordText.trim()) {
              onDelivery({ deliveryId: t.deliveryId, recordedReply: recordText.trim() });
              setRecording(false);
              setRecordText("");
            }
          }}
        >
          <label htmlFor={`task-record-${t.deliveryId}`} className="text-sm font-medium">
            {name}에게서 직접 받으신 답을 붙여 넣어 주세요
          </label>
          <textarea
            {...FIELDS.updateDelivery.recordedReply}
            id={`task-record-${t.deliveryId}`}
            value={recordText}
            onChange={(e) => setRecordText(e.target.value)}
            rows={2}
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2"
          />
          <button
            type="submit"
            className="mt-1 rounded-full bg-[#fee500] px-4 py-1.5 text-sm font-bold text-[#191919]"
          >
            기록하기
          </button>
        </form>
      )}
    </li>
  );
}

// 작업 상세창: 작업함에서 일을 누르면 맡긴 내용·맡은 직원·방·세션·상태·
// 맡긴 시각·답을 한눈에 보여 줘요. 대화방으로 이동 단추로 그 방·세션으로
// 바로 갈 수 있고, 직원을 누르면 프로필과 맡은 일 목록이 열려요.
// 작업 상세도 떠다니는 창이 아니라 오른쪽 칸(대화 칸 자리)에 열려요.
function TaskDetailPane({
  task: t,
  p,
  roomLabel,
  sessionLabel,
  now,
  nudging,
  onClose,
  onOpenRoom,
  onProfile,
  onDelivery,
  onNudge,
  onCopyNudge,
}: {
  task: TaskItem;
  p: Participant | undefined;
  roomLabel: string;
  sessionLabel: string;
  now: number;
  nudging: boolean;
  onClose: () => void;
  onOpenRoom: () => void;
  onProfile: (slug: string) => void;
  onDelivery: (args: {
    deliveryId: number;
    state?: "done" | "canceled" | "stored_waiting";
    recordedReply?: string;
  }) => void;
  onNudge: (task: TaskItem) => void;
  onCopyNudge: (task: TaskItem) => void;
}) {
  const [recording, setRecording] = useState(false);
  const [recordText, setRecordText] = useState("");
  const name = p?.name ?? t.participantSlug;
  const snippet = t.body.replace(/\s+/g, " ").slice(0, 24);
  // 목록은 긴 내용을 잘라 보내므로, 상세창은 전문을 따로 불러와요.
  // 불러오는 동안·실패하면 목록 내용을 그대로 보여 줘요.
  const detail = useQuery({
    queryKey: ["task-detail", t.deliveryId],
    queryFn: () => api.getTaskDetail({ deliveryId: t.deliveryId }),
    refetchInterval: 4000,
    refetchOnWindowFocus: false,
  });
  const full = detail.data?.task ?? null;
  // 전문 조회가 끝났는데도 전문이 없으면(공유 참여자 등) 대화방에서 보시게 안내해요.
  const truncatedNote =
    detail.data !== undefined || detail.isError
      ? " …(긴 내용 전문은 대화방에서 확인해 주세요)"
      : " …(전문을 불러오는 중이에요)";
  const body = full?.body ?? t.body;
  const replyText = full ? full.replyText : t.replyText;
  const replySource = full ? full.replySource : t.replySource;
  const isNotice = isNoticeReply(replyText);
  const style = TASK_STATE_STYLE[t.state];
  const level = nudgeLevel(t, now);
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--surface)]" aria-label={`${name} 작업 상세`}>
      <SafeAreaTopScrim backgroundColor="var(--surface)" />
      <header className="flex items-center gap-1 border-b border-[var(--border)] px-2 py-2">
        <button
          type="button"
          aria-label="작업 상세 닫기"
          onClick={onClose}
          className="flex h-10 items-center gap-0.5 rounded-full pr-2 pl-1 font-medium hover:bg-[var(--surface-alt)]"
        >
          <ChevronLeft size={24} aria-hidden /> 뒤로
        </button>
        <h3 className="flex-1 truncate text-base font-bold">작업 상세</h3>
      </header>
      <div className="flex-1 overflow-y-auto pb-safe">
        <div className="mx-auto w-full max-w-[720px] px-5 pt-4">
          <div className="flex items-start gap-3">
          {p ? (
            <button
              type="button"
              aria-label={`${name} 프로필과 맡은 일 보기`}
              onClick={() => onProfile(p.slug)}
              className="shrink-0"
            >
              <Avatar p={p} size={52} />
            </button>
          ) : (
            <span
              aria-hidden
              className="squircle flex shrink-0 items-center justify-center bg-[var(--surface-alt)] font-bold"
              style={{ width: 52, height: 52 }}
            >
              {name.slice(0, 1)}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-1.5">
              {p ? (
                <button
                  type="button"
                  aria-label={`${name} 직원 프로필 보기`}
                  onClick={() => onProfile(p.slug)}
                  className="min-w-0"
                >
                  <strong className="block truncate">{name}</strong>
                </button>
              ) : (
                <strong className="truncate">{name}</strong>
              )}
              <span className="shrink-0 rounded-full px-1.5 py-px text-[11px] font-bold" style={style}>
                {DELIVERY_LABEL[t.state]}
              </span>
              <span className="shrink-0 rounded-full bg-[var(--surface-alt)] px-1.5 py-px text-[11px] font-bold text-[var(--dim)]">
                {t.kind === "task" ? "작업 맡기기" : "메시지"}
              </span>
              {t.unread && (
                <span className="shrink-0 rounded-full bg-[var(--badge)] px-1.5 py-px text-[11px] font-bold text-white">
                  안 읽음
                </span>
              )}
              <NudgeBadge task={t} now={now} />
            </p>
          </div>
          </div>

        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl bg-[var(--surface-alt)] p-3.5 text-sm">
          <div>
            <dt className="text-xs font-bold text-[var(--dim)]">맡은 직원</dt>
            <dd className="mt-0.5 font-medium">{name}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold text-[var(--dim)]">상태</dt>
            <dd className="mt-0.5 font-medium">{DELIVERY_LABEL[t.state]}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold text-[var(--dim)]">방</dt>
            <dd className="mt-0.5 font-medium">{roomLabel}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold text-[var(--dim)]">세션</dt>
            <dd className="mt-0.5 font-medium">{sessionLabel}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold text-[var(--dim)]">맡긴 시각</dt>
            <dd className="mt-0.5 font-medium">{fullTimeLabel(t.messageCreatedAt)}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold text-[var(--dim)]">답 시각</dt>
            <dd className="mt-0.5 font-medium">
              {t.repliedAt ? fullTimeLabel(t.repliedAt) : "아직 답이 없어요"}
            </dd>
          </div>
          {isOpenTask(t) && (
            <div>
              <dt className="text-xs font-bold text-[var(--dim)]">기다린 시간</dt>
              <dd className="mt-0.5 font-medium">
                {waitLabel(taskWaitMs(t, now))}째 기다리는 중이에요
              </dd>
            </div>
          )}
          <div>
            <dt className="text-xs font-bold text-[var(--dim)]">재촉 기록</dt>
            <dd className="mt-0.5 font-medium">
              {t.nudgeCount > 0
                ? `${t.nudgeCount}회 재촉했어요${t.lastNudgedAt ? ` · 마지막 ${timeLabel(t.lastNudgedAt)}` : ""}`
                : "아직 재촉한 적 없어요"}
            </dd>
          </div>
        </dl>
        {(level === "due" || level === "overdue") && (
          <div
            role="status"
            className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl px-3.5 py-3 text-sm"
            style={{
              background: level === "overdue" ? "#fde8e8" : "#fdf0dc",
              color: "#191919",
            }}
          >
            <BellRing size={16} aria-hidden className="shrink-0" />
            <span className="min-w-0 flex-1">
              <strong>
                {level === "overdue" ? "오래 대기 중이에요, 사용자님." : "재촉이 필요해요, 사용자님."}
              </strong>{" "}
              {waitLabel(taskWaitMs(t, now))}째 답을 기다리고 있어요.
            </span>
            <button
              type="button"
              aria-label={`${name}에게 다시 재촉하기: ${snippet}`}
              disabled={nudging}
              onClick={() => onNudge(t)}
              className="shrink-0 rounded-full px-3.5 py-1.5 text-sm font-bold text-white disabled:opacity-50"
              style={{ background: level === "overdue" ? "var(--badge)" : "var(--wait)" }}
            >
              {nudging ? "재촉하는 중이에요…" : "재촉하기"}
            </button>
          </div>
        )}
        {level === "stored-old" && (
          <div
            role="status"
            className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl px-3.5 py-3 text-sm"
            style={{ background: "#fdf0dc", color: "#191919" }}
          >
            <BellRing size={16} aria-hidden className="shrink-0" />
            <span className="min-w-0 flex-1">
              <strong>하루 넘게 보관 중이에요, 사용자님.</strong> 아직 {name}에게 닿지 않은
              일이라 여기서 재촉해도 전달되지 않아요.
            </span>
            <button
              type="button"
              aria-label={`${name}에게 보낼 재촉 문장 복사: ${snippet}`}
              onClick={() => onCopyNudge(t)}
              className="flex shrink-0 items-center gap-1 rounded-full px-3.5 py-1.5 text-sm font-bold text-white"
              style={{ background: "var(--wait)" }}
            >
              <Copy size={14} aria-hidden /> 재촉 문장 복사
            </button>
          </div>
        )}
        {t.state === "stored_waiting" && (
          <p className="mt-2 text-sm text-[var(--dim)]">
            보관 중인 일이라 아직 {name}에게 닿지 않았어요, 사용자님. 연결이 확인되면 그때
            전달돼요.
          </p>
        )}

        <div className="mt-4">
          <h4 className="font-bold">맡긴 내용</h4>
          {body && (
            <p className="mt-1.5 rounded-2xl border border-[var(--border)] p-3.5 text-sm whitespace-pre-wrap">
              {body}
              {!full && t.bodyTruncated && truncatedNote}
            </p>
          )}
          {full && full.attachments.length > 0 && (
            <div className="mt-2">
              <AttachmentList attachments={full.attachments} />
            </div>
          )}
          {!full && t.attachmentCount > 0 && (
            <p className="mt-1.5 text-sm text-[var(--dim)]">
              첨부 파일 {t.attachmentCount}개가 있어요, 사용자님. 대화방에서 보고 내려받으실 수 있어요.
            </p>
          )}
        </div>

        <div className="mt-4">
          <h4 className="font-bold">
            {isNotice
              ? "전달 안내 · 직원 답이 아니에요"
              : replySource === "recorded"
                ? `${name}의 답 · 사용자님이 직접 기록한 답`
                : `${name}의 답`}
          </h4>
          {replyText ? (
            <p className="mt-1.5 rounded-2xl bg-[var(--surface-alt)] p-3.5 text-sm whitespace-pre-wrap">
              {replyText}
              {!full && t.replyTruncated && truncatedNote}
            </p>
          ) : (
            <p className="mt-1.5 text-sm text-[var(--dim)]">
              {t.state === "sent_working"
                ? "전달됐고 답을 기다리는 중이에요, 사용자님."
                : t.state === "stored_waiting"
                  ? "아직 전달 전이라 답이 없어요, 사용자님."
                  : "답이 기록되지 않았어요, 사용자님."}
            </p>
          )}
          {full && full.replyAttachments.length > 0 && (
            <div className="mt-2">
              <AttachmentList attachments={full.replyAttachments} />
            </div>
          )}
          {detail.isError && (
            <p className="mt-1.5 text-xs text-[var(--dim)]">
              긴 내용 전문을 불러오지 못해 목록 내용을 보여 드리고 있어요, 사용자님.
            </p>
          )}
        </div>

        <button
          type="button"
          aria-label={`${roomLabel} 대화방으로 이동: ${snippet}`}
          onClick={onOpenRoom}
          className="mt-5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#fee500] py-3 font-bold text-[#191919]"
        >
          <MessageCircle size={18} aria-hidden /> 대화방으로 이동
        </button>
        <div className="mt-2 flex flex-wrap gap-1.5 pb-5">
          {t.state === "sent_working" && level === "none" && (
            <button
              type="button"
              aria-label={`${name}에게 다시 재촉하기: ${snippet}`}
              disabled={nudging}
              onClick={() => onNudge(t)}
              className="flex items-center gap-1 rounded-full border border-[var(--border)] px-3 py-1.5 text-sm disabled:opacity-50"
            >
              <BellRing size={14} aria-hidden />
              {nudging ? "재촉하는 중이에요…" : "재촉하기"}
            </button>
          )}
          {t.state === "stored_waiting" && level !== "stored-old" && (
            <button
              type="button"
              aria-label={`${name}에게 보낼 재촉 문장 복사: ${snippet}`}
              onClick={() => onCopyNudge(t)}
              className="flex items-center gap-1 rounded-full border border-[var(--border)] px-3 py-1.5 text-sm"
            >
              <Copy size={14} aria-hidden /> 재촉 문장 복사
            </button>
          )}
          {t.state !== "done" && t.state !== "canceled" && (
            <button
              type="button"
              aria-label={`${name} 작업 완료로 표시: ${snippet}`}
              onClick={() => onDelivery({ deliveryId: t.deliveryId, state: "done" })}
              className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm"
            >
              완료로 표시
            </button>
          )}
          {t.state === "stored_waiting" && (
            <>
              <button
                type="button"
                aria-label={`${name}에게서 받은 답 직접 기록: ${snippet}`}
                aria-expanded={recording}
                onClick={() => setRecording(!recording)}
                className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm"
              >
                받은 답 직접 기록
              </button>
              <button
                type="button"
                aria-label={`${name} 작업 취소: ${snippet}`}
                onClick={() => onDelivery({ deliveryId: t.deliveryId, state: "canceled" })}
                className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm"
              >
                취소
              </button>
            </>
          )}
        </div>
        {recording && (
          <form
            className="mb-5 rounded-2xl bg-[var(--surface-alt)] p-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (recordText.trim()) {
                onDelivery({ deliveryId: t.deliveryId, recordedReply: recordText.trim() });
                setRecording(false);
                setRecordText("");
              }
            }}
          >
            <label htmlFor={`task-detail-record-${t.deliveryId}`} className="text-sm font-medium">
              {name}에게서 직접 받으신 답을 붙여 넣어 주세요
            </label>
            <textarea
              {...FIELDS.updateDelivery.recordedReply}
              id={`task-detail-record-${t.deliveryId}`}
              value={recordText}
              onChange={(e) => setRecordText(e.target.value)}
              rows={3}
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2"
            />
            <button
              type="submit"
              className="mt-1 rounded-full bg-[#fee500] px-4 py-1.5 text-sm font-bold text-[#191919]"
            >
              기록하기
            </button>
          </form>
        )}
        </div>
      </div>
    </div>
  );
}

// 탭을 눌렀을 때 오른쪽 칸에 뜨는 안내예요. 이전 대화창이 남아 있지 않게,
// 그 탭의 숫자와 다음 행동을 보여 줘요. (휴대폰에서는 목록만 보이므로
// 이 안내는 넓은 창에서만 보여요.)
function PanePlaceholder({
  icon: Icon,
  title,
  hint,
  stats,
}: {
  icon: typeof Users;
  title: string;
  hint: string;
  stats: { label: string; value: number }[];
}) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto bg-[var(--surface)] p-8">
      <div className="w-full max-w-[520px] text-center">
        <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-[38%] bg-[var(--surface-alt)] text-[var(--dim)]">
          <Icon size={38} aria-hidden />
        </span>
        <h3 className="mt-4 text-xl font-bold">{title}</h3>
        <p className="mt-1.5 text-sm text-[var(--dim)]">{hint}</p>
        <dl className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label} className="rounded-2xl bg-[var(--surface-alt)] px-3 py-3.5">
              <dd className="text-2xl font-bold">{s.value}</dd>
              <dt className="mt-0.5 text-xs text-[var(--dim)]">{s.label}</dt>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

function MorePane({
  ownerProfile,
  onOwnerProfile,
  participants,
  computers,
  localInstances,
  sessions,
  rooms,
  connectedCount,
  statusRefreshing,
  statusRefreshError,
  lastStatusCheckedAt,
  onRefresh,
  onProfile,
  expandedInstanceSlug,
  setExpandedInstanceSlug,
  onStartInstance,
  startInstancePending,
  onOpenSession,
  onRestoreSession,
  onArchiveSession,
  soundOn,
  onToggleSound,
  nudgeCount,
  storedOldCount,
  onOpenTasks,
  onSaved,
  onError,
}: {
  participants: Participant[];
  computers: Computer[];
  localInstances: Participant[];
  sessions: Session[];
  rooms: Room[];
  connectedCount: number;
  statusRefreshing: boolean;
  statusRefreshError: string;
  lastStatusCheckedAt: number | null;
  onRefresh: () => void;
  onProfile: (slug: string) => void;
  expandedInstanceSlug: string | null;
  setExpandedInstanceSlug: (slug: string | null) => void;
  onStartInstance: (p: Participant) => void;
  startInstancePending: boolean;
  onOpenSession: (room: Room, session: Session) => void;
  onRestoreSession: (s: Session) => void;
  onArchiveSession: (s: Session) => void;
  soundOn: boolean;
  onToggleSound: () => void;
  nudgeCount: number;
  storedOldCount: number;
  onOpenTasks: () => void;
  onSaved: (m: string) => void;
  onError: (m: string) => void;
  ownerProfile: OwnerProfile;
  onOwnerProfile: () => void;
}) {
  return (
    <>
      <header className="px-4 pt-3 pb-1">
        <h2 className="text-[22px] font-bold">더보기</h2>
      </header>
      <div className="flex-1 overflow-y-auto pb-6">
        <button
          type="button"
          aria-label="내 프로필 보기·고치기"
          onClick={onOwnerProfile}
          className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--surface-alt)]"
        >
          <span className="squircle block" style={{ width: 56, height: 56 }}>
            <img
              src={ownerProfile.imageUrl ?? avatarOwner}
              alt={`${ownerProfile.name} 프로필`}
            />
          </span>
          <span className="min-w-0 flex-1">
            <strong className="block truncate text-lg">{ownerProfile.name}</strong>
            <span className="block truncate text-sm text-[var(--dim)]">
              {ownerProfile.statusMessage ||
                `직원 ${participants.length}명 중 ${connectedCount}명 연결됨`}
            </span>
          </span>
          <ChevronRight size={18} aria-hidden className="shrink-0 text-[var(--dim)]" />
        </button>

        <section aria-label="알림 설정" className="px-4 pt-2">
          <h3 className="font-bold">알림</h3>
          <div className="mt-2 flex items-center gap-3 rounded-2xl border border-[var(--border)] p-3.5">
            <span className="min-w-0 flex-1">
              <strong className="block text-sm">새 답 알림음</strong>
              <span className="mt-0.5 block text-sm text-[var(--dim)]">
                직원 답이 오면 탭 배지가 튀고 짧은 알림음이 나요, 사용자님. 브라우저 정책상
                화면을 한 번 누른 뒤부터 소리가 나고, 그 전에는 배지와 알림으로만 알려
                드려요.
              </span>
            </span>
            <button
              type="button"
              aria-label={`새 답 알림음 ${soundOn ? "끄기" : "켜기"}`}
              aria-pressed={soundOn}
              onClick={onToggleSound}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-bold ${
                soundOn ? "bg-[#fee500] text-[#191919]" : "bg-[var(--surface-alt)] text-[var(--dim)]"
              }`}
            >
              {soundOn ? <Volume2 size={16} aria-hidden /> : <VolumeX size={16} aria-hidden />}
              {soundOn ? "켜짐" : "꺼짐"}
            </button>
          </div>
          <div className="mt-2 rounded-2xl border border-[var(--border)] p-3.5 text-sm">
            <strong className="flex items-center gap-1.5">
              <BellRing size={15} aria-hidden /> 오래 기다리는 일 재촉
            </strong>
            <span className="mt-0.5 block text-[var(--dim)]">
              메인 에이전트에게 전달된 일은 10분이 넘으면 재촉 필요, 1시간이 넘으면 오래 대기로
              표시되고 작업함 배지가 빨갛게 바뀌어요. 보관 중인 일은 하루가 넘으면 표시돼요.
            </span>
            {(nudgeCount > 0 || storedOldCount > 0) && (
              <span className="mt-2 flex flex-wrap items-center gap-2">
                <span>
                  지금 재촉할 일 {nudgeCount}건
                  {storedOldCount > 0 ? ` · 오래 보관 중 ${storedOldCount}건` : ""} 있어요,
                  사용자님.
                </span>
                <button
                  type="button"
                  aria-label="작업함에서 재촉할 일 보기"
                  onClick={onOpenTasks}
                  className="rounded-full bg-[#fee500] px-3 py-1 text-sm font-bold text-[#191919]"
                >
                  작업함에서 보기
                </button>
              </span>
            )}
          </div>
        </section>

        <section aria-label="연결 현황" className="px-4 pt-5">
          <h3 className="font-bold">연결 현황</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {HOST_TEXT.connections}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-label="연결 상태 새로고침"
              disabled={statusRefreshing}
              onClick={onRefresh}
              className="flex items-center gap-1.5 rounded-full bg-[#fee500] px-4 py-1.5 text-sm font-bold text-[#191919] disabled:opacity-50"
            >
              <RefreshCw size={15} aria-hidden className={statusRefreshing ? "animate-spin" : ""} />
              {statusRefreshing ? "확인 중이에요…" : "연결 상태 새로고침"}
            </button>
            <span className="text-sm text-[var(--dim)]" role="status">
              마지막 확인:{" "}
              {lastStatusCheckedAt
                ? new Date(lastStatusCheckedAt).toLocaleString("ko-KR", {
                    month: "numeric",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                    second: "2-digit",
                  })
                : "아직 확인 전이에요"}
            </span>
          </div>
          {statusRefreshError && (
            <p role="alert" className="mt-2 text-sm font-medium text-red-600">
              {statusRefreshError}
            </p>
          )}
          <ul className="mt-2">
            {participants.map((p) => (
              <li key={p.slug}>
                <button
                  type="button"
                  aria-label={`${p.name} 프로필 보기, ${p.statusLabel}`}
                  onClick={() => onProfile(p.slug)}
                  className="flex w-full items-center gap-3 rounded-lg px-1 py-2 text-left hover:bg-[var(--surface-alt)]"
                >
                  <Avatar p={p} size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{p.name}</span>
                    <span className="block truncate text-xs text-[var(--dim)]">{p.statusLabel}</span>
                  </span>
                  <span
                    aria-hidden
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: STATUS_DOT[p.status] }}
                  />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="연결 통로 게이트웨이" className="px-4 pt-5">
          <h3 className="font-bold">연결 통로 · 게이트웨이</h3>
          <p className="mt-1 text-sm">
            이 대화방 → <strong>게이트웨이</strong> → 컴퓨터 {computers.length}대 → 로컬 연결 직원 {localInstances.length}명
            순서로 연결하는 예시예요, 사용자님. 등록됨 {computers.filter((c) => c.gatewayStatus === "registered").length}대예요.
          </p>
          <p className="mt-2 text-sm text-[var(--dim)]">
            게이트웨이 세션을 직접 읽어오는 실시간 상태 동기화를 붙이기 전까지 로컬 에이전트
            로컬 연결 직원은 연결 대기로 표시하고, 실시간 전달되는 것처럼 꾸미지 않아요.
          </p>
        </section>

        <section aria-label="컴퓨터 목록" className="px-4 pt-5">
          <h3 className="flex items-center gap-1.5 font-bold">
            <Monitor size={17} aria-hidden /> 컴퓨터 {computers.length}대
          </h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            위치·사양·도는 에이전트·연결 상태·게이트웨이 등록
            상태는 각 컴퓨터에서 직접 고치실 수 있어요.
          </p>
          <ul className="mt-2 flex flex-col gap-2">
            {computers.map((c) => (
              <ComputerRow
                key={c.id}
                c={c}
                onSaved={() => onSaved(`${c.name} 정보를 고쳤어요, 사용자님.`)}
                onError={onError}
              />
            ))}
          </ul>
        </section>

        <section aria-label="로컬 연결 직원 목록" className="px-4 pt-5">
          <h3 className="font-bold">로컬 연결 직원 {localInstances.length}명</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            CLI·로컬 게이트웨이로 연결하는 직원이에요. 직원마다 연결 상태와 세션을 따로 관리하실 수 있어요.
          </p>
          <ul className="mt-2 flex flex-col gap-2">
            {localInstances.map((instance) => {
              const instanceSessions = sessions.filter((s) => {
                const r = rooms.find((x) => x.id === s.roomId);
                return r?.participantSlugs.includes(instance.slug);
              });
              const expanded = expandedInstanceSlug === instance.slug;
              return (
                <li key={instance.slug} className="rounded-2xl border border-[var(--border)] p-3">
                  <button
                    type="button"
                    aria-label={`${instance.name} 프로필 보기, ${instance.statusLabel}`}
                    onClick={() => onProfile(instance.slug)}
                    className="flex w-full items-center gap-3 text-left"
                  >
                    <Avatar p={instance} size={44} />
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-sm">{instance.name}</strong>
                      <span className="block truncate text-xs text-[var(--dim)]">
                        {instance.statusLabel} · 세션 {instanceSessions.filter((s) => !s.archived).length}개
                      </span>
                    </span>
                    <UnreadBadge count={instance.unreadCount} />
                  </button>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      aria-label={`${instance.name}와 새 세션 열기`}
                      disabled={startInstancePending}
                      onClick={() => onStartInstance(instance)}
                      className="rounded-full bg-[#fee500] px-3 py-1 text-sm font-bold text-[#191919] disabled:opacity-50"
                    >
                      이 직원과 새 세션
                    </button>
                    <button
                      type="button"
                      aria-label={`${instance.name} 세션 목록 ${expanded ? "숨기기" : "보기"}`}
                      aria-expanded={expanded}
                      onClick={() => setExpandedInstanceSlug(expanded ? null : instance.slug)}
                      className="rounded-full border border-[var(--border)] px-3 py-1 text-sm"
                    >
                      세션 목록
                    </button>
                  </div>
                  {expanded && (
                    <div className="mt-2">
                      {instanceSessions.length === 0 ? (
                        <p className="text-sm text-[var(--dim)]">아직 이 직원이 참여한 세션이 없어요, 사용자님.</p>
                      ) : (
                        <ul className="flex flex-col gap-1.5">
                          {instanceSessions.map((s) => {
                            const r = rooms.find((x) => x.id === s.roomId);
                            return (
                              <li
                                key={s.id}
                                className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--surface-alt)] p-2.5 text-sm"
                              >
                                <strong className="truncate">{s.name}</strong>
                                <span className="text-[var(--dim)]">
                                  {r?.name} · 메시지 {s.messageCount}건{s.archived && " · 보관됨"}
                                </span>
                                <UnreadBadge count={s.unreadCount} />
                                <span className="ml-auto flex gap-1.5">
                                  <button
                                    type="button"
                                    aria-label={`${instance.name}의 ${s.name} 세션 이어서 열기`}
                                    onClick={() => {
                                      if (r) onOpenSession(r, s);
                                    }}
                                    className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs"
                                  >
                                    이어서 열기
                                  </button>
                                  {s.archived ? (
                                    <button
                                      type="button"
                                      aria-label={`${s.name} 세션 복원`}
                                      onClick={() => onRestoreSession(s)}
                                      className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs"
                                    >
                                      복원
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      aria-label={`${s.name} 세션 보관`}
                                      onClick={() => onArchiveSession(s)}
                                      className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs"
                                    >
                                      보관
                                    </button>
                                  )}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {CONNECT_URL ? (
          <section aria-label="비서 연결과 설정" className="px-4 pt-5">
            <a
              href={CONNECT_URL}
              className="block rounded-xl bg-[var(--accent)] px-4 py-3 text-center font-bold text-[var(--on-accent)]"
            >
              비서 연결·설정
            </a>
          </section>
        ) : (
          <section aria-label="휴대폰과 컴퓨터에서 바로 쓰려면" className="px-4 pt-5">
            <h3 className="font-bold">휴대폰·컴퓨터에서 바로 쓰려면</h3>
            <p className="mt-1 text-sm">
              이 참고 구현은 호스트 앱 안에서 열리는 공간을 전제로 해요. 브라우저 주소만으로 바로 여는
              <strong>독립 웹 주소</strong>를 만들려면 별도 호스팅과 로그인이 필요해요.
            </p>
            <ul className="mt-2 flex flex-col gap-2 text-sm">
              {[
                ["독립 웹 주소", "도메인이나 호스팅에 이 방을 따로 올려야 브라우저에서 바로 열려요."],
                ["로그인·본인 확인", "주소가 생기면 주인만 들어올 수 있게 로그인을 붙여야 해요."],
                ["보안 설정", "HTTPS 암호화와 접근 권한을 걸고, 접속 비밀키는 서버 쪽 금고에만 보관해야 해요."],
                [
                  "직원 연결 통로",
                  "독립 주소로 옮겨도 각 직원은 연결 통로(공유 MCP 작업함·중계소 등)가 확인돼야 실제로 답할 수 있어요.",
                ],
              ].map(([title, desc]) => (
                <li key={title}>
                  <strong>{title}</strong> — {desc}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}

function SessionRow({
  s,
  active,
  bySlug,
  renaming,
  renameText,
  onRenameText,
  confirmingDelete,
  onOpen,
  onStartRename,
  onCancelRename,
  onSaveRename,
  onArchive,
  onRestore,
  onAskDelete,
  onCancelDelete,
  onConfirmDelete,
}: {
  s: Session;
  active: boolean;
  bySlug: Map<string, Participant>;
  renaming: boolean;
  renameText: string;
  onRenameText: (v: string) => void;
  confirmingDelete: boolean;
  onOpen: () => void;
  onStartRename: () => void;
  onCancelRename: () => void;
  onSaveRename: () => void;
  onArchive: () => void;
  onRestore: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
}) {
  const names = s.participantSlugs.map((slug) => bySlug.get(slug)?.name ?? slug).join(", ");
  return (
    <li
      className={`rounded-2xl border p-3 ${
        active ? "border-[#fee500] bg-[#fffbe0] dark:bg-[var(--surface-alt)]" : "border-[var(--border)]"
      }`}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`${s.name} 세션 이어서 열기`}
          aria-pressed={active}
          onClick={onOpen}
          className="min-w-0 flex-1 truncate text-left text-sm font-bold"
        >
          {s.name}
          {active && <span className="ml-2 text-xs font-medium text-[var(--dim)]">열려 있어요</span>}
          {s.archived && <span className="ml-2 text-xs font-medium text-[var(--dim)]">보관됨</span>}
        </button>
        <UnreadBadge count={s.unreadCount} />
        {s.waitingCount > 0 && <span className="text-xs text-[var(--dim)]">대기 {s.waitingCount}</span>}
      </div>
      <p className="mt-1 truncate text-xs text-[var(--dim)]">
        {names} · 연결됨 {s.connectedCount}/{s.participantSlugs.length}명 · 메시지 {s.messageCount}건 ·{" "}
        {s.lastOpenedAt ? `마지막으로 연 때 ${timeLabel(s.lastOpenedAt)}` : `만든 때 ${timeLabel(s.createdAt)}`}
      </p>
      {renaming ? (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onSaveRename();
          }}
        >
          <label htmlFor={`rename-session-${s.id}`} className="sr-only">
            {s.name} 세션 새 이름
          </label>
          <input
            id={`rename-session-${s.id}`}
            {...FIELDS.updateSession.name}
            value={renameText}
            onChange={(e) => onRenameText(e.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
          />
          <button
            type="submit"
            aria-label={`${s.name} 세션 이름 저장`}
            className="shrink-0 rounded-full bg-[#fee500] px-3 text-sm font-bold text-[#191919]"
          >
            저장
          </button>
          <button
            type="button"
            aria-label="세션 이름 바꾸기 취소"
            onClick={onCancelRename}
            className="shrink-0 rounded-full border border-[var(--border)] px-3 text-sm"
          >
            취소
          </button>
        </form>
      ) : confirmingDelete ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">이 세션 메시지가 모두 지워져요. 정말 삭제할까요?</span>
          <button
            type="button"
            aria-label={`${s.name} 세션 삭제 확인`}
            onClick={onConfirmDelete}
            className="rounded-full bg-red-600 px-3 text-sm font-bold text-white"
          >
            삭제 확인
          </button>
          <button
            type="button"
            aria-label="세션 삭제 취소"
            onClick={onCancelDelete}
            className="rounded-full border border-[var(--border)] px-3 text-sm"
          >
            취소
          </button>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            aria-label={`${s.name} 세션 이름 바꾸기`}
            onClick={onStartRename}
            className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs"
          >
            이름 바꾸기
          </button>
          {s.archived ? (
            <button
              type="button"
              aria-label={`${s.name} 세션 복원`}
              onClick={onRestore}
              className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs"
            >
              복원
            </button>
          ) : (
            <button
              type="button"
              aria-label={`${s.name} 세션 보관`}
              onClick={onArchive}
              className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs"
            >
              보관
            </button>
          )}
          <button
            type="button"
            aria-label={`${s.name} 세션 삭제`}
            onClick={onAskDelete}
            className="rounded-full border border-red-300 px-2.5 py-0.5 text-xs text-red-600"
          >
            삭제
          </button>
        </div>
      )}
    </li>
  );
}

// 이미 그려진 말풍선은 새 대화가 와도 다시 그리지 않아요 (깜빡임 방지).
// 본문 속 @직원 이름 멘션을 굵게 표시해요. 이름에 공백이 있는 직원도
// 통째로 맞추려고 긴 이름부터 봐요.
function renderWithMentions(body: string, names: string[]) {
  const sorted = [...new Set(names)].sort((a, b) => b.length - a.length);
  const parts: (string | { mention: string })[] = [];
  let rest = body;
  while (rest.length > 0) {
    const at = rest.indexOf("@");
    if (at === -1) {
      parts.push(rest);
      break;
    }
    const after = rest.slice(at + 1);
    const hit = sorted.find((name) => after.startsWith(name));
    if (!hit) {
      parts.push(rest.slice(0, at + 1));
      rest = after;
      continue;
    }
    if (at > 0) parts.push(rest.slice(0, at));
    parts.push({ mention: `@${hit}` });
    rest = after.slice(hit.length);
  }
  return parts.map((part, i) =>
    typeof part === "string" ? (
      <span key={i}>{part}</span>
    ) : (
      <strong key={i} className="font-black text-[#2456a6]">
        {part.mention}
      </strong>
    ),
  );
}

const MessageBlock = memo(
  function MessageBlock({ m, mentionNames }: { m: Message; mentionNames: string[] }) {
    // 초대·내보내기 안내문은 누구의 말도 아니라 가운데 안내로만 보여요.
    if (m.kind === "system") {
      return (
        <p className="text-center">
          <span className="inline-block rounded-full bg-black/25 px-3 py-1 text-xs text-white">
            {m.body}
          </span>
        </p>
      );
    }
    return (
      <article>
        <div className="flex items-end justify-end gap-1.5">
          <span className="shrink-0 pb-0.5 text-[11px] opacity-70">{bubbleTime(m.createdAt)}</span>
          <div className="max-w-[84%] sm:max-w-[75%] lg:max-w-[68%]">
            {m.kind === "task" && (
              <p className="mb-1 text-right">
                <span className="rounded-full bg-black/25 px-2 py-0.5 text-[11px] font-bold text-white">작업 맡기기</span>
              </p>
            )}
            {m.body && (
              <p className="bubble-me px-3.5 py-2.5 whitespace-pre-wrap">
                {renderWithMentions(m.body, mentionNames)}
              </p>
            )}
            {m.attachments.length > 0 && (
              <div className={m.body ? "mt-1.5 flex flex-col items-end" : "flex flex-col items-end"}>
                <AttachmentList attachments={m.attachments} />
              </div>
            )}
          </div>
        </div>
      </article>
    );
  },
  (prev, next) =>
    prev.m.id === next.m.id &&
    prev.m.body === next.m.body &&
    prev.m.kind === next.m.kind &&
    prev.m.createdAt === next.m.createdAt &&
    prev.m.attachments.map((a) => a.id).join("|") ===
      next.m.attachments.map((a) => a.id).join("|") &&
    prev.mentionNames.join("|") === next.mentionNames.join("|"),
);

const DeliveryRow = memo(
  function DeliveryRow({
    d,
    p,
    context,
    onDelivery,
    onProfile,
  }: {
    d: Delivery;
    p: Participant;
    context?: string;
    onDelivery: (args: {
      deliveryId: number;
      state?: "done" | "canceled" | "stored_waiting";
      recordedReply?: string;
    }) => void;
    onProfile: (slug: string) => void;
  }) {
  const [recording, setRecording] = useState(false);
  const [recordText, setRecordText] = useState("");
  // 전달 실패를 알리는 안내문은 직원 답이 아니므로 그렇게 표시해요.
  const isNotice =
    !!d.replyText &&
    (d.replyText.startsWith("안내") ||
      d.replyText.includes("아직 답을 받지 못했어요") ||
      d.replyText.includes("전달하지 못했습니다"));
  return (
    <div className="flex gap-2">
      <button
        type="button"
        aria-label={`${p.name} 프로필 보기`}
        onClick={() => onProfile(p.slug)}
        className="h-fit shrink-0"
      >
        <Avatar p={p} size={38} />
      </button>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          aria-label={`${p.name} 프로필 보기`}
          onClick={() => onProfile(p.slug)}
          className="text-xs opacity-80"
        >
          {p.name}
        </button>
        {context && (
          <p className="mt-0.5 max-w-[88%] truncate text-[11px] opacity-70 sm:max-w-[78%] lg:max-w-[70%]">
            {isNotice ? "전달 안내" : `↳ “${context}”에 대한 답`}
          </p>
        )}
        {d.replyText ? (
          <>
            <div className="mt-0.5 flex items-end gap-1.5">
              <p className="bubble-other max-w-[88%] px-3.5 py-2.5 whitespace-pre-wrap sm:max-w-[78%] lg:max-w-[70%]">
                {d.replyText}
              </p>
              <span className="shrink-0 pb-0.5 text-[11px] opacity-70">
                {bubbleTime(d.repliedAt ?? d.updatedAt)}
              </span>
            </div>
            {d.attachments.length > 0 && (
              <div className="mt-1.5">
                <AttachmentList attachments={d.attachments} />
              </div>
            )}
          </>
        ) : (
          <p className="mt-0.5 inline-block rounded-full bg-black/20 px-2.5 py-1 text-xs text-white">
            {d.state === "stored_waiting"
              ? `${p.name} · 아직 닿지 않았어요 · 보관 중`
              : d.state === "sent_working"
                ? `${p.name} · 전달됨 · 답 기다리는 중`
                : `${p.name} · ${DELIVERY_LABEL[d.state]}`}
          </p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <span
            className="text-[11px] font-bold"
            style={{
              color:
                d.state === "replied" || d.state === "done"
                  ? "#0a7a3d"
                  : d.state === "sent_working"
                    ? "#2456a6"
                    : "#9a5b00",
            }}
          >
            {isNotice ? "전달 안내 · 직원 답이 아니에요" : DELIVERY_LABEL[d.state]}
            {d.replySource === "recorded" ? " · 사용자님이 직접 기록한 답" : ""}
          </span>
          {d.state !== "done" && d.state !== "canceled" && (
            <button
              type="button"
              aria-label={`${p.name} 건 완료로 표시`}
              onClick={() => onDelivery({ deliveryId: d.id, state: "done" })}
              className="rounded-full bg-white/70 px-2 py-0.5 text-[11px] text-[#191919]"
            >
              완료로 표시
            </button>
          )}
          {d.state === "stored_waiting" && (
            <>
              <button
                type="button"
                aria-label={`${p.name}에게서 받은 답 직접 기록`}
                onClick={() => setRecording(!recording)}
                className="rounded-full bg-white/70 px-2 py-0.5 text-[11px] text-[#191919]"
              >
                받은 답 직접 기록
              </button>
              <button
                type="button"
                aria-label={`${p.name} 건 취소`}
                onClick={() => onDelivery({ deliveryId: d.id, state: "canceled" })}
                className="rounded-full bg-white/70 px-2 py-0.5 text-[11px] text-[#191919]"
              >
                취소
              </button>
            </>
          )}
        </div>
        {recording && (
          <form
            className="mt-2 max-w-md rounded-2xl bg-[var(--surface)] p-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (recordText.trim()) {
                onDelivery({ deliveryId: d.id, recordedReply: recordText.trim() });
                setRecording(false);
                setRecordText("");
              }
            }}
          >
            <label htmlFor={`record-${d.id}`} className="text-sm font-medium">
              {p.name}에게서 직접 받으신 답을 붙여 넣어 주세요
            </label>
            <textarea
              {...FIELDS.updateDelivery.recordedReply}
              id={`record-${d.id}`}
              value={recordText}
              onChange={(e) => setRecordText(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2"
            />
            <button
              type="submit"
              className="mt-1 rounded-full bg-[#fee500] px-4 py-1.5 text-sm font-bold text-[#191919]"
            >
              기록하기
            </button>
          </form>
        )}
      </div>
    </div>
    );
  },
  (prev, next) =>
    prev.d.id === next.d.id &&
    prev.d.state === next.d.state &&
    prev.d.replyText === next.d.replyText &&
    prev.d.replySource === next.d.replySource &&
    prev.d.repliedAt === next.d.repliedAt &&
    prev.d.attachments.map((a) => a.id).join("|") ===
      next.d.attachments.map((a) => a.id).join("|") &&
    prev.context === next.context &&
    prev.p.slug === next.p.slug &&
    prev.p.name === next.p.name &&
    prev.p.status === next.p.status &&
    prev.p.color === next.p.color &&
    prev.onDelivery === next.onDelivery &&
    prev.onProfile === next.onProfile,
);

const COMPUTER_DOT: Record<Computer["status"], string> = {
  connected: "var(--ok)",
  waiting: "var(--wait)",
  unknown: "#b6b6bc",
};

function ComputerRow({
  c,
  onSaved,
  onError,
}: {
  c: Computer;
  onSaved: () => void;
  onError: (m: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(c.name);
  const [location, setLocation] = useState(c.location);
  const [spec, setSpec] = useState(c.spec);
  const [agentLabel, setAgentLabel] = useState(c.agentLabel);
  const [status, setStatus] = useState<Computer["status"]>(c.status);
  const [statusLabel, setStatusLabel] = useState(c.statusLabel);
  const [gatewayStatus, setGatewayStatus] = useState<Computer["gatewayStatus"]>(c.gatewayStatus);
  const [gatewayLabel, setGatewayLabel] = useState(c.gatewayLabel);
  const [nextStep, setNextStep] = useState(c.nextStep);
  const save = useMutation({
    mutationFn: () =>
      api.updateComputer({
        id: c.id,
        name: name.trim(),
        location: location.trim(),
        spec: spec.trim(),
        agentLabel: agentLabel.trim(),
        status,
        statusLabel: statusLabel.trim(),
        gatewayStatus,
        gatewayLabel: gatewayLabel.trim(),
        nextStep: nextStep.trim(),
      }),
    onSuccess: () => {
      setEditing(false);
      onSaved();
    },
    onError: (e) => onError(`고치지 못했어요, 사용자님. ${e.message}`),
  });
  const inputCls = "mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2";
  return (
    <li className="rounded-2xl border border-[var(--border)] p-3">
      <div className="flex items-start gap-2.5">
        <span
          aria-hidden
          className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ background: COMPUTER_DOT[c.status] }}
        />
        <div className="min-w-0 flex-1 text-sm">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <strong>{c.name}</strong>
            <span className="text-xs font-bold" style={{ color: COMPUTER_DOT[c.status] }}>
              {c.statusLabel}
            </span>
          </p>
          <p className="mt-0.5">위치: {c.location}</p>
          <p className="mt-0.5">사양: {c.spec}</p>
          <p className="mt-0.5">도는 에이전트: {c.agentLabel}</p>
          <p className="mt-0.5">
            게이트웨이:{" "}
            <strong
              style={{
                color:
                  c.gatewayStatus === "registered"
                    ? "#0a7a3d"
                    : c.gatewayStatus === "unknown"
                      ? "var(--wait)"
                      : "#b6b6bc",
              }}
            >
              {c.gatewayLabel}
            </strong>
          </p>
          <p className="mt-0.5 text-[var(--dim)]">다음 단계: {c.nextStep}</p>
        </div>
        <button
          type="button"
          aria-label={`${c.name} 정보 고치기`}
          aria-expanded={editing}
          onClick={() => setEditing(!editing)}
          className="shrink-0 rounded-full border border-[var(--border)] px-3 py-1 text-sm"
        >
          고치기
        </button>
      </div>
      {editing && (
        <form
          className="mt-3 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim() || !location.trim() || !spec.trim() || !agentLabel.trim() || !gatewayLabel.trim()) {
              onError("이름·위치·사양·도는 에이전트·게이트웨이 상태를 적어 주세요, 사용자님. 모르면 미확인이라고 적어 주세요.");
              return;
            }
            save.mutate();
          }}
        >
          <label className="text-sm font-medium">
            컴퓨터 이름
            <input {...FIELDS.updateComputer.name} aria-label={`${c.name} 이름`} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
          </label>
          <label className="text-sm font-medium">
            위치
            <input {...FIELDS.updateComputer.location} aria-label={`${c.name} 위치`} value={location} onChange={(e) => setLocation(e.target.value)} className={inputCls} />
          </label>
          <label className="text-sm font-medium">
            사양
            <input {...FIELDS.updateComputer.spec} aria-label={`${c.name} 사양`} value={spec} onChange={(e) => setSpec(e.target.value)} className={inputCls} />
          </label>
          <label className="text-sm font-medium">
            도는 에이전트
            <input {...FIELDS.updateComputer.agentLabel} aria-label={`${c.name} 도는 에이전트`} value={agentLabel} onChange={(e) => setAgentLabel(e.target.value)} className={inputCls} />
          </label>
          <label className="text-sm font-medium">
            연결 상태
            <select
              aria-label={`${c.name} 연결 상태`}
              value={status}
              onChange={(e) => setStatus(e.target.value as Computer["status"])}
              className={inputCls}
            >
              <option value="connected">연결됨</option>
              <option value="waiting">연결 대기</option>
              <option value="unknown">미확인</option>
            </select>
          </label>
          <label className="text-sm font-medium">
            상태 표시 문구
            <input {...FIELDS.updateComputer.statusLabel} aria-label={`${c.name} 상태 표시 문구`} value={statusLabel} onChange={(e) => setStatusLabel(e.target.value)} className={inputCls} />
          </label>
          <label className="text-sm font-medium">
            게이트웨이 서버 등록
            <select
              aria-label={`${c.name} 게이트웨이 서버 등록 상태`}
              value={gatewayStatus}
              onChange={(e) => setGatewayStatus(e.target.value as Computer["gatewayStatus"])}
              className={inputCls}
            >
              <option value="registered">서버로 등록됨 (확인됨)</option>
              <option value="unknown">서버 등록 확인 필요</option>
              <option value="not_registered">아직 등록 안 됨</option>
            </select>
          </label>
          <label className="text-sm font-medium">
            게이트웨이 상태 표시 문구
            <input {...FIELDS.updateComputer.gatewayLabel} aria-label={`${c.name} 게이트웨이 상태 표시 문구`} value={gatewayLabel} onChange={(e) => setGatewayLabel(e.target.value)} className={inputCls} />
          </label>
          <label className="text-sm font-medium">
            다음 단계
            <textarea {...FIELDS.updateComputer.nextStep} aria-label={`${c.name} 다음 단계`} value={nextStep} onChange={(e) => setNextStep(e.target.value)} rows={2} className={inputCls} />
          </label>
          <button
            type="submit"
            disabled={save.isPending}
            className="rounded-xl bg-[#fee500] py-2.5 font-bold text-[#191919] disabled:opacity-50"
          >
            저장하기
          </button>
        </form>
      )}
    </li>
  );
}
