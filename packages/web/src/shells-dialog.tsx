// Shells list (GH-442, Claude Code /tasks): the session's background shells; one shell's output (live while it runs) and Kill.
import { useEffect, useRef, useState } from "react";
import { ArrowLeftIcon, SquareIcon } from "lucide-react";
import type { Engine, ShellOutputResult } from "@claude-ui/protocol";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { duration, useNow } from "./agents.tsx";
import { Banner, ConfigDialog } from "./config-dialog.tsx";
import { useT } from "./i18n-react.ts";
import { ConfirmDialog } from "./session-actions.tsx";
import { ENGINE_NAME } from "./engine-tag.tsx";
import { inlineStatus, inlineTasksOf, isRunningInline, isRunningShell, shellStatus, shellInput, shellsOf, type InlineTask, type Shell } from "./shells.ts";
import { runMeta } from "./run-card.tsx";
import type { SessionView } from "./store.ts";
import { ToolBody } from "./tool-card.tsx";

// shortcut: polls the output file every second while shown; a daemon file watch if many viewers make it heavy.
const SHELL_POLL_MS = 1000;

const ROW = "flex w-full cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11";

const label = (c: Shell) => shellInput(c).description || shellInput(c).command || "Bash";
const runTime = (c: Shell, now: number) => (c.startedAt === undefined ? undefined : duration((c.endedAt ?? now) - c.startedAt));
const inlineTime = (t: InlineTask) => (t.out?.durationMs !== undefined ? duration(t.out.durationMs) : undefined);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Output({ call, output }: { call: Shell; output: (toolUseId: string) => Promise<ShellOutputResult> }) {
  const tr = useT();
  const running = isRunningShell(call);
  const [out, setOut] = useState<ShellOutputResult>();
  const [error, setError] = useState<string>();
  const ask = useRef(output);
  ask.current = output;
  // An older answer must not replace a newer one.
  const sent = useRef(0);
  const shown = useRef(0);
  useEffect(() => {
    const read = () => {
      const n = ++sent.current;
      ask.current(call.toolUseId).then(
        (r) => n > shown.current && ((shown.current = n), setError(undefined), setOut(r)),
        (e) => n > shown.current && ((shown.current = n), setError(message(e))),
      );
    };
    read();
    // While it runs: every second; the effect runs once more when it ends (the final read).
    if (!running) return;
    const t = setInterval(read, SHELL_POLL_MS);
    return () => clearInterval(t);
  }, [call.toolUseId, running]);
  return (
    <>
      {error && <Banner kind="error">{tr("files.shell.outputUnavailable", { error })}</Banner>}
      {!out && !error && <Skeleton className="h-16 w-full" />}
      {out && (
        <div data-testid="shell-output" className="space-y-1">
          {out.truncated && <p className="text-muted-foreground text-xs">{tr("files.shell.truncated")}</p>}
          <ToolBody call={call} result={{ type: "tool_result", id: `${call.id}:result`, toolUseId: call.toolUseId, output: out.output, isError: call.status === "error" }} tail />
        </div>
      )}
    </>
  );
}

