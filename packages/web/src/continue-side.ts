// Continue on another Side (docs/spec.md "Continue on another Side"): pure rules of the dialog: Side choices, project matching, the checkout plan, the handoff turn, paths.
import { CONTINUED_MARKER, HANDOFF_TAG, continuedOf, type Engine, type Label, type Part, type PermissionMode, type SideInfo, type Worktree } from "@claude-ui/protocol";

export { continuedOf };
/** The headings of a handoff (the daemon's prompt asks for them in this order). */
export const HANDOFF_SECTIONS = ["Goal", "Done", "Left", "Decisions", "Open questions", "Files and commands", "How to verify"] as const;

export type SideChoice = { id: string; label: string; state: SideInfo["state"]; ready: boolean; why?: string };
/** Every Side except the source Side, ready ones first (list order kept inside each group); a Side that is not ready says why. */
export function sideChoices(sides: SideInfo[], sourceSide: string, labels: Record<string, Label>): SideChoice[] {
  const rows = sides
    .filter((s) => s.id !== sourceSide)
    .map((s): SideChoice => {
      const ready = s.state === "ready";
      const why = ready ? undefined : s.update ? "Needs an update" : s.state === "error" ? `Error: ${s.message ?? "unknown"}` : s.state === "starting" ? "Starting" : s.state === "reconnecting" ? "Reconnecting" : "Not running";
      return { id: s.id, label: labels[s.id]?.name?.trim() || s.label, state: s.state, ready, ...(why && { why }) };
    });
  return [...rows.filter((r) => r.ready), ...rows.filter((r) => !r.ready)];
}

export type ProjectMatch = { cwd: string; by: "origin" | "label"; worktrees: Worktree[] };
const norm = (s: string | undefined) => s?.trim().toLowerCase() || undefined;
/** The projects on `side` that are the source project: the same origin, else the same Label name. Never by folder name. Sorted by cwd. */
export function matchProjects(o: { side: string; sourceCwd: string; projects: string[]; cwdSides: Record<string, string>; origins: Record<string, string>; labels: Record<string, Label>; worktrees: Record<string, Worktree[]> }): ProjectMatch[] {
  const there = o.projects.filter((p) => p !== o.sourceCwd && o.cwdSides[p] === o.side).sort();
  const origin = o.origins[o.sourceCwd];
  const by = (kind: ProjectMatch["by"], list: string[]): ProjectMatch[] => list.map((cwd) => ({ cwd, by: kind, worktrees: o.worktrees[cwd] ?? [] }));
  if (origin) {
    const hit = there.filter((p) => o.origins[p] === origin);
    if (hit.length) return by("origin", hit);
  }
  const name = norm(o.labels[o.sourceCwd]?.name);
  return name ? by("label", there.filter((p) => norm(o.labels[p]?.name) === name)) : [];
}

export type CheckoutPlan = { kind: "use"; cwd: string } | { kind: "switch"; cwd: string; ref: string } | { kind: "worktree"; cwd: string; checkout: string } | { kind: "stop"; why: string };
/**
 * Where the new session works on `branch`: a worktree already on it, the main checkout when it is clean and has no live session, else a new worktree.
 * `mainBranch`: the branch checked out in the main checkout. `diverged`: the local branch has commits that are not on the remote.
 */
export function checkoutPlan(o: { project: string; branch: string; remote: string; mainBranch?: string; mainClean: boolean; mainBusy: boolean; worktrees: Worktree[]; localExists: boolean; localBehindOnly?: boolean; diverged: boolean }): CheckoutPlan {
  const ref = o.localExists ? `refs/heads/${o.branch}` : `refs/remotes/${o.remote}/${o.branch}`;
  if (o.diverged) return { kind: "stop", why: `Branch ${o.branch} has commits that are not on ${o.remote}` };
  const there = o.worktrees.find((w) => !w.main && w.branch === o.branch && !w.detached);
  if (there) return { kind: "use", cwd: there.path };
  if (o.mainBranch === o.branch) return o.mainClean ? { kind: "use", cwd: o.project } : { kind: "stop", why: `${o.project} has uncommitted changes` };
  if (o.mainClean && !o.mainBusy) return { kind: "switch", cwd: o.project, ref };
  return { kind: "worktree", cwd: o.project, checkout: ref };
}

