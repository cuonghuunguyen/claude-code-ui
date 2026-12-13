<script lang="ts">
  import type { UpdateCheckResult } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import { WEB_VERSION } from "@web/version.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import UpdatesRow from "./about-settings-updates-row.svelte";
  import type { UpdateInfo } from "./update.types.ts";

  /** `onCheckUpdate`: App's check; none: no Updates row. `update`: what the daemon announced. */
  type Props = { daemonVersion?: string; update?: UpdateInfo; onCheckUpdate?: () => Promise<UpdateCheckResult>; request?: (m: Request) => Promise<unknown> };
  let { daemonVersion, update, onCheckUpdate, request }: Props = $props();
</script>

{#snippet row(id: string, label: string, value: string)}
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <span id={`settings-about-${id}-label`} class="min-w-0 flex-1 text-sm">{label}</span>
    <code aria-labelledby={`settings-about-${id}-label`} class="select-text rounded bg-muted px-1.5 py-0.5 font-mono text-xs" data-testid={`settings-about-${id}`}>{value}</code>
  </div>
{/snippet}

<section aria-labelledby="settings-about" class="flex flex-col" data-testid="settings-about">
  <h3 id="settings-about" class="pb-1 font-medium text-[13px] text-muted-foreground">{t("about.title")}</h3>
  {@render row("web", t("about.web"), WEB_VERSION)}
  {#if daemonVersion}{@render row("daemon", t("about.daemon"), daemonVersion)}{/if}
  {#if onCheckUpdate}<UpdatesRow {update} {onCheckUpdate} {request} />{/if}
  <p class="pt-2 text-muted-foreground text-xs">{t("about.hint")}</p>
</section>
