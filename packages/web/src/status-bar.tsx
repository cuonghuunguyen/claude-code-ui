// Status bar under the prompt box: git branch + diff, session token totals, background shells (click: the shells list). Model, context, mode and plan limits live in the prompt toolbar and titlebar.
import { isBackgroundShell } from "@claude-ui/protocol";
import { useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { GitStatus } from "@claude-ui/protocol";
import { AddonStatusContext } from "./addons-react.ts";
import { useT } from "./i18n-react.ts";
import { usePhone } from "./lib/use-narrow.ts";
import { bashShell, inlineTasksOf, isRunningInline, type Shell } from "./shells.ts";
import { inlineTaskTool } from "./tools.ts";
import { wholeParts, type SessionView } from "./store.ts";

import { backgroundTasks, totals, tokens } from "./status-totals.ts";
export { backgroundShells, backgroundTasks, foregroundShells, tokens, totals } from "./status-totals.ts";
export type { Totals } from "./status-totals.ts";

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
