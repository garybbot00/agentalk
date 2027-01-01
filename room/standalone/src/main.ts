// `bun run start`: prepare the shared code, build the UI, start the room.
import { join } from "node:path";
import { stage } from "./stage";

await stage();
const { buildClient } = await import("./client");
const { startServer } = await import("./server");
const env = process.env;
const room = await startServer({
  dataDir: env.AGENTALK_DATA_DIR || join(import.meta.dir, "../data"),
  clientDir: await buildClient(),
  hostname: env.AGENTALK_HOST || "127.0.0.1",
  port: Number(env.AGENTALK_PORT || 3000),
  password: env.AGENTALK_PASSWORD,
});
console.log(`\nagentalk 대화방이 켜졌어요: ${room.url}`);
if (room.store.firstPassword)
  console.log(`첫 비밀번호: ${room.store.firstPassword}\n(지금만 보여요. 로그인한 뒤 더보기 > 비서 연결·설정에서 바꿔 주세요.)`);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => void room.stop().then(() => process.exit(0)));
