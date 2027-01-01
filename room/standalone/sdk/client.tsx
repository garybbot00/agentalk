// Local stand-in for the host SDK's browser half.
import { QueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import type { ActionsModule } from "./index";

export const spaceQueryClient = new QueryClient();

type Client<A extends ActionsModule> = {
  [K in keyof A]: (args: z.input<A[K]["request"]>) => Promise<z.output<A[K]["response"]>>;
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = Record<string, (args: any) => Promise<any>>;
export type ApiRequest<C extends AnyClient, K extends keyof C> = Parameters<C[K]>[0];
export type ApiResponse<C extends AnyClient, K extends keyof C> = Awaited<ReturnType<C[K]>>;

export function createActionClient<A extends ActionsModule>(): Client<A> {
  return new Proxy({} as Client<A>, {
    get: (_target, action) => async (args: unknown) => {
      const res = await fetch("/actions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, args }),
      });
      if (res.status === 401) location.href = "/login";
      const body = (await res.json().catch(() => null)) as { result?: unknown; error?: string } | null;
      if (!res.ok || !body) throw new Error(body?.error ?? "서버에 연결하지 못했어요.");
      return body.result;
    },
  });
}

export function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

export function SafeAreaTopScrim({ backgroundColor }: { backgroundColor: string }) {
  return <div aria-hidden style={{ height: "env(safe-area-inset-top)", flexShrink: 0, backgroundColor }} />;
}
