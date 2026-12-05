<script lang="ts">
  // The file read-only: CodeMirror, or the media viewer for images, SVG, video and audio. A snapshot at open; Reload re-reads it.
  import RotateCwIcon from "@lucide/svelte/icons/rotate-cw";
  import type { EditorView } from "@codemirror/view";
  import type { FsMediaResult, FsReadResult } from "@claude-ui/protocol";
  import type { RequestError } from "@web/client.ts";
  import { mediaKind, readFailure } from "@web/files.ts";
  import type { Snippet } from "svelte";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import CodeEditor from "./files-panel-code-editor.svelte";
  import MediaView from "./media-view.svelte";
  import Header from "./viewer-dialog-header.svelte";
  import OpenInFiles from "./viewer-dialog-open-in-files.svelte";
  import type { Client } from "./viewer-dialog.types.ts";

  type Loaded = { kind: "text"; doc: string } | { kind: "media"; media: FsMediaResult } | { kind: "error"; text: string; notice: boolean };

  /** `text`: the dialog's title; `controls`: buttons of the caller before the open and reload buttons. */
  let { client, cwd, path, line, text, controls, onOpenInEditor, onOpenInTab }: { client: Client; cwd: string; path: string; line?: number; text: string; controls?: Snippet; onOpenInEditor?: (path: string, line?: number) => void; onOpenInTab?: (path: string) => void } = $props();
  let reload = $state(0);
  let loaded = $state.raw<Loaded>();
  const viewRef: { current: EditorView | undefined } = { current: undefined };
  const noop = () => {};

  $effect(() => {
    void reload;
    const c = client;
    const p = path;
    let live = true;
    (async () => {
      try {
        if (mediaKind(p)) {
          const media = await c.request<FsMediaResult>({ type: "fs.media", path: p });
          if (live) loaded = { kind: "media", media };
        } else {
          const r = await c.request<FsReadResult>({ type: "fs.read", path: p });
          if (live) loaded = { kind: "text", doc: r.content };
        }
      } catch (e) {
        if (live) loaded = { kind: "error", ...readFailure(e as RequestError) };
      }
    })();
    return () => {
      live = false;
    };
  });
</script>

<Header {text}>
  {@render controls?.()}
  <OpenInFiles {path} {line} onOpen={onOpenInEditor} onTab={onOpenInTab} {cwd} />
  <Button size="icon-sm" variant="ghost" class="max-md:size-11" onclick={() => reload++} title={t("files.reloadFromDisk")} aria-label={t("files.reloadFromDisk")}>
    <RotateCwIcon />
  </Button>
</Header>
{#if !loaded}
  <p class="p-4 text-muted-foreground text-sm" role="status" data-testid="viewer-loading">{t("files.loadingFile")}</p>
{:else if loaded.kind === "error"}
  <p role={loaded.notice ? "status" : "alert"} class="p-4 text-muted-foreground text-sm" data-testid="viewer-error">{loaded.text}</p>
{:else if loaded.kind === "media"}
  {#key loaded.media.url}
    <MediaView {path} media={loaded.media} />
  {/key}
{:else}
  <CodeEditor {path} doc={loaded.doc} readOnly tabbable {line} {viewRef} onChange={noop} onSave={noop} onSend={noop} />
{/if}
