<script lang="ts">
  import type { SessionListItem, Worktree, BackMark, Discussion } from "@claude-ui/protocol";
  import type { SessionView } from "@web/store.ts";
  import type { Waiting } from "@web/focus.ts";
  import type { PermissionAnswer } from "../composer/permission.types.ts";

  interface Props {
    list: SessionListItem[];
    views: Record<string, SessionView | undefined>;
    worktrees: Record<string, Worktree[]>;
    /** Requests waiting, oldest first (focus.ts waitingRequests). */
    waiting: Waiting[];
    /** The selected row's id (a request's part id, else `${kind}:${sessionId}`); the first waiting request when it is absent or gone. */
    selected?: string;
    onSelect: (requestId: string | undefined) => void;
    onRespond: (requestId: string, answer: PermissionAnswer) => void;
    onAnswer: (requestId: string, answers: Record<string, string>) => void;
    onOpenSession: (sessionId: string) => void;
    /** Sessions with an unseen finish or error (unread.ts). */
    unread: ReadonlySet<string>;
    /** Last activity of a session (ms): the last live event this browser saw, else the list's. */
    activity: (sessionId: string) => number;
    onCancelContinue: (sessionId: string) => void;
    /** GH-622 "Come back to": the Back marks per session, Open of one (scrolls to its reply), and back.set for Snooze and Dismiss. */
    marks?: Record<string, BackMark[]>;
    onOpenBack?: (sessionId: string, partId: string) => void;
    onBack?: (m: Record<string, unknown>) => Promise<unknown>;
    /** GH-1117 "Discussions": the Discussions per session, Open of one (scrolls to its panel), and discussion.end / discussion.update for End and Send update. */
    discussions?: Record<string, Discussion[]>;
    onOpenDiscussion?: (sessionId: string, partId: string) => void;
    onDiscussion?: (m: Record<string, unknown>) => Promise<unknown>;
  }

  let { list, views, worktrees, waiting, selected, onSelect, onRespond, onAnswer, onOpenSession, unread, activity, onCancelContinue, marks, onOpenBack, onBack, discussions, onOpenDiscussion, onDiscussion }: Props = $props();
  void [list, views, worktrees, waiting, selected, onSelect, onRespond, onAnswer, onOpenSession, unread, activity, onCancelContinue, marks, onOpenBack, onBack, discussions, onOpenDiscussion, onDiscussion];
</script>

<div data-stub="focus-page"></div>
