// Discussion mode UI (docs/spec.md "Discussion mode"): the Discuss button of a reply, the Discussion panel under it, the draft of a first question and the outcome card of a Point popup.
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDownIcon, ChevronUpIcon, CheckIcon, CircleDashedIcon, LoaderCircleIcon, MessageSquareDotIcon, MessagesSquareIcon, PencilIcon, RefreshCwIcon, SquareArrowOutUpRightIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react";
import { DISCUSSION_OUTCOME_MAX, type Discussion, type DiscussionPoint } from "@claude-ui/protocol";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MessageAction, MessageResponse } from "@/components/ai-elements/message";
import { RING } from "./ring.ts";
import { canSendOutcomes, counts, discussionTag, editedSinceSent, excerptOf } from "./discussions.ts";
import { usePointStale } from "./discussions-react.ts";
import { useT } from "./i18n-react.ts";
import { OutcomePopover, Spin, StatusIcon } from "./outcome-popover.tsx";
import { useMissing } from "./point-highlights-react.ts";

const BTN = `max-md:h-11 max-md:px-3 ${RING}`;
const clock = (at: number) => new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(at);
/** `request` of the discussion.* messages (the panel adds `sessionId`). */
export type DiscussionRequest = (m: { type: string } & Record<string, unknown>) => Promise<unknown>;

/** Edit field of an outcome: Save and Cancel; Esc cancels. */
function OutcomeEditor({ label, initial, onSave, onCancel }: { label: string; initial: string; onSave: (text: string) => void; onCancel: () => void }) {
  const tr = useT();
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="flex flex-col gap-2">
      <textarea
        ref={ref}
        aria-label={label}
        value={text}
        maxLength={DISCUSSION_OUTCOME_MAX}
        rows={3}
        className={`w-full resize-y rounded-md border-[0.5px] border-border bg-background p-2 text-base text-foreground outline-none ${RING}`}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onCancel())}
      />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" className={BTN} disabled={!text.trim()} onClick={() => onSave(text)}>
          {tr("app.discussion.save")}
        </Button>
        <Button size="sm" variant="ghost" className={BTN} onClick={onCancel}>
          {tr("app.discussion.cancelEdit")}
        </Button>
      </div>
    </div>
  );
}

