<script lang="ts">
  import type { Snippet } from "svelte";
  import { Button } from "@/components/ui/button";

  type Props = { label: string; title?: string; disabled?: boolean; onClick: () => void; children?: Snippet };
  let { label, title, disabled, onClick, children }: Props = $props();
</script>

<Button variant="ghost" size="icon-sm" aria-label={label} title={title ?? label} {disabled} onclick={onClick} class="text-muted-foreground max-md:size-11">
  {@render children?.()}
</Button>
