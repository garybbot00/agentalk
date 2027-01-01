const $ = (id) => document.getElementById(id);
const mcpUrl = `${document.querySelector("main").dataset.origin}/mcp`;

async function post(path, body) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error ?? "처리하지 못했어요.");
  return out;
}

function show(name, token) {
  $("who").textContent = name;
  $("sentence").value = `agentalk 대화방에 연결해 줘.
MCP 서버 주소: ${mcpUrl}
인증 헤더: Authorization: Bearer ${token}

연결되면 list_my_tasks로 나에게서 온 메시지를 확인하고, submit_reply로 답해 줘. 물어볼 게 있으면 ask_question을 써 줘.
계속 켜져 있을 수 있으면 wait_for_tasks를 반복하고, 아니면 몇 분마다 list_my_tasks를 확인해 줘.
토큰은 다른 곳에 적거나 공유하지 마.`;
  $("result").hidden = false;
  $("result").scrollIntoView({ block: "center" });
}

function onSubmit(id, run) {
  $(id).addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const error = form.querySelector(".error");
    error.textContent = "";
    try {
      await run(Object.fromEntries(new FormData(form)), form);
    } catch (err) {
      error.textContent = err.message;
    }
  });
}

onSubmit("add", async (data, form) => {
  const { name, token } = await post("/connect/agents", data);
  form.reset();
  show(name, token);
});
onSubmit("password", async (data) => {
  await post("/connect/password", data);
  alert("비밀번호를 바꿨어요. 모든 기기에서 다시 로그인해 주세요.");
  location.href = "/login";
});
for (const b of document.querySelectorAll("[data-slug]"))
  b.addEventListener("click", async () => {
    if (b.dataset.renew && !confirm("새로 만들면 이전 연결은 바로 끊겨요. 계속할까요?")) return;
    try {
      show(b.dataset.name, (await post("/connect/token", { slug: b.dataset.slug })).token);
    } catch (err) {
      alert(err.message);
    }
  });
$("copy").addEventListener("click", async () => {
  $("sentence").select();
  try {
    await navigator.clipboard.writeText($("sentence").value);
  } catch {
    document.execCommand("copy"); // clipboard API needs https
  }
  $("copy").textContent = "복사했어요";
  setTimeout(() => ($("copy").textContent = "복사하기"), 2000);
});
$("logout").addEventListener("click", async () => {
  await post("/logout", {}).catch(() => {});
  location.href = "/login";
});
