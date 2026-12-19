<script lang="ts">
  // "Watched by Assistant" (docs/spec.md "Assistant: watch"): a 12px icon after a sidebar row's title, or a chip in the session header whose popover offers Unwatch.
  import EyeIcon from "@lucide/svelte/icons/eye";
  import { Button } from "@/components/ui/button";
  import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    variant?: "icon" | "chip";
    assistantTitle?: string;
    onOpenAssistant?: () => void;
    /** Rejects on failure (the caller shows the error). */
    onUnwatch?: () => Promise<unknown>;
  }

  let { variant = "icon", assistantTitle, onOpenAssistant, onUnwatch }: Props = $props();
  let open = $state(false);
  let busy = $state(false);

  async function unwatch() {
    busy = true;
    try {
      await onUnwatch?.();
      open = false;
    } catch {
      // The caller shows the error and restores the list.
    } finally {
      busy = false;
    }
  }
</script>

{#if variant === "chip"}
  <Popover bind:open>
    <PopoverTrigger
      aria-label={t("assistant.watch.badge")}
      title={t("assistant.watch.badge")}
      data-testid="assistant-watched-badge"
      class="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-xs border-[0.5px] bg-muted px-1 text-[11px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-popup-open:text-foreground"
    >
      <EyeIcon class="size-3" aria-hidden="true" />
      <span aria-hidden="true">{t("assistant.watch.chip")}</span>
    </PopoverTrigger>
    <PopoverContent
      align="start"
      sideOffset={6}
      positionerClass="z-50"
      class="w-64 max-w-[calc(100vw-2rem)] origin-(--transform-origin) rounded-2xl border bg-popover p-3 text-popover-foreground text-sm shadow-floating outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 motion-reduce:animate-none"
    >
      <p class="font-medium">{t("assistant.watch.by", { title: assistantTitle || t("assistant.name") })}</p>
      <div class="mt-2 flex flex-wrap gap-1">
        <Button variant="outline" size="sm" class="max-md:h-11" onclick={() => ((open = false), onOpenAssistant?.())} data-testid="assistant-watched-open-assistant">{t("assistant.watch.openAssistant")}</Button>
        <Button variant="outline" size="sm" class="max-md:h-11" disabled={busy} onclick={() => void unwatch()} data-testid="assistant-watched-unwatch">{t("assistant.watch.unwatch")}</Button>
      </div>
    </PopoverContent>
  </Popover>
{:else}
  <span class="inline-flex shrink-0 text-muted-foreground" title={t("assistant.watch.badge")} data-testid="assistant-watched-icon">
    <EyeIcon class="size-3" aria-hidden="true" />
    <span class="sr-only">{t("assistant.watch.badge")}</span>
  </span>
{/if}
