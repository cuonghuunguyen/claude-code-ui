<script lang="ts">
  // Test host of tool-card.svelte.test.ts (contexts and snippets cannot be set from a .ts test).
  import type { ToolCall } from "@web/store.ts";
  import type { OpenViewer } from "@web/viewer.ts";
  import { ArtifactPreviewContext, ArtifactTabContext, CwdContext, ViewerContext, constant } from "@/lib/context";
  import type { Subagent, ToolResult } from "./tool-card.types.ts";
  import ContextGroup from "./tool-card-context-group.svelte";
  import SubagentGroup from "./tool-card-subagent-group.svelte";
  import ToolBody from "./tool-card-tool-body.svelte";
  import ToolCard from "./tool-card.svelte";
  import SignalFold from "./signal-fold.svelte";

  type Props = {
    kind: "card" | "body" | "context" | "subagent" | "fold";
    call?: ToolCall;
    calls?: ToolCall[];
    part?: Subagent;
    result?: ToolResult;
    awaiting?: boolean;
    awaitingId?: string;
    tail?: boolean;
    cwd?: string;
    viewer?: OpenViewer;
    preview?: boolean;
    tab?: boolean;
  };
  let { kind, call, calls, part, result, awaiting, awaitingId, tail, cwd, viewer, preview, tab }: Props = $props();
  /* svelte-ignore state_referenced_locally */
  if (cwd !== undefined) CwdContext.set(constant(cwd));
  /* svelte-ignore state_referenced_locally */
  if (viewer) ViewerContext.set(viewer);
  /* svelte-ignore state_referenced_locally */
  if (preview) ArtifactPreviewContext.set(async () => ({ url: "/artifact/x/a.html", size: 1, mtime: 1 }));
  /* svelte-ignore state_referenced_locally */
  if (tab) ArtifactTabContext.set(() => {});
</script>

{#if kind === "card"}
  <ToolCard call={call!} {result} {awaiting} />
{:else if kind === "body"}
  <ToolBody call={call!} {result} {tail} />
{:else if kind === "context"}
  <ContextGroup calls={calls!} result={() => undefined} awaiting={(c) => c.id === awaitingId} />
{:else if kind === "subagent"}
  <SubagentGroup part={part!} {awaiting}>
    <span data-testid="child-part">child-part</span>
  </SubagentGroup>
{:else if kind === "fold"}
  <SignalFold id={call!.id} calls={calls!}>
    <span data-testid="child-part">child-part</span>
  </SignalFold>
{/if}
