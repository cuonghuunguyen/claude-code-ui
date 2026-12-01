// A reply with excerpt Points (docs/spec.md "Discussion mode"): paints them, opens the outcome popover on hover (fine pointer) or tap, and offers Discuss on a selection.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MessagesSquareIcon, SquareArrowOutUpRightIcon } from "lucide-react";
import type { Discussion, DiscussionPoint } from "@claude-ui/protocol";
import { Button } from "@/components/ui/button";
import { MessageResponse } from "@/components/ai-elements/message";
import { RING } from "./back-panel.tsx";
import { StatusIcon } from "./discussion-panel.tsx";
import { useT } from "./i18n.ts";
import { clear, highlightsSupported, paint, pointAt, setMissing, type Painted } from "./point-highlights.ts";
import { anchorOf, resolve } from "./text-anchor.ts";
import { menuPosition } from "./selection-menu.ts";
import type { PointDraft } from "./aside.ts";

const TEXT = '[data-testid="assistant-text"]';
const HOVER_OPEN_MS = 300;
const HOVER_CLOSE_MS = 150;
const finePointer = () => !!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;

/** Wraps one turn-end reply: `data-discuss-part` lets the selection button find it. */
export function PointAnchor({ ownerId, partId, title, discussion, request, onOpenPoint, onNotice, children }: { ownerId: string; partId: string; title: string; discussion?: Discussion; request: (m: Record<string, unknown>) => Promise<unknown>; onOpenPoint: (p: DiscussionPoint) => void; onNotice?: (m: string) => void; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const painted = useRef<Painted[]>([]);
  const [open, setOpen] = useState<{ pointId: string; rect: DOMRect }>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const points = discussion?.points;
  const sig = JSON.stringify(points?.map((p) => [p.id, p.status, p.anchor]));
  // Resolve and paint on a change of the Points and after every DOM change of the reply (a markdown re-render).
  useEffect(() => {
    const el = root.current?.querySelector(TEXT);
    const all = (points ?? []).map((p) => p.id);
    if (!el || !highlightsSupported() || !points?.some((p) => p.anchor)) return void (el && clear(el), (painted.current = []), setMissing([], all));
    let frame = 0;
    const run = () => {
      const out: Painted[] = [];
      const gone: string[] = [];
      for (const p of points) {
        if (!p.anchor) continue;
        const range = resolve(p.anchor, el);
        if (range) out.push({ pointId: p.id, status: p.status, range });
        else gone.push(p.id);
      }
      painted.current = out;
      paint(el, out);
      setMissing(gone, all);
    };
    run();
    const mo = new MutationObserver(() => (cancelAnimationFrame(frame), (frame = requestAnimationFrame(run))));
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => (mo.disconnect(), cancelAnimationFrame(frame), clear(el));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, partId]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const hit = (x: number, y: number) => {
    const p = pointAt(painted.current, x, y);
    return p && { pointId: p.pointId, rect: p.range.getBoundingClientRect() };
  };
  const point = open && points?.find((p) => p.id === open.pointId);
  return (
    <div
      ref={root}
      data-discuss-part={partId}
      data-discuss-owner={ownerId}
      data-discuss-title={title}
      onClick={(e) => {
        const h = hit(e.clientX, e.clientY);
        if (h && !window.getSelection()?.toString()) setOpen(h);
      }}
      onPointerMove={(e) => {
        if (!finePointer() || e.pointerType === "touch") return;
        const h = hit(e.clientX, e.clientY);
        clearTimeout(timer.current);
        if (h && h.pointId !== open?.pointId) timer.current = setTimeout(() => setOpen(h), HOVER_OPEN_MS);
        else if (!h && open) timer.current = setTimeout(() => setOpen(undefined), HOVER_CLOSE_MS);
      }}
    >
      {children}
      {open && point && (
        <OutcomePopover
          point={point}
          rect={open.rect}
          discussion={discussion!}
          request={request}
          onOpen={() => (setOpen(undefined), onOpenPoint(point))}
          onClose={() => setOpen(undefined)}
          onNotice={onNotice}
          keep={() => clearTimeout(timer.current)}
        />
      )}
    </div>
  );
}

/** The outcome of a Point over its highlight: status, outcome, Open discussion, Skip or Include. Esc closes. */
function OutcomePopover({ point: p, rect, discussion: d, request, onOpen, onClose, onNotice, keep }: { point: DiscussionPoint; rect: DOMRect; discussion: Discussion; request: (m: Record<string, unknown>) => Promise<unknown>; onOpen: () => void; onClose: () => void; onNotice?: (m: string) => void; keep: () => void }) {
  const tr = useT();
  const ref = useRef<HTMLDivElement>(null);
  const coarse = !!window.matchMedia?.("(pointer: coarse)").matches;
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), onClose());
    const down = (e: Event) => !ref.current?.contains(e.target as Node) && onClose();
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", down, true);
    ref.current?.focus();
    return () => (window.removeEventListener("keydown", key, true), window.removeEventListener("pointerdown", down, true));
  }, [onClose]);
  const place = menuPosition(rect, { width: window.innerWidth, height: window.innerHeight }, true, 360);
  const run = (type: string, extra: Record<string, unknown> = {}) => request({ type, id: d.id, pointId: p.id, ...extra }).then(onClose, (e: Error) => void onNotice?.(e.message));
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={tr(`app.discussion.status.${p.status}`)}
      tabIndex={-1}
      data-testid="outcome-popover"
      onPointerEnter={keep}
      className={`fixed z-50 flex w-[min(360px,calc(100vw-32px))] flex-col gap-2 rounded-lg bg-popover p-3 text-popover-foreground shadow-md ring-1 ring-border outline-none ${coarse ? "max-sm:inset-x-4 max-sm:bottom-4 max-sm:top-auto max-sm:w-auto max-sm:translate-x-0" : ""}`}
      style={coarse && window.innerWidth < 640 ? { left: 16, right: 16, bottom: 16 } : place}
    >
      <p className="flex items-center gap-2 text-[13px] font-[530]">
        <StatusIcon status={p.status} />
        {tr(`app.discussion.status.${p.status}`)}
      </p>
      {p.status === "done" && p.outcome ? <MessageResponse className="text-sm leading-[1.6] [overflow-wrap:anywhere]">{p.outcome}</MessageResponse> : p.status === "failed" ? <p className="text-[13px] text-destructive">{tr("app.discussion.failed", { reason: p.error ?? "" })}</p> : p.status === "open" ? <p className="text-[13px] text-muted-foreground">{tr("app.discussion.noOutcome")}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" className={`max-md:h-11 ${RING}`} onClick={onOpen}>
          <SquareArrowOutUpRightIcon aria-hidden />
          {tr("app.discussion.openPoint")}
        </Button>
        {p.status !== "summarizing" && (
          <Button size="sm" variant="ghost" className={`max-md:h-11 ${RING}`} onClick={() => void run("discussion.skip", { skipped: p.status !== "skipped" })}>
            {tr(p.status === "skipped" ? "app.discussion.include" : "app.discussion.skip")}
          </Button>
        )}
      </div>
    </div>,
    document.body,
  );
}

