<script lang="ts">
  // A row of the phone switcher: a LEFT swipe closes its tab like iOS Safari's tab overview (a right swipe only rubber-bands), Delete does too.
  // Touch and pen only; `touch-action: pan-y` leaves the list's vertical scroll to the browser, the horizontal move is ours (swipe.ts).
  import type { Snippet } from "svelte";
  import XIcon from "@lucide/svelte/icons/x";
  import { cn } from "@web/lib/utils";
  import { ROW_SWIPE, mirror, opacityFor, swipe, type SwipeState } from "@web/swipe.ts";
  import { SelectItem } from "@/components/ui/select";
  import { t } from "@/lib/runes/i18n.svelte";
  import { ROW, justSwiped, reducedMotion, type Swiped } from "./tabs-bar";

  type RowView = { stage: "idle" | "drag" | "settle" | "out" | "collapse"; offset: number; width: number; height: number; sign: -1 | 1 };

  let { id, swiped, onClose, label, children }: { id: string; swiped: Swiped; onClose: (id: string) => void; label?: string; children: Snippet } = $props();

  let view = $state<RowView>({ stage: "idle", offset: 0, width: 0, height: 0, sign: -1 });
  let gesture: SwipeState = { phase: "idle" };
  let cfg = ROW_SWIPE;
  let box = { width: 0, height: 0 };
  let timers: ReturnType<typeof setTimeout>[] = [];
  $effect(() => () => timers.forEach(clearTimeout));
  const later = (fn: () => void, ms: number) => void timers.push(setTimeout(fn, ms));
  // The pointer that started the gesture: other fingers and pointers are ignored until it ends.
  let pointer = -1;
  const signOf = () => (cfg.allow === "positive" ? 1 : -1) as -1 | 1;
  const settle = () => {
    view = { ...view, stage: "settle", offset: 0 };
    later(() => (view = view.stage === "settle" ? { ...view, stage: "idle" } : view), 200);
  };
  const commit = () => {
    const { width, height } = box;
    const sign = signOf();
    if (reducedMotion()) return onClose(id);
    view = { stage: "out", offset: sign * width, width, height, sign };
    later(() => (view = { stage: "collapse", offset: sign * width, width, height, sign }), 180);
    // The slide-out timer outlives the event that started it: `onClose` is read now, so it is the latest callback.
    later(() => (onClose(id), (view = { stage: "idle", offset: 0, width, height, sign })), 330);
  };
  // touch-action pan-y already keeps the horizontal pan from the browser; this is the backup once the swipe is ours (never while the list scrolls).
  // The non-passive listener exists only during a gesture (a touch pointer down to its end), not on every row at mount: a non-passive touchmove listener makes the browser wait for the script on every scroll.
  let rowEl: HTMLElement | null = null;
  const cancel = (e: TouchEvent) => void (gesture.phase === "dragging" && e.cancelable && e.preventDefault());
  let listening = false;
  const listen = (on: boolean) => {
    const el = rowEl;
    if (!el || on === listening) return;
    if (on) el.addEventListener("touchmove", cancel, { passive: false });
    else el.removeEventListener("touchmove", cancel);
    listening = on;
  };
  $effect(() => () => {
    if (listening) rowEl?.removeEventListener("touchmove", cancel);
    listening = false;
  });
  const feed = (e: PointerEvent, type: "down" | "move" | "up") => {
    const before = gesture;
    const next = swipe(before, { type, p: { x: e.clientX, y: e.clientY, t: performance.now() } }, cfg, box.width);
    gesture = next;
    listen(next.phase === "pending" || next.phase === "dragging");
    if (next.phase === "dragging") {
      swiped.at = performance.now();
      if (before.phase !== "dragging") (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      view = { stage: "drag", offset: next.offset, width: box.width, height: box.height, sign: signOf() };
    } else if (next.phase === "committed") {
      swiped.at = performance.now();
      commit();
    } else if (next.phase === "settling") {
      swiped.at = performance.now();
      settle();
    }
  };
  const active = (e: PointerEvent) => e.pointerId === pointer && (gesture.phase === "pending" || gesture.phase === "dragging");
  const reveal = $derived(view.stage !== "idle" && Math.sign(view.offset) === view.sign);
  const motion = $derived(({ drag: "none", settle: "transform 200ms cubic-bezier(0.2,0,0,1), opacity 200ms", out: "transform 180ms ease-out, opacity 180ms ease-out", collapse: "none", idle: undefined } as Record<RowView["stage"], string | undefined>)[view.stage]);
  const rootStyle = $derived(view.stage === "out" || view.stage === "collapse" ? `height: ${view.stage === "out" ? view.height : 0}px;${view.stage === "collapse" ? " transition: height 150ms ease-out;" : ""}` : undefined);
  const rowStyle = $derived(view.stage === "idle" ? undefined : `transform: translateX(${view.offset}px); opacity: ${opacityFor(view.offset, view.width)}; transition: ${motion};`);
</script>

<div role="presentation" class="relative overflow-hidden" style={rootStyle}>
  {#if reveal}
    <div aria-hidden="true" class={cn("absolute inset-0 flex items-center gap-1.5 bg-destructive/10 px-4 font-medium text-destructive text-sm", view.sign < 0 ? "justify-end" : "justify-start")}>
      <XIcon class="size-4" />
      {t("app.tabs.closeShort")}
    </div>
  {/if}
  <SelectItem
    value={id}
    class={cn(ROW, "touch-pan-y [-webkit-touch-callout:none]")}
    aria-keyshortcuts="Delete"
    aria-label={label}
    style={rowStyle}
    onpointerdown={(e: PointerEvent) => {
      if (e.pointerType === "mouse" || !e.isPrimary || view.stage === "out" || view.stage === "collapse") return;
      rowEl = e.currentTarget as HTMLElement;
      pointer = e.pointerId;
      const r = rowEl.getBoundingClientRect();
      box = { width: r.width, height: r.height };
      cfg = getComputedStyle(rowEl).direction === "rtl" ? { ...ROW_SWIPE, allow: mirror(ROW_SWIPE.allow) } : ROW_SWIPE;
      feed(e, "down");
    }}
    onpointermove={(e: PointerEvent) => active(e) && feed(e, "move")}
    onpointerup={(e: PointerEvent) => {
      if (!active(e)) return;
      feed(e, "up");
      // Done: later moves (a mouse, a pen above the screen) must not run the outcome again.
      gesture = { phase: "idle" };
      listen(false);
    }}
    onpointercancel={(e: PointerEvent) => {
      if (!active(e)) return;
      gesture = { phase: "idle" };
      listen(false);
      if (view.stage === "drag") settle();
    }}
    onclickcapture={(e: MouseEvent) => {
      if (!justSwiped(swiped)) return;
      e.preventDefault();
      e.stopPropagation();
    }}
    onkeydown={(e: KeyboardEvent) => {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      e.preventDefault();
      // The highlight and the focus go to the next row (else the previous one): the focused row is about to be removed.
      const el = e.currentTarget as HTMLElement;
      const rows = [...(el.closest('[role="listbox"]')?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
      const at = rows.indexOf(el);
      const to = rows[at + 1] ?? rows[at - 1];
      onClose(id);
      // After the closed row left the list: focusing it earlier leaves the list's highlight index one too high for the next ArrowDown/ArrowUp.
      setTimeout(() => to?.isConnected && to.focus(), 0);
    }}
  >
    {@render children()}
  </SelectItem>
</div>
