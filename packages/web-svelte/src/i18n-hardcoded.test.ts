// @module-tag user-visible
// Every user-visible string of a component comes from the catalog (i18n.ts). Fails on English written straight into a `.svelte` template:
// text nodes, string literals rendered by a `{...}` tag (also inside `a ? "x" : "y"` and `a && "x"`), and literal
// values of any attribute that is not on the DENY list of identifiers, styling and protocol attributes (a custom prop such
// as emptyText="..." counts as text). The `<script>` and `<style>` blocks are not read.
// shortcut: strings built in a helper or in a script block and passed down are not seen here; the review catches those.
import { readdirSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { parse } from "svelte/compiler";
import { expect, it } from "vitest";

const SRC = import.meta.dirname;
const READABLE_ARIA = new Set(["arialabel", "ariadescription", "ariavaluetext", "ariaroledescription"]);
/** Attributes whose string value is an identifier, a style, a variant or a protocol value, never text a person reads. Compared lower-case, without `-`. */
const DENY = new Set(
  [
    "className", "class", "id", "key", "type", "role", "href", "src", "rel", "target", "name", "value", "method", "htmlFor", "for", "autoComplete", "inputMode", "enterKeyHint", "lang", "dir", "form", "accept", "pattern",
    "d", "viewBox", "fill", "stroke", "xmlns", "variant", "size", "side", "align", "kind", "mode", "testId",
    // Component props that take an id, a command name, a state or an HTML/SVG enum.
    "area", "as", "command", "controls", "describedBy", "direction", "field", "from", "grouping", "ids", "initial", "language", "path", "resize", "scope", "sendMode", "state", "surface", "tier", "toolName",
    "loading", "preload", "referrerPolicy", "sandbox", "orientation", "autoCapitalize", "autoCorrect", "preserveAspectRatio", "vectorEffect", "strokeWidth", "cx", "cy",
    // Svelte and HTML attributes that are written lower-case or are not words.
    "this", "style", "slot", "tabindex", "width", "height", "min", "max", "step", "rows", "cols", "maxlength", "minlength", "decoding", "crossorigin", "media", "download", "transform", "points", "x", "y", "r", "rx", "ry",
    "strokeLinecap", "strokeLinejoin", "fillRule", "clipRule", "spellcheck", "draggable", "contenteditable", "wrap", "translate", "popover", "popovertarget", "list", "accesskey",
    // Props that name a part, a dock or a color of a component.
    "part", "dock", "color",
  ].map((n) => n.toLowerCase().replaceAll("-", "")),
);
const readable = (name: string) => {
  const n = name.toLowerCase().replaceAll("-", "");
  return !DENY.has(n) && !n.endsWith("class") && !name.startsWith("data-") && !name.startsWith("on") && (!name.startsWith("aria-") || READABLE_ARIA.has(n));
};
/** Not words of a language: product and protocol names, units, key names, symbols. */
const ALLOWED = new Set<string>(["claude-code-ui", "Claude", "Claude Code", "OpenCode", "Git", "git", "MCP", "Jira", "URL", "ID", "PID", "WSL", "Docker", "OK", "Esc", "Enter", "Tab", "Shift", "Ctrl", "Alt", "Cmd", "mermaid", "SVG", "PNG", "MMD"]);
/** Components that still write English into the template; each is a known gap, not a pattern to copy (the guard skips them, so a new string in another file fails). */
const KNOWN_GAPS: Record<string, string> = {
  "markdown/sd-mermaid-chart.svelte": "port of Streamdown's mermaid chart: its loading text, error text, zoom button names and image label are English in the library; React showed them too, uncatalogued",
  "markdown/sd-mermaid.svelte": "port of Streamdown's mermaid download menu: its 'Download diagram as SVG/PNG/MMD' names are English in the library; React showed them too, uncatalogued",
};
const word = /\p{L}{2,}/u;

type Node = { type?: string; start: number; [k: string]: unknown };

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === "i18n" || e.name === "node_modules" ? [] : sources(p);
    return /\.(svelte|ts)$/.test(e.name) && !/\.test\.ts$/.test(e.name) ? [p] : [];
  });
}

