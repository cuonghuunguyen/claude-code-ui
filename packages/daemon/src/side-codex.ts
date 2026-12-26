// What a Side says about its Codex, for a page of the Hub: checked and bounded here, because another machine wrote it.
import type { CodexAccount, CodexAccountResult, CodexStatus, PlanUsage, ServerMessage } from "@claude-ui/protocol";

/** The longest text taken from a Side: of a name or label, and of a message. */
export const FIELD_CHARS = 200;
export const MESSAGE_CHARS = 2000;
const MAX_WINDOWS = 10;

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : undefined);
const cut = (v: string, max: number) => (v.length > max ? `${v.slice(0, max)}…` : v);
const str = (v: unknown, max = FIELD_CHARS) => (typeof v === "string" ? cut(v, max) : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const put = <K extends string, V>(key: K, v: V | undefined) => (v === undefined ? {} : ({ [key]: v } as { [k in K]: V }));

// The path setting that these texts of codex-server.ts name is not the one the Hub shows.
const OR_PATH = [", or set its path in Settings › Engines.", ", or set its Linux path in Settings › Engines."];
const WRONG_PATH = " Correct the path in Settings › Engines.";
function there(message: string): string {
  if (!message.includes("Codex ")) return message;
  const hint = OR_PATH.find((h) => message.endsWith(h));
  if (hint) return `${message.slice(0, -hint.length)} there.`;
  return message.endsWith(WRONG_PATH) ? `${message.slice(0, -WRONG_PATH.length)} Correct the path in the settings of the Claude UI there.` : message;
}

/** An error of the Side `name`: one about Codex names the machine. Another one, or one that is no proper error, stays as it is. */
export function codexErrorOf(m: Extract<ServerMessage, { type: "error" }>, name: () => string): ServerMessage {
  if (typeof m.message !== "string" || typeof m.code !== "string") return m;
  const own = m.code === "engine_off" || m.code.startsWith("codex_");
  if (m.message.length > MESSAGE_CHARS) return own ? { ...m, message: `${name()}: ${cut(m.message, MESSAGE_CHARS)}` } : m;
  const message = there(m.message);
  return own || message !== m.message ? { ...m, message: `${name()}: ${message}` } : m;
}

const PLAIN = ["stopped", "signedOut", "apiKey", "provider", "other"] as const;
function accountOf(v: unknown): CodexAccount | undefined {
  const a = rec(v);
  if (a?.state === "chatgpt") return { state: "chatgpt", ...put("email", str(a.email)), ...put("plan", str(a.plan)) };
  const state = PLAIN.find((s) => s === a?.state);
  return state && { state };
}

/** Of the push `codex.account` and of the replies with an account. Without a field nobody knows here, so never an address or a code. */
export function accountResultOf(v: unknown): CodexAccountResult {
  const login = rec(rec(v)?.login);
  const id = str(login?.id);
  return {
    ...put("account", accountOf(rec(v)?.account)),
    ...(id !== undefined && { login: { id, ...put("ok", typeof login!.ok === "boolean" ? login!.ok : undefined), ...put("error", str(login!.error, MESSAGE_CHARS)) } }),
  };
}

/** `undefined`: not a plan usage. */
export function usageOf(v: unknown): PlanUsage | null | undefined {
  if (v === null) return null;
  const u = rec(v);
  const status = (["allowed", "allowed_warning", "rejected"] as const).find((s) => s === u?.status);
  if (!u || !status || !Array.isArray(u.windows)) return undefined;
  const windows = new Map<string, PlanUsage["windows"][number]>();
  for (const w of u.windows.slice(0, MAX_WINDOWS).map(rec)) {
    const [kind, label, percent] = [str(w?.kind), str(w?.label), num(w?.percent)];
    if (kind === undefined || label === undefined || percent === undefined) continue;
    // The page lists them by these two.
    windows.set(`${kind}:${label}`, { kind, label, percent, resetsAt: num(w!.resetsAt) ?? null, severity: str(w!.severity) ?? "", active: w!.active === true });
  }
  return { plan: str(u.plan) ?? null, windows: [...windows.values()], status, ...put("statusResetsAt", num(u.statusResetsAt)), ...put("statusLimit", str(u.statusLimit)) };
}

const STATES = ["running", "stopped", "missing", "old", "failed"] as const;
function statusOf(v: unknown): CodexStatus | undefined {
  const s = rec(v);
  const state = STATES.find((x) => x === s?.state);
  const message = str(s?.message, MESSAGE_CHARS);
  return state && { state, ...put("version", str(s!.version)), ...put("path", str(s!.path, MESSAGE_CHARS)), ...put("message", message && there(message)) };
}

/** The reply to a `codex.*` request of type `kind`; every other reply stays as it is. `undefined`: not an answer to it. */
export function codexReplyOf(kind: string, result: unknown): unknown {
  if (kind === "codex.status") return statusOf(result);
  if (kind === "codex.account" || kind === "codex.logout") return accountResultOf(result);
  if (kind !== "codex.login") return result;
  const r = rec(result);
  // A cut address or code would be a wrong one.
  if (typeof r?.loginId === "string" && typeof r.url === "string" && r.url.length <= MESSAGE_CHARS) return { loginId: r.loginId, url: r.url, ...put("code", typeof r.code === "string" && r.code.length <= FIELD_CHARS ? r.code : undefined) };
  return accountResultOf(result);
}
