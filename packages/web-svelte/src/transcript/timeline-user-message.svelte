<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Part } from "@claude-ui/protocol";
  import type { SessionView } from "@web/store.ts";
  import { MessageActions } from "@/components/ai-elements/message";
  import { landing } from "@/lib/runes/flight.svelte";
  import PartView from "./timeline-part-view.svelte";

  interface Props {
    part: Extract<Part, { type: "user_text" }>;
    view: SessionView;
    index: number;
    pending?: boolean;
    actions: Snippet | null;
    children?: Snippet;
  }

  let { part, view, index, pending, actions, children }: Props = $props();
</script>

<!-- A user prompt row: bubble, hover actions, extras (rewind panel). A pending one keeps the actions' space, invisible and inert. -->
<!-- 12px item gap + 12px = OpenCode 24px turn gap. -->
<div {@attach landing(part.text)} class="group flex flex-col gap-1 {index ? 'mt-3' : ''}" data-testid="user-message" data-part="user-message" data-pending={pending ? "" : undefined}>
  <PartView {part} {view} />
  <!-- Shown on hover or keyboard focus (OpenCode user bubble). -->
  <MessageActions
    class={pending ? "invisible ml-auto" : "ml-auto opacity-0 transition-opacity motion-reduce:transition-none group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"}
    inert={pending || undefined}
    aria-hidden={pending || undefined}
  >
    {@render actions?.()}
  </MessageActions>
  {@render children?.()}
</div>
