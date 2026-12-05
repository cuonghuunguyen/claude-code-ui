// The outcome of a Point in a card over its highlight or its Whole-reply chip (docs/spec.md "Discussion mode").
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { CheckIcon, CircleDashedIcon, LoaderCircleIcon, SquareArrowOutUpRightIcon, TriangleAlertIcon } from "lucide-react";
import type { Discussion, DiscussionPoint } from "@claude-ui/protocol";
import { Button } from "@/components/ui/button";
import { MessageResponse } from "@/components/ai-elements/message";
import { RING } from "./ring.ts";
import { useT } from "./i18n-react.ts";
import { menuPosition } from "./selection-menu.ts";

export const Spin = () => <LoaderCircleIcon aria-hidden className="size-4 shrink-0 animate-spin motion-reduce:animate-none" />;

/** Status icon of a Point: spinner, check, alert or the open ring; the text is beside it (never colour only). */
export function StatusIcon({ status }: { status: DiscussionPoint["status"] }) {
  if (status === "summarizing") return <Spin />;
  if (status === "done") return <CheckIcon aria-hidden className="size-4 shrink-0 text-success" />;
  if (status === "failed") return <TriangleAlertIcon aria-hidden className="size-4 shrink-0 text-destructive" />;
  return <CircleDashedIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />;
}

/** The outcome of a Point over its highlight: status, outcome, Open discussion, Skip or Include. Esc closes. */
export function OutcomePopover({ point: p, rect, discussion: d, request, onOpen, onClose, onNotice, keep, onLeave, focusOnOpen = true }: { point: DiscussionPoint; rect: DOMRect; discussion: Discussion; request: (m: Record<string, unknown>) => Promise<unknown>; onOpen: () => void; onClose: (escape?: boolean) => void; onNotice?: (m: string) => void; keep: () => void; /** The pointer left the card (a card opened by hover closes). */ onLeave?: () => void; /** Move focus into the card (a click or tap); a hover does not take the focus. */ focusOnOpen?: boolean }) {
  const tr = useT();
  const ref = useRef<HTMLDivElement>(null);
  const coarse = !!window.matchMedia?.("(pointer: coarse)").matches;
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), onClose(true));
    const down = (e: Event) => !ref.current?.contains(e.target as Node) && onClose();
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", down, true);
    if (focusOnOpen) ref.current?.focus();
    return () => (window.removeEventListener("keydown", key, true), window.removeEventListener("pointerdown", down, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const place = menuPosition(rect, { width: window.innerWidth, height: window.innerHeight }, true, 360);
  const run = (type: string, extra: Record<string, unknown> = {}) => request({ type, id: d.id, pointId: p.id, ...extra }).then(() => onClose(), (e: Error) => void onNotice?.(e.message));
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={tr(`app.discussion.status.${p.status}`)}
      tabIndex={-1}
      data-testid="outcome-popover"
      onPointerEnter={keep}
      onPointerLeave={onLeave}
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

