<script lang="ts">
  // Test host of raw-part.svelte.test.ts: provides the login context.
  import { ClaudeLoginContext } from "@/lib/context";
  import RawPart from "./raw-part.svelte";

  let { message, onLogin }: { message: unknown; onLogin?: () => void } = $props();
  // svelte-ignore state_referenced_locally
  if (onLogin) ClaudeLoginContext.set(onLogin);
</script>

<RawPart {message} />
