// Run card (docs/spec.md "Inline tasks (GH-734)"): one collapsible card for a nested agent run, shared by inline tasks and later Fork runs (GH-718).
// Header: status, label, summary, `model · turns · tokens`, Stop while running. Body: a collapsed "N steps" disclosure (the run's child parts), the result, the changed files.
import type { ToolStatus } from "@claude-ui/protocol";
import type { ToolUIPart } from "ai";
import { LayersIcon, SquareArrowOutUpRightIcon, SquareIcon } from "lucide-react";
import { createContext, use, useState, type ReactNode } from "react";
import { ToolChevron, ToolContent, ToolHeader, Tool } from "@/components/ai-elements/tool";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { tokens } from "./status-bar.tsx";
import { InlineStepContext } from "./viewer-react.ts";
import { inlineTaskResult, inlineTaskSummary, inlineTokens, type InlineTokens } from "./tools.ts";
import { MessageResponse } from "@/components/ai-elements/message";
import type { Part } from "@claude-ui/protocol";
import type { ToolCall } from "./store.ts";
import { t as tr } from "./i18n.ts";
import { useT } from "./i18n-react.ts";
import { BackgroundButton, useExpanded } from "./tool-card.tsx";
import { BackgroundShellContext, InlineMoveContext, SessionEngineContext } from "./viewer-react.ts";
import { ENGINE_NAME } from "./engine-tag.tsx";
import { ConfirmDialog } from "./session-actions.tsx";
import { duration } from "./agents.tsx";

const STATE: Record<ToolStatus, ToolUIPart["state"]> = {
  pending: "input-streaming",
  running: "input-available",
  done: "output-available",
  error: "output-error",
  denied: "output-denied",
  stopped: "output-denied",
};

export type RunCardProps = {
  /** Expand-state key; the tool call id. */
  id: string;
  /** Card title: "Inline task", later "Fork". */
  label: string;
  /** One line after the label (truncated). */
  summary: string;
  status: ToolStatus;
  model?: string;
  usage?: InlineTokens;
  /** Run time, last in the meta (`3m 05s`). */
  elapsed?: string;
  turns?: { used: number; max?: number };
  filesChanged?: string[];
  /** Shown in the body below the steps (the result text, notes). */
  result?: ReactNode;
  /** The run's child timeline. */
  steps: ReactNode;
  stepCount: number;
  /** False: the run has no child parts although it ended (daemon restart): the steps section says so. Default true. */
  stepsKept?: boolean;
  /** Stop button while the run is pending or running; a rejection shows as an alert. */
  onCancel?: () => void | Promise<unknown>;
  /** A step waits for a permission answer: card and steps are held open. */
  awaiting?: boolean;
  /** Started with run_in_background (GH-1075): a Background badge in the header while it runs, and Stop asks first. */
  background?: boolean;
  /** Move to background (GH-1075): the Run in background button while the run is a foreground run; a rejection shows as an alert. */
  onBackground?: () => Promise<unknown>;
  /** Opens the run's subagent view (Open button right of the header, as on a subagent group). */
  onOpen?: () => void;
};

const FOCUS = "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-info";

