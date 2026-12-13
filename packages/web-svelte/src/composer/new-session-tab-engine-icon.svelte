<script lang="ts">
  import type { Engine } from "@claude-ui/protocol";
  import EngineLogo from "@/components/app/engine-tag-logo.svelte";

  let { engine }: { engine: Engine } = $props();
</script>

<EngineLogo {engine} aria-hidden="true" />
