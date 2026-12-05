// The remark/rehype pipeline of React `streamdown` 2.7 (Apache-2.0, Copyright Vercel, Inc.), without React: the same plugins and order, so the
// tree (CJK emphasis, GFM, math, raw HTML, sanitizing) is the one React renders. A Svelte component (hast-node.svelte) draws the hast.
import type { Root } from "hast";
import { harden } from "rehype-harden";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema, type Options as SanitizeSchema } from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified, type PluggableList, type Processor } from "unified";
import { visit } from "unist-util-visit";
import type { MarkdownPlugins } from "@web/markdown-plugins";

/** `code` meta string as a `metastring` property (line numbers off, start line). */
const remarkCodeMeta = () => (tree: Root) => {
  visit(tree as never, "code", (node: { meta?: string; data?: { hProperties?: Record<string, unknown> } }) => {
    if (!node.meta) return;
    node.data ??= {};
    node.data.hProperties = { ...node.data.hProperties, metastring: node.meta };
  });
};

/** Without the `raw` rehype plugin, HTML stays visible text. */
const remarkHtmlAsText = () => (tree: Root) => {
  visit(tree as never, "html", (node: { value: string }, index: number | undefined, parent: { children: unknown[] } | undefined) => {
    if (parent && typeof index === "number") parent.children[index] = { type: "text", value: node.value };
  });
};

export const SANITIZE_SCHEMA: SanitizeSchema = {
  ...defaultSchema,
  clobberPrefix: "",
  protocols: { ...defaultSchema.protocols, href: [...(defaultSchema.protocols?.href ?? []), "tel", "streamdown"], src: [...(defaultSchema.protocols?.src ?? []), "streamdown"] },
  attributes: { ...defaultSchema.attributes, code: [...(defaultSchema.attributes?.code ?? []), "metastring"] },
};

/** Streamdown's `defaultRehypePlugins` (raw, sanitize, harden) and `defaultRemarkPlugins` (gfm, code meta). */
export const defaultRehypePlugins = {
  raw: rehypeRaw,
  sanitize: [rehypeSanitize, SANITIZE_SCHEMA],
  harden: [harden, { allowedImagePrefixes: ["*"], allowedLinkPrefixes: ["*"], allowedProtocols: ["*"], defaultOrigin: undefined, allowDataImages: true }],
} as const;
export const defaultRemarkPlugins = { gfm: [remarkGfm, {}], codeMeta: remarkCodeMeta } as const;
export const DEFAULT_REHYPE = Object.values(defaultRehypePlugins) as PluggableList;
export const DEFAULT_REMARK = Object.values(defaultRemarkPlugins) as PluggableList;

/** Remark plugins in Streamdown's order: cjk before, the given ones, cjk after, math. */
export function remarkList(base: PluggableList, plugins: Partial<MarkdownPlugins>): PluggableList {
  return [...(plugins.cjk?.remarkPluginsBefore ?? []), ...base, ...(plugins.cjk?.remarkPluginsAfter ?? []), ...(plugins.math ? [plugins.math.remarkPlugin] : [])];
}
/** Rehype plugins: the given ones, then math. */
export function rehypeList(base: PluggableList, plugins: Partial<MarkdownPlugins>): PluggableList {
  return plugins.math ? [...base, plugins.math.rehypePlugin] : base;
}

const hasRaw = (list: PluggableList) => list.some((p) => (Array.isArray(p) ? p[0] === rehypeRaw : p === rehypeRaw));
type Proc = Processor<never, never, never, never, never>;
const cache = new WeakMap<PluggableList, WeakMap<PluggableList, Proc>>();

function processor(remark: PluggableList, rehype: PluggableList): Proc {
  let inner = cache.get(remark);
  if (!inner) cache.set(remark, (inner = new WeakMap()));
  let p = inner.get(rehype);
  if (!p) {
    const r = hasRaw(rehype) ? remark : [...remark, remarkHtmlAsText];
    p = unified().use(remarkParse).use(r).use(remarkRehype, { allowDangerousHtml: true }).use(rehype) as unknown as Proc;
    inner.set(rehype, p);
  }
  return p;
}

/** The hast of `markdown`; pass stable plugin arrays (the processor is cached per pair). */
export function toHast(markdown: string, remark: PluggableList, rehype: PluggableList): Root {
  const p = processor(remark, rehype) as unknown as { parse: (s: string) => unknown; runSync: (t: unknown, f: string) => Root };
  return p.runSync(p.parse(markdown), markdown);
}
