<script lang="ts">
  // Test-only host of the `notifications` rune: it needs a component to live in. Shows the card count; hands the rune's api to `onApi`.
  import type { SessionListItem } from "@claude-ui/protocol";
  import type { Card } from "@web/notify.ts";
  import type { SessionView } from "@web/store.ts";
  import { notifications } from "./notifications.svelte.ts";

  let { views, list, onCard, onApi }: { views: Record<string, SessionView | undefined>; list: SessionListItem[]; onCard?: (card: Card) => void; onApi: (api: ReturnType<typeof notifications>) => void } = $props();
  const api = notifications(() => ({ enabled: true, focused: true, focusPage: false, shown: () => false, list, views, workers: true }), (card) => onCard?.(card));
  // svelte-ignore state_referenced_locally
  onApi(api);
</script>

<p data-testid="n">{api.cards.length}</p>
