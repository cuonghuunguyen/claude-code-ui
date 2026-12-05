<script lang="ts">
  import { LIST, permission, question, running } from "@web/addon-preview-data.ts";
  import { waitingRequests } from "@web/focus.ts";
  import FocusPage from "../chrome/focus-page.svelte";

  let { run }: { run: number } = $props();

  const noop = () => {};
  let selected = $state<string>();
  const views = { "s-need": permission(), "s-ask": question(), "s-run": running() };
  const list = [LIST[1]!, { ...LIST[1]!, id: "s-ask", title: "Choose the button placement" }, LIST[0]!];
  const waiting = waitingRequests(list, views, new Map(), Date.now());
</script>

<div class="flex h-[34rem] min-w-0 flex-col">
  {#key run}
    <FocusPage {list} {views} worktrees={{}} {waiting} {selected} onSelect={(id) => (selected = id)} onRespond={noop} onAnswer={noop} onOpenSession={noop} unread={new Set()} activity={() => Date.now() - 5000} onCancelContinue={noop} />
  {/key}
</div>
