// Pure helpers of Settings › OpenCode › Providers (React: opencode-providers.tsx).
import type { OpenCodeAuthMethod, OpenCodeAuthPrompt, OpenCodeLoginStart } from "@claude-ui/protocol";

export type Phase = { kind: "idle" } | { kind: "busy" } | { kind: "oauth"; start: OpenCodeLoginStart; unsafe: boolean };
export type Fail = { field?: string; text: string };

export const INPUT = "h-8 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11";
export const shown = (p: OpenCodeAuthPrompt, v: Record<string, string>) => !p.when || ((v[p.when.key] ?? "") === p.when.value) === (p.when.op === "eq");
export const initial = (m: OpenCodeAuthMethod | undefined) => Object.fromEntries((m?.prompts ?? []).flatMap((p) => (p.type === "select" && p.options[0] ? [[p.key, p.options[0].value]] : [])));
/** An error text `field: message` names the field it belongs to. */
export const split = (e: Error, fields: string[]): Fail => {
  const m = /^([\w-]+): (.*)$/s.exec(e.message);
  return m && fields.includes(m[1]!) ? { field: m[1], text: m[2]! } : { text: e.message };
};
