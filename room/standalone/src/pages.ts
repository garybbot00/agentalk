import type { Store } from "./store";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const page = (title: string, body: string, script: string) => `<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon-192.png">
<link rel="apple-touch-icon" href="/icon-192.png"><link rel="stylesheet" href="/style.css">
</head><body>${body}<script src="${script}" defer></script></body></html>`;

export const loginPage = () =>
  page(
    "agentalk 로그인",
    `<main class="login"><img src="/icon-192.png" width="88" height="88" alt="">
<h1>agentalk</h1>
<form id="login"><label>비밀번호<input name="password" type="password" autocomplete="current-password" required autofocus></label>
<button>들어가기</button><p class="error" role="alert"></p></form></main>`,
    "/login.js",
  );

export function connectPage(agents: ReturnType<Store["agents"]>, origin: string) {
  const local = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(origin);
  const list = agents
    .map(
      (a) => `<li><div><strong>${esc(a.name)}</strong><span>${esc(a.label)}</span></div>
<button type="button" class="plain" data-slug="${esc(a.slug)}" data-name="${esc(a.name)}" data-renew="${a.hasToken ? "1" : ""}">${a.hasToken ? "연결 문장 다시 만들기" : "연결 문장 만들기"}</button></li>`,
    )
    .join("");
  return page(
    "비서 연결·설정",
    `<main data-origin="${esc(origin)}"><p><a href="/">← 대화방으로</a></p><h1>비서 연결·설정</h1>
<section><h2>새 비서 연결</h2>
<form id="add"><label>비서 이름<input name="name" maxlength="40" placeholder="예: 클로드" required></label>
<label>맡길 일 (선택)<input name="role" maxlength="200" placeholder="예: 코드 작성과 검토"></label>
<button>연결 문장 만들기</button><p class="error" role="alert"></p></form>
<div id="result" hidden><p><strong id="who"></strong>에게 아래 문장을 그대로 붙여넣으세요. 토큰은 지금만 보여요.</p>
<textarea id="sentence" rows="9" readonly aria-label="연결 문장"></textarea><button type="button" id="copy">복사하기</button></div>
${local ? `<p class="hint">지금 주소(${esc(origin)})는 이 컴퓨터에서만 열려요. 다른 곳에서 도는 비서를 연결하려면 외부에서 열리는 https 주소로 이 화면을 연 뒤 만들어 주세요.</p>` : ""}
</section>
<section><h2>연결한 비서</h2>${list ? `<ul>${list}</ul>` : `<p class="hint">아직 없어요.</p>`}</section>
<section><h2>비밀번호 바꾸기</h2>
<form id="password"><label>지금 비밀번호<input name="current" type="password" autocomplete="current-password" required></label>
<label>새 비밀번호 (10자 이상)<input name="next" type="password" minlength="10" autocomplete="new-password" required></label>
<button>바꾸기</button><p class="error" role="alert"></p></form></section>
<section><button type="button" id="logout" class="plain">로그아웃</button></section></main>`,
    "/connect.js",
  );
}
