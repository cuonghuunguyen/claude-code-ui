// Discussion Points anchored to an excerpt of a reply (docs/spec.md "Discussion mode"): a text-quote selector over the reply element's text
// (W3C Web Annotation TextQuoteSelector). Markdown re-renders replace DOM nodes, the text stays: an anchor is found again by its quote and context.
import { DISCUSSION_CONTEXT_MAX, DISCUSSION_QUOTE_MAX, type DiscussionAnchor } from "@claude-ui/protocol";

type Slot = { node: Text; start: number };

/** The text nodes of `el` with their offsets into `el.textContent`, and that text. */
function slots(el: Element): { text: string; list: Slot[] } {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const list: Slot[] = [];
  let text = "";
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    list.push({ node: n as Text, start: text.length });
    text += (n as Text).data;
  }
  return { text, list };
}

const offsetOf = (list: Slot[], node: Node, offset: number): number | undefined => {
  if (node.nodeType === Node.TEXT_NODE) {
    const s = list.find((x) => x.node === node);
    return s && s.start + offset;
  }
  // An element boundary: the offset of the child at `offset` (or the end).
  const child = node.childNodes[offset];
  const first = (child ? [child] : []).flatMap((c) => list.filter((x) => c.contains(x.node)))[0];
  if (first) return first.start;
  const last = [...list].reverse().find((x) => node.contains(x.node));
  return last && last.start + last.node.length;
};

/** The anchor of `range` inside `el`, or undefined when the range is not inside it or holds only blanks. The quote is cut at DISCUSSION_QUOTE_MAX. */
export function anchorOf(range: Range, el: Element): DiscussionAnchor | undefined {
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return;
  const { text, list } = slots(el);
  const a = offsetOf(list, range.startContainer, range.startOffset);
  const b = offsetOf(list, range.endContainer, range.endOffset);
  if (a === undefined || b === undefined || b <= a) return;
  const raw = text.slice(a, b);
  const lead = raw.length - raw.trimStart().length;
  const start = a + lead;
  const quote = raw.trim().slice(0, DISCUSSION_QUOTE_MAX);
  if (!quote) return;
  const end = start + quote.length;
  return { quote, prefix: text.slice(Math.max(0, start - DISCUSSION_CONTEXT_MAX), start), suffix: text.slice(end, end + DISCUSSION_CONTEXT_MAX) };
}

const commonSuffix = (a: string, b: string) => {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
};
const commonPrefix = (a: string, b: string) => {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
};

/** The Range of `anchor` in `el`: of all places the quote occurs, the one whose context matches best; undefined when the quote is not there. */
export function resolve(anchor: DiscussionAnchor, el: Element): Range | undefined {
  const { text, list } = slots(el);
  if (!anchor.quote) return;
  let best = -1;
  let score = -1;
  for (let at = text.indexOf(anchor.quote); at >= 0; at = text.indexOf(anchor.quote, at + 1)) {
    const s = commonSuffix(text.slice(Math.max(0, at - DISCUSSION_CONTEXT_MAX), at), anchor.prefix) + commonPrefix(text.slice(at + anchor.quote.length, at + anchor.quote.length + DISCUSSION_CONTEXT_MAX), anchor.suffix);
    if (s > score) (score = s), (best = at);
  }
  if (best < 0) return;
  const end = best + anchor.quote.length;
  const from = [...list].reverse().find((x) => x.start <= best && x.start + x.node.length > best) ?? list.find((x) => x.start >= best);
  const to = list.find((x) => x.start < end && x.start + x.node.length >= end);
  if (!from || !to) return;
  const r = document.createRange();
  r.setStart(from.node, best - from.start);
  r.setEnd(to.node, end - to.start);
  return r;
}
