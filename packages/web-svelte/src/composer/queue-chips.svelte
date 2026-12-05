<script lang="ts">
  import type { QueuedPrompt } from "@claude-ui/protocol";
  import type { Held } from "./queue-chips.types.ts";

  interface Props {
    items: QueuedPrompt[];
    held?: Held;
    /** Why a bash item cannot run now (Send now is disabled with it as tooltip); undefined = it can. */
    bashWait?: string;
    onSendNow: (id: string) => void;
    onEdit: (id: string) => void;
    onDelete: (id: string) => void;
    /** Focus has nowhere to go: the last chip was removed by its own button. */
    onEmpty?: () => void;
  }

  let { items, held, bashWait, onSendNow, onEdit, onDelete, onEmpty }: Props = $props();
  void [items, held, bashWait, onSendNow, onEdit, onDelete, onEmpty];
</script>

<div data-stub="queue-chips"></div>
