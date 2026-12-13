<script lang="ts">
  // The call's diff; a switch shows the current file instead.
  import Columns2Icon from "@lucide/svelte/icons/columns-2";
  import Rows2Icon from "@lucide/svelte/icons/rows-2";
  import { loadStyle, saveStyle, type DiffStyle } from "@web/changes-panel-prefs.ts";
  import { cn } from "@web/lib/utils";
  import { callPath, type ViewerTarget } from "@web/viewer.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import { narrow as narrowRune } from "@/lib/runes/narrow.svelte";
  import InputDiff from "@/transcript/tool-card-input-diff.svelte";
  import FileBody from "./viewer-dialog-file-body.svelte";
  import Header from "./viewer-dialog-header.svelte";
  import OpenInFiles from "./viewer-dialog-open-in-files.svelte";
  import type { Client } from "./viewer-dialog.types.ts";

  let { client, cwd, call, text, onOpenInEditor, onOpenInTab }: { client: Client; cwd: string; call: Extract<ViewerTarget, { kind: "diff" }>["call"]; text: string; onOpenInEditor?: (path: string, line?: number) => void; onOpenInTab?: (path: string) => void } = $props();
  let show = $state<"diff" | "file">("diff");
  let chosen = $state<DiffStyle>(loadStyle());
  const narrow = narrowRune();
  const style = $derived<DiffStyle>(narrow.current ? "unified" : chosen);
  const path = $derived(callPath(call));
</script>

{#snippet switcher()}
  <div class="flex rounded-md bg-secondary p-0.5" role="group" aria-label={t("files.viewer.view")}>
    {#each ["diff", "file"] as const as s (s)}
      <Button size="sm" variant="ghost" aria-pressed={show === s} class={cn("max-md:h-11", show === s && "bg-card shadow-xs hover:bg-card")} onclick={() => (show = s)} data-testid={`viewer-show-${s}`}>
        {s === "diff" ? t("files.viewer.diff") : t("files.viewer.file")}
      </Button>
    {/each}
  </div>
{/snippet}

{#if show === "file"}
  <FileBody {client} {cwd} {path} {text} controls={switcher} {onOpenInEditor} {onOpenInTab} />
{:else}
  <Header {text}>
    {@render switcher()}
    {#if !narrow.current}
      <div class="flex rounded-md bg-secondary p-0.5" role="group" aria-label={t("files.diffView")}>
        {#each ["unified", "split"] as const as s (s)}
          <Button
            size="icon-sm"
            variant="ghost"
            aria-pressed={style === s}
            aria-label={s === "unified" ? t("files.diffUnified") : t("files.diffSplit")}
            title={s === "unified" ? t("files.diffUnified") : t("files.diffSplit")}
            class={cn(style === s && "bg-card shadow-xs hover:bg-card")}
            onclick={() => ((chosen = s), saveStyle(s))}
            data-testid={`viewer-diff-${s}`}
          >
            {#if s === "unified"}<Rows2Icon />{:else}<Columns2Icon />{/if}
          </Button>
        {/each}
      </div>
    {/if}
    <OpenInFiles {path} onOpen={onOpenInEditor} onTab={onOpenInTab} {cwd} />
  </Header>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div tabindex="0" aria-label={t("files.viewer.diff")} class="min-h-0 flex-1 overflow-auto p-2 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
    <InputDiff tool={call.tool} input={call.input} diffStyle={style} />
  </div>
{/if}
