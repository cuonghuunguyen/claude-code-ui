<script lang="ts">
  import { menuPosition } from "@web/selection-menu.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import { portal } from "@/markdown/portal";
  import type { SelectionAction } from "./selection-menu.types.ts";

  /**
   * Floating menu next to a selection (a Quote-style button row). It knows nothing about the selection source: the caller shows it while a selection exists,
   * supplies the anchor rect and the actions, and drops it on `onDismiss` (Escape, a pointerdown outside (but not on `keepOnPointerDown` elements), focus leaving the source, the scroll in "hide" mode, an action).
   */
  interface Props {
    /** Re-read on every change of what it reads, scroll and resize; undefined hides the menu (anchor outside the visible area). */
    anchor: () => DOMRect | undefined;
    actions: SelectionAction[];
    /** The element holding the selection: Escape and focus inside it do not dismiss the menu. */
    source: () => Element | null;
    onDismiss: () => void;
    /** "hide": any scroll dismisses. "follow": the menu moves with the anchor. */
    onScroll?: "hide" | "follow";
    /** Pointerdown on these elements does not dismiss (a scrollbar inside the source). */
    keepOnPointerDown?: (target: Element) => boolean;
    testId?: string;
  }

  let { anchor, actions, source, onDismiss, onScroll = "follow", keepOnPointerDown, testId = "selection-menu" }: Props = $props();

  const same = (a?: DOMRect, b?: DOMRect) => a === b || (!!a && !!b && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height);

  let rect = $state.raw<DOMRect | undefined>(undefined);
  let root = $state<HTMLDivElement>();
  let width = $state(0);

  const refresh = () => {
    const next = anchor();
    if (!same(rect, next)) rect = next;
  };
  // Initial anchor (React: useState(anchor)), then re-read whenever the anchor's reactive reads change.
  $effect.pre(() => {
    const next = anchor();
    if (!same(rect, next)) rect = next;
  });
  $effect(() => {
    void rect;
    void actions.length;
    width = root?.offsetWidth ?? 0;
  });

  $effect(() => {
    const mode = onScroll;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(refresh);
    };
    const scroll = () => (mode === "hide" ? onDismiss() : update());
    // Escape stops the turn only from the body or the source; elsewhere (dialog, prompt box) it keeps its own meaning.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const f = document.activeElement;
      if (!f || f === document.body || source()?.contains(f) || root?.contains(f)) e.preventDefault();
      onDismiss();
    };
    const inside = (e: Event) => {
      const el = e.target instanceof Element ? e.target : null;
      return !!el && (!!root?.contains(el) || !!source()?.contains(el));
    };
    const down = (e: Event) => {
      const el = e.target instanceof Element ? e.target : null;
      if (root?.contains(el) || (el && keepOnPointerDown?.(el))) return;
      onDismiss();
    };
    const focus = (e: Event) => !inside(e) && onDismiss();
    document.addEventListener("scroll", scroll, { capture: true, passive: true });
    window.addEventListener("resize", update);
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("focusin", focus);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", update);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("focusin", focus);
    };
  });

  const coarse = !!window.matchMedia?.("(pointer: coarse)").matches;
  const place = $derived(rect ? menuPosition(rect, { width: window.innerWidth, height: window.innerHeight }, coarse, width) : undefined);
</script>

{#if rect && place}
  <div
    bind:this={root}
    use:portal
    role="toolbar"
    aria-label={t("common.selection.label")}
    data-testid={testId}
    class="fixed z-50 flex rounded-lg bg-popover p-0.5 shadow-md ring-1 ring-border {coarse ? 'gap-2' : 'gap-0.5'}"
    style="left: {place.left}px; top: {place.top}px; transform: {place.transform};"
  >
    {#each actions as a (a.id)}
      <Button
        size="sm"
        variant="secondary"
        title={a.title}
        disabled={a.disabled}
        data-testid="{testId}-{a.id}"
        class="pointer-coarse:min-h-11 {coarse ? 'min-h-11 px-4' : ''}"
        onpointerdown={(e) => e.preventDefault()}
        onmousedown={(e) => e.preventDefault()}
        onclick={() => (a.onSelect(), onDismiss())}
      >
        {@render a.icon()}
        {a.label}
      </Button>
    {/each}
  </div>
{/if}
