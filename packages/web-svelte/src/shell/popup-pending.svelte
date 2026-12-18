<script lang="ts">
  // GH-1264: the Popup window of an Aside while `aside.open` forks it: the header of the Aside popup and a skeleton. The main window navigates this window to the Aside's popup page.
  import MessageSquareIcon from "@lucide/svelte/icons/message-square";
  import XIcon from "@lucide/svelte/icons/x";
  import { Badge } from "@/components/ui/badge";
  import { Button } from "@/components/ui/button";
  import SessionSkeleton from "@/transcript/session-skeleton.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  let { title }: { title: string } = $props();
  const header = $derived(t("session.asideOverlay.title", { title }));
  $effect(() => void (document.title = header));
  // Nobody will navigate this window once its main tab is gone.
  $effect(() => {
    const timer = setInterval(() => (!window.opener || window.opener.closed) && window.close(), 1000);
    return () => clearInterval(timer);
  });
</script>

<div class="flex h-dvh min-h-0 flex-col bg-background text-foreground" data-testid="popup-window" data-popup-kind="aside" data-popup-pending="">
  <header class="flex h-10 shrink-0 items-center gap-2 border-b px-3 max-md:h-11" data-testid="popup-header">
    <MessageSquareIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    <h1 class="min-w-0 flex-1 truncate font-medium text-sm" data-testid="popup-title">{header}</h1>
    <Badge variant="secondary">{t("session.asideOverlay.readOnly")}</Badge>
    <Button type="button" variant="ghost" size="icon-sm" class="max-md:size-11" aria-label={t("app.popup.close")} title={t("app.popup.close")} data-testid="popup-close" onclick={() => window.close()}><XIcon /></Button>
  </header>
  <main class="flex min-h-0 min-w-0 flex-1 flex-col"><SessionSkeleton /></main>
</div>
