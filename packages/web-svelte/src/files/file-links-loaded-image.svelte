<script lang="ts">
  import { CwdContext, FileImageContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";

  let { path, alt }: { path: string; alt?: string } = $props();
  const load = FileImageContext.get();
  const cwd = CwdContext.get();
  let url = $state<string>();
  let failed = $state(false);
  $effect(() => {
    const p = path;
    const dir = cwd.current;
    let live = true;
    load?.(p, dir).then(
      (u) => live && (url = u),
      () => live && (failed = true),
    );
    return () => void (live = false);
  });
</script>

{#if !url || failed}
  <span class="text-muted-foreground">{alt || (failed ? t("files.image.unavailable") : "")}</span>
{:else}
  <img src={url} {alt} loading="lazy" class="h-auto max-w-full rounded" onerror={() => (failed = true)} />
{/if}
