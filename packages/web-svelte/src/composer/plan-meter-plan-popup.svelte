<script lang="ts">
  import type { PlanUsage } from "@claude-ui/protocol";
  import CheckIcon from "@lucide/svelte/icons/check";
  import FolderCogIcon from "@lucide/svelte/icons/folder-cog";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { GLOBAL_ROW, limitText, linkClass, resetText, rowClass } from "@web/plan-meter-logic.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { PopoverClose, PopoverContent, PopoverTitle } from "@/components/ui/popover";
  import PlanWindowRow from "./plan-meter-plan-window-row.svelte";
  import type { PlanAccounts, PlanProject } from "./plan-meter.types.ts";

  /** Every window with its reset time; a Popover child (titlebar meter, status bar). */
  interface Props {
    usage: PlanUsage;
    side: "top" | "bottom";
    finalFocus?: () => HTMLElement | null | undefined;
    switcher?: PlanAccounts;
    project?: PlanProject;
  }

  let { usage, side, switcher, project, finalFocus }: Props = $props();
  const choices = $derived(
    switcher
      ? [
          ...(project ? [{ id: GLOBAL_ROW, name: t("app.plan.accountGlobal", { name: project.globalName }) }] : []),
          ...(switcher.envToken ? [{ id: "", name: t("app.plan.accountDefault") }] : []),
          { id: "cli", name: t("app.plan.accountCli") },
          ...switcher.accounts,
        ]
      : [],
  );
  const canSwitch = $derived(choices.length > 1);
  const limited = $derived(usage.status === "rejected");
  // Mounted only while open: "in 2h 5m" stays current while it shows.
  let now = $state(Date.now());
  $effect(() => {
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 15_000);
    return () => clearInterval(timer);
  });
  const account = $derived(project?.account ?? usage.account);
</script>

<PopoverContent
  {side}
  {finalFocus}
  align="end"
  sideOffset={6}
  positionerClass="z-50"
  data-testid="plan-usage"
  class="w-72 max-w-[calc(100vw-32px)] origin-(--transform-origin) rounded-2xl border bg-popover p-3 text-popover-foreground text-sm shadow-floating outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 motion-reduce:animate-none"
>
  <div class="flex items-baseline justify-between gap-2">
    <PopoverTitle class="font-medium">{t("app.plan.name")}</PopoverTitle>
    {#if usage.plan}<span class="text-muted-foreground text-xs">{t("app.plan.planName", { plan: `${usage.plan[0]!.toUpperCase()}${usage.plan.slice(1)}` })}</span>{/if}
  </div>
  {#if account}
    <p data-testid="plan-account" class="mt-1 text-muted-foreground text-xs">{t("app.plan.account", { name: account })}</p>
  {/if}
  {#if project}
    <p data-testid="plan-project" class="mt-0.5 flex items-center gap-1 text-muted-foreground text-xs">
      <FolderCogIcon class="size-3.5 shrink-0" aria-hidden="true" />
      {t("app.plan.setByProject", { project: project.name })}
    </p>
  {/if}
  {#if usage.auth === "oauth_token"}
    <p data-testid="plan-auth-note" class="mt-2 text-muted-foreground text-xs">
      {usage.windows.length ? t("app.plan.oauthPartial") : `${t("app.plan.oauthUnavailable")}. ${usage.account ? t("app.plan.oauthAccountNote") : t("app.plan.oauthNote")}`}
    </p>
  {/if}
  {#if limited}
    <p data-testid="plan-limit" class="mt-2 flex items-start gap-1.5 text-destructive text-xs">
      <TriangleAlertIcon class="mt-px size-3.5 shrink-0" aria-hidden="true" />
      {`${limitText(usage)}.${usage.statusResetsAt ? ` ${resetText(usage.statusResetsAt, now)}` : ""}${canSwitch ? ` ${t("app.plan.switchHint")}` : ""}`}
    </p>
  {/if}
  {#if usage.windows.length > 0}
    <ul class="mt-3 flex flex-col gap-3">
      {#each usage.windows as w (`${w.kind}:${w.label}`)}
        <PlanWindowRow {w} {now} />
      {/each}
    </ul>
  {/if}
  {#if canSwitch && switcher}
    <div data-testid="plan-accounts" class="mt-3 border-t pt-2">
      <p class="mb-1 text-muted-foreground text-xs">{project ? t("app.plan.switchProjectAccount") : t("app.plan.switchAccount")}</p>
      <div role="radiogroup" aria-label={t("app.plan.accountsLabel")} class="flex flex-col">
        {#each choices as c (c.id || "default")}
          {@const on = c.id === switcher.active || (!switcher.envToken && switcher.active === "" && c.id === "cli")}
          <button
            type="button"
            role="radio"
            aria-checked={on}
            data-testid="plan-account-option"
            onclick={() => !on && (c.id === GLOBAL_ROW ? project?.onGlobal() : switcher.onSwitch(c.id))}
            class={rowClass}
          >
            <span class="min-w-0 flex-1 truncate">{c.name}</span>
            {#if on}<CheckIcon class="size-3.5 shrink-0" aria-hidden="true" />{/if}
          </button>
        {/each}
      </div>
      {#if project?.onSettings || switcher.onManage}
        <div class="mt-1 flex flex-wrap items-center gap-x-1">
          <!-- The dialog takes the focus: the popover closes with the click. -->
          {#if project?.onSettings}
            <PopoverClose data-testid="plan-project-settings" onclick={project.onSettings} class={linkClass}>{t("app.plan.projectSettings")}</PopoverClose>
          {/if}
          {#if switcher.onManage}
            <button type="button" data-testid="plan-manage-accounts" onclick={switcher.onManage} class={linkClass}>{t("app.plan.manageAccounts")}</button>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</PopoverContent>
