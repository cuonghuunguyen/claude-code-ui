<script lang="ts">
  import type { ConnectionStatus } from "@web/client.ts";
  import { CONNECTION_STYLE, connectionKey } from "@web/app-connection.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    status: ConnectionStatus;
  }
  let { status }: Props = $props();
</script>

<div class="flex items-center gap-2 text-muted-foreground text-xs" data-testid="connection-status" data-status={status} role="status">
  <span class={`size-2 rounded-full ${CONNECTION_STYLE[status]}`} aria-hidden="true"></span>
  {t(connectionKey(status))}
</div>
