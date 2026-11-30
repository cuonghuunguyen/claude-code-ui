// Status bar under the prompt box: git branch + diff, session token totals, background shells (click: the shells list). Model, context, mode and plan limits live in the prompt toolbar and titlebar.
import { isBackgroundShell } from "@claude-ui/protocol";
import { useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { GitStatus } from "@claude-ui/protocol";
import { AddonStatusContext } from "./addons.ts";
import { useT } from "./i18n.ts";
import { usePhone } from "./lib/use-narrow.ts";
import { bashShell, inlineTasksOf, isRunningInline, type Shell } from "./shells.ts";
import { inlineTaskTool } from "./tools.ts";
import { wholeParts, type SessionView } from "./store.ts";

/** 453, 241.1k, 54.4M. */
export const tokens = (n: number) => (n < 1000 ? String(n) : n < 1e6 ? `${(n / 1e3).toFixed(1)}k` : `${(n / 1e6).toFixed(1)}M`);

/** `input`: uncached input + cache writes (status line In); `uncached`, `cacheWrite`, `cost` (sum of the known turn costs; `costPartial` when some turn has none): the context breakdown. */
export type Totals = { input: number; output: number; cached: number; uncached: number; cacheWrite: number; cost?: number; costPartial?: boolean };

/** Token totals of the session's turn results; undefined before the first one (also a restored transcript, which has none). */
export function totals(v: SessionView) {
  let t: Totals | undefined;
  for (const p of wholeParts(v)) {
    if (p.type !== "turn_result") continue;
    t ??= { input: 0, output: 0, cached: 0, uncached: 0, cacheWrite: 0 };
    t.input += p.usage.inputTokens + p.usage.cacheCreationTokens;
    t.output += p.usage.outputTokens;
    t.cached += p.usage.cacheReadTokens;
    t.uncached += p.usage.inputTokens;
    t.cacheWrite += p.usage.cacheCreationTokens;
    if (p.costUsd !== undefined) t.cost = (t.cost ?? 0) + p.costUsd;
    else t.costPartial = true;
  }
  if (t?.cost === undefined) delete t?.costPartial;
  return t;
}

/** Bash calls running as background shells (run_in_background or moved there) whose task has not ended (task_notification). */
export const backgroundShells = (v: SessionView): Shell[] =>
  wholeParts(v).flatMap((p) => (p.type === "bash" && p.shell && p.status === "running" ? [bashShell(p)] : p.type === "tool_call" && p.status === "running" && isBackgroundShell(p) ? [p] : []));

/** Running Bash calls the CLI runs as a foreground task, running bash mode commands, and running foreground inline tasks: Run in background applies (GH-440, GH-485, GH-1075). */
export const foregroundShells = (v: SessionView, inline = true): Shell[] =>
  wholeParts(v).flatMap((p) => (p.type === "bash" && p.status === "running" && !p.shell ? [bashShell(p)] : p.type === "tool_call" && p.tool === "Bash" && p.status === "running" && p.shell === "foreground" ? [p] : inline && p.type === "tool_call" && inlineTaskTool(p.tool) && p.status === "running" && !(p.input as { run_in_background?: unknown } | undefined)?.run_in_background ? [p] : []));

/** Running background shells plus running background inline runs (GH-1075): the status bar's count; `inline`: how many of them are inline runs. */
export function backgroundTasks(v: SessionView, inline = inlineTasksOf(v).filter(isRunningInline).length) {
  return backgroundShells(v).length + inline;
}

// ponytail: polls git every 5s while shown; a daemon-side watcher if many tabs or big repos make it slow.
const GIT_POLL_MS = 5_000;

/** Changes of the cwd: on mount, at each session state change (turn end), and every GIT_POLL_MS for edits outside Claude. */
function useGit(git: (() => Promise<GitStatus | null>) | undefined, state: string) {
  const [status, setStatus] = useState<GitStatus | null>(null);
  // A new function each parent render (streaming) must not refetch.
  const fn = useRef(git);
  fn.current = git;
  const on = !!git;
  useEffect(() => {
    if (!on) return;
    let live = true;
    const read = () => fn.current!().then((s) => live && setStatus(s), () => {});
    read();
    const t = setInterval(() => document.visibilityState === "visible" && read(), GIT_POLL_MS);
    return () => ((live = false), clearInterval(t));
  }, [on, state]);
  return status;
}

const TRIGGER =
  "cursor-pointer rounded-md px-1 -mx-1 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring min-h-6 pointer-coarse:min-h-11";

function Field({ field, children, label, onOpen }: { field: string; children: ReactNode; label?: string; onOpen?: () => void }) {
  const id = useId();
  if (!onOpen)
    return (
      <span data-field={field} className="flex items-center">
        {children}
      </span>
    );
  return (
    <>
      {/* The visible text stays the accessible name (WCAG 2.5.3); the label only describes the click. */}
      <button type="button" data-field={field} aria-describedby={id} className={`flex items-center ${TRIGGER}`} onClick={onOpen}>
        {children}
      </button>
      <span id={id} hidden>
        {label}
      </span>
    </>
  );
}

/** `onShells`: opens the shells list (GH-442); without it the shells field is plain text. */
export function StatusBar(props: { view: SessionView; git?: () => Promise<GitStatus | null>; onShells?: () => void; /** The session's addon status entries (addon name -> text); default: the app's, by `sessionId`. */ addonStatus?: Record<string, string>; sessionId?: string }) {
  const t = useT();
  const { view } = props;
  const sum = totals(view);
  const inline = inlineTasksOf(view).filter(isRunningInline).length;
  const tasks = backgroundTasks(view, inline);
  const git = useGit(props.git, view.state);
  // Phone (below sm): one short row. The token totals are in the context ring's breakdown (GH-166).
  const phone = usePhone();
  const tokensShown = sum && !phone;
  // No field has data (outside a git repo before the first turn): no row.
  const fromApp = useContext(AddonStatusContext);
  const entries = Object.entries(props.addonStatus ?? (props.sessionId ? fromApp[props.sessionId] : undefined) ?? {});
  if (!git && !tokensShown && !tasks && !entries.length) return null;
  return (
    <div data-testid="status-bar" data-part="status-bar" className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-1 text-muted-foreground text-xs tabular-nums max-sm:flex-nowrap max-sm:overflow-hidden max-sm:whitespace-nowrap">
      {git && <Field field="branch">{git.branch}</Field>}
      {git && (
        <Field field="diff">
          (<span className="text-success">+{git.added}</span>,<span className="text-destructive">-{git.removed}</span>)
        </Field>
      )}
      {tokensShown && <Field field="in">{t("app.status.in", { tokens: tokens(sum.input) })}</Field>}
      {tokensShown && <Field field="out">{t("app.status.out", { tokens: tokens(sum.output) })}</Field>}
      {tokensShown && <Field field="cached">{t("app.status.cached", { tokens: tokens(sum.cached) })}</Field>}
      {entries.map(([name, text]) => (
        <Field key={name} field={`addon-${name}`}>
          <span className="max-w-48 truncate" title={`${name}: ${text}`} data-testid={`addon-status-${name}`}>
            {text}
          </span>
        </Field>
      ))}
      {tasks > 0 && (
        <Field field="shells" label={t(inline ? "app.status.tasksLabel" : "app.status.shellsLabel")} onOpen={props.onShells}>
          {t(inline ? "app.status.tasks" : "app.status.shells", { count: tasks })}
        </Field>
      )}
      {/* The count as one phrase; a status region outside the button keeps the button's accessible name its visible text (WCAG 2.5.3). */}
      {inline > 0 && (
        <span role="status" aria-atomic="true" className="sr-only">
          {t("app.status.tasksRunning", { count: tasks })}
        </span>
      )}
    </div>
  );
}
