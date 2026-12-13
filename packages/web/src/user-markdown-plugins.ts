// Pure parts of the user message renderer (shared by React `user-markdown.tsx` and the Svelte port): the line-break remark plugin and the code plugin wrapper.
import type { CodeHighlighterPlugin, HighlightResult } from "@streamdown/code";

type MdNode = { type: string; value?: string; children?: MdNode[] };

/** A single newline in a prompt stays a line break (what the bubble always showed): text nodes split on "\n" into text + break nodes. */
const FLOW = new Set(["root", "blockquote", "listItem"]);
function splitNewlines(node: MdNode) {
  if (!node.children || node.type === "code") return;
  node.children = node.children.flatMap((c): MdNode[] => {
    // A paragraph starting with a tag is an HTML block (no `raw` plugin: shown as text); make it text first so its newlines split too.
    if (c.type === "html") {
      const text: MdNode = { type: "text", value: (c.value ?? "").trimEnd() };
      c = FLOW.has(node.type) ? { type: "paragraph", children: [text] } : text;
    }
    if (c.type !== "text" || !c.value?.includes("\n")) return (splitNewlines(c), [c]);
    return c.value.split("\n").flatMap((v, i): MdNode[] => [...(i ? [{ type: "break" }] : []), ...(v ? [{ type: "text", value: v }] : [])]);
  });
}
export const remarkLineBreaks = () => splitNewlines;

/** Code in one message colored at once, up to this many characters in all; every block after it (or one longer) is painted when idle. */
export const LONG_CODE = 1200;

export const keyOf = (o: { language: string; code: string }) => `${o.language}\0${o.code}`;

/**
 * The assistant's code plugin (it caches the tokens per code, language and theme), one per message: its first 1200
 * characters of code are colored at once by streamdown, as in the assistant's text. Further blocks stay plain DOM (a span
 * per token on every row mount made scrolling stutter, GH-188) and are reported to `onDeferred`; `user-code-paint.ts`
 * paints their colors over the plain text once they are on screen and the scroll has rested.
 */
export function userCodeFor(code: CodeHighlighterPlugin, deferred: Set<string>, onDeferred: () => void) {
  const sync = new Map<string, boolean>();
  let used = 0;
  // Streamdown keeps a block's last result until the plugin gives a new one: on the first mount that is the plain block,
  // but a block whose code changes later (the message text changed) needs its new plain result.
  let mounted = false;
  const plain = new Map<string, HighlightResult>();
  const plugin: CodeHighlighterPlugin = {
    ...code,
    highlight(options, callback) {
      const key = keyOf(options);
      if (!callback) return code.highlight(options, callback);
      if (!mounted) queueMicrotask(() => (mounted = true));
      let now = sync.get(key);
      if (now === undefined) {
        now = used + options.code.length <= LONG_CODE;
        if (now) used += options.code.length;
        sync.set(key, now);
      }
      if (now) return code.highlight(options, callback);
      deferred.add(key);
      onDeferred();
      if (!mounted) return null;
      let r = plain.get(key);
      if (!r) plain.set(key, (r = { bg: "transparent", fg: "inherit", tokens: options.code.split("\n").map((content) => [{ content, color: "inherit", bgColor: "transparent", htmlStyle: {}, offset: 0 }]) } as HighlightResult));
      return r;
    },
  };
  return plugin;
}

