<script lang="ts">
  // The panel of a WSL distro or Docker container that is not ready (Open project): the read-only check result, the one action
  // (Install, Update, Reinstall) and the progress or the failure of that action. It never starts anything by
  // itself: the owner calls onRun when a button is pressed (docs/spec.md "Sides").
  import { untrack } from "svelte";
  import CheckIcon from "@lucide/svelte/icons/check";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import MinusIcon from "@lucide/svelte/icons/minus";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import type { SideInfo } from "@claude-ui/protocol";
  import { splitMessage } from "@web/side-info.ts";
  import { actionOf, fixText, phaseText, rowsOf, verdictText, type PanelState, type RunMode } from "@web/side-panel-logic.ts";
  import { Button } from "@/components/ui/button";
  import MessageDetails from "@/components/app/sides-message-details.svelte";
  import { locale, t } from "@/lib/runes/i18n.svelte";
  import ContainerNeeds from "./container-needs.svelte";
  import Elapsed from "./side-panel-elapsed.svelte";

  type Props = {
    side: SideInfo;
    state: PanelState;
    onRun: (mode: RunMode) => void;
    onCheck: () => void;
    /** `side.updateRemote`: the Hub there is older and cannot work with this one (ADR 0009). */
    onUpdateRemote?: () => void;
  };
  let { side, state: panel, onRun, onCheck, onUpdateRemote }: Props = $props();

  type Btn = { label: string; testId: string; onClick: () => void };

  const lang = locale();
  let region = $state<HTMLDivElement | null>(null);
  let buttons = $state<HTMLDivElement | null>(null);
  const primaryEl = () => buttons?.querySelector<HTMLElement>("button") ?? null;
  const label = $derived(side.label);
  // The Hub there cannot work with this one: its row says both versions and the way out; Reinstall here cannot fix it.
  const mismatch = $derived(side.state === "error" ? side.mismatch : undefined);
  const error = $derived(
    mismatch ? (side.message ?? panel.error) : panel.error ?? (side.state === "error" ? (side.message ?? t("app.sidePanel.notRunning", { side: label })) : side.state === "off" ? side.message : undefined),
  );
  // Retry sends the mode that failed. An error the dialog did not cause (a stopped container) only starts what is installed.
  const failed = $derived(panel.failed);
  const inProgress = $derived(!!panel.busy || side.state === "starting");
  const mode = $derived(panel.busy?.mode ?? "needed");
  const phase = $derived(side.phase ?? (panel.check?.verdict === "starting" ? panel.check.phase : undefined) ?? (mode === "never" ? "starting" : "installing"));
  const docker = $derived(side.id.startsWith("docker:"));
  const kindNoun = $derived(docker ? "container" : side.id.startsWith("ssh:") ? "host" : "distro");
  const noun = $derived(t(`app.sidePanel.noun.${kindNoun}`));
  // Installing from the bundle only unpacks; npm (WSL, or a Docker fallback) can take minutes.
  // An install first looks at the container or distro (which install, which parts): no phase yet.
  // An update of the Hub there: the daemon's own text (it updates when nothing runs there).
  const progressText = $derived(
    (lang.locale,
    side.state === "starting" && side.message
      ? side.message
      : !side.phase && mode !== "never" && panel.check?.verdict !== "starting"
        ? t("app.sidePanel.preparing")
        : phase === "installing" && side.bundle
          ? t("app.sidePanel.unpacking", { noun })
          : phaseText(phase, kindNoun === "host")),
  );

  // Focus handling. All four read the active element only when their own trigger changes (the React effects' dependency lists).
  const isLost = (a: Element | null, withRegion = true) => !a || a === document.body || a.getAttribute("role") === "dialog" || (withRegion && !!region?.contains(a));
  // A failed run puts the focus on the primary button.
  $effect(() => {
    const e = panel.error;
    untrack(() => void (e && !panel.checking && primaryEl()?.focus()));
  });
  // While it checks there is no button: the region keeps the focus (unless it is elsewhere in the dialog), and hands it to the primary button after.
  $effect(() => {
    const checking = panel.checking;
    untrack(() => {
      const a = document.activeElement;
      if (checking) {
        if (isLost(a)) region?.focus();
      } else if (a === region) primaryEl()?.focus();
    });
  });
  // The button that started a run goes away (a disabled button loses the focus): the region keeps it, unless it is elsewhere in the dialog.
  $effect(() => {
    const busy = inProgress;
    untrack(() => void (busy && isLost(document.activeElement) && region?.focus()));
  });
  // An older hub: Check again goes away for the plain Install view, so the focus would fall to the body.
  $effect(() => {
    const legacy = panel.legacy;
    untrack(() => void (legacy && isLost(document.activeElement, false) && region?.focus()));
  });

  const btn = "max-md:h-11 max-md:w-full";
  const check = $derived(panel.check);
  const shown = $derived.by(() => {
    void lang.locale;
    const action = check && !mismatch ? actionOf(check, failed !== undefined) : undefined;
    const updateThere = mismatch?.remoteOlder && onUpdateRemote;
    const run = (label: string, m: RunMode, testId: string): Btn => ({ label, testId, onClick: () => onRun(m) });
    const retry = run(t("app.sidePanel.retry"), mismatch ? "never" : (failed ?? "never"), "side-retry");
    const again: Btn | undefined = panel.legacy ? undefined : { label: t("app.sidePanel.checkAgain"), testId: "side-check-again", onClick: onCheck };
    const act = action && run(action.label, action.mode, "side-install");
    const legacyInstall = panel.legacy ? run(t("app.sidePanel.install"), "plain", "side-install") : undefined;
    let primary: Btn | undefined;
    let secondary: Btn | undefined;
    // At most one primary and one secondary button (none while it checks): the failed mode comes first, the other way out second.
    if (updateThere) [primary, secondary] = [{ label: t("app.sidePanel.action.updateRemote"), testId: "side-update-remote", onClick: updateThere }, retry];
    else if (!error) [primary, secondary] = [act ?? legacyInstall, again];
    else if (legacyInstall) [primary, secondary] = [retry, legacyInstall];
    else if (action?.mode === "force") [primary, secondary] = [retry, failed === "force" ? undefined : act];
    else if (action) [primary, secondary] = [failed !== undefined ? run(t(check?.verdict === "update" ? "app.sidePanel.action.retryUpdate" : "app.sidePanel.action.retryInstall"), action.mode, "side-retry") : act, again];
    else [primary, secondary] = [retry, again];
    return { primary, list: [primary, secondary].filter((b): b is Btn => !!b) };
  });
  const fix = $derived((lang.locale, check && check.verdict !== "running" ? fixText(check, label) : undefined));
  const split = $derived(error ? splitMessage(error) : { summary: "", details: undefined });
  const rows = $derived(check ? (lang.locale, rowsOf(check, kindNoun)) : []);
  const verdict = $derived(check ? (lang.locale, verdictText(check.verdict, label, check.facts.hub)) : "");
