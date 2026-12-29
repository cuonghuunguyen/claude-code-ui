<script lang="ts">
  import { untrack } from "svelte";
  import type { PlanUsage } from "@claude-ui/protocol";
  import FolderCogIcon from "@lucide/svelte/icons/folder-cog";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { NAME, STROKE, TEXT, headline, limitText, lower, planLevel, resetText } from "@web/plan-meter-logic.ts";
  import { ringWindow } from "@web/usage-ring.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { usageRing } from "@/lib/runes/usage-ring.svelte";
  import { Popover, PopoverTrigger } from "@/components/ui/popover";
  import Ring from "./context-meter-ring.svelte";
  import PlanPopup from "./plan-meter-plan-popup.svelte";
  import type { PlanAccounts, PlanProject } from "./plan-meter.types.ts";

  /** Plan usage meter (Claude Code /usage): the headline window (the worst one when warning) as ring + percent in the titlebar; click shows every window with its reset time. */
  interface Props {
    usage: PlanUsage;
    switcher?: PlanAccounts;
    project?: PlanProject;
    /** `/usage`: each new number opens the popover. */
    openSeq?: number;
    /** Where the focus goes when a popup a slash command opened closes (default: its trigger). */
    returnFocus?: () => HTMLElement | null;
  }

  let { usage, switcher, project, openSeq, returnFocus }: Props = $props();
  let open = $state(false);
  let byCommand = $state(false);
  // Only a request that arrives after this mounted opens it.
  let seen = untrack(() => openSeq);
  $effect(() => {
    if (openSeq !== undefined && openSeq !== seen) untrack(() => ((seen = openSeq), (byCommand = true), (open = true)));
  });
  const ring = usageRing();
  const level = $derived(planLevel(usage));
  // Settings > Usage limits > Usage ring shows: the number and ring follow the chosen window; level, color and icon stay with the worst one.
  const head = $derived(ringWindow(usage.windows, ring.current) ?? headline(usage.windows, level));
  const limited = $derived(usage.status === "rejected");
  const unavailable = $derived(usage.windows.length === 0 && usage.auth === "oauth_token");
  const summary = $derived(
    limited
      ? t("app.plan.summaryLimited", { limit: `${lower(limitText(usage))}${usage.statusResetsAt ? `, ${lower(resetText(usage.statusResetsAt))}` : ""}` })
      : unavailable
        ? t("app.plan.oauthUnavailable")
        : t("app.plan.summaryWindow", { name: NAME[level](), window: head ? `${head.label} ${head.percent}%${head.resetsAt ? `, ${lower(resetText(head.resetsAt))}` : ""}` : t("app.plan.noWindows") }),
  );
  const named = $derived(project ? t("app.plan.namedProject", { account: project.account, project: project.name, summary }) : usage.account ? `${usage.account}: ${summary}` : summary);
</script>

<Popover bind:open>
  <PopoverTrigger
    aria-label={t("app.plan.showDetails", { summary: named })}
    title={named}
    data-testid="plan-meter"
    onpointerdown={() => (byCommand = false)}
    data-level={level}
    data-unavailable={unavailable || undefined}
    class="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs tabular-nums outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent max-md:h-11 pointer-coarse:h-11 {unavailable ? 'max-md:min-w-11 max-md:justify-center pointer-coarse:min-w-11 pointer-coarse:justify-center ' : ''}{level === 'ok' ? 'text-muted-foreground hover:text-foreground data-popup-open:text-foreground' : TEXT[level]}"
  >
    <!-- Color is not the only signal: the warning and limit states add an icon. -->
    {#if level === "ok"}
      <Ring percent={head?.percent ?? 0} progress={STROKE[level]} />
    {:else}
      <TriangleAlertIcon class="size-3.5 shrink-0" data-testid="plan-warning-icon" aria-hidden="true" />
    {/if}
    {head ? `${head.percent}%` : "–"}
    <!-- Not color only: icon and name. Below md the name only fits in the popover (the titlebar is taken by the tab switcher). -->
    {#if project}
      <span data-testid="plan-account-chip" class="flex min-w-0 items-center gap-1 text-muted-foreground">
        <FolderCogIcon class="size-3.5 shrink-0" aria-hidden="true" />
        <span data-testid="plan-account-name" class="max-w-32 truncate max-md:hidden">{project.account}</span>
      </span>
    {/if}
  </PopoverTrigger>
  <PlanPopup {usage} side="bottom" {switcher} {project} finalFocus={byCommand ? () => returnFocus?.() : undefined} />
</Popover>
