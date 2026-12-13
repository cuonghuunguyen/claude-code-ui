<script lang="ts">
  // A relative link travels as `streamdown:file/<target>` (see fileLinks): a button that opens the file. The link of a previewable publish of this session offers Open in tab / Open on claude.ai.
  import { FILE_LINK, fileRef, linkRef, percentDecoded } from "@web/file-refs.ts";
  import { isClaudeUrl } from "@web/tools.ts";
  import { ArtifactUrlContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import ArtifactLinkMenu from "@/transcript/artifact-preview-artifact-link-menu.svelte";
  import SdLink from "@/markdown/sd-link.svelte";
  import { attrsOf } from "@/markdown/hast";
  import type { NodeProps } from "@/markdown/context";
  import { refClass, target } from "./file-links-target.ts";

  let { node, children }: NodeProps = $props();
  const tg = target();
  const urls = ArtifactUrlContext.get();
  const href = $derived(typeof node.properties?.href === "string" ? node.properties.href : undefined);
  // GH-512
  const partId = $derived(isClaudeUrl(href) ? urls?.current.get(href) : undefined);
  const file = $derived(href?.startsWith(FILE_LINK) ? decodeURIComponent(href.slice(FILE_LINK.length)) : undefined);
  const ref = $derived(file !== undefined && tg.open && tg.base ? (fileRef(percentDecoded(file), tg.base, tg.root) ?? linkRef(file, tg.base, tg.root)) : undefined);
</script>

{#if partId}
  <ArtifactLinkMenu url={href!} {partId} class="text-primary underline" />
{:else if file === undefined}
  <SdLink {node} attrs={attrsOf(node)}>{@render children?.()}</SdLink>
{:else if !ref}
  <span>{@render children?.()}</span>
{:else}
  <button type="button" class={`text-primary ${refClass}`} title={t("files.openInDialog")} onclick={() => tg.open!(ref.path, ref.line)}>{@render children?.()}</button>
{/if}
