// File references in markdown (docs/spec.md "Session view UX", "Editor"): inline code like `src/a.ts:12` and relative links open the Files tab.
// The pure parts are in @web/file-refs.ts (shared with React); the contexts are keys of src/lib/context.ts.
import type { Component } from "svelte";
import { fileLinks } from "@web/file-refs.ts";
import type { Components, NodeProps } from "@/markdown/context";
import { DEFAULT_REMARK } from "@/markdown/pipeline";
import FileAnchor from "./file-links-file-anchor.svelte";
import FileCode from "./file-links-file-code.svelte";
import FileImage from "./file-links-file-image.svelte";

export { FileBaseContext, FileImageContext, FileLinkContext } from "@/lib/context";
export { fileRef, linkRef, resolveBareName, resolveIn, SOURCE_EXT } from "@web/file-refs.ts";

const REMARK = [...DEFAULT_REMARK, fileLinks];

/** Stable constants: the markdown processor is cached per plugin array. Spread into MessageResponse: `{...FILE_LINK_PROPS}`. */
export const FILE_LINK_PROPS: { components: Components; remarkPlugins: typeof REMARK } = {
  components: { inlineCode: FileCode as Component<NodeProps>, a: FileAnchor as Component<NodeProps>, img: FileImage as Component<NodeProps> },
  remarkPlugins: REMARK,
};
