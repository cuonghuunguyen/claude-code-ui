<script lang="ts">
  import type { SessionListItem } from "@claude-ui/protocol";
  import { waitingRequests } from "@web/focus.ts";
  import type { SessionView } from "@web/store.ts";
  import FocusPage from "./focus-page.svelte";

  type State = { list: SessionListItem[]; views: Record<string, SessionView | undefined>; unread: string[]; activity: Record<string, number> };
  let { model, onOpenSession, onCancelContinue }: { model: State; onOpenSession: (id: string) => void; onCancelContinue: (id: string) => void } = $props();
  let selected = $state<string>();
  const waiting = $derived(waitingRequests(model.list, model.views, new Map(), Date.now()));
</script>

<FocusPage
  list={model.list}
  views={model.views}
  worktrees={{}}
  {waiting}
  {selected}
  onSelect={(id) => (selected = id)}
  onRespond={() => {}}
  onAnswer={() => {}}
  {onOpenSession}
  unread={new Set(model.unread)}
  activity={(id) => model.activity[id] ?? model.list.find((x) => x.id === id)?.lastActivity ?? 0}
  {onCancelContinue}
/>
