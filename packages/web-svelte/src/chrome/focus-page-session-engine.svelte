<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Engine } from "@claude-ui/protocol";
  import { SessionEngineContext } from "@/lib/context";

  interface Props {
    engine: Engine;
    children: Snippet;
  }

  /** Provides the session's Engine to the cards below (React SessionEngineContext.Provider). */
  let { engine, children }: Props = $props();
  SessionEngineContext.set({
    get current() {
      return engine;
    },
  });
</script>

{@render children()}
