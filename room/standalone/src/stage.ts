// Copies the shared room code into .build/, swapping the host SDK for the
// local one in sdk/ and the per-host files for the ones in overlay/.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const here = join(import.meta.dir, "..");
const room = join(here, "..");
export const buildDir = join(here, ".build");

export async function stage() {
  rmSync(buildDir, { recursive: true, force: true });
  mkdirSync(buildDir, { recursive: true });
  cpSync(join(room, "client/src"), join(buildDir, "client/src"), { recursive: true });
  cpSync(join(room, "server/src"), join(buildDir, "server/src"), { recursive: true });
  cpSync(join(here, "overlay"), buildDir, { recursive: true });
  cpSync(join(here, "sdk"), join(buildDir, "sdk"), { recursive: true });

  for (const side of ["client/src", "server/src"]) {
    for (const name of readdirSync(join(buildDir, side))) {
      if (!/\.tsx?$/.test(name)) continue;
      const file = join(buildDir, side, name);
      const text = readFileSync(file, "utf8")
        .replaceAll('"@hatch/space-sdk/fields" with { type: "macro" }', '"./fields"')
        .replaceAll('"@hatch/space-sdk/', '"../../sdk/')
        .replaceAll('"@hatch/space-sdk"', '"../../sdk/index"');
      writeFileSync(file, text);
    }
  }
  await writeFields();
}

// The host SDK derives form attributes from each action's request schema.
async function writeFields() {
  const { Actions } = (await import(join(buildDir, "server/src/actions.ts"))) as {
    Actions: Record<string, { request: { shape?: Record<string, unknown> } }>;
  };
  const out: Record<string, Record<string, { name: string; maxLength?: number }>> = {};
  for (const [action, def] of Object.entries(Actions)) {
    const fields: (typeof out)[string] = {};
    for (const [name, raw] of Object.entries(def.request.shape ?? {})) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let s = raw as any;
      while (s?.def?.innerType) s = s.def.innerType;
      fields[name] = { name, ...(typeof s?.maxLength === "number" ? { maxLength: s.maxLength } : {}) };
    }
    out[action] = fields;
  }
  writeFileSync(
    join(buildDir, "client/src/fields.ts"),
    `import type { ActionsModule } from "../../sdk/index";
import type { z } from "zod";
type Fields<A extends ActionsModule> = {
  [K in keyof A]: { [F in keyof z.input<A[K]["request"]>]-?: { name: string; maxLength?: number } };
};
const FIELDS: unknown = ${JSON.stringify(out)};
export function actionFields<A extends ActionsModule>(): Fields<A> {
  return FIELDS as Fields<A>;
}
`,
  );
}

if (import.meta.main) await stage();
