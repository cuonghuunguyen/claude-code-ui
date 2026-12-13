<script lang="ts">
  import type { Snippet } from "svelte";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { PreviewState } from "./artifact-preview.types.ts";

  /** Toolbar (`actions`, Reload), notes, state line and the iframe of a preview state. */
  interface Props {
    state: PreviewState;
    reload: () => void;
    title: string;
    fill?: boolean;
    actions?: Snippet;
    notes?: Snippet;
  }
  let { state, reload, title, fill, actions, notes }: Props = $props();

  const btn = "min-h-11 md:min-h-0";
  const replied = $derived(typeof state === "object" && "url" in state ? state : undefined);
  /** "2 supporting files not loaded: a.css, b.js": the first three names, then an ellipsis. */
  const notLoaded = (names: string[]) => t("files.artifact.notLoaded", { count: names.length, names: names.slice(0, 3).join(", ") + (names.length > 3 ? ", …" : "") });
</script>

<div class={fill ? "flex min-h-0 flex-1 flex-col gap-1" : "space-y-1"}>
  <div class="flex flex-wrap items-center gap-2">
    {@render actions?.()}
    <Button variant="outline" size="sm" class={btn} onclick={reload}>
      {t("files.artifact.reload")}
    </Button>
  </div>
  <p class="text-muted-foreground text-xs">{t("files.artifact.offlineNote")}</p>
  {@render notes?.()}
  {#if replied && replied.unavailable.length > 0}<p class="text-muted-foreground text-xs break-all">{notLoaded(replied.unavailable)}</p>{/if}
  {#if state === "loading"}
    <p aria-live="polite" class="text-muted-foreground text-xs">
      {t("files.artifact.loading")}
    </p>
  {/if}
  {#if typeof state === "object" && "error" in state}
    <p role="alert" class="text-destructive text-xs">
      {state.error}
    </p>
  {/if}
  {#if replied}
    {#key replied.n}
      <iframe
        data-testid="artifact-preview"
        title={t("files.artifact.frameTitle", { title })}
        src={replied.url}
        sandbox="allow-scripts"
        referrerpolicy="no-referrer"
        loading={fill ? undefined : "lazy"}
        class={`block w-full rounded-md border bg-white ${fill ? "min-h-0 flex-1" : "h-[60vh] max-h-[480px]"}`}
      ></iframe>
    {/key}
  {/if}
</div>
