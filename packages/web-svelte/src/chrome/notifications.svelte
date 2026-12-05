<script lang="ts">
  import type { Card } from "@web/notify.ts";
  import type { CardItem } from "./notifications.types.ts";

  interface Props {
    items: CardItem[];
    /** Date.now() as of the last minute tick: the age label. */
    now: number;
    /** Bumped by the "Go to notifications" command: focus moves to the newest card. */
    focusTick: number;
    /** A drawer, a dialog or the palette is open: the cards wait out of sight. */
    hidden: boolean;
    /** Allow once or Deny; rejects when it was not sent. */
    onRespond: (card: Card, decision: "allow" | "deny") => Promise<unknown>;
    onOpenFocus: (card: Card) => void;
    onOpenSession: (card: Card) => void;
    onDismiss: (sessionId: string) => void;
    /** The "+N more need you" pill: Focus lists them all. */
    onOpenAll: () => void;
    /** Where focus goes when a card that had it leaves and nothing else can take it: the prompt box. */
    restoreFocus: () => void;
  }

  let { items, now, focusTick, hidden, onRespond, onOpenFocus, onOpenSession, onDismiss, onOpenAll, restoreFocus }: Props = $props();
  void [items, now, focusTick, hidden, onRespond, onOpenFocus, onOpenSession, onDismiss, onOpenAll, restoreFocus];
</script>

<div data-stub="notifications"></div>
