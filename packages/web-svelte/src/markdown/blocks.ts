// Block split and streaming checks of React `streamdown` 2.7 (Apache-2.0, Copyright Vercel, Inc.), ported without React; see THIRD_PARTY_NOTICES.md.
// Same rules as `parseMarkdownIntoBlocks`: marked block tokens, an open HTML tag or an odd `$$` count joins the next tokens, footnotes keep one block.
import { Lexer, type Token } from "marked";

const FOOTNOTE_REF = /\[\^[\w-]{1,200}\](?!:)/;
const FOOTNOTE_DEF = /\[\^[\w-]{1,200}\]:/;
const OPEN_TAG = /<([A-Za-z][\w:-]*)[\s>/]/;
const LINK_DEF = /^ {0,3}\[[^\]]+\]:/m;
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const openRe = new Map<string, RegExp>();
const closeRe = new Map<string, RegExp>();

function opens(s: string, tag: string): number {
  if (VOID.has(tag.toLowerCase())) return 0;
  const t = tag.toLowerCase();
  let re = openRe.get(t);
  if (!re) openRe.set(t, (re = new RegExp(`<${t}(?=[\\s>/])[^>]*>`, "gi")));
  let n = 0;
  for (const m of s.match(re) ?? []) if (!m.trimEnd().endsWith("/>")) n++;
  return n;
}
function closes(s: string, tag: string): number {
  const t = tag.toLowerCase();
  let re = closeRe.get(t);
  if (!re) closeRe.set(t, (re = new RegExp(`</${t}(?=[\\s>])[^>]*>`, "gi")));
  return s.match(re)?.length ?? 0;
}
function dollarPairs(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length - 1; i++) if (s[i] === "$" && s[i + 1] === "$") (n++, i++);
  return n;
}

const lex = (s: string): Token[] => new Lexer({ gfm: true }).blockTokens(s);
// A copy that does not share the source string's memory (as React's `tr`).
const own = (blocks: string[]) => blocks.map((b) => ` ${b}`.slice(1));

function join(tokens: Token[]): string[] {
  const out: string[] = [];
  const stack: string[] = [];
  let afterCode = false;
  for (const tok of tokens) {
    const raw = tok.raw;
    const n = out.length;
    if (stack.length > 0) {
      out[n - 1] += raw;
      const tag = stack.at(-1)!;
      const o = opens(raw, tag);
      const c = closes(raw, tag);
      for (let i = 0; i < o; i++) stack.push(tag);
      for (let i = 0; i < c; i++) if (stack.length > 0 && stack.at(-1) === tag) stack.pop();
      continue;
    }
    if (tok.type === "html" && (tok as { block?: boolean }).block) {
      const m = raw.match(OPEN_TAG);
      if (m && opens(raw, m[1]) > closes(raw, m[1])) stack.push(m[1]);
    }
    if (tok.type === "space" && n > 0) {
      out[n - 1] += raw;
      continue;
    }
    if (n > 0 && !afterCode && dollarPairs(out[n - 1]) % 2 === 1) {
      out[n - 1] += raw;
      continue;
    }
    out.push(raw);
    if (tok.type !== "space") afterCode = tok.type === "code";
  }
  return out;
}

type Cache = { input: string; blocks: string[]; verifiedCount: number; verifiedLength: number };
let last: Cache | null = null;

/** The index after the last block that ends with a blank line, searched from the third last; 0 when none. */
function stableEnd(blocks: string[]): number {
  for (let i = blocks.length - 3; i >= 0; i--) if (blocks[i].endsWith("\n\n")) return i + 1;
  return 0;
}

/** Appended text: re-lex only after the last stable block. */
function extend(prev: Cache, text: string): Cache | null {
  if (text.length <= prev.input.length || !text.startsWith(prev.input) || LINK_DEF.test(text)) return null;
  const end = stableEnd(prev.blocks);
  if (end === 0) return null;
  let count = prev.verifiedCount;
  let length = prev.verifiedLength;
  if (count > end) {
    count = end;
    length = 0;
    for (let i = 0; i < count; i++) length += prev.blocks[i].length;
  }
  while (count < end && text.startsWith(prev.blocks[count], length)) (length += prev.blocks[count].length, count++);
  if (count !== end) return null;
  return { input: text, blocks: prev.blocks.slice(0, end).concat(own(join(lex(text.slice(length))))), verifiedCount: count, verifiedLength: length };
}

/** The text split into the blocks React Streamdown renders one by one (each memoized on its text). */
export function parseMarkdownIntoBlocks(text: string): string[] {
  if (FOOTNOTE_REF.test(text) || FOOTNOTE_DEF.test(text)) return [text];
  const t = text.includes("\r") ? text.replace(/\r\n|\r/g, "\n") : text;
  if (last?.input === t) return last.blocks;
  const next = (last && extend(last, t)) ?? { input: t, blocks: own(join(lex(t))), verifiedCount: 0, verifiedLength: 0 };
  last = next;
  return next.blocks;
}

const FENCE_LINE = /^[ \t]{0,3}(`{3,}|~{3,})/;
/** Whether `block` ends inside an open code fence. */
export function isCodeFenceIncomplete(block: string): boolean {
  let ch: string | null = null;
  let len = 0;
  for (const line of block.split("\n")) {
    const m = FENCE_LINE.exec(line);
    if (ch === null) {
      if (m) (ch = m[1][0], len = m[1].length);
    } else if (m && m[1][0] === ch && m[1].length >= len) (ch = null, len = 0);
  }
  return ch !== null;
}
