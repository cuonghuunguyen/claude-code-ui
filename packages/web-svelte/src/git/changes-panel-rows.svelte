<script lang="ts">
  // The virtualized lines of the Changes list (3000 changed files must not mount 3000 rows). Owns the virtualizer: a scroll updates this component only.
  // `scroller`: the scrolling element (read lazily, it mounts after this component). `bind:this` gives `scrollToIndex`.
  // `dynamic`: lines of unknown height (an accordion row with its diff open) are measured; else every line is `size` tall.
  import { createVirtualizer, observeElementRect } from "@tanstack/svelte-virtual";
  import { untrack, type Snippet } from "svelte";
  import { get } from "svelte/store";

  type Props = {
    scroller: () => HTMLElement | undefined;
    count: number;
    size: number;
    dynamic?: boolean;
    keyOf: (index: number) => string;
    /** One line, absolutely placed: `start` is its offset, `measure` the action to put on its element when `dynamic`. */
    line: Snippet<[number, number, (node: Element) => { destroy(): void }]>;
    label: string;
    class?: string;
    /** The first and last line mounted (overscan included), after every change of the window. */
    onWindow?: (first: number, last: number) => void;
  };
  let { scroller, count, size, dynamic, keyOf, line, label, class: className, onWindow }: Props = $props();

  const v = createVirtualizer<HTMLElement, Element>({
    count: untrack(() => count),
    getScrollElement: () => scroller() ?? null,
    estimateSize: () => untrack(() => size),
    getItemKey: (i) => untrack(() => keyOf(i)),
    overscan: 10,
    initialRect: { width: 0, height: window.innerHeight },
    // Zero size (jsdom, a hidden tab) keeps the last size.
    observeElementRect: (inst, cb) => observeElementRect(inst, (r) => void (r.height && cb(r))),
  });
  $effect(() => {
    const n = count;
    const s = size;
    const k = keyOf;
    // Reads the first key: `keyOf` reads the parent's list, so a changed list of the same length re-keys the lines (no stale size or state on a reused line).
    void (n && k(0));
    const inst = get(v);
    inst.setOptions({ ...inst.options, count: n, estimateSize: () => s, getItemKey: (i) => k(i) });
    // Fixed lines are sized again on a new size; measured lines (dynamic) keep their sizes, `measure()` would drop them.
    if (!dynamic) inst.measure();
  });
  export const scrollToIndex = (i: number) => get(v).scrollToIndex(i, { align: "auto" });
  const items = $derived($v.getVirtualItems());
  $effect(() => {
    const first = items[0]?.index ?? 0;
    const last = items.at(-1)?.index ?? -1;
    untrack(() => onWindow?.(first, last));
  });
  const measure = (node: Element) => {
    get(v).measureElement(node);
    return { destroy: () => void get(v).measureElement(null) };
  };
</script>

<ul class={className} style="position: relative; height: {$v.getTotalSize()}px" aria-label={label}>
  {#each items as it (it.key)}
    {@render line(it.index, it.start, dynamic ? measure : () => ({ destroy() {} }))}
  {/each}
</ul>
