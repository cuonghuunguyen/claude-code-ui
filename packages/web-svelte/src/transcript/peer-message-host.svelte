<script lang="ts">
  // Test host of peer-message.svelte.test.ts: the session pane with the source context of app-root.
  import type { ComponentProps } from "svelte";
  import { QuickCompactSourceContext, type QuickCompactSource } from "@/lib/context";
  import SessionPane from "./session-pane.svelte";

  let { source, ...props }: ComponentProps<typeof SessionPane> & { source: QuickCompactSource } = $props();
  // svelte-ignore state_referenced_locally
  QuickCompactSourceContext.set(source);
</script>

<SessionPane {...props} />
