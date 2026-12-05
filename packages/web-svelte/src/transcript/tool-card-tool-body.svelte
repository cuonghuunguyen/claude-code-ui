<script lang="ts">
  // The body of a tool card: an addon that draws this tool (GH-516) with "Show raw" for the built-in body, else the built-in body.
  import { rendererFor } from "@web/addons.ts";
  import type { ToolCall } from "@web/store.ts";
  import { AddonsContext } from "@/lib/context";
  import AddonBlock from "@/markdown/addon-render.svelte";
  import BuiltinToolBody from "./tool-card-builtin-tool-body.svelte";
  import type { ToolResult } from "./tool-card.types.ts";

  interface Props {
    call: ToolCall;
    result?: ToolResult;
    plan?: string;
    tail?: boolean;
  }

  let { call, result, plan, tail }: Props = $props();
  const addons = AddonsContext.get();
  const target = $derived(`tool:${call.tool}`);
  const claimed = $derived(!!result && !!rendererFor(addons.current, target));
</script>

{#snippet builtin()}<BuiltinToolBody {call} {result} {plan} {tail} />{/snippet}

{#if claimed}
  <AddonBlock {target} payload={{ tool: { name: call.tool, input: call.input, result: result!.output } }} raw={builtin} />
{:else}
  {@render builtin()}
{/if}
