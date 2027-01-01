document.getElementById("login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const error = form.querySelector(".error");
  error.textContent = "";
  const res = await fetch("/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: form.password.value }),
  }).catch(() => null);
  if (res?.ok) location.href = "/";
  else error.textContent = (await res?.json().catch(() => null))?.error ?? "연결하지 못했어요.";
});