/** One background inline run: the row shows it in the conversation, Stop (running only) asks first. */
function InlineRow({ task, engine, stop, show }: { task: InlineTask; /** Who is told of a stopped run (GH-1099). */ engine: Engine; stop?: (toolUseId: string) => Promise<unknown>; show?: (toolUseId: string) => void }) {
  const tr = useT();
  const [confirm, setConfirm] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string>();
  // The run this dialog stopped: the model gets no turn for it, it is told with the next message.
  const [told, setTold] = useState(false);
  const running = isRunningInline(task);
  // Stopping ends when the run leaves running (the daemon's final result) or the request fails.
  useEffect(() => {
    if (!running) setStopping(false);
  }, [running]);
  const { out } = task;
  const meta = runMeta({ model: out?.model, turns: out?.turns !== undefined ? { used: out.turns } : undefined, usage: out?.tokens });
  const time = inlineTime(task);
  const title = task.title || tr("session.run.inlineTask");
  return (
    <li data-testid="inline-row" data-status={task.status} className="flex flex-col">
      <div className="flex items-center gap-1">
        <button type="button" data-testid="inline-show" className={`${ROW} min-w-0 flex-1`} onClick={() => show?.(task.call.toolUseId)}>
          <span className="flex min-w-0 flex-1 flex-col text-sm">
            <span data-testid="inline-title" className="[overflow-wrap:anywhere] max-md:line-clamp-3 md:truncate">
              {title}
            </span>
            <span className="text-muted-foreground text-xs">{inlineStatus(task.status)}</span>
            {meta && <span className="text-muted-foreground text-xs tabular-nums [overflow-wrap:anywhere]">{meta}</span>}
          </span>
          {time && <span className="shrink-0 text-muted-foreground text-xs tabular-nums">{time}</span>}
        </button>
        {running && stop && (
          <button
            type="button"
            data-testid="inline-stop"
            aria-label={tr("files.inline.stop") + ": " + title}
            title={tr("files.inline.stop")}
            disabled={stopping}
            className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50 max-md:size-11 pointer-coarse:size-11"
            onClick={() => setConfirm(true)}
          >
            <SquareIcon aria-hidden className="size-3.5" />
          </button>
        )}
      </div>
      {!running && told && (
        <span data-testid="inline-told" className="px-2 pb-1 text-muted-foreground text-xs">
          {tr("files.inline.told", { engine: ENGINE_NAME[engine] })}
        </span>
      )}
      {error && <Banner kind="error">{tr("files.inline.stopFailed", { error })}</Banner>}
      {stop && (
        <ConfirmDialog
          open={confirm}
          title={tr("files.inline.stopTitle")}
          description={tr("files.inline.stopBody", { title, engine: ENGINE_NAME[engine] })}
          confirm={tr("files.inline.stop")}
          destructive
          testId="inline-stop"
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false);
            setStopping(true);
            setError(undefined);
            stop(task.call.toolUseId).then(() => setTold(true), (e) => (setStopping(false), setError(message(e))));
          }}
        />
      )}
    </li>
  );
}