/** `model · 3/10 turns · 2.0k tokens`, what is known. */
export function runMeta({ model, turns, usage, elapsed }: Pick<RunCardProps, "model" | "turns" | "usage" | "elapsed">): string {
  return [
    model,
    turns && (turns.max ? tr("session.run.turnsOf", { used: turns.used, max: turns.max }) : tr("session.run.turns", { count: turns.used })),
    usage && tr("session.run.tokens", { count: tokens(inlineTokens(usage)) }),
    elapsed,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function RunCard({ id, label, summary, status, model, usage, elapsed, turns, filesChanged = [], result, steps, stepCount, stepsKept = true, onCancel, awaiting, onOpen, background, onBackground }: RunCardProps) {
  const t = useT();
  const engine = ENGINE_NAME[use(SessionEngineContext)];
  const meta = runMeta({ model, turns, usage, elapsed });
  const active = status === "running" || status === "pending";
  const [stop, setStop] = useState<{ pending: boolean; error?: string }>();
  const [confirm, setConfirm] = useState(false);
  const [moving, setMoving] = useState<{ error?: string }>();
  const stepsOpen = useExpanded(`${id}:steps`, awaiting);
  const lost = stepCount === 0 && !stepsKept;
  const doStop = () => {
    setStop({ pending: true });
    Promise.resolve(onCancel!()).then(
      () => setStop(undefined),
      (e: Error) => setStop({ pending: false, error: e.message }),
    );
  };
  return (
    <Tool data-testid="run-card" data-run-id={id} data-status={status} className="min-w-0" {...useExpanded(id, awaiting)}>
      <div className="flex items-center gap-1">
        <ToolHeader
          type="dynamic-tool"
          toolName={label}
          state={awaiting ? "approval-requested" : STATE[status]}
          statusLabel={awaiting ? undefined : status === "stopped" ? t("session.toolCard.stopped") : undefined}
          summary={summary}
          meta={meta && <span data-testid="run-meta" className="text-muted-foreground text-xs tabular-nums max-md:hidden">{meta}</span>}
          className="min-w-0 flex-1"
        />
        {background && (
          <span data-testid="run-background" className="flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-muted-foreground text-xs">
            <LayersIcon aria-hidden className="size-3" />
            {t("session.run.background")}
          </span>
        )}
        {active && onBackground && (
          <BackgroundButton
            pending={!!moving && !moving.error}
            onClick={() => {
              setMoving({});
              onBackground().catch((e: Error) => setMoving({ error: e.message }));
            }}
          />
        )}
        {active && onCancel && (
          <button
            type="button"
            data-testid="run-stop"
            aria-label={t("session.run.stop", { label, summary })}
            title={t("session.run.stop", { label, summary })}
            disabled={stop?.pending}
            className={cn("flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:cursor-default disabled:opacity-50 max-md:size-11 pointer-coarse:size-11", FOCUS)}
            onClick={background ? () => setConfirm(true) : doStop}
          >
            <SquareIcon aria-hidden className="size-3.5" />
          </button>
        )}
        {onOpen && (
          <button
            type="button"
            data-testid="run-open"
            aria-label={t("session.toolCard.openSubagentLabel", { description: summary })}
            title={t("session.toolCard.openSubagent")}
            className={cn("flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground max-md:size-11 pointer-coarse:size-11", FOCUS)}
            onClick={onOpen}
          >
            <SquareArrowOutUpRightIcon aria-hidden className="size-4" />
          </button>
        )}
      </div>
      {/* Narrow screens: the header has no room for the meta, so it wraps on its own row. */}
      {meta && (
        <p data-testid="run-meta-compact" className="flex flex-wrap gap-x-2 px-3 pb-1 text-muted-foreground text-xs tabular-nums [overflow-wrap:anywhere] md:hidden">
          {meta}
        </p>
      )}
      {background && onCancel && (
        <ConfirmDialog
          open={confirm}
          title={t("session.run.stopTitle")}
          description={t("session.run.stopBody", { summary, engine })}
          confirm={t("session.run.stopConfirm")}
          destructive
          testId="run-stop"
          onCancel={() => setConfirm(false)}
          onConfirm={() => (setConfirm(false), doStop())}
        />
      )}
      {onBackground && moving?.error && (
        <p role="alert" data-testid="run-in-background-error" className="px-3 pb-1 text-destructive text-xs [overflow-wrap:anywhere]">
          {t("session.toolCard.backgroundFailed", { error: moving.error })}
        </p>
      )}
      {stop?.error && (
        <p role="alert" data-testid="run-stop-error" className="px-3 pb-1 text-destructive text-xs [overflow-wrap:anywhere]">
          {t("session.run.stopFailed", { error: stop.error })}
        </p>
      )}
      <ToolContent className="min-w-0 space-y-2 border-l-2 pl-3">
        {lost ? (
          <p data-testid="run-steps-note" className="text-muted-foreground text-xs">
            {t("session.run.stepsNotKept")}
          </p>
        ) : (
          (stepCount > 0 || awaiting) && (
            <Collapsible data-testid="run-steps" {...stepsOpen}>
              <CollapsibleTrigger
                data-testid="run-steps-toggle"
                className={cn("group/steps flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-md text-left text-muted-foreground text-xs hover:bg-muted/50 pointer-coarse:min-h-11", FOCUS)}
              >
                <span>{t("session.run.steps", { count: stepCount })}</span>
                <ToolChevron />
              </CollapsibleTrigger>
              <CollapsibleContent className="min-w-0 space-y-1 pt-1">{steps}</CollapsibleContent>
            </Collapsible>
          )
        )}
        {result}
        {filesChanged.length > 0 && (
          <div data-testid="run-files" className="min-w-0 text-xs [overflow-wrap:anywhere]">
            <p className="text-muted-foreground">{t("session.run.filesChanged", { count: filesChanged.length })}</p>
            <ul className="font-mono">
              {filesChanged.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
        )}
      </ToolContent>
    </Tool>
  );
}

/** Opens the run card of tool call `id` and brings it to the middle of the view once it is mounted (the virtualized timeline mounts it after a scroll, so this retries for a moment). */
export function openRun(id: string, tries = 40): void {
  const card = [...document.querySelectorAll<HTMLElement>("[data-run-id]")].find((e) => e.dataset.runId === id);
  if (!card) return void (tries > 0 && setTimeout(() => openRun(id, tries - 1), 50));
  // The trigger says whether the card is open (the collapsible's state attribute differs by library version).
  const trigger = card.querySelector<HTMLElement>("button[aria-expanded]");
  if (trigger?.getAttribute("aria-expanded") === "false") trigger.click();
  card.scrollIntoView({ block: "center", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "auto" });
}

/** Stops the run of a tool call (`session.stopSubagent`, subagentId = the call id); provided by the session pane. */
export const StopRunContext = createContext<((id: string) => Promise<unknown> | void) | undefined>(undefined);

/** What the timeline gives an inline task card: its rendered child steps. `hasParts`: the run has any child part (none = restored session). */
export type RunSteps = { steps: ReactNode; stepCount: number; hasParts: boolean };

const LIMIT_NOTE = { turns: "session.run.limitTurns", tokens: "session.run.limitTokens", time: "session.run.limitTime" } as const;

/** The `inline_task` tool call (GH-734) as a run card. Live state comes from the call, the rest from its result JSON. */
export function InlineTaskCard({ call, result, awaiting, run }: { call: ToolCall; result?: Extract<Part, { type: "tool_result" }>; awaiting?: boolean; run?: RunSteps }) {
  const t = useT();
  const stop = use(StopRunContext);
  const toBackground = use(BackgroundShellContext);
  const canMove = use(InlineMoveContext);
  const out = result && inlineTaskResult(result.output);
  const input = (call.input ?? {}) as { model?: unknown; maxTurns?: unknown; run_in_background?: unknown };
  // A background run (GH-1075): the call ended with its placeholder result; the run goes on until the final result replaces it.
  const active = call.status === "running" || call.status === "pending" || out?.status === "running";
  const [told, setTold] = useState(false);
  const engine = ENGINE_NAME[use(SessionEngineContext)];
  const status: ToolStatus = out?.status === "running" ? "running" : active ? call.status : out?.status === "stopped" ? "stopped" : out?.status === "error" ? "error" : out?.status === "denied" ? "denied" : call.status;
  const note =
    out &&
    (out.status === "limit" ? t(LIMIT_NOTE[out.limit ?? "turns"]) : out.status === "stopped" ? t(out.orphan ? (out.reason === "closed" ? "session.run.closedStopped" : out.reason === "cleared" ? "session.run.clearedStopped" : "session.run.daemonStopped") : "session.run.stoppedPartial") : out.status === "error" ? t("session.run.error", { error: out.error ?? "" }) : undefined);
  const denied = out?.denied?.length ? t("session.run.denied", { steps: out.denied.join("; ") }) : undefined;
  return (
    <RunCard
      id={call.id}
      label={t("session.run.inlineTask")}
      summary={inlineTaskSummary(call.input)}
      status={status}
      model={out?.model ?? (typeof input.model === "string" ? input.model : undefined)}
      usage={out?.tokens}
      turns={out?.turns !== undefined ? { used: out.turns, max: typeof input.maxTurns === "number" ? input.maxTurns : undefined } : undefined}
      filesChanged={out?.filesChanged}
      stepCount={run?.stepCount ?? 0}
      steps={run && <InlineStepContext value>{run.steps}</InlineStepContext>}
      stepsKept={(run?.hasParts ?? true) || active}
      awaiting={awaiting}
      background={out?.background}
      // A foreground run (no result yet): the card's Run in background button (GH-1075).
      onBackground={toBackground && canMove && !out && !result && call.status === "running" && !input.run_in_background ? () => toBackground(call.toolUseId) : undefined}
      onCancel={stop && (() => Promise.resolve(stop(call.toolUseId)).then(() => out?.background && setTold(true)))}
      result={
        <>
          {told && status === "stopped" && (
            <p data-testid="run-told" className="text-muted-foreground text-xs">
              {t("files.inline.told", { engine })}
            </p>
          )}
          {note && (
            <p data-testid="run-note" className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
              {note}
            </p>
          )}
          {denied && (
            <p data-testid="run-denied" className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
              {denied}
            </p>
          )}
          {out?.text && (
            <div data-testid="run-result" className="min-w-0 text-sm [overflow-wrap:anywhere]">
              <MessageResponse>{out.text}</MessageResponse>
            </div>
          )}
          {out?.truncated && <p className="text-muted-foreground text-xs">{t("session.run.truncated")}</p>}
          {result && !out && (
            <p role="alert" data-testid="run-error" className="whitespace-pre-wrap text-destructive text-xs [overflow-wrap:anywhere]">
              {typeof result.output === "string" ? result.output : JSON.stringify(result.output)}
            </p>
          )}
        </>
      }
    />
  );
}

type Subagent = Extract<Part, { type: "subagent" }>;

/**
 * A Fork run (a `subagent` part with `agentType: "fork"`, docs/spec.md "Fork runs (GH-718)") as a run card: the task, the status, the steps
 * collapsed behind a count and the final result. `text`: the run's result text (the last text step, already left out of `run.steps`);
 * shown once the run has ended.
 */
export function ForkCard({ part, awaiting, run, text, onOpen }: { part: Subagent; awaiting?: boolean; run: RunSteps; text?: string; onOpen?: () => void }) {
  const t = useT();
  const stop = use(StopRunContext);
  const active = part.status === "running" || part.status === "pending";
  return (
    <RunCard
      id={part.id}
      label={t("session.run.fork")}
      summary={part.description}
      status={part.status}
      stepCount={run.stepCount}
      steps={run.steps}
      stepsKept={run.hasParts || active}
      awaiting={awaiting}
      onCancel={stop && (() => stop(part.id))}
      onOpen={onOpen}
      elapsed={part.endedAt !== undefined ? duration(part.endedAt - part.startedAt) : undefined}
      result={
        !active && text ? (
          <div data-testid="run-result" className="min-w-0 text-sm [overflow-wrap:anywhere]">
            <MessageResponse>{text}</MessageResponse>
          </div>
        ) : undefined
      }
    />
  );
}
