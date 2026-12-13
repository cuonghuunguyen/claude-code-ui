<script lang="ts">
  // A relative image (`streamdown:file/<target>`) loads through FileImageContext; any other image is the markdown default.
  import { FILE_LINK, imagePaths } from "@web/file-refs.ts";
  import SdImage from "@/markdown/sd-image.svelte";
  import { attrsOf } from "@/markdown/hast";
  import type { NodeProps } from "@/markdown/context";
  import LoadedImage from "./file-links-loaded-image.svelte";
  import { target } from "./file-links-target.ts";

  let { node }: NodeProps = $props();
  const tg = target();
  const src = $derived(typeof node.properties?.src === "string" ? node.properties.src : undefined);
  const alt = $derived(typeof node.properties?.alt === "string" ? node.properties.alt : undefined);
  // An absolute path outside the project (Claude's scratchpad, the uploads folder) is tried as it is first, then root-relative.
  const paths = $derived(src?.startsWith(FILE_LINK) && tg.base ? imagePaths(decodeURIComponent(src.slice(FILE_LINK.length)), tg.base, tg.root) : []);
</script>

{#if !src?.startsWith(FILE_LINK)}
  <SdImage {node} attrs={attrsOf(node)} />
{:else if paths.length}
  <LoadedImage {paths} {alt} />
{:else}
  <span class="text-muted-foreground">{alt}</span>
{/if}
