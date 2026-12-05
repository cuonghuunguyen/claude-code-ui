<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Rect } from "@web/aside.ts";

  interface Props {
    title: string;
    readOnly: boolean;
    minimized: boolean;
    rect: Rect;
    /** Stacking index: chips of minimized popups stack by it. */
    index: number;
    id: string;
    onRect: (r: Rect) => void;
    onMinimize: () => void;
    onRestore: () => void;
    onClose: () => void;
    onKeep: () => void;
    /** Pointer or focus entered the popup: raise it and make it the one Esc applies to. */
    onFocus: () => void;
    /** Discussion Point mode (docs/spec.md "Discussion mode"): the header says "Point: <excerpt>", the quote sits under it, no Keep as session, the footer holds Done and the outcome. */
    point?: { heading: string; quote?: string; footer?: Snippet };
    children: Snippet;
  }

  let { title, readOnly, minimized, rect, index, id, onRect, onMinimize, onRestore, onClose, onKeep, onFocus, point, children }: Props = $props();
  void [title, readOnly, minimized, rect, index, id, onRect, onMinimize, onRestore, onClose, onKeep, onFocus, point, children];
</script>

<div data-stub="aside-popup"></div>
