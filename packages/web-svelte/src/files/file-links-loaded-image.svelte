<script lang="ts">
  import { CwdContext, FileImageContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";

  /** Candidate files in order: the first that loads is shown. */
  let { paths, alt }: { paths: string[]; alt?: string } = $props();
  const load = FileImageContext.get();
  const cwd = CwdContext.get();
  let url = $state<string>();
  let failed = $state(false);
  $effect(() => {
    const ps = paths;
    const dir = cwd.current;
    let live = true;
    const tryFrom = (i: number): void =>
      void load?.(ps[i]!, dir).then(
        (u) => live && (url = u),
        () => live && (i + 1 < ps.length ? tryFrom(i + 1) : (failed = true)),
      );
    url = undefined;
    failed = false;
    if (ps.length) tryFrom(0);
    return () => void (live = false);
  });
</script>

{#if !url || failed}
  <span class="text-muted-foreground">{alt || (failed ? t("files.image.unavailable") : "")}</span>
{:else}
  <img src={url} {alt} loading="lazy" class="h-auto max-w-full rounded" onerror={() => (failed = true)} />
{/if}
