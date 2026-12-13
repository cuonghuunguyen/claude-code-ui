<script lang="ts">
  import type { UpdateCheckResult } from "@claude-ui/protocol";
  import type { Request, RequestError } from "@web/client.ts";
  import { locale, t } from "@/lib/runes/i18n.svelte";
  import { BUTTON, checkError, installUpdate, updateText } from "./about-settings.ts";
  import type { UpdateInfo } from "./update.types.ts";

  /** `onCheckUpdate`: App's check (it also brings the notice back). `update`: what the daemon announced. */
  type Props = { update?: UpdateInfo; onCheckUpdate: () => Promise<UpdateCheckResult>; request?: (m: Request) => Promise<unknown> };
  let { update, onCheckUpdate, request }: Props = $props();

  let checking = $state(false);
  let result = $state<{ upToDate?: string; error?: string }>();
  const phase = $derived(update?.state?.phase);
  const check = () => {
    checking = true;
    result = undefined;
    onCheckUpdate()
      .then((r) => (result = r.latest ? {} : { upToDate: r.current }))
      .catch((e: RequestError) => (result = { error: checkError(e) }))
      .finally(() => (checking = false));
  };
  const install = () => {
    result = undefined;
    // The notice shows the phases from here on; a failure also comes back as update_available.
    if (request) installUpdate(request).catch((e: Error) => e.message !== "disconnected" && (result = { error: e.message }));
  };
  const loc = locale();
  const status = $derived(
    checking
      ? t("app.update.checking")
      : result?.error
        ? result.error
        : update && phase
          ? (void loc.locale, updateText(update).title)
          : update
            ? t("app.update.availableText", { version: update.version, current: update.current })
            : result?.upToDate
              ? t("app.update.upToDate", { version: result.upToDate })
              : t("about.autoCheck"),
  );
</script>

<div class="flex flex-wrap items-center gap-x-3 gap-y-2 border-t py-2" data-testid="settings-about-updates">
  <div class="min-w-0 flex-1 max-md:basis-full">
    <span class="block text-sm">{t("about.updates")}</span>
    <span role="status" class="block text-muted-foreground text-xs [overflow-wrap:anywhere]">{status}</span>
  </div>
  {#if update && !phase && request}
    <button type="button" class={BUTTON} onclick={install} data-testid="settings-about-update">{t("app.update.updateRestart")}</button>
  {/if}
  <button type="button" class={BUTTON} onclick={check} disabled={checking || !!phase} data-testid="settings-about-check">{t("about.check")}</button>
</div>
