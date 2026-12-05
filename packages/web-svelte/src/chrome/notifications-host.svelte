<script lang="ts">
  import type { ComponentProps } from "svelte";
  import NotificationStack from "./notifications.svelte";

  // `props` is a reactive object owned by the test; spreading it keeps every key tracked.
  let { props }: { props: Record<string, unknown> } = $props();
</script>

<NotificationStack {...props as unknown as ComponentProps<typeof NotificationStack>} />
