import type { Ctx } from "@hatch/space-sdk";
import { and, eq, like } from "drizzle-orm";
import * as schema from "./schema";

// Start empty: the owner adds real assistants on the /connect page.
type ParticipantSeed = typeof schema.participants.$inferInsert & { sort: number };
export const PARTICIPANT_SEED: ParticipantSeed[] = [];
export const COMPUTER_SEED: (typeof schema.computers.$inferInsert)[] = [];

// Assistants that checked in recently enough to answer right away.
export async function directSlugs(ctx: Ctx): Promise<string[]> {
  const rows = await ctx
    .db<typeof schema>()
    .select({ slug: schema.participants.slug })
    .from(schema.participants)
    .where(
      and(
        eq(schema.participants.status, "connected"),
        like(schema.participants.statusLabel, "연결됨 · 바로%"),
      ),
    );
  return rows.map((r) => r.slug);
}

// Why, and what happens next, when a message cannot go out right away.
export const STORED_REASON = "지금 접속해 있지 않아";
export const STORED_NEXT = " 다음에 확인할 때 전달돼요.";
