<script lang="ts" module>
  export { ENGINE_NAME } from "@web/engine-name.ts";
</script>

<script lang="ts">
  import type { Engine } from "@claude-ui/protocol";
  import { ENGINE_NAME } from "@web/engine-name.ts";
  import EngineLogo from "./engine-tag-logo.svelte";

  /**
   * The Engine a session runs on (absent = claude): static, its logo alone (shape tells them apart, never color), the name in a
   * tooltip and for screen readers. Icon-only so a narrow sidebar row keeps its width for the title.
   */
  let { engine = "claude" }: { engine?: Engine } = $props();
  const name = $derived(ENGINE_NAME[engine]);
</script>

<span class="inline-flex shrink-0 items-center text-muted-foreground" title={name} data-testid="engine-tag" data-engine={engine}>
  <EngineLogo {engine} aria-hidden="true" class="size-3.5" />
  <span class="sr-only">{name}</span>
</span>
