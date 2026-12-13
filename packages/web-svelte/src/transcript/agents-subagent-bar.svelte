<script lang="ts">
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import type { SessionView } from "@web/store.ts";
  import { isRunning, runDuration, runOf, runsOf } from "@web/agents-runs.ts";
  import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
  import { t } from "@/lib/runes/i18n.svelte";
  import Agents from "./agents.svelte";
  import AgentsStatusMark from "./agents-status-mark.svelte";
  import { now, statusLabel } from "./agents.svelte.ts";
  import { GHOST, type Run } from "./agents.types.ts";

  /** Top bar of the subagent view (OpenCode child session header): Back, parent / description, status and duration, Children, Agents. */
  interface Props {
    view: SessionView;
    run: Run;
    onOpen: (id?: string) => void;
  }

  let { view, run, onOpen }: Props = $props();
  const parent = $derived(runOf(view, run.parentId));
  const children = $derived(runsOf(view, run.id));
  const clock = now(() => isRunning(run) || children.some(isRunning));
  const back = $derived(parent ? t("sidebar.agents.backTo", { name: parent.description || t("sidebar.agents.parentRun") }) : t("sidebar.agents.backToSession"));
</script>

<header class="flex h-12 shrink-0 items-center gap-1 border-b px-2 sm:px-4" data-testid="subagent-bar">
  <button type="button" aria-label={back} title={back} data-testid="subagent-back" class={`${GHOST} flex w-7 shrink-0 items-center justify-center px-0! pointer-coarse:w-11`} onclick={() => onOpen(parent?.id)}>
    <ArrowLeft aria-hidden="true" class="size-4" />
  </button>
  <button type="button" tabindex={-1} aria-hidden="true" class="hidden min-w-0 max-w-[30%] cursor-pointer truncate text-[13px] text-muted-foreground hover:text-foreground sm:block" onclick={() => onOpen(parent?.id)}>
    {parent ? parent.description || t("sidebar.agents.subagentRun") : t("sidebar.agents.session")}
  </button>
  <span aria-hidden="true" class="hidden px-1 text-[11px] text-muted-foreground sm:inline">/</span>
  <h1 class="min-w-0 flex-1 truncate font-medium text-[13px]" data-testid="subagent-title">
    {run.description || t("sidebar.agents.subagentRun")}
  </h1>
  <span class="flex shrink-0 items-center gap-1 text-[12px] text-muted-foreground tabular-nums" data-testid="subagent-status">
    <AgentsStatusMark {run} />{statusLabel(run.status)}<span class="hidden sm:inline"> · {runDuration(run, clock.current)}</span>
  </span>
  {#if children.length > 0}
    <Menu>
      <MenuTrigger aria-label={t("sidebar.agents.childrenAria", { count: children.length })} data-testid="subagent-children" class={`${GHOST} flex shrink-0 items-center`}>
        <span class="hidden sm:inline">{t("sidebar.agents.children")}</span>
        <span class="tabular-nums">{children.length}</span>
        <ChevronDown aria-hidden="true" class="size-4" />
      </MenuTrigger>
      <MenuContent side="bottom" align="end" sideOffset={4} collisionPadding={16} positionerClass="z-50" class="w-72 max-w-[calc(100vw-32px)] rounded-2xl border bg-popover p-0.5 text-popover-foreground text-sm shadow-floating outline-none">
        {#each children as c (c.id)}
          <MenuItem data-testid="subagent-child" onclick={() => onOpen(c.id)} class="flex h-7 cursor-pointer items-center gap-2 rounded-sm px-3 outline-none data-highlighted:bg-accent pointer-coarse:h-11">
            <AgentsStatusMark run={c} />
            <span title={c.description || t("sidebar.agents.subagentRun")} class="min-w-0 flex-1 truncate">
              {c.description || t("sidebar.agents.subagentRun")}
            </span>
            <span class="shrink-0 text-[12px] text-muted-foreground tabular-nums">{runDuration(c, clock.current)}</span>
          </MenuItem>
        {/each}
      </MenuContent>
    </Menu>
  {/if}
  <Agents {view} current={run.id} {onOpen} side="bottom" />
</header>
