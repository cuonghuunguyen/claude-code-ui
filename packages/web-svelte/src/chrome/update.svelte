<script lang="ts">
  // Update notice: available -> installing -> waiting for busy sessions -> restarting. "Not yet" hides a version.
  import DownloadIcon from "@lucide/svelte/icons/download";
  import type { Request } from "@web/client.ts";
  import { TOAST_CARD } from "@/components/app/toast.svelte";
  import { locale, t } from "@/lib/runes/i18n.svelte";
  import type { UpdateInfo } from "./update.types.ts";
  import { ACTION, DISMISSED_KEY, dismissed, installUpdate, updateText } from "./update.ts";

  interface Props {
    update: UpdateInfo;
    request: (m: Request) => Promise<unknown>;
  }

  let { update, request }: Props = $props();
  const loc = locale();
  let hiddenFor = $state<string | null>(dismissed());
  let error = $state<string>();
  const phase = $derived(update.state?.phase);
  const hidden = $derived(hiddenFor === update.version && !phase);
  const fail = (e: Error) => e.message !== "disconnected" && (error = e.message);
  const install = () => {
    error = undefined;
    installUpdate(request).catch(fail);
  };
  const notYet = () => {
    try {
      localStorage.setItem(DISMISSED_KEY, update.version);
    } catch {}
    error = undefined;
    hiddenFor = update.version;
  };
  const text = $derived.by(() => (void loc.locale, updateText(update, error)));
  const actions = $derived<[string, () => void][]>(
    error || !phase ? [[error ? t("app.update.tryAgain") : t("app.update.updateRestart"), install], [t("app.update.notYet"), notYet]] : phase === "waiting" ? [[t("app.update.restartNow"), () => void request({ type: "update.restart", now: true }).catch(fail)]] : [],
  );
</script>

{#if !hidden}
  <div role="status" data-testid="update-toast" class="{TOAST_CARD} flex items-start gap-2.5">
    <DownloadIcon aria-hidden="true" class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
    <div class="flex min-w-0 flex-1 flex-col gap-0.5">
      <p class="truncate text-[13px] leading-5 font-medium">{text.title}</p>
      {#if text.description}
        <p class="text-[13px] leading-5 text-muted-foreground [overflow-wrap:anywhere] {error ? 'max-h-40 overflow-y-auto font-mono text-xs whitespace-pre-wrap' : ''}">{text.description}</p>
      {/if}
      {#if actions.length > 0}
        <div class="mt-2 flex flex-wrap gap-4">
          {#each actions as [label, onClick] (label)}
            <button type="button" class={ACTION} onclick={onClick}>{label}</button>
          {/each}
        </div>
      {/if}
    </div>
  </div>
{/if}