</script>

<div
  bind:this={region}
  tabindex="-1"
  class="flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto px-6 py-4 text-center text-sm outline-none max-md:px-4 *:first:mt-auto *:last:mb-auto"
  aria-busy={inProgress || !!panel.checking}
  data-testid="side-status"
>
  {#if error && !inProgress}
    <p class="max-h-[min(12rem,40dvh)] w-full max-w-md shrink-0 select-text overflow-y-auto whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]" role="alert" data-testid="side-error">{split.summary}</p>
    {#if split.details}<MessageDetails details={split.details} testId="side-error-details" />{/if}
  {/if}
  {#if panel.checkError && !inProgress}
    <p class="max-h-[min(8rem,30dvh)] w-full max-w-md shrink-0 select-text overflow-y-auto whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]" role="alert">
      {t("app.sidePanel.couldNotCheck", { side: label, error: panel.checkError })}
    </p>
  {/if}
  <!-- What is happening (checking, progress, an older hub). Errors are alerts of their own, outside this region. -->
  <div role="status" aria-live="polite" class="flex w-full max-w-md shrink-0 flex-col items-center gap-3 [&:not(:has(*))]:hidden" data-testid="side-live">
    {#if inProgress}
      <p class="flex flex-wrap items-center justify-center gap-2 text-muted-foreground" data-testid="side-progress">
        <LoaderCircleIcon class="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        {progressText}
        <Elapsed />
      </p>
    {/if}
    {#if inProgress && side.nodeNote}
      <p class="text-muted-foreground [overflow-wrap:anywhere]" data-testid="side-node-note">{t("app.sidePanel.nodeNote", { noun, note: side.nodeNote })}</p>
    {/if}
    {#if inProgress && side.fallback}
      <p class="text-muted-foreground [overflow-wrap:anywhere]" data-testid="side-fallback">{t("app.sidePanel.fallback", { noun, reason: side.fallback })}</p>
    {/if}
    {#if !inProgress}
      {#if panel.checking}
        <p class="flex items-center gap-2 text-muted-foreground">
          <LoaderCircleIcon class="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {t("app.sidePanel.checking", { side: label })}
        </p>
      {/if}
      {#if panel.legacy}<p class="text-muted-foreground">{t("app.sidePanel.legacy", { side: label })}</p>{/if}
    {/if}
  </div>
  {#if inProgress}
    <Button size="sm" disabled aria-busy="true" class="shrink-0 {btn}" data-testid="side-install">
      {mode === "never" ? t("app.sidePanel.starting") : t("app.sidePanel.installing")}
    </Button>
  {:else}
    {#if check && !panel.checking}
      <div class="flex w-full max-w-md shrink-0 flex-col gap-2 text-left" data-testid="side-check">
        <ul class="flex flex-col gap-1">
          {#each rows as r (r.name)}
            <li class="flex flex-wrap items-baseline gap-x-2 [overflow-wrap:anywhere]" data-testid="side-check-row" data-status={r.status}>
              {#if r.status === "ok"}
                <CheckIcon class="size-4 shrink-0 self-center text-success" aria-hidden="true" />
              {:else if r.status === "missing"}
                <TriangleAlertIcon class="size-4 shrink-0 self-center text-destructive" aria-hidden="true" />
              {:else}
                <MinusIcon class="size-4 shrink-0 self-center text-faint" aria-hidden="true" />
              {/if}
              <span class="font-medium">{r.name}</span>
              <span class="text-muted-foreground">{r.value}</span>
            </li>
          {/each}
        </ul>
        <div role="status" aria-live="polite" class="flex flex-col gap-2">
          <p class="font-medium">{verdict}</p>
          {#if fix}<p class="select-text text-muted-foreground [overflow-wrap:anywhere]">{fix}</p>{/if}
          {#if check.facts.install?.method === "npm" && check.verdict !== "installed" && check.verdict !== "running" && !fix?.includes("installs with npm")}
            <p class="select-text text-muted-foreground [overflow-wrap:anywhere]" data-testid="side-check-npm">
              {check.facts.install.reason ? t("app.sidePanel.npmInstallReason", { noun, reason: check.facts.install.reason }) : t("app.sidePanel.npmInstall", { noun })}
            </p>
          {/if}
        </div>
      </div>
    {/if}
    {#if !panel.checking}
      <div bind:this={buttons} class="flex w-full max-w-md shrink-0 flex-wrap justify-center gap-2 max-md:flex-col">
        {#each shown.list as b, i (b.testId)}
          <Button size="sm" variant={i === 0 && b === shown.primary ? "default" : "outline"} onclick={b.onClick} class={btn} data-testid={b.testId}>{b.label}</Button>
        {/each}
      </div>
    {/if}
    {#if docker}<ContainerNeeds check={panel.checking ? undefined : check} />{/if}
  {/if}
</div>
