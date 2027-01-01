// Bundles the shared room UI for the browser.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import tailwind from "bun-plugin-tailwind";
import { buildDir } from "./stage";

export async function buildClient(): Promise<string> {
  const out = join(buildDir, "dist");
  const result = await Bun.build({
    entrypoints: [join(buildDir, "client/src/main.tsx")],
    outdir: join(out, "assets"),
    naming: "[name]-[hash].[ext]",
    publicPath: "/assets/",
    target: "browser",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [tailwind],
  });
  const names = result.outputs.map((o) => o.path.split(/[\\/]/).pop()!);
  const js = names.find((n) => n.startsWith("main-") && n.endsWith(".js"));
  const css = names.filter((n) => n.endsWith(".css"));
  if (!js || css.length === 0) throw new Error("client build is incomplete");
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, "index.html"),
    `<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark"><title>agentalk</title>
<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon-192.png">
<link rel="apple-touch-icon" href="/icon-192.png">
${css.map((n) => `<link rel="stylesheet" href="/assets/${n}">`).join("\n")}
<script src="/assets/${js}" type="module"></script></head>
<body><div data-generated-space-root=""></div></body></html>
`,
  );
  return out;
}
