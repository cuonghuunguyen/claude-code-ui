<script lang="ts">
  import type { Snippet } from "svelte";

  /** Success or error line of a dialog action (the extension's successMessage / errorMessage). */
  let { kind, children }: { kind: "success" | "error" | "warning"; children?: Snippet } = $props();
</script>

<div
  role={kind === "error" ? "alert" : "status"}
  class="self-stretch rounded-md px-3 py-2 text-sm {kind === 'error' ? 'bg-destructive/10 text-destructive' : kind === 'warning' ? 'bg-warning/10 text-foreground' : 'bg-success/10 text-foreground'}"
  data-testid={`banner-${kind}`}
>
  {@render children?.()}
</div>
