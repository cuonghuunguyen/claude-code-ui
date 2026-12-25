<script lang="ts" module>
  export { ENGINE_NAME } from "@web/engine-name.ts";
</script>

<script lang="ts">
  import type { Engine } from "@claude-ui/protocol";
  import { ENGINE_NAME, engineName } from "@web/engine-name.ts";
  import EngineLogo from "./engine-tag-logo.svelte";

  /**
   * The Engine a session runs on (absent = claude): static, its logo alone (shape tells them apart, never color), the name in a
   * tooltip and for screen readers. Icon-only so a narrow sidebar row keeps its width for the title.
   */
  let { engine = "claude" }: { engine?: Engine } = $props();
  const name = $derived(engineName(engine));
</script>

<span class="inline-flex shrink-0 items-center text-muted-foreground" title={name} data-testid="engine-tag" data-engine={engine}>
  <EngineLogo {engine} aria-hidden="true" class="size-3.5" />
  <!-- Without a mark (a newer daemon's engine) the name is shown. -->
  <span class={ENGINE_NAME[engine] ? "sr-only" : "text-xs"}>{name}</span>
</span>
