<script lang="ts">
  import Network from "@lucide/svelte/icons/network";
  import type { SessionView } from "@web/store.ts";
  import { wholeParts } from "@web/store.ts";
  import { isRunning } from "@web/agents-runs.ts";
  import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
  import { AgentLinksContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import AgentsAgentTree from "./agents-agent-tree.svelte";
  import { GHOST, type Run } from "./agents.types.ts";

  // Subagent runs (CONTEXT.md "Subagent run"): Agents button in the prompt toolbar (only with a run, a worker or a coordinator) and the agent map popover: a tree with the session as root.
  // `current`: the run whose view shows (undefined = the session view). Arrow keys move, Enter opens, Esc closes.
  interface Props {
    view: SessionView;
    current?: string;
    onOpen: (id?: string) => void;
    side?: "top" | "bottom";
  }

  let { view, current, onOpen, side = "top" }: Props = $props();
  let open = $state(false);
  const all = $derived(wholeParts(view).filter((p): p is Run => p.type === "subagent"));
  // The links change while a session runs: the context is a Ref, read as `ctx.current` each time.
  const ctx = AgentLinksContext.get();
  const links = $derived(ctx.current.links);
  // Another session's tab hides this pane (Activity), which would freeze the closing popup: it opens that tab once the map is closed.
  let target: string | undefined;
  const running = $derived(all.filter(isRunning).length + links.workers.filter((w) => w.state === "running").length);
  const label = $derived(running ? t("sidebar.agents.agentsRunning", { count: running }) : t("sidebar.agents.agents"));
</script>

{#if all.length || links.workers.length || links.closed.length || links.coordinator}
  <Popover
    bind:open
    onOpenChange={(o) => {
      // Reopened before the close of a worker row finished: that worker is no longer wanted.
      if (o) target = undefined;
    }}
    onOpenChangeComplete={(o) => {
      if (o || !target) return;
      const id = target;
      target = undefined;
      ctx.current.onOpenSession(id);
    }}
  >
    <PopoverTrigger aria-label={label} title={label} data-testid="agents-button" class={`${GHOST} flex shrink-0 items-center`}>
      <Network aria-hidden="true" class="size-4" />
      <span class="hidden @2xl:inline">{t("sidebar.agents.agents")}</span>
      {#if running > 0}
        <span data-testid="agents-running" class="min-w-4 rounded-full bg-accent px-1 text-center text-xs text-foreground tabular-nums">
          {running}
        </span>
      {/if}
    </PopoverTrigger>
    <PopoverContent
      {side}
      align={side === "top" ? "start" : "end"}
      sideOffset={6}
      collisionPadding={16}
      positionerClass="z-50"
      initialFocus={false}
      data-testid="agent-map"
      class="w-96 max-w-[calc(100vw-32px)] origin-(--transform-origin) rounded-2xl border bg-popover p-1 text-popover-foreground text-sm shadow-floating outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 motion-reduce:animate-none"
    >
      <PopoverTitle class="px-2 pt-1.5 pb-1 font-medium text-[13px] text-muted-foreground">{t("sidebar.agents.map")}</PopoverTitle>
      <AgentsAgentTree
        {view}
        {current}
        {links}
        onOpen={(id) => {
          open = false;
          onOpen(id);
        }}
        onOpenSession={(id) => {
          target = id;
          open = false;
        }}
        onClose={() => (open = false)}
      />
    </PopoverContent>
  </Popover>
{/if}
