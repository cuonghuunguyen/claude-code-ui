// Popup viewer targets (docs/spec.md "Session view UX"): what a card or a palette command opens.
import { planOfCall, type Part } from "@claude-ui/protocol";
import type { SessionView, ToolCall } from "./store.ts";
import { pendingPermission, sessionMemo, wholeParts } from "./store.ts";
import { editFiles } from "./tools.ts";

/** One side of a `compare` target: `label` names the version (a timeline row's title). */
export type CompareSide = { label: string; content: string };
/** `line`: first line to show (a Read's offset). `call`: the Edit/Write call whose diff shows. `compare` (Timeline): two versions of one file. */
export type ViewerTarget = { kind: "file"; path: string; line?: number } | { kind: "diff"; call: ToolCall } | { kind: "plan"; plan: string } | { kind: "changes" } | { kind: "compare"; path: string; old: CompareSide; new: CompareSide };

/** A file target opens the file dialog; every other target opens the popup viewer. */
export const isFileTarget = (t: ViewerTarget): t is Extract<ViewerTarget, { kind: "file" }> => t.kind === "file";

/** What a tool card opens; undefined: no open button (other tools, input still streaming). `plan`: an ExitPlanMode call's plan (planOfPart), else its `input.plan`. */
export function cardTarget(call: ToolCall, plan?: string): ViewerTarget | undefined {
  const i = (call.input ?? {}) as Record<string, unknown>;
  if (call.tool === "Read" && typeof i.file_path === "string" && i.file_path) return { kind: "file", path: i.file_path, line: typeof i.offset === "number" && i.offset > 1 ? i.offset : undefined };
  if ((call.tool === "Edit" || call.tool === "Write") && editFiles(call.tool, call.input)) return { kind: "diff", call };
  const p = plan || i.plan;
  if (call.tool === "ExitPlanMode" && typeof p === "string" && p) return { kind: "plan", plan: p };
  return undefined;
}

/** The plan shown for the approval request of call `toolUseId`: the CLI's own read of its plan file when the call ran (daemon: Session.planField). */
function requestPlan(parts: readonly Part[], toolUseId: string): string | undefined {
  for (let n = parts.length - 1; n >= 0; n--) {
    const p = parts[n]!;
    if (p.type !== "permission_request" || p.tool !== "ExitPlanMode" || p.toolUseId !== toolUseId) continue;
    const plan = p.plan || (p.input as { plan?: unknown } | null)?.plan;
    if (typeof plan === "string" && plan) return plan;
  }
  return undefined;
}

/**
 * The plan of the ExitPlanMode call at `parts[at]`, the one rule of the Plan pane, the plan card and the approval panel: the plan of the call's approval
 * request (the CLI read its plan file when the call ran, after an Edit of the same message), else the plan-file fold (planOfCall; a restored session has no request).
 */
function planAt(view: SessionView, parts: readonly Part[], at: number): string | undefined {
  const call = parts[at];
  if (call?.type !== "tool_call" || call.tool !== "ExitPlanMode") return undefined;
  return requestPlan(parts, call.toolUseId) ?? planOfCall(parts, at, view.planDirs);
}

const PLAN_FILE_TOOLS = new Set(["Write", "Edit", "MultiEdit"]);

/** The plans of the session (planAt over the loaded parts and aux): of every ExitPlanMode call, and the newest one that is known. */
const sessionPlans = sessionMemo({
  ids: (p) => ((p.type === "tool_call" && (p.tool === "ExitPlanMode" || PLAN_FILE_TOOLS.has(p.tool))) || (p.type === "permission_request" && p.tool === "ExitPlanMode") ? [p.id] : []),
  // Only a finished Write or Edit counts for a plan file: its streaming input is no change.
  seen: (p) => (p.type === "tool_call" && p.tool !== "ExitPlanMode" && p.status !== "done" ? undefined : p),
  dep: (view) => view.planDirs,
  compute(view): { of: Map<string, string | undefined>; latest?: { call?: ToolCall; plan: string } } {
    const parts = wholeParts(view);
    const of = new Map<string, string | undefined>();
    let latest: { call?: ToolCall; plan: string } | undefined;
    let requested: { plan: string } | undefined;
    parts.forEach((p, n) => {
      if (p.type === "tool_call" && p.tool === "ExitPlanMode") {
        const plan = planAt(view, parts, n);
        of.set(p.id, plan);
        if (plan) latest = { call: p, plan };
      }
      const plan = p.type === "permission_request" && p.tool === "ExitPlanMode" ? p.plan || (p.input as { plan?: unknown } | null)?.plan : undefined;
      if (typeof plan === "string" && plan) requested = { plan };
    });
    // The approval request carried the plan while the call did not (and no plan file Write was seen).
    return { of, latest: latest ?? requested };
  },
});

/** The plan of the ExitPlanMode call `call` in the session. */
export const planOfPart = (view: SessionView, call: ToolCall): string | undefined => (call.tool === "ExitPlanMode" ? sessionPlans(view).of.get(call.id) : undefined);

export const latestPlanCall = (view: SessionView): ToolCall | undefined => sessionPlans(view).latest?.call;

/** The newest ExitPlanMode plan of the session, undefined when none. */
export const latestPlan = (view: SessionView): string | undefined => sessionPlans(view).latest?.plan;

/** The plan approval waits for an answer. */
export const planWaiting = (view: SessionView): boolean => pendingPermission(view)?.tool === "ExitPlanMode";

/** The file path an Edit/Write call targets. */
export const callPath = (call: ToolCall) => ((call.input as { file_path?: unknown } | null)?.file_path as string | undefined) ?? "";

/** Opens the popup viewer; undefined (default) = no open buttons (Focus page, tests without a provider). */
export type OpenViewer = (t: ViewerTarget, opener?: HTMLElement | null) => void;

export type ViewerState = { target: ViewerTarget; sessionId: string; cwd: string; opener: HTMLElement | null };