/** The components of the app: every `.svelte` file that a `.ts` file or another such component refers to. A fixture only a test mounts (a host, a probe) writes no text a person reads. */
function components(dir: string): string[] {
  const all = sources(dir);
  const text = new Map(all.map((f) => [f, readFileSync(f, "utf8")]));
  const refers = (from: string, to: string) => new RegExp(`[/"']${basename(to).replace(/\./g, "\\.")}["']`).test(text.get(from)!);
  const svelte = all.filter((f) => f.endsWith(".svelte"));
  const live = new Set(svelte.filter((s) => all.some((f) => f.endsWith(".ts") && refers(f, s))));
  for (let grew = true; grew; ) {
    grew = false;
    for (const s of svelte) if (!live.has(s) && [...live].some((l) => l !== s && refers(l, s))) (live.add(s), (grew = true));
  }
  return [...live];
}

/** String literals a tag or attribute expression renders as is. */
function rendered(e: Node | undefined): Node[] {
  if (!e) return [];
  if (e.type === "ParenthesizedExpression" || e.type === "TSAsExpression" || e.type === "TSSatisfiesExpression") return rendered(e.expression as Node);
  if (e.type === "Literal" && typeof e.value === "string") return [e];
  if (e.type === "TemplateLiteral") return [e];
  if (e.type === "ConditionalExpression") return [...rendered(e.consequent as Node), ...rendered(e.alternate as Node)];
  if (e.type === "LogicalExpression") return rendered(e.right as Node);
  return [];
}
const text = (n: Node) => (n.type === "TemplateLiteral" ? (n.quasis as { value: { raw: string } }[]).map((q) => q.value.raw).join(" ") : String(n.value)).trim();

function hardcoded(file: string, source: string): string[] {
  const out: string[] = [];
  const line = (n: Node) => source.slice(0, n.start).split("\n").length;
  const flag = (n: Node, s: string) => word.test(s) && !ALLOWED.has(s) && out.push(`${file}:${line(n)}: ${s.slice(0, 70)}`);
  const visit = (n: unknown, parent?: Node): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((c) => visit(c, parent));
    const node = n as Node;
    // Text and tags that are children of an element or block are what a person reads; the values of attributes and of style: directives are read by the Attribute branch or not at all.
    if (node.type === "Text") {
      if (parent?.type === "Fragment") flag(node, String(node.data).trim());
      return;
    }
    // A tag rendered as a child ({"text"}, {a ? "x" : "y"}).
    if (node.type === "ExpressionTag" && parent?.type === "Fragment") for (const l of rendered(node.expression as Node)) flag(l, text(l));
    if (node.type === "Attribute" && readable(String(node.name))) {
      const v = node.value as Node | Node[] | true;
      const parts = v === true ? [] : Array.isArray(v) ? v : [v];
      for (const p of parts) {
        if (p.type === "Text") flag(p, String(p.data).trim());
        else if (p.type === "ExpressionTag") for (const l of rendered(p.expression as Node)) flag(l, text(l));
      }
      return;
    }
    // Only the template is read: the script blocks and the style are no children of the fragment.
    for (const k in node) if (k !== "expression" || node.type === "ExpressionTag" || node.type === "RenderTag" || node.type === "HtmlTag") visit(node[k], node);
  };
  visit((parse(source, { modern: true, filename: file }) as unknown as { fragment: Node }).fragment);
  return out;
}

it("no component writes user-visible English straight into its template", () => {
  // The guard must see the app: a broken file walk would pass with no component at all.
  expect(components(SRC).length).toBeGreaterThan(400);
  const hits = components(SRC)
    .map((f) => relative(SRC, f).replaceAll("\\", "/"))
    .filter((f) => !(f in KNOWN_GAPS))
    .flatMap((f) => hardcoded(f, readFileSync(join(SRC, f), "utf8")));
  expect(hits).toEqual([]);
});
