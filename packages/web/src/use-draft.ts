// Draft constants and events shared with the prompt box (the box itself saves through web-svelte/src/lib/runes/draft.svelte.ts).

import { loadDraft, saveDraft } from "./drafts.ts";

export const DRAFT_DEBOUNCE_MS = 400;
const FLUSH_EVENT = "claude-ui:flush-drafts";
/** Saves every open box's text now. A box that moves (a session docked or undocked) mounts anew before the old one unmounts and flushes. */
export const flushDrafts = () => dispatchEvent(new Event(FLUSH_EVENT));

const WRITTEN_EVENT = "claude-ui:draft-written";
/** A draft was saved for `key` from outside its box (the Focus chip): a mounted box for that key shows it. */
export const announceDraft = (key: string) => dispatchEvent(new CustomEvent(WRITTEN_EVENT, { detail: key }));
export const onDraftWritten = (key: string, fn: () => void) => {
  const h = (e: Event) => (e as CustomEvent<string>).detail === key && fn();
  addEventListener(WRITTEN_EVENT, h);
  return () => removeEventListener(WRITTEN_EVENT, h);
};
/** Adds text to the end of a draft whose box is gone, or was mounted again meanwhile. */
export function addToDraft(key: string, text: string): void {
  flushDrafts();
  const d = loadDraft(key);
  saveDraft(key, d && !/\s$/.test(d) ? `${d} ${text}` : d + text);
  announceDraft(key);
}