type Target = { ownerId: string; draft: PointDraft; rect: DOMRect };
/** The selection inside one turn-end reply, as a draft Point; undefined elsewhere (a selection across two replies, in a user message, a tool card). */
export function selectionDraft(): Target | undefined {
  const sel = document.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  const from = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)?.closest(TEXT);
  const to = (range.endContainer instanceof Element ? range.endContainer : range.endContainer.parentElement)?.closest(TEXT);
  const wrap = from?.closest<HTMLElement>("[data-discuss-part]");
  if (!from || from !== to || !wrap) return;
  const anchor = anchorOf(range, from);
  if (!anchor) return;
  return { ownerId: wrap.dataset.discussOwner!, draft: { partId: wrap.dataset.discussPart!, title: wrap.dataset.discussTitle ?? "", anchor }, rect: range.getBoundingClientRect() };
}

/** Floating "Discuss" next to a selection inside a turn-end reply (beside the Quote button). `onDiscuss` gets the draft. */
export function DiscussSelection({ onDiscuss }: { onDiscuss: (ownerId: string, draft: PointDraft) => void }) {
  const tr = useT();
  const [shown, setShown] = useState<Target>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const change = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setShown(selectionDraft()), 150);
    };
    document.addEventListener("selectionchange", change);
    return () => (document.removeEventListener("selectionchange", change), clearTimeout(timer.current));
  }, []);
  useEffect(() => {
    if (!shown) return;
    const hide = () => setShown(undefined);
    const down = (e: Event) => !(e.target as Element | null)?.closest?.('[data-testid="discuss-selection"]') && hide();
    document.addEventListener("scroll", hide, { capture: true, passive: true });
    window.addEventListener("pointerdown", down, true);
    return () => (document.removeEventListener("scroll", hide, true), window.removeEventListener("pointerdown", down, true));
  }, [shown]);
  if (!shown) return null;
  const coarse = !!window.matchMedia?.("(pointer: coarse)").matches;
  const place = menuPosition(shown.rect, { width: window.innerWidth, height: window.innerHeight }, coarse);
  return (
    <Button
      size="sm"
      variant="secondary"
      data-testid="discuss-selection"
      className={`fixed z-50 shadow-md pointer-coarse:min-h-11 ${coarse ? "min-h-11 px-4" : ""}`}
      // Beside the Quote button, which sits centered on the selection.
      style={{ ...place, left: place.left + (coarse ? 112 : 92) }}
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        onDiscuss(shown.ownerId, shown.draft);
        setShown(undefined);
      }}
    >
      <MessagesSquareIcon />
      {tr("app.discussion.selectionButton")}
    </Button>
  );
}