export function ShellsDialog({
  open,
  view,
  output,
  kill,
  stopRun,
  showRun,
  onClose,
  engine = "claude",
}: {
  open: boolean;
  view?: SessionView;
  /** The session's engine: who is told of a stopped inline run (GH-1099). */
  engine?: Engine;
  onClose: () => void;
  output: (toolUseId: string) => Promise<ShellOutputResult>;
  kill: (toolUseId: string) => Promise<unknown>;
  /** Stops a background inline run (`session.stopSubagent`); without it a run has no Stop. */
  stopRun?: (toolUseId: string) => Promise<unknown>;
  /** Row click: the conversation shows the run's card. */
  showRun?: (toolUseId: string) => void;
}) {
  const tr = useT();
  const [selected, setSelected] = useState<string>();
  const [confirm, setConfirm] = useState(false);
  const [killing, setKilling] = useState(false);
  const [killError, setKillError] = useState<string>();
  // The shells this dialog killed: the CLI starts no turn for a killed shell, Claude is told with the next message.
  const [told, setTold] = useState<string[]>([]);
  const shells = view ? shellsOf(view) : [];
  const inline = view ? inlineTasksOf(view) : [];
  const call = shells.find((c) => c.toolUseId === selected);
  const now = useNow(open && shells.some(isRunningShell));
  useEffect(() => {
    if (open) return;
    setSelected(undefined);
    setConfirm(false);
  }, [open]);
  const running = !!call && isRunningShell(call);
  // Killing ends when the part leaves running (the CLI's notification) or the request fails.
  useEffect(() => {
    if (!running) setKilling(false);
  }, [running]);
  const select = (id?: string) => (setSelected(id), setKilling(false), setKillError(undefined));
  return (
    <ConfigDialog title={tr("files.shell.title")} open={open} onClose={onClose} testId="shells-dialog">
      {!call && !shells.length && !inline.length && (
        <p data-testid="shells-empty" className="text-muted-foreground text-sm">
          {tr("files.shell.empty")}
        </p>
      )}
      {!call && shells.length > 0 && inline.length > 0 && <h3 className="px-2 pt-1 font-medium text-muted-foreground text-xs">{tr("files.shell.sectionShells")}</h3>}
      {!call && shells.length > 0 && (
        <ul className="flex flex-col gap-0.5">
          {shells.map((c) => {
            const { command, description } = shellInput(c);
            const time = runTime(c, now);
            return (
              <li key={c.id}>
                <button type="button" data-testid="shell-row" data-status={c.status} className={ROW} onClick={() => select(c.toolUseId)}>
                  <span className="flex min-w-0 flex-1 flex-col text-sm" title={command}>
                    <span className="truncate">{label(c)}</span>
                    {description && <code className="truncate text-muted-foreground text-xs">{command}</code>}
                    <span className="text-muted-foreground text-xs">
                      {shellStatus(c.status)}
                      {c.exitCode !== undefined && ` · ${tr("files.shell.exit", { code: c.exitCode })}`}
                    </span>
                  </span>
                  {time && <span className="shrink-0 text-muted-foreground text-xs tabular-nums">{time}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!call && inline.length > 0 && (
        <section className="flex flex-col gap-1">
          <h3 className="px-2 pt-1 font-medium text-muted-foreground text-xs">{tr("files.inline.section")}</h3>
          <ul className="flex flex-col gap-0.5">
            {inline.map((task) => (
              <InlineRow key={task.call.id} task={task} engine={engine} stop={stopRun} show={showRun} />
            ))}
          </ul>
        </section>
      )}
      {selected && !call && (
        <>
          <Button variant="ghost" onClick={() => select(undefined)}>
            {tr("files.shell.back")}
          </Button>
          <p className="text-muted-foreground text-sm">{tr("files.shell.gone")}</p>
        </>
      )}
      {call && (
        <>
          <div className="flex items-center gap-2">
            <button type="button" aria-label={tr("files.shell.back")} className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:size-11" onClick={() => select(undefined)}>
              <ArrowLeftIcon aria-hidden className="size-4" />
            </button>
            <span className="min-w-0 flex-1 truncate font-medium text-sm">{label(call)}</span>
            {running && (
              <Button variant="destructive" data-testid="shell-kill" disabled={killing} className="max-md:h-11" onClick={() => setConfirm(true)}>
                {killing ? tr("files.shell.killing") : tr("files.shell.kill")}
              </Button>
            )}
          </div>
          <div data-testid="shell-meta" className="text-muted-foreground text-xs tabular-nums">
            {shellStatus(call.status)}
            {call.exitCode !== undefined && ` · ${tr("files.shell.exitCode", { code: call.exitCode })}`}
            {runTime(call, now) && ` · ${runTime(call, now)}`}
            {!running && told.includes(call.toolUseId) && (
              <span data-testid="shell-told" className="block">
                {tr("files.shell.told")}
              </span>
            )}
          </div>
          {killError && <Banner kind="error">{tr("files.shell.killFailed", { error: killError })}</Banner>}
          {call.text !== undefined ? (
            // A bash mode shell: the card's own output, live through the part (no file read).
            <div data-testid="shell-output">
              <ToolBody call={call} result={call.text ? { type: "tool_result", id: `${call.id}:result`, toolUseId: call.toolUseId, output: call.text, isError: call.status === "error" } : undefined} tail />
            </div>
          ) : (
            <Output call={call} output={output} />
          )}
          <ConfirmDialog
            open={confirm}
            title={tr("files.shell.killTitle")}
            description={tr("files.shell.killBody", { command: shellInput(call).command ?? "" })}
            confirm={tr("files.shell.kill")}
            destructive
            testId="shell-kill"
            onCancel={() => setConfirm(false)}
            onConfirm={() => {
              setConfirm(false);
              setKilling(true);
              setKillError(undefined);
              kill(call.toolUseId).then(() => setTold((t) => [...t, call.toolUseId]), (e) => (setKilling(false), setKillError(message(e))));
            }}
          />
        </>
      )}
    </ConfigDialog>
  );
}
