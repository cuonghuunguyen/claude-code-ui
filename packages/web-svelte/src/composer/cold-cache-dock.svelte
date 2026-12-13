<script lang="ts">
  // Quick compact before a prompt to a cold session (docs/spec.md "Quick compact" › "Cold cache"): composer dock above the input, the continue-dock anatomy.
  import ZapIcon from "@lucide/svelte/icons/zap";
  import { Button } from "@/components/ui/button";
  import { focusOnMount } from "@/lib/focus-on-mount";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    tokens: number;
    cap: number;
    /** Compact and send / Send; `always` = "Don't ask again" was checked. */
    onPick: (choice: "compact" | "send", always: boolean) => void;
  }

  let { tokens, cap, onPick }: Props = $props();
  let always = $state(false);
  const k = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  role="group"
  aria-label={t("session.coldCache.label")}
  data-testid="cold-cache"
  class="flex w-full flex-col gap-2 rounded-xl border-[0.5px] bg-muted py-2 pr-2 pl-4 text-sm"
  onkeydown={(e) => e.key === "Escape" && (e.preventDefault(), onPick("send", always))}
>
  <div class="flex items-center gap-2">
    <ZapIcon aria-hidden class="size-4 shrink-0 text-muted-foreground" />
    <span class="min-w-0 flex-1">{t("session.coldCache.text", { from: k(tokens), to: k(cap) })}</span>
  </div>
  <div class="flex flex-wrap items-center gap-2">
    <Button size="sm" onclick={() => onPick("compact", always)} data-testid="cold-cache-compact" class="max-md:min-h-11" {@attach focusOnMount}>
      {t("session.coldCache.compact")}
    </Button>
    <Button variant="ghost" size="sm" onclick={() => onPick("send", always)} data-testid="cold-cache-send" class="max-md:min-h-11">
      {t("session.coldCache.send")}
    </Button>
    <label class="flex items-center gap-2 text-muted-foreground max-md:min-h-11">
      <input type="checkbox" bind:checked={always} data-testid="cold-cache-remember" class="size-4" />
      {t("session.coldCache.remember")}
    </label>
  </div>
</div>
