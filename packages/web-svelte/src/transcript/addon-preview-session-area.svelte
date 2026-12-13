<script lang="ts">
  import type { Snippet } from "svelte";
  import { phaseOf } from "@web/lifecycle.ts";
  import type { SessionView } from "@web/store.ts";
  import { justFinished } from "@/lib/runes/lifecycle.svelte";

  /** The `session-area` element of App with its lifecycle attributes from the real helpers (data-just-finished). */
  interface Props {
    id: string;
    view: SessionView;
    children?: Snippet;
  }
  let { id, view, children }: Props = $props();

  const card = "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-raised";
  const phase = $derived(phaseOf(view));
  const finished = justFinished(() => id, () => phase);
</script>

<div class={`${card} relative h-[34rem]`} data-testid="session-area" data-part="session-area" data-preview-standin="" data-phase={phase} data-just-finished={finished.current ? "" : undefined}>
  {@render children?.()}
</div>
