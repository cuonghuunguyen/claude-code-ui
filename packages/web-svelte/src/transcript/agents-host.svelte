<script lang="ts">
  // Test host of agents.svelte.test.ts: provides the agent links and renders the button, the top bar and the not-promptable notice of one view.
  import type { SessionView } from "@web/store.ts";
  import type { AgentLinks } from "@web/workers.ts";
  import { AgentLinksContext } from "@/lib/context";
  import AgentsButton from "./agents.svelte";
  import AgentsNotPromptable from "./agents-not-promptable.svelte";
  import AgentsSubagentBar from "./agents-subagent-bar.svelte";
  import type { Run } from "./agents.types.ts";

  let { view, links, current, run, onOpen, onOpenSession, onStop, stopping, error }: { view: SessionView; links: AgentLinks; current?: string; run?: Run; onOpen: (id?: string) => void; onOpenSession: (id: string) => void; onStop: (id: string) => void; stopping?: boolean; error?: string } = $props();
  AgentLinksContext.set({
    get current() {
      return { links, onOpenSession: (id: string) => onOpenSession(id) };
    },
  });
</script>

<AgentsButton {view} {current} {onOpen} />
{#if run}
  <AgentsSubagentBar {view} {run} {onOpen} />
  <AgentsNotPromptable {view} {run} {onOpen} {onStop} {stopping} {error} />
{/if}