/** The modes offered for the picked engine and model: the engine's list, plus the source session's own mode when the pick is the session's own engine and model (a mode such as Auto follows the model, the list is for the default one). */
export function modesFor(offer: Offer, engine: Engine, model: string, source: { engine: Engine; model: string; mode: PermissionMode }): PermissionMode[] {
  const list = [...(offer.find((o) => o.engine === engine)?.permissionModes ?? [])];
  return engine === source.engine && model === source.model && !list.includes(source.mode) && offer.some((o) => o.engine === engine) ? [...list, source.mode] : list;
}
type Offer = { engine: Engine; permissionModes: readonly PermissionMode[] }[];
/**
 * The engine, model and permission mode the dialog shows: `current` (what the user picked) while the target still offers it, else the source session's value, else the first offered.
 * A changed engine re-picks model and mode from the source/first.
 */
export function pickTarget(offer: Offer, modelsOf: (engine: Engine) => string[], source: { engine: Engine; model: string; mode: PermissionMode }, current?: { engine: Engine; model: string; mode: PermissionMode }): { engine: Engine; model: string; mode: PermissionMode } {
  const first = offer[0];
  const engine = [current?.engine, source.engine].find((e) => e && offer.some((o) => o.engine === e)) ?? first?.engine ?? source.engine;
  const same = current?.engine === engine;
  const models = modelsOf(engine);
  const model = [same ? current?.model : undefined, source.model].find((m) => m && models.includes(m)) ?? models[0] ?? "default";
  const modes = modesFor(offer, engine, model, source);
  const mode = [same ? current?.mode : undefined, source.mode].find((m) => m && modes.includes(m)) ?? modes[0] ?? source.mode;
  return { engine, model, mode };
}

/** The headings of HANDOFF_SECTIONS that the text lacks (a `## ` line). */
export function handoffMissing(text: string): string[] {
  const have = new Set(text.split(/\r?\n/).map((l) => /^#{1,6}\s+(.*?)\s*$/.exec(l)?.[1]?.toLowerCase()).filter(Boolean));
  return HANDOFF_SECTIONS.filter((h) => !have.has(h.toLowerCase()));
}

/** The handoff turn `id` in the session's parts: tagged prompt, the last assistant text, ended by the result (mirror of the daemon's followTurn). */
export function handoffOf(parts: Part[], id: string): { state: "queued" | "running" | "done" | "failed"; text?: string; why?: string } {
  const at = parts.findIndex((p) => p.type === "user_text" && HANDOFF_TAG.exec(p.text.split("\n")[0] ?? "")?.[1] === id);
  if (at < 0) return { state: "queued" };
  let text: string | undefined;
  for (const p of parts.slice(at + 1)) {
    if (p.type === "user_text") return { state: "failed", why: "Another message arrived during the handoff" };
    if (p.type === "assistant_text") text = p.text;
    else if (p.type === "turn_interrupted") return { state: "failed", why: "The handoff turn was stopped" };
    else if (p.type === "turn_result") return p.isError ? { state: "failed", why: "The handoff turn failed" } : text?.trim() ? { state: "done", text } : { state: "failed", why: "The handoff is empty" };
    else if (p.type === "session_state" && (p.state === "error" || p.state === "closed")) return { state: "failed", why: p.state === "error" ? "The session stopped with an error" : "The session closed" };
  }
  return { state: "running", ...(text && { text }) };
}

/** The first message of the new session: the marker line, the handoff and where the copy of it lies. */
export function firstPrompt(o: { sourceId: string; side: string; handoff: string; handoffPath?: string }): string {
  return `${CONTINUED_MARKER} source=${o.sourceId} side=${o.side}\n${o.handoff}${o.handoffPath ? `\n\nThe handoff is also saved at ${o.handoffPath}.` : ""}`;
}

// The file name may hold spaces when it ends in an extension ("Screenshot 1.png"); else it ends at the first space.
const UPLOAD_PATH = /(?:[A-Za-z]:)?[\\/][^\s"'`<>|*?]*?[\\/]uploads[\\/][0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[\\/]u-[A-Za-z0-9]+[\\/][^\\/\n"'`<>|*?]+?\.[A-Za-z0-9]{1,10}(?![A-Za-z0-9])/g;
/** Absolute paths in an upload folder of a session (`…/uploads/<uuid>/u-xxxx/<file>`, either slash) the text names, once each, in order. */
export function uploadPaths(text: string): string[] {
  return [...new Set((text.match(UPLOAD_PATH) ?? []).map((p) => p.replace(/[.,;:)\]}]+$/, "")))];
}
/** `text` with every key of `map` replaced by its value. */
export function rewritePaths(text: string, map: Record<string, string>): string {
  return Object.keys(map).sort((a, b) => b.length - a.length).reduce((t, k) => t.split(k).join(map[k]!), text);
}
