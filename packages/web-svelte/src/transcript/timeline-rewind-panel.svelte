<script lang="ts">
  import { onMount } from "svelte";
  import type { RewindMode, RewindPreview } from "@claude-ui/protocol";
  import { relPath } from "@web/paths.ts";
  import { rewindOptions } from "@web/rewind.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    cwd: string;
    preview: () => Promise<RewindPreview>;
    rewind: (mode: RewindMode) => Promise<void>;
    onCancel: () => void;
  }

  let { cwd, preview: loadPreview, rewind, onCancel }: Props = $props();
  let preview = $state.raw<RewindPreview>();
  let error = $state<string>();
  let busy = $state(false);
  onMount(() => void loadPreview().then((p) => (preview = p), (e: Error) => (error = e.message)));
  const run = async (mode: RewindMode) => {
    busy = true;
    error = undefined;
    try {
      await rewind(mode);
    } catch (e) {
      error = (e as Error).message;
      // Of now: a turn can be new since.
      if (preview?.lastTurn) preview = await loadPreview().catch(() => preview);
      busy = false;
    }
  };
  const options = $derived(preview ? rewindOptions(preview) : []);
</script>

<div class="ml-auto flex w-full max-w-md flex-col gap-2 rounded-lg border p-3 text-sm" data-testid="rewind-panel">
  {#if !preview && !error}<p class="text-muted-foreground">{t("app.rewindPanel.checking")}</p>{/if}
  {#if preview && preview.filesChanged.length > 0}
    <div>
      <p class="text-muted-foreground text-xs">
        {t("app.rewindPanel.restore", { count: preview.filesChanged.length, insertions: preview.insertions, deletions: preview.deletions })}
      </p>
      <ul class="font-mono text-xs" data-testid="rewind-files">
        {#each preview.filesChanged as f (f)}
          <li class="truncate" title={f}>
            {relPath(f, cwd)}
          </li>
        {/each}
      </ul>
    </div>
  {/if}
  {#if preview?.filesKept}<p class="text-muted-foreground" data-testid="rewind-files-kept">{t("app.rewindPanel.filesKept")}</p>{/if}
  {#if preview && !options.length}<p class="text-muted-foreground">{t("app.rewindPanel.nothing")}</p>{/if}
  {#if error}<p class="text-destructive">{error}</p>{/if}
  <div class="flex flex-wrap gap-2">
    {#each options as o (o.mode)}
      <Button size="sm" variant={o.mode === "both" ? "default" : "outline"} disabled={busy} onclick={() => run(o.mode)}>
        {o.label}
      </Button>
    {/each}
    <Button size="sm" variant="ghost" onclick={onCancel}>
      {t("app.rewindPanel.cancel")}
    </Button>
  </div>
</div>
