// Replaces useDraft (use-draft.ts). Call during component init; the pure exports of that file (flushDrafts, announceDraft, onDraftWritten) stay there.
import { DRAFT_DEBOUNCE_MS } from "@web/use-draft.ts";
import { saveDraft } from "@web/drafts.ts";

// Same event name as use-draft.ts (flushDrafts dispatches it; the constant is private there).
const FLUSH_EVENT = "claude-ui:flush-drafts";

/**
 * `text` is what the box holds; `initial` what it started with (the stored draft). Bash mode text (a half-typed command) is not saved.
 * A new `key` moves the draft: the old key's draft is dropped. Returns `drop`: the prompt was sent, drop the draft now.
 */
export function draft(key: () => string | undefined, text: () => string, bash: () => boolean, initial: string): () => void {
  let saved = initial;
  let keyNow = key();
  let latest = { text: text(), bash: bash() };
  $effect.pre(() => {
    latest = { text: text(), bash: bash() };
  });
  $effect(() => {
    const k = key();
    if (keyNow === k) return;
    if (keyNow) saveDraft(keyNow, "");
    keyNow = k;
    saved = "";
  });
  const flush = () => {
    const { text, bash } = latest;
    if (!keyNow || bash || text === saved) return;
    saved = text;
    saveDraft(keyNow, text);
  };
  $effect(() => {
    const t = text();
    bash();
    key();
    if (t === "") return flush();
    const timer = setTimeout(flush, DRAFT_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  });
  $effect(() => {
    const hide = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("visibilitychange", hide);
    addEventListener("pagehide", flush);
    addEventListener(FLUSH_EVENT, flush);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      removeEventListener("pagehide", flush);
      removeEventListener(FLUSH_EVENT, flush);
      flush();
    };
  });
  return () => {
    latest = { ...latest, text: "" };
    saved = "";
    if (keyNow) saveDraft(keyNow, "");
  };
}
