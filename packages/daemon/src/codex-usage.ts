// The limits of the Codex login for the plan meter (docs/spec.md "Codex engine", "Plan usage"). They belong to one login: a change of it drops them before
// anything is read again, and nothing that Codex says about the login before counts after it. Never starts Codex.
import type { CodexAccount, PlanUsage, PlanWindow } from "@claude-ui/protocol";
import type { CodexServer } from "./codex-server.ts";
import { MAX_TIMER_MS, RESET_GRACE_MS } from "./plan-usage.ts";

type Window = { usedPercent?: number | null; windowDurationMins?: number | null; /** Epoch seconds. */ resetsAt?: number | null } | null;
/** Codex's `RateLimitSnapshot`, as far as it is read. */
export type CodexLimits = { limitId?: string | null; planType?: string | null; primary?: Window; secondary?: Window; rateLimitReachedType?: string | null };

const READ_EVERY_MS = 60_000;
const HOUR = 60;
const DAY = 24 * HOUR;

/** A sparse update: an absent or null value is not known, so it clears nothing. */
export function merge<T extends object>(old: T, update: object | null | undefined): T {
  const out = { ...old } as Record<string, unknown>;
  for (const [k, v] of Object.entries(update ?? {}))
    if (v !== null && v !== undefined) out[k] = typeof v === "object" ? merge((out[k] ?? {}) as object, v) : v;
  return out as T;
}

function labelOf(mins: number | null | undefined) {
  if (!mins) return "Usage limit";
  return mins <= DAY ? `${Math.max(1, Math.round(mins / HOUR))}-hour limit` : `${Math.round(mins / DAY)}-day limit`;
}

/** Null: Codex names no limit. */
export function toPlanUsage(s: CodexLimits, now = Date.now()): PlanUsage | null {
  const windows: (PlanWindow & { reset: number | null })[] = [];
  let passed = false;
  for (const slot of ["primary", "secondary"] as const) {
    const w = s[slot];
    if (!w || !Number.isFinite(w.usedPercent)) continue;
    const mins = w.windowDurationMins;
    // The web finds the ring of the settings by these two kinds; a second one of the same kind must stay apart.
    const named = !mins ? undefined : mins <= DAY ? { kind: "session", label: "Current session" } : mins === 7 * DAY ? { kind: "weekly_all", label: "Current week" } : undefined;
    const name = named && !windows.some((x) => x.kind === named.kind) ? named : { kind: `codex_${slot}`, label: labelOf(mins) };
    const reset = Number.isFinite(w.resetsAt) ? w.resetsAt! * 1000 : null;
    const over = reset !== null && reset <= now;
    passed ||= over;
    windows.push({ ...name, percent: over ? 0 : Math.round(w.usedPercent!), resetsAt: over ? null : reset, severity: "normal", active: false, reset });
  }
  const full = windows.filter((w) => w.percent >= 100).sort((a, b) => (b.resetsAt ?? Infinity) - (a.resetsAt ?? Infinity))[0];
  const rejected = !!full || (!!s.rateLimitReachedType && !passed);
  if (!windows.length && !rejected) return null;
  const head = windows.find((w) => w.kind === "session") ?? windows[0];
  return {
    plan: s.planType?.replaceAll("_", " ") || null,
    windows: windows.map(({ reset: _, ...w }) => ({ ...w, active: w.kind === head!.kind })),
    status: rejected ? "rejected" : "allowed",
    ...(full && { statusLimit: full.label, ...(full.resetsAt && { statusResetsAt: full.resetsAt }) }),
  };
}

/** `accountOf`: the login of the running Codex. `emit`: the limits changed; null = none to show. */
export function createCodexUsage(server: CodexServer, accountOf: () => Promise<CodexAccount | undefined>, emit: (usage: PlanUsage | null) => void) {
  let limits: CodexLimits | undefined;
  /** The login the limits are of, as text. */
  let owner: string | undefined;
  /** Bumped when the login can be another: an answer of before counts for nothing. */
  let gen = 0;
  let reading = false;
  let readAt = -Infinity;
  let told = "null";
  let timer: NodeJS.Timeout | undefined;
  /** Threads with a turn, and those whose turn began before the login changed: Codex can still report the limits of the old one for them. */
  const running = new Set<string>();
  const old = new Set<string>();

  const current = () => (limits ? toPlanUsage(limits) : null);

  function show() {
    const usage = current();
    const text = JSON.stringify(usage);
    if (text !== told) {
      told = text;
      emit(usage);
    }
    clearTimeout(timer);
    const next = Math.min(...(usage?.windows ?? []).flatMap((w) => w.resetsAt ?? []));
    if (next === Infinity) return;
    // A later reset than the longest timer is armed again when it fires. Codex says nothing while no turn runs, so the reset is read.
    const wait = next - Date.now() + RESET_GRACE_MS;
    timer = setTimeout(() => {
      show();
      if (wait > MAX_TIMER_MS) return;
      readAt = -Infinity;
      refresh();
    }, Math.min(wait, MAX_TIMER_MS)).unref();
  }

  function drop() {
    gen++;
    limits = owner = undefined;
    reading = false;
    readAt = -Infinity;
    for (const id of running) old.add(id);
    show();
  }

  /** The login that Codex named, wherever it was asked for. */
  function account(a: CodexAccount) {
    const text = JSON.stringify(a);
    if (owner !== undefined && owner !== text) drop();
    owner = text;
    if (a.state === "chatgpt") refresh();
  }

  /** Reads the limits of a running Codex, at most once a minute and one at a time. A failed read keeps what is shown. */
  function refresh() {
    if (reading || !server.running() || Date.now() - readAt < READ_EVERY_MS) return;
    reading = true;
    readAt = Date.now();
    const of = gen;
    void (async () => {
      const a = await accountOf();
      if (of !== gen || !a) return;
      account(a);
      // Another login than before: the read that it started goes on.
      if (of !== gen || a.state !== "chatgpt") return;
      const r = await server.request<{ rateLimits?: CodexLimits }>("account/rateLimits/read", { excludeResetCreditDetails: true });
      if (of !== gen || !r?.rateLimits) return;
      limits = r.rateLimits;
      show();
    })()
      .catch((err: Error) => of === gen && console.error("reading the Codex limits failed:", err.message))
      .finally(() => of === gen && (reading = false));
  }

  server.onUp(refresh);
  server.onEnd(() => {
    running.clear();
    drop();
    old.clear();
  });
  server.onGlobal("account/login/completed", (p) => p.success && drop());
  server.onGlobal("account/updated", () => (drop(), refresh()));
  server.onGlobal("account/rateLimits/updated", ({ rateLimits: update }) => {
    // A read names the login, so the numbers are at most a minute late, also when the end of an old turn is never told.
    if (old.size) return refresh();
    if (!limits || !update || (update.limitId && limits.limitId && update.limitId !== limits.limitId)) return;
    limits = merge(limits, update);
    show();
  });
  /** An interrupted subagent, or a closed thread, can end without `turn/completed`. */
  const ended = (threadId: string) => (running.delete(threadId), old.delete(threadId));
  server.onGlobal("thread/status/changed", (p) => p.status?.type !== "active" && ended(p.threadId));
  for (const method of ["thread/closed", "thread/deleted"]) server.onGlobal(method, (p) => ended(p.threadId));
  server.onGlobal("turn/started", (p) => (running.add(p.threadId), old.delete(p.threadId)));
  server.onGlobal("turn/completed", (p) => (ended(p.threadId), refresh()));

  return { account, current, refresh };
}