function PointRow({ n, d, p, request, onOpen, onNotice }: { n: number; d: Discussion; p: DiscussionPoint; request: (m: Record<string, unknown>) => Promise<unknown>; onOpen: () => void; onNotice?: (m: string) => void }) {
  const tr = useT();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [open, setOpen] = useState(false);
  const run = (type: string, extra: Record<string, unknown> = {}) => request({ type, id: d.id, pointId: p.id, ...extra }).catch((e: Error) => void onNotice?.(e.message));
  const excerpt = excerptOf(p, 400);
  const edited = editedSinceSent(d, p);
  const busy = p.status === "summarizing";
  const stale = usePointStale(p.sessionId);
  const lost = useMissing().has(p.id);
  return (
    <li className="flex flex-col gap-1.5 rounded-md border-[0.5px] border-border bg-background p-2.5" data-point={p.id}>
      <div className="flex flex-wrap items-center gap-2">
        <StatusIcon status={p.status} />
        <button type="button" className={`min-w-0 flex-1 rounded-sm text-left text-[13px] ${open ? "" : "line-clamp-1"} ${RING}`} aria-expanded={open} onClick={() => setOpen(!open)} title={excerpt ?? tr("app.discussion.wholeReply")}>
          <span className="font-[530]">{n}. </span>
          {excerpt ? `“${excerpt}”` : tr("app.discussion.wholeReply")}
        </button>
        <span className="text-[11px] text-muted-foreground">{tr(`app.discussion.status.${p.status}`)}</span>
        {edited && <Badge variant="secondary">{tr("app.discussion.edited")}</Badge>}
        {lost && <Badge variant="secondary">{tr("app.discussion.excerptMissing")}</Badge>}
      </div>
      {p.title && <p className="text-[12px] text-muted-foreground [overflow-wrap:anywhere]">{p.title}</p>}
      {busy ? (
        <div className="flex flex-col gap-2" aria-hidden>
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-3/4" />
        </div>
      ) : editing ? (
        <OutcomeEditor
          label={tr("app.discussion.outcomeLabel", { n })}
          initial={p.outcome ?? ""}
          onCancel={() => setEditing(false)}
          onSave={(outcome) => void run("discussion.outcome", { outcome }).then(() => setEditing(false))}
        />
      ) : p.status === "failed" ? (
        <p className="text-[13px] text-destructive [overflow-wrap:anywhere]">{tr("app.discussion.failed", { reason: p.error ?? "" })}</p>
      ) : p.outcome ? (
        <MessageResponse className={`text-sm leading-[1.6] [overflow-wrap:anywhere] ${open ? "" : "line-clamp-2"}`}>{p.outcome}</MessageResponse>
      ) : (
        <p className="text-[13px] text-muted-foreground">{tr("app.discussion.noOutcome")}</p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant="secondary" size="sm" className={BTN} onClick={onOpen}>
          <SquareArrowOutUpRightIcon aria-hidden />
          {tr("app.discussion.openPoint")}
        </Button>
        {!busy && p.status !== "skipped" && !(p.status === "done" && stale === false) && (
          <Button variant="ghost" size="sm" className={BTN} onClick={() => void run("discussion.done")}>
            {p.status === "done" ? <RefreshCwIcon aria-hidden /> : <CheckIcon aria-hidden />}
            {tr(p.status === "failed" ? "app.discussion.retry" : p.status === "done" ? "app.discussion.regenerate" : "app.discussion.done")}
          </Button>
        )}
        {(p.status === "done" || p.status === "failed") && !editing && !busy && (
          <Button variant="ghost" size="sm" className={BTN} onClick={() => setEditing(true)}>
            <PencilIcon aria-hidden />
            {tr("app.discussion.edit")}
          </Button>
        )}
        {!busy && (
          <Button variant="ghost" size="sm" className={BTN} onClick={() => void run("discussion.skip", { skipped: p.status !== "skipped" })}>
            {tr(p.status === "skipped" ? "app.discussion.include" : "app.discussion.skip")}
          </Button>
        )}
        {confirm ? (
          <span role="group" aria-label={tr("app.discussion.confirmDelete")} className="ml-auto flex flex-wrap items-center gap-1.5">
            <span className="text-[12px]">{tr("app.discussion.confirmDelete")}</span>
            <Button variant="destructive" size="sm" className={BTN} onClick={() => void run("discussion.deletePoint")}>
              {tr("app.discussion.confirmYes")}
            </Button>
            <Button variant="ghost" size="sm" className={BTN} onClick={() => setConfirm(false)}>
              {tr("app.discussion.cancelEdit")}
            </Button>
          </span>
        ) : (
          <Button variant="ghost" size="sm" className={`ml-auto ${BTN}`} aria-label={tr("app.discussion.deleteLabel", { n })} title={tr("app.discussion.delete")} onClick={() => setConfirm(true)}>
            <Trash2Icon aria-hidden />
          </Button>
        )}
      </div>
    </li>
  );
}

/** The panel under the Discussion's reply: one row per Point. `request` sends discussion.* with the session id. */
export function DiscussionPanel({ discussion: d, request, onOpenPoint, onNotice }: { discussion: Discussion; request: (m: Record<string, unknown>) => Promise<unknown>; onOpenPoint: (p: DiscussionPoint) => void; onNotice?: (m: string) => void }) {
  const tr = useT();
  const head = useId();
  const c = counts(d);
  // Whole-reply Points have no highlight: a chip each opens the same outcome card.
  const whole = d.points.filter((p) => !p.anchor);
  const [pop, setPop] = useState<{ pointId: string; rect: DOMRect }>();
  const pointOpen = pop && d.points.find((p) => p.id === pop.pointId);
  // One polite phrase per change: an outcome that became ready or failed.
  const seen = useRef(new Map(d.points.map((p) => [p.id, p.status])));
  const [live, setLive] = useState("");
  // A sent Discussion with nothing left to send folds to its header: the announce row under the reply already lists the outcomes.
  const quiet = d.state === "sent" && d.sentAt !== undefined && !d.points.some((p) => editedSinceSent(d, p)) && !canSendOutcomes(d);
  const [expanded, setExpanded] = useState(false);
  const folded = quiet && !expanded;
  const listId = useId();
  useEffect(() => {
    d.points.forEach((p, i) => {
      const before = seen.current.get(p.id);
      if (before === "summarizing" && p.status === "done") setLive(tr("app.discussion.ready", { n: i + 1 }));
      else if (before === "summarizing" && p.status === "failed") setLive(tr("app.discussion.failedLive", { n: i + 1 }));
      seen.current.set(p.id, p.status);
    });
  }, [d.points, tr]);
  return (
    <section role="group" aria-labelledby={head} tabIndex={-1} data-discussion-panel={d.partId} className={`my-2 flex scroll-mt-14 flex-col gap-2.5 rounded-[10px] border-[0.5px] border-border bg-muted p-3 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[2.5px] focus-visible:outline-ring`}>
      <div className="flex flex-wrap items-center gap-2">
        <MessagesSquareIcon aria-hidden className="size-4 shrink-0" />
        <span id={head} className="font-[530] text-[13px]">
          {tr("app.discussion.heading", { count: d.points.length })}
        </span>
        <span className="text-[11px] text-muted-foreground">{d.state === "sent" ? (d.sentAt === undefined ? (d.notice ?? tr("app.discussion.state.endedEmpty")) : tr("app.discussion.state.sent", { time: clock(d.sentAt) })) : d.state === "ending" ? tr("app.discussion.state.ending") : ""}</span>
        {d.state === "sent" && (d.points.some((p) => editedSinceSent(d, p)) || canSendOutcomes(d)) && (
          <Button size="sm" className={`ml-auto ${BTN}`} onClick={() => void request({ type: "discussion.update", id: d.id }).catch((e: Error) => void onNotice?.(e.message))}>
            {tr("app.discussion.sendUpdate")}
          </Button>
        )}
        <span className="ml-auto text-[11px] text-muted-foreground max-md:hidden">{tr("app.discussion.counts", { done: c.done, open: c.open + c.summarizing + c.failed, skipped: c.skipped })}</span>
        {quiet && (
          <Button variant="ghost" size="sm" className={BTN} aria-expanded={expanded} aria-controls={listId} aria-label={tr(expanded ? "app.discussion.hidePoints" : "app.discussion.showPoints")} title={tr(expanded ? "app.discussion.hidePoints" : "app.discussion.showPoints")} onClick={() => setExpanded(!expanded)}>
            {expanded ? <ChevronUpIcon aria-hidden /> : <ChevronDownIcon aria-hidden />}
          </Button>
        )}
      </div>
      <div role="status" aria-atomic="true" className="sr-only">
        {live}
      </div>
      {!folded && whole.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid="whole-reply-chips">
          {whole.map((p) => (
            <button
              key={p.id}
              type="button"
              data-whole-chip={p.id}
              aria-haspopup="dialog"
              className={`flex min-h-7 items-center gap-1.5 rounded-full border-[0.5px] border-border bg-background px-2.5 text-[12px] max-md:min-h-11 ${RING}`}
              onClick={(e) => setPop({ pointId: p.id, rect: e.currentTarget.getBoundingClientRect() })}
            >
              <StatusIcon status={p.status} />
              {tr("app.discussion.wholeReply")}
              <span className="sr-only">{tr(`app.discussion.status.${p.status}`)}</span>
            </button>
          ))}
        </div>
      )}
      {pop && pointOpen && (
        <OutcomePopover point={pointOpen} rect={pop.rect} discussion={d} request={request} onOpen={() => (setPop(undefined), onOpenPoint(pointOpen))} onClose={() => setPop(undefined)} onNotice={onNotice} keep={() => {}} />
      )}
      <ul id={listId} hidden={folded} className="flex flex-col gap-2">
        {!folded && d.points.map((p, i) => (
          <PointRow key={p.id} n={i + 1} d={d} p={p} request={request} onOpen={() => onOpenPoint(p)} onNotice={onNotice} />
        ))}
      </ul>
    </section>
  );
}

/** The body of a draft Point popup: the first question; sending creates the Point. */
export function DraftPointBody({ onSend, initial = "", onText }: { onSend: (text: string) => Promise<unknown>; /** The text typed before (kept across a replaced popup). */ initial?: string; onText?: (text: string) => void }) {
  const tr = useT();
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const send = () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setErr(undefined);
    onSend(text).catch((e: Error) => (setErr(e.message), setBusy(false)));
  };
  return (
    <div className="flex flex-1 flex-col gap-3 p-3">
      <p className="text-[13px] text-muted-foreground">{tr("app.discussion.draftHint")}</p>
      <textarea
        ref={ref}
        aria-label={tr("app.discussion.draftLabel")}
        placeholder={tr("app.discussion.draftPlaceholder")}
        value={text}
        rows={4}
        className={`w-full resize-y rounded-md border-[0.5px] border-border bg-background p-2 text-base text-foreground outline-none ${RING}`}
        onChange={(e) => (setText(e.target.value), onText?.(e.target.value))}
        onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && (e.preventDefault(), send())}
      />
      {err && (
        <p role="alert" className="text-[13px] text-destructive [overflow-wrap:anywhere]">
          {err}
        </p>
      )}
      <Button className={`self-end ${BTN}`} disabled={!text.trim() || busy} onClick={send}>
        {busy ? <Spin /> : null}
        {tr("app.discussion.send")}
      </Button>
    </div>
  );
}

