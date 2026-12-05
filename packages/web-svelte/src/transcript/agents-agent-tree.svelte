<script lang="ts">
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import CornerLeftUp from "@lucide/svelte/icons/corner-left-up";
  import Network from "@lucide/svelte/icons/network";
  import type { SessionView } from "@web/store.ts";
  import type { AgentLinks } from "@web/workers.ts";
  import { flatten, isRunning, rowKey, runDuration, type RowNode } from "@web/agents-runs.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import AgentsStatusMark from "./agents-status-mark.svelte";
  import AgentsWorkerMark from "./agents-worker-mark.svelte";
  import { now, statusLabel, workerLabel } from "./agents.svelte.ts";

  interface Props {
    view: SessionView;
    current?: string;
    links: AgentLinks;
    onOpen: (id?: string) => void;
    onOpenSession: (id: string) => void;
    onClose: () => void;
  }

  let { view, current, links, onOpen, onOpenSession, onClose }: Props = $props();
  let closedOpen = $state(false);
  const rows = $derived(flatten(view, links, closedOpen));
  const clock = now(() => rows.some((r) => r.kind === "run" && isRunning(r.run)));
  // The focused row by key: a worker that moves into the collapsed Closed group leaves the rows, focus goes to that group's header.
  let focusKey = $state(
    (() => {
      const found = rows.findIndex((r) => r.kind === "run" && r.run.id === current);
      return rowKey(rows[found >= 0 ? found : rows.findIndex((r) => r.kind === "session")]!);
    })(),
  );
  const setFocus = (i: number) => (focusKey = rowKey(rows[i]!));
  const items: (HTMLLIElement | null)[] = [];
  const at = $derived.by(() => {
    const foundAt = rows.findIndex((r) => rowKey(r) === focusKey);
    const fallback = ["closed", "workers", "session"].map((k) => rows.findIndex((r) => r.kind === k)).find((i) => i >= 0)!;
    return foundAt >= 0 ? foundAt : fallback;
  });
  // The popup opens with the current node focused, so the arrow keys work at once.
  $effect(() => {
    void [at, focusKey, rows.length];
    items[at]?.focus();
  });
  const activate = (row: RowNode) => {
    if (row.kind === "run") onOpen(row.run.id);
    else if (row.kind === "session") onOpen(undefined);
    else if (row.kind === "coordinator") onOpenSession(row.id);
    else if (row.kind === "worker") onOpenSession(row.worker.id);
    else if (row.kind === "closed") closedOpen = !closedOpen;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const row = rows[at]!;
    const firstChild = rows.findIndex((r) => r.parent === at);
    const closed = row.kind === "closed" ? row : undefined;
    const next: Record<string, number | undefined> = {
      ArrowDown: Math.min(at + 1, rows.length - 1),
      ArrowUp: Math.max(at - 1, 0),
      Home: 0,
      End: rows.length - 1,
      ArrowLeft: closed?.open ? undefined : row.parent,
      ArrowRight: closed && !closed.open ? undefined : firstChild >= 0 ? firstChild : undefined,
    };
    if (e.key in next) {
      e.preventDefault();
      if (e.key === "ArrowLeft" && closed?.open) closedOpen = false;
      else if (e.key === "ArrowRight" && closed && !closed.open) closedOpen = true;
      else if (next[e.key] !== undefined) setFocus(next[e.key]!);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      activate(row);
    } else if (e.key === "Escape") {
      // Handled here: the session's Esc would stop the turn.
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<ul role="tree" aria-label={t("sidebar.agents.map")} class="max-h-[min(60vh,420px)] overflow-y-auto" onkeydown={onKeyDown}>
  {#each rows as r, i (rowKey(r))}
    {@const run = r.kind === "run" ? r.run : undefined}
    {@const name = r.kind === "run" ? r.run.description || t("sidebar.agents.subagentRun") : r.kind === "session" ? t("sidebar.agents.session") : r.kind === "coordinator" ? t("sidebar.agents.coordinator", { title: r.title }) : r.kind === "workers" ? t("sidebar.agents.workers") : r.kind === "worker" ? r.worker.name : t("sidebar.agents.closedCount", { count: r.n })}
    {@const status = run ? `${statusLabel(run.status)}, ${runDuration(run, clock.current)}` : r.kind === "worker" ? t("sidebar.agents.workerState", { state: workerLabel(r.worker.state) }) : ""}
    {@const selected = (r.kind === "run" || r.kind === "session") && (run?.id ?? undefined) === current}
    {@const inert = r.kind === "workers"}
    {@const testId = r.kind === "run" || r.kind === "session" ? "agent-node" : `agent-${r.kind}`}
    <!-- Runs, Workers and the open Closed node show their children (aria-expanded): the map shows the whole tree, except closed workers. -->
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <li
      bind:this={items[i]}
      role="treeitem"
      aria-level={r.level}
      aria-posinset={r.pos}
      aria-setsize={r.size}
      aria-expanded={r.kind === "closed" ? r.open : r.children ? true : undefined}
      aria-selected={selected}
      aria-label={status ? `${name}, ${status}` : name}
      tabindex={i === at ? 0 : -1}
      data-testid={testId}
      data-status={run?.status}
      data-state={r.kind === "worker" ? r.worker.state : undefined}
      data-session-id={r.kind === "worker" ? r.worker.id : undefined}
      onclick={() => activate(r)}
      onfocus={() => setFocus(i)}
      style={`padding-left: ${8 + (r.level - 1) * 16}px`}
      class={`flex min-h-8 items-center gap-2 rounded-md pr-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-info pointer-coarse:min-h-11 ${inert ? "cursor-default" : "cursor-pointer hover:bg-accent"} ${selected ? "bg-accent" : ""}`}
    >
      {#if run}
        <AgentsStatusMark {run} />
      {:else if r.kind === "worker"}
        <AgentsWorkerMark state={r.worker.state} />
      {:else if r.kind === "coordinator"}
        <CornerLeftUp aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
      {:else if r.kind === "closed"}
        <ChevronRight aria-hidden="true" class={`size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none ${r.open ? "rotate-90" : ""}`} />
      {:else}
        <Network aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
      {/if}
      <span title={r.kind === "worker" ? r.worker.title : name} class={`min-w-0 flex-1 truncate ${r.kind === "session" || r.kind === "workers" ? "font-medium" : ""} ${r.kind === "worker" && r.level === 3 ? "text-muted-foreground" : ""}`}>
        {name}
      </span>
      {#if run}
        <span aria-hidden="true" class="shrink-0 text-[12px] text-muted-foreground tabular-nums">
          {statusLabel(run.status)} · {runDuration(run, clock.current)}
        </span>
      {/if}
      {#if r.kind === "worker"}
        <span aria-hidden="true" class="shrink-0 text-[12px] text-muted-foreground">
          {workerLabel(r.worker.state)}
        </span>
      {/if}
    </li>
  {/each}
</ul>
