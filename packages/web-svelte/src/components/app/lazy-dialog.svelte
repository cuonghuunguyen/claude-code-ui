<script lang="ts">
  // OnFirstOpen: a lazy dialog, mounted from its first open on (it stays mounted after, so its close animation and state are kept): until then
  // its chunk is not fetched. `open` false before the first open renders nothing.
  // Replaces React.lazy + Suspense: pass `load` (`() => import("./x-dialog.svelte")`) and `props` for the dialog, or render `children` directly (a chunk already loaded).
  import { untrack, type Component, type Snippet } from "svelte";
  import DialogFallback from "./lazy-dialog-dialog-fallback.svelte";

  type Props = {
    open: boolean;
    load?: () => Promise<{ default: Component<any> }>;
    props?: Record<string, unknown>;
    children?: Snippet;
    /** Shown while the chunk loads and `open` (default: DialogFallback). */
    fallback?: Snippet;
  };
  let { open, load, props = {}, children, fallback }: Props = $props();
  let seen = $state(untrack(() => open));
  $effect.pre(() => {
    if (open) seen = true;
  });
</script>

{#if seen}
  {#if load}
    {#await load()}
      {#if open}{#if fallback}{@render fallback()}{:else}<DialogFallback />{/if}{/if}
    {:then m}
      {@const Dialog = m.default}
      <Dialog {...props} />
    {/await}
  {:else}
    {@render children?.()}
  {/if}
{/if}
