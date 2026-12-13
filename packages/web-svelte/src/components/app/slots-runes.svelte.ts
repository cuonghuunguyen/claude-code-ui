// Replaces useSendIcon, useThinkingPhrase (slots.tsx). Call at component init.
import { phrasesFor } from "@claude-ui/protocol";
import { SlotsContext } from "@/lib/context";
import { locale } from "@/lib/runes/i18n.svelte";

/** The theme's `send-icon` URL while it is in effect. */
export function sendIcon(): { readonly current: string | undefined } {
  const slots = SlotsContext.get();
  return {
    get current() {
      return slots.current?.["send-icon"];
    },
  };
}

const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

/** The phrase the Thinking row shows instead of the built-in label, or undefined. One phrase per turn, picked from the turn id (`turn` is a getter: it may change). */
export function thinkingPhrase(turn: () => string | undefined): { readonly current: string | undefined } {
  const slots = SlotsContext.get();
  const loc = locale();
  return {
    get current() {
      const phrases = phrasesFor(slots.current?.phrases, loc.locale);
      const id = turn();
      return phrases?.[id === undefined ? 0 : hash(id) % phrases.length];
    },
  };
}
