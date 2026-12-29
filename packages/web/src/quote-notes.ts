// GH-1477: which finished reply the user quoted, so that several messages about one reply can suggest Discuss. In memory only.
export type QuotedReply = { owner: string; partId: string; title: string; reply: string };
type Note = QuotedReply & { line: string };
const MAX = 20;
let notes: Note[] = [];

/** Keeps the reply that holds `el`, when it is one Discuss can open (`data-discuss-part`). */
export function noteQuote(el: Element | null | undefined, quote: string): void {
  const wrap = el?.closest<HTMLElement>("[data-discuss-part]");
  if (!wrap) return;
  const line = quote
    .split("\n")
    .filter((l) => l.startsWith("> "))
    .map((l) => l.slice(2).trim())
    .find((l) => l && !l.startsWith("```"));
  if (!line) return;
  const { discussPart: partId, discussOwner: owner, discussTitle: title } = wrap.dataset;
  if (!partId || !owner) return;
  notes = [...notes, { owner, partId, title: title ?? "", reply: (wrap.textContent ?? "").slice(0, 4000), line }].slice(-MAX);
}

/** The reply the sent `text` quotes (the last one noted wins); every note of `owner` is dropped. */
export function takeQuoted(owner: string, text: string): QuotedReply | undefined {
  const hit = notes.findLast((n) => n.owner === owner && text.includes(n.line));
  notes = notes.filter((n) => n.owner !== owner);
  if (!hit) return undefined;
  const { line: _, ...reply } = hit;
  return reply;
}
