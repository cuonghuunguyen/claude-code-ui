// GH-1477: the triggers of the recommendations for features since 1.9.0. Loaded by dynamic import only, so it stays out of the entry.
import { LOCAL_SIDE, engineOf, type ScheduleListResult } from "@claude-ui/protocol";
import { getDiscussions } from "@web/discussions.ts";
import { PANE_IDS } from "@web/layout.ts";
import { isPaneRef, isStandalone, parseRef } from "@web/pane-ref.ts";
import { withoutPasteIds } from "@web/pasted-text.ts";
import { popupUsed } from "@web/popup-window.ts";
import { sideOfCwd } from "@web/project-settings.ts";
import { takeQuoted } from "@web/quote-notes.ts";
import { RULES, offer, pending, promptUse } from "@web/recommendations.ts";
import { turnText } from "@web/store.ts";
import { SCHEDULED_TAB, isAssistantCwd } from "@web/tabs.ts";
import type { App } from "./app-types.ts";

/** A shorter prompt ("continue", "yes") is no task to schedule. */
const MIN_PROMPT = 20;
const SWITCH_MS = 10 * 60_000;
/** Asks that Auto mode never decides (the app's own tools). */
const OWN_TOOL = /^mcp__(claude-ui|assistant|orchestration)__/;

/** Discuss: per session, the reply the last sent messages quoted and how many in a row. */
const runs = new Map<string, { partId: string; n: number }>();
/** Auto mode: allows in a row per session. */
const allowed = new Map<string, number>();
/** Popup window: changes between a session tab and one of its pane tabs. */
let switches: { t: number; ref: string }[] = [];

/** cyrb53: enough to tell prompts apart; the text itself is never stored. */
function hash(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** The Markdown of the turn that ends with part `partId`, as the Discuss button sends it. */
function replyOf(app: App, sessionId: string, partId: string): string {
  const view = app.conn.views[sessionId];
  const items = (view?.order ?? []).map((id) => ({ kind: "part" as const, part: view!.parts.get(id)! })).filter((x) => !x.part.parentId);
  const at = items.findIndex((x) => x.part.id === partId);
  return at < 0 ? "" : turnText(items, at).slice(0, 4000);
}

/** The daemon took a prompt of the user. */
export function prompted(app: App, s: { id: string; cwd: string }, text: string, images: string[]): void {
  const q = takeQuoted(s.id, text);
  const prev = runs.get(s.id);
  if (!q) runs.delete(s.id);
  else {
    const n = prev?.partId === q.partId ? prev.n + 1 : 1;
    runs.set(s.id, { partId: q.partId, n });
    const used = Object.values(getDiscussions()).some((l) => l.length > 0);
    if (offer("discuss", { n, used }, () => app.asides.startPointDraft(s.id, { partId: q.partId, title: q.title, reply: replyOf(app, s.id, q.partId) }))) return;
  }
  // A pasted block gets a new id each time.
  const normalized = withoutPasteIds(text).trim().replace(/\s+/g, " ").toLowerCase();
  if (images.length || normalized.length < MIN_PROMPT || normalized.startsWith("/")) return;
  const use = promptUse(hash(normalized));
  if (!pending("scheduledTasks") || !RULES.scheduledTasks.when({ ...use, available: true, tasks: 0 })) return;
  // The scheduler refuses a folder of a Side and the Assistant folder.
  if (sideOfCwd(app.conn.cwdSides, s.cwd) !== LOCAL_SIDE || isAssistantCwd(s.cwd)) return;
  void app.conn.request<ScheduleListResult>({ type: "schedule.list" }).then(
    (r) => void offer("scheduledTasks", { ...use, available: true, tasks: r.tasks.length }, () => app.ws.open(SCHEDULED_TAB)),
    () => {},
  );
}

/** A permission request of `tool` was answered. */
export function approved(app: App, sessionId: string, tool: string, decision: string): void {
  if (decision === "deny") return void allowed.delete(sessionId);
  if (OWN_TOOL.test(tool)) return;
  const info = app.ws.sessionOf(sessionId);
  const item = app.conn.list.find((x) => x.id === sessionId);
  if (!info || engineOf(info) !== "opencode" || item?.coordinatorId || item?.assistant) return;
  const n = (allowed.get(sessionId) ?? 0) + 1;
  allowed.set(sessionId, n);
  const view = app.conn.views[sessionId];
  const mode = view?.permissionMode ?? info.permissionMode;
  const model = view?.model ?? info.model;
  const available = ["default", "acceptEdits", "config"].includes(mode) && app.send.modesFor("opencode", model, info.cwd).includes("auto");
  // Not the Default permission mode setting: that one is Claude's.
  const used = app.conn.list.some((x) => engineOf(x) === "opencode" && x.permissionMode === "auto");
  offer("openCodeAuto", { n, available, used }, () => void app.send.configure({ type: "session.setPermissionMode", sessionId, mode: "auto" }));
}

/** The active main tab changed from `from` to `to`. */
export function switched(app: App, from: string, to: string): void {
  const [ref, id] = isPaneRef(from) ? [from, to] : [to, from];
  if (isPaneRef(id) || parseRef(ref)?.owner !== id || isStandalone(ref) || app.split.splitShown) return;
  const now = Date.now();
  switches = [...switches.filter((x) => now - x.t <= SWITCH_MS), { t: now, ref }];
  const n = switches.filter((x) => x.ref === ref).length;
  if (!app.ws.tabs.includes(ref) || app.popups.isPopped(ref)) return;
  const used = popupUsed() || PANE_IDS.some((p) => app.panels.homeOf(p) === "popup");
  offer("popupWindow", { n, wide: app.popups.supported && app.ws.lg, used }, () => void app.popups.open(ref));
}

/** Test seam. */
export const resetForTests = () => {
  runs.clear();
  allowed.clear();
  switches = [];
};
