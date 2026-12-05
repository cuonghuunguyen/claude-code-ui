<script lang="ts">
  import type { HtmlPreviewResult } from "@claude-ui/protocol";
  import type { connect } from "@web/client.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { previewUrl } from "./artifact-preview.svelte.ts";
  import PreviewFrame from "./artifact-preview-preview-frame.svelte";

  /** The preview of an HTML file of a project (GH-1020; fs.htmlPreview): the frame of an Artifact page, filling its tab. `dirty`: the file has unsaved edits, which the preview does not show. */
  interface Props {
    path: string;
    cwd: string;
    client: Pick<ReturnType<typeof connect>, "request">;
    title: string;
    dirty?: boolean;
  }
  let { path, cwd, client, title, dirty }: Props = $props();

  const url = previewUrl(
    () => `${cwd}\0${path}`,
    () => () => client.request<HtmlPreviewResult>({ type: "fs.htmlPreview", path, cwd }),
  );
  const outside = $derived(typeof url.state === "object" && "url" in url.state && url.state.outside);
</script>

{#snippet notes()}
  {#if outside}<p class="text-muted-foreground text-xs">{t("files.html.outside")}</p>{/if}
  {#if dirty}<p class="text-muted-foreground text-xs">{t("files.html.savedOnly")}</p>{/if}
{/snippet}
<PreviewFrame state={url.state} reload={url.reload} {title} fill {notes} />
