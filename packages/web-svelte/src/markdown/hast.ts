// hast helpers for the Svelte renderer: element properties as DOM attributes (as hast-util-to-jsx-runtime does for React), text, classes.
import type { Element, ElementContent, Root, RootContent } from "hast";
import { toHtml } from "hast-util-to-html";
import { find, html } from "property-information";

export type HastNode = Root | RootContent;

/** The attributes of `el` for `<svelte:element {...attrs}>`; `class` is a string. */
export function attrsOf(el: Element): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const [key, value] of Object.entries(el.properties ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    const info = find(html, key);
    const name = key === "className" ? "class" : info.attribute;
    if (Array.isArray(value)) out[name] = value.join(info.commaSeparated ? ", " : " ");
    else if (value === true) out[name] = info.boolean || info.overloadedBoolean ? true : "";
    else out[name] = String(value);
  }
  // As hast-util-to-jsx-runtime's `tableCellAlignToStyle` (React): a cell's `align` becomes `text-align`, which beats a `text-left` class only as an inline style.
  if ((el.tagName === "td" || el.tagName === "th") && typeof out.align === "string") {
    out.style = `text-align:${out.align}${out.style ? `;${out.style}` : ""}`;
    delete out.align;
  }
  return out;
}

/** `class` of `el` as one string, or undefined. */
export function classOf(el: Element): string | undefined {
  const c = el.properties?.className;
  return Array.isArray(c) ? c.join(" ") : typeof c === "string" ? c : undefined;
}

/** All text of a node. */
export function textOf(node: HastNode): string {
  if (node.type === "text") return node.value;
  return "children" in node ? (node.children as HastNode[]).map(textOf).join("") : "";
}

/** Whitespace-only text is dropped inside table parts (React would warn on it; hast-util-to-jsx-runtime drops it too). */
const TABLE = new Set(["table", "thead", "tbody", "tfoot", "tr"]);
export function childrenOf(node: Root | Element): Array<RootContent | ElementContent> {
  if (node.type === "element" && TABLE.has(node.tagName)) return node.children.filter((c) => !(c.type === "text" && !c.value.trim()));
  return node.children;
}

/** svg and MathML (KaTeX) subtrees go out as HTML: a dynamic Svelte element cannot know their namespace. */
export const FOREIGN = new Set(["svg", "math"]);
export const outerHtml = (el: Element) => toHtml(el, { space: el.tagName === "svg" ? "svg" : "html" });

export const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

/** Children as React Streamdown's `li` counts them (without `""` and `"\n"` text) and its `p` (without `""`). */
export const liKids = (nodes: ElementContent[]) => nodes.filter((n) => !(n.type === "text" && (n.value === "" || n.value === "\n")));
export const pKids = (nodes: ElementContent[]) => nodes.filter((n) => !(n.type === "text" && n.value === ""));

export const isElement = (n: unknown, tag?: string): n is Element => !!n && (n as Element).type === "element" && (!tag || (n as Element).tagName === tag);
