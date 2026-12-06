<script lang="ts">
  import { focusOnMount } from "@/lib/focus-on-mount";
  import { untrack } from "svelte";
  import { browserLogs, logFileName, saveKeepLogs, type BrowserLogger } from "@web/browser-logs.ts";
  import { downloadText } from "@web/download.ts";
  import { Button } from "@/components/ui/button";
  import Switch from "@/components/app/switch.svelte";
  import { keepLogs } from "@/lib/runes/browser-logs.svelte";
  import { locale, t } from "@/lib/runes/i18n.svelte";
  import { BUTTON } from "./about-settings.ts";

  type Props = { logger?: Pick<BrowserLogger, "stats" | "exportText" | "clear" | "state" | "setEnabled"> };
  let { logger = browserLogs }: Props = $props();

  type Status = { count: number; oldest?: number; unavailable: boolean };
  const keepRune = keepLogs();
  const keep = $derived(keepRune.current);
  const lang = locale();
  let status = $state<Status>();
  let confirm = $state(false);
  const refresh = () => {
    // `stats` flushes first, so entries logged a moment ago count; it also settles `state`.
    void logger.stats().then(
      (s) => (status = { ...s, unavailable: logger.state() === "unavailable" }),
      () => (status = { count: 0, unavailable: true }),
    );
  };
  $effect(() => {
    logger;
    keep;
    untrack(refresh);
  });

  const unavailable = $derived(status?.unavailable ?? false);
  const none = $derived(!status || status.count === 0);
  const text = $derived(
    unavailable
      ? t("browserLogs.unavailable")
      : !keep
        ? t("browserLogs.off")
        : !status
          ? ""
          : status.count === 0
            ? t("browserLogs.empty")
            : t("browserLogs.count", { count: status.count, oldest: status.oldest === undefined ? "" : new Date(status.oldest).toLocaleString(lang.locale) }),
  );
  const exportLogs = () =>
    void logger.exportText().then((body) => {
      downloadText(logFileName(new Date()), body);
      refresh();
    });
  const clear = () => {
    confirm = false;
    void logger.clear().then(refresh, refresh);
  };
</script>

<section aria-labelledby="settings-browser-logs" class="mt-4 flex flex-col" data-testid="settings-browser-logs">
  <h3 id="settings-browser-logs" class="pb-1 font-medium text-[13px] text-muted-foreground">{t("browserLogs.title")}</h3>
  <div class="flex items-center gap-3 border-t py-2">
    <div class="min-w-0 flex-1">
      <span class="block text-sm">{t("browserLogs.keep")}</span>
      <span id="settings-browser-logs-hint" class="block text-muted-foreground text-xs">{t("browserLogs.keepHint")}</span>
    </div>
    <Switch on={keep} label={t("browserLogs.keep")} held={false} onToggle={(on) => saveKeepLogs(on, logger as BrowserLogger)} title={t("browserLogs.keep")} describedBy="settings-browser-logs-hint" testId="settings-browser-logs-keep" />
  </div>
  <p role="status" class="border-t py-2 text-muted-foreground text-xs [overflow-wrap:anywhere]" data-testid="settings-browser-logs-status">{text}</p>
  <div class="flex flex-wrap items-center gap-2 border-t py-2">
    <button type="button" class={BUTTON} disabled={unavailable || none} onclick={exportLogs} data-testid="settings-browser-logs-export">{t("browserLogs.export")}</button>
    {#if !confirm}
      <button type="button" class={BUTTON} disabled={unavailable || none} onclick={() => (confirm = true)} data-testid="settings-browser-logs-clear">{t("browserLogs.clear")}</button>
    {:else}
      <div class="flex w-full flex-wrap items-center gap-2" data-testid="settings-browser-logs-clear-confirm">
        <span class="text-sm">{t("browserLogs.clearConfirm")}</span>
        <Button variant="destructive" class="max-md:h-11" onclick={clear} data-testid="settings-browser-logs-clear-yes">{t("browserLogs.clearYes")}</Button>
        <Button variant="secondary" class="max-md:h-11" onclick={() => (confirm = false)} {@attach focusOnMount}>{t("browserLogs.cancel")}</Button>
      </div>
    {/if}
  </div>
</section>
