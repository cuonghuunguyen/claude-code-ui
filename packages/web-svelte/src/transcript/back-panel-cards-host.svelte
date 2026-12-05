<script lang="ts">
  import { back } from "@/lib/runes/back-marks.svelte";
  import BackReminderCards from "./back-panel-back-reminder-cards.svelte";

  let { onOpen, request }: { onOpen: (sessionId: string, partId: string) => void; request: (m: Record<string, unknown>) => Promise<unknown> } = $props();
  const marks = back();
</script>

<BackReminderCards enabled marks={marks.current} title={() => "My session"} {onOpen} {request} />
