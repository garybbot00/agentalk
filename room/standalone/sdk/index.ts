// Local stand-in for the host SDK's server half: just what the room uses.
import { z } from "zod";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";

export { z };

export type Viewer = {
  isOwner: boolean;
  source: "local" | "peer";
  name?: string;
  role: string | null;
  onBehalfOf?: { name?: string; role: string | null };
};

export type Ctx = {
  // Absent for replies coming from a connected assistant.
  viewer?: Viewer;
  db<S extends Record<string, unknown>>(): BunSQLiteDatabase<S>;
  blobs: {
    put(key: string, bytes: Uint8Array, opts: { contentType: string }): Promise<void>;
    delete(key: string): Promise<void>;
    getUrl(key: string): Promise<string>;
  };
  agent: {
    spawnTask(prompt: string, opts?: { expectsAction?: string }): Promise<{ ok: boolean }>;
  };
  invalidateQueries(): void;
};

export type ActionDef<Q extends z.ZodType = z.ZodType, R extends z.ZodType = z.ZodType> = {
  description: string;
  request: Q;
  response: R;
  handler(ctx: Ctx, args: z.output<Q>): Promise<z.input<R>>;
};

export function defineAction<Q extends z.ZodType, R extends z.ZodType>(
  action: ActionDef<Q, R>,
): ActionDef<Q, R> {
  return action;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ActionsModule = Record<string, ActionDef<any, any>>;