/** Footer of a Point popup: Done / Regenerate, Skip, and the outcome card (writing, text with Edit, failure). */
export function PointFooter({ discussion: d, point: p, request, stale, onClose }: { discussion: Discussion; point: DiscussionPoint; request: (m: Record<string, unknown>) => Promise<unknown>; stale?: boolean; onClose?: () => void }) {
  const tr = useT();
  const [editing, setEditing] = useState(false);
  const run = (type: string, extra: Record<string, unknown> = {}) => request({ type, id: d.id, pointId: p.id, ...extra }).catch(() => {});
  const busy = p.status === "summarizing";
  // A done Point with no message since its outcome: Done only closes the popup (no new outcome turn).
  const closes = p.status === "done" && stale === false && !!onClose;
  return (
    <footer aria-label={tr("session.point.footerLabel")} className="flex shrink-0 flex-col gap-2 border-t bg-muted p-2.5" data-point-footer>
      {busy ? (
        <p role="status" className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Spin />
          {tr("app.discussion.status.summarizing")}
        </p>
      ) : editing ? (
        <OutcomeEditor label={tr("session.point.outcome")} initial={p.outcome ?? ""} onCancel={() => setEditing(false)} onSave={(outcome) => void run("discussion.outcome", { outcome }).then(() => setEditing(false))} />
      ) : p.status === "failed" ? (
        <p role="alert" className="text-[13px] text-destructive [overflow-wrap:anywhere]">
          {tr("session.point.failed", { reason: p.error ?? "" })}
        </p>
      ) : p.status === "skipped" ? (
        <p className="text-[13px] text-muted-foreground">{tr("session.point.skipped")}</p>
      ) : p.outcome ? (
        <div className="flex flex-col gap-1">
          <span className="font-[530] text-[11px] text-muted-foreground">{tr("session.point.outcome")}</span>
          <MessageResponse className="text-sm leading-[1.6] [overflow-wrap:anywhere]">{p.outcome}</MessageResponse>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {p.status === "done" && !editing && (
          <Button variant="ghost" size="sm" className={BTN} onClick={() => setEditing(true)}>
            <PencilIcon aria-hidden />
            {tr("app.discussion.edit")}
          </Button>
        )}
        <Button variant="secondary" size="sm" className={BTN} onClick={() => void run("discussion.skip", { skipped: p.status !== "skipped" })}>
          {tr(p.status === "skipped" ? "app.discussion.include" : "app.discussion.skip")}
        </Button>
        {p.status !== "skipped" && (
          <Button size="sm" className={BTN} disabled={busy} onClick={() => (closes ? onClose!() : void run("discussion.done"))}>
            <CheckIcon aria-hidden />
            {tr(p.status === "failed" ? "app.discussion.retry" : p.status === "done" && !closes ? "app.discussion.regenerate" : "app.discussion.done")}
          </Button>
        )}
      </div>
    </footer>
  );
}

/** The timeline row of an outcome turn (Point popup): collapsed, the answer as its body. The tagged prompt itself never shows. */
export function OutcomeRow({ answer }: { answer?: string }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const body = useId();
  return (
    <div className="mt-3" data-testid="outcome-row">
      <button type="button" aria-expanded={open} aria-controls={body} onClick={() => setOpen(!open)} className={`flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-1 text-left hover:bg-muted ${RING}`}>
        <CheckIcon aria-hidden className="size-4 shrink-0 text-faint" />
        <span className="shrink-0 font-medium text-sm">{tr("session.point.outcomeRow")}</span>
        <ChevronDownIcon aria-hidden className={`ml-auto size-4 shrink-0 text-faint transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
      </button>
      <div id={body} hidden={!open} className="px-1 pb-1 pt-1">
        {open && answer ? <MessageResponse className="text-sm leading-[1.6]">{answer}</MessageResponse> : null}
      </div>
    </div>
  );
}

/** Banner above the prompt box while a Discussion is active or waiting to be sent (in the page flow, never over the composer). */
export function DiscussionBanner({ discussion: d, queued, request, onGo, onCancelSend, onRestoreCarry, onNotice }: { discussion: Discussion; queued: boolean; request: (m: Record<string, unknown>) => Promise<unknown>; onGo: () => void; onCancelSend: () => void; /** The message of a send a restart interrupted goes back into the prompt box. */ onRestoreCarry?: () => void; onNotice?: (m: string) => void }) {
  const tr = useT();
  const [confirm, setConfirm] = useState(false);
  const c = counts(d);
  const waiting = c.open + c.summarizing;
  const run = (type: string) => request({ type, id: d.id }).catch((e: Error) => void onNotice?.(e.message));
  return (
    <section role="region" aria-label={tr("app.discussion.title")} data-discussion-banner className="flex flex-col gap-1.5 rounded-[10px] border-[0.5px] border-border bg-muted p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {d.state === "ending" ? <Spin /> : <MessagesSquareIcon aria-hidden className="size-4 shrink-0" />}
        <span className="min-w-fit max-w-full flex-1 text-[13px] [overflow-wrap:anywhere] max-md:basis-full">
          {d.state === "ending"
            ? queued && !waiting
              ? tr("app.discussion.bannerQueued")
              : tr("app.discussion.bannerEnding", { count: c.summarizing + c.open })
            : d.state === "sent" && !d.notice && !canSendOutcomes(d)
              ? tr("app.discussion.state.endedEmpty")
              : tr("app.discussion.banner", { count: d.points.length })}
        </span>
        {d.state === "active" && <span className="shrink-0 whitespace-nowrap text-[11px] text-muted-foreground max-md:hidden">{tr("app.discussion.counts", { done: c.done, open: c.open + c.summarizing + c.failed, skipped: c.skipped })}</span>}
        {d.state === "active" ? (
          confirm ? (
            <span role="group" aria-label={tr("app.discussion.confirmCancel", { count: d.points.length })} className="flex basis-full flex-wrap items-center gap-1.5">
              <span className="text-[12px]">{tr("app.discussion.confirmCancel", { count: d.points.length })}</span>
              <Button variant="destructive" size="sm" className={BTN} onClick={() => void run("discussion.cancel")}>
                {tr("app.discussion.cancel")}
              </Button>
              <Button variant="ghost" size="sm" className={BTN} onClick={() => setConfirm(false)}>
                {tr("app.discussion.cancelEdit")}
              </Button>
            </span>
          ) : (
            <>
              <Button size="sm" className={BTN} onClick={() => void run("discussion.end")}>
                {tr("app.discussion.end")}
              </Button>
              <Button variant="ghost" size="sm" className={BTN} onClick={() => setConfirm(true)}>
                {tr("app.discussion.cancel")}
              </Button>
              <Button variant="ghost" size="icon-sm" className={`max-md:size-11 ${RING}`} aria-label={tr("app.discussion.goPanel")} title={tr("app.discussion.goPanel")} onClick={onGo}>
                <ChevronUpIcon aria-hidden />
              </Button>
            </>
          )
        ) : d.state === "ending" ? (
          <Button variant="secondary" size="sm" className={BTN} onClick={onCancelSend}>
            {tr("app.discussion.cancelSend")}
          </Button>
        ) : null}
      </div>
      {d.state === "active" && <p className="text-[12px] text-muted-foreground">{tr("app.discussion.helper")}</p>}
      {d.notice && (
        <p className="flex flex-wrap items-center gap-2 text-[12px] text-warning [overflow-wrap:anywhere]">
          {d.notice}
          {d.state !== "ending" && d.carry && onRestoreCarry && (
            <Button variant="secondary" size="sm" className={BTN} onClick={onRestoreCarry}>
              {tr("app.discussion.putBack")}
            </Button>
          )}
        </p>
      )}
    </section>
  );
}

/** The parsed body of an announce turn: excerpt and outcome per Point. */
export function parseAnnounce(text: string): { on: string; outcome: string }[] {
  const out: { on: string; outcome: string }[] = [];
  for (const line of text.split("\n")) {
    const on = /^\d+\. On(?:: "(.*)"| your whole reply)$/.exec(line);
    if (on) out.push({ on: on[1] ?? "", outcome: "" });
    else if (line.startsWith("   Outcome: ") && out.length) out.at(-1)!.outcome = line.slice("   Outcome: ".length);
  }
  return out;
}

/** The timeline row of an announce turn (or its update): collapsed "Discussion: N points", the Points as excerpt and outcome pairs. */
export function DiscussionRow({ text }: { text: string }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const body = useId();
  const tag = discussionTag(text);
  const rows = parseAnnounce(text);
  const label = tag?.update !== undefined ? tr("app.discussion.rowUpdate") : tr("app.discussion.banner", { count: tag?.points ?? rows.length });
  return (
    <div className="mt-3" data-testid="discussion-row">
      <button type="button" aria-expanded={open} aria-controls={body} onClick={() => setOpen(!open)} className={`flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-1 text-left hover:bg-muted ${RING}`}>
        <MessagesSquareIcon aria-hidden className="size-4 shrink-0 text-faint" />
        <span className="shrink-0 font-medium text-sm">{label}</span>
        <ChevronDownIcon aria-hidden className={`ml-auto size-4 shrink-0 text-faint transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
      </button>
      <div id={body} hidden={!open} className="px-1 pb-1 pt-1">
        {open && (
          <dl className="grid gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:gap-x-3">
            {rows.map((r, i) => (
              <div key={i} className="contents">
                <dt className="text-[12px] text-muted-foreground [overflow-wrap:anywhere]">{r.on ? `“${r.on}”` : tr("app.discussion.wholeReply")}</dt>
                <dd className="min-w-0 text-sm leading-[1.6] [overflow-wrap:anywhere]">{r.outcome}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
}

/** Starting a Discussion on another reply while one is active (docs/spec.md "Discussion mode"): End it first, or give up. */
export function SwitchDiscussionDialog({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  const tr = useT();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const title = useId();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 p-4" onPointerDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div
        ref={ref}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={title}
        tabIndex={-1}
        data-testid="switch-discussion"
        className="flex w-[min(420px,100%)] flex-col gap-3 rounded-lg border bg-popover p-4 text-popover-foreground shadow-lg outline-none"
        onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onCancel())}
      >
        <p id={title} className="font-medium text-sm">
          {tr("app.discussion.switchTitle")}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" className={BTN} onClick={onCancel}>
            {tr("app.discussion.cancelEdit")}
          </Button>
          <Button className={BTN} onClick={onConfirm}>
            {tr("app.discussion.switchConfirm")}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** The banners of a session: one per Discussion that is active, waiting for its send or holding a typed message. */
export function DiscussionBanners({ discussions, queue, request, onNotice, onCancelQueued, onTakeBack }: { discussions: Discussion[]; queue?: readonly { id: string; discussion?: { id: string } }[]; request: (m: Record<string, unknown>) => Promise<unknown>; onNotice?: (m: string) => void; /** Take the queued announce item back (its text returns to the prompt box). */ onCancelQueued: (itemId: string) => void; /** The typed message of an interrupted send goes back into the prompt box. */ onTakeBack: (text: string) => void }) {
  return discussions.map((d) => {
    const item = queue?.find((i) => i.discussion?.id === d.id);
    return (
      <DiscussionBanner
        key={d.id}
        discussion={d}
        queued={!!item}
        request={request}
        onNotice={onNotice}
        onGo={() => {
          const el = [...document.querySelectorAll<HTMLElement>("[data-discussion-panel]")].find((e) => e.dataset.discussionPanel === d.partId);
          el?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
          el?.focus({ preventScroll: true });
        }}
        onRestoreCarry={() => void request({ type: "discussion.cancelSend", id: d.id }).then((r) => onTakeBack((r as { carry?: string }).carry ?? ""), () => {})}
        onCancelSend={() => (item ? onCancelQueued(item.id) : void request({ type: "discussion.cancelSend", id: d.id }).catch(() => {}))}
      />
    );
  });
}
