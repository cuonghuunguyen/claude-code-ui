<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    field: string;
    children: Snippet;
    label?: string;
    onOpen?: () => void;
  }

  const TRIGGER = "cursor-pointer rounded-md px-1 -mx-1 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring min-h-6 pointer-coarse:min-h-11";

  let { field, children, label, onOpen }: Props = $props();
  const id = $props.id();
</script>

{#if !onOpen}
  <span data-field={field} class="flex items-center">{@render children()}</span>
{:else}
  <!-- The visible text stays the accessible name (WCAG 2.5.3); the label only describes the click. -->
  <button type="button" data-field={field} aria-describedby={id} class="flex items-center {TRIGGER}" onclick={onOpen}>{@render children()}</button>
  <span {id} hidden>{label}</span>
{/if}
