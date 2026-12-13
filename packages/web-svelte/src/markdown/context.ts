// What every node of a rendered markdown text reads: the options of its MessageResponse (React Streamdown's StreamdownContext and PluginContext)
// and, per block, whether the block is an open code fence.
import type { Component, Snippet } from "svelte";
import type { Element } from "hast";
import type { MermaidConfig } from "mermaid";
import type { MarkdownPlugins } from "@web/markdown-plugins";
import { context } from "@/lib/context";

/** Props of a fence renderer (React Streamdown `plugins.renderers[].component`). */
export type FenceProps = { code: string; isIncomplete: boolean; language: string; meta?: string };
export type FenceRenderer = { language: string | string[]; component: Component<FenceProps> };

/** Props of a `components` override: the hast element, its rendered children, its attributes (`class` among them). */
export type NodeProps = { node: Element; children?: Snippet; [attr: string]: unknown };
export type Components = Record<string, Component<NodeProps>>;

type Toggle = boolean | { [k: string]: unknown };
/** React Streamdown `controls`: `true`, `false`, or per kind (`code`, `table`, `mermaid`, `image`) on/off or an object of its buttons. */
export type Controls = boolean | { code?: Toggle; table?: Toggle; mermaid?: Toggle; image?: Toggle };

export type MarkdownRender = {
  readonly components: Components;
  readonly plugins: Partial<MarkdownPlugins> & { renderers?: FenceRenderer[] };
  readonly controls: Controls;
  readonly isAnimating: boolean;
  readonly mode: "streaming" | "static";
  readonly mermaid?: { config?: MermaidConfig };
  readonly lineNumbers: boolean;
  readonly codeBlockMaxHeight: number;
  readonly tableMaxHeight: number;
};

export const MarkdownRenderContext = context<MarkdownRender>("MarkdownRender", {
  components: {},
  plugins: {},
  controls: true,
  isAnimating: false,
  mode: "streaming",
  lineNumbers: true,
  codeBlockMaxHeight: 400,
  tableMaxHeight: 300,
});
/** True inside the block that ends in an open code fence while the text streams. */
export const BlockIncompleteContext = context<{ readonly current: boolean }>("BlockIncomplete", { current: false });

/** React Streamdown `pt`: is a kind's toolbar on. */
export const kindOn = (c: Controls, kind: "code" | "table" | "mermaid" | "image") => (typeof c === "boolean" ? c : c[kind] !== false);
/** React Streamdown `Cn`/`Xt`/`mt`/`Ra`: is one button of a kind on. */
export function buttonOn(c: Controls, kind: "code" | "table" | "mermaid" | "image", button: string): boolean {
  if (typeof c === "boolean") return c;
  const k = c[kind];
  return k === false ? false : k === true || k === undefined ? true : k[button] !== false;
}
/** A kind's download file name (`controls[kind].download.filename`), else `fallback`. */
export function downloadName(c: Controls, kind: string, fallback: string): string {
  if (typeof c === "boolean") return fallback;
  const k = (c as Record<string, unknown>)[kind];
  if (typeof k !== "object" || !k) return fallback;
  const d = (k as { download?: unknown }).download;
  return typeof d === "object" && d && "filename" in d && typeof d.filename === "string" && d.filename ? d.filename : fallback;
}

/** React Streamdown's English labels (the app passes no `translations`). */
export const SD_TEXT = {
  copyCode: "Copy Code",
  downloadFile: "Download file",
  downloadDiagram: "Download diagram",
  viewFullscreen: "View fullscreen",
  exitFullscreen: "Exit fullscreen",
  pinchHint: "Use two fingers to zoom and move the diagram",
  copyTable: "Copy table",
  copyTableAsMarkdown: "Copy table as Markdown",
  copyTableAsCsv: "Copy table as CSV",
  copyTableAsTsv: "Copy table as TSV",
  downloadTable: "Download table",
  downloadTableAsCsv: "Download table as CSV",
  downloadTableAsMarkdown: "Download table as Markdown",
  tableFormatMarkdown: "Markdown",
  tableFormatCsv: "CSV",
  tableFormatTsv: "TSV",
  imageNotAvailable: "Image not available",
  downloadImage: "Download image",
  openExternalLink: "Open external link?",
  externalLinkWarning: "You're about to visit an external website.",
  close: "Close",
  copyLink: "Copy link",
  copied: "Copied",
  openLink: "Open link",
} as const;

/** Saves `data` as a file (React Streamdown `re`; a CSV gets a BOM). */
export function saveFile(name: string, data: string | Blob, type: string) {
  const bom = typeof data === "string" && type.startsWith("text/csv") ? "﻿" : "";
  const blob = typeof data === "string" ? new Blob([bom + data], { type }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** body overflow hidden while any Streamdown overlay is open (React Streamdown `Ne`/`Se`). */
let locks = 0;
export const lockScroll = () => (++locks === 1 && (document.body.style.overflow = "hidden"), () => void (--locks === 0 && (document.body.style.overflow = "")));
