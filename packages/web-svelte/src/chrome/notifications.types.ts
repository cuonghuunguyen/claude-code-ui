// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.
import type { Card, Described } from "@web/notify.ts";

export type CardItem = { card: Card; d: Described; title: string; place: string; cwd?: string };
import type { SessionListItem } from "@claude-ui/protocol";
import type { SessionView } from "@web/store.ts";

export type Gate = {
  enabled: boolean;
  focused: boolean;
  /** The active tab is the Focus page. */
  focusPage: boolean;
  /** The session a tab shows right now (the session view or a subagent view of it). */
  shown: (sessionId: string) => boolean;
  list: SessionListItem[];
  views: Record<string, SessionView | undefined>;
  /** Settings › Orchestration › Notifications from workers: false = no finished or error card for a worker; its request (always escalated) still gets one (GH-387, GH-835). */
  workers: boolean;
};
