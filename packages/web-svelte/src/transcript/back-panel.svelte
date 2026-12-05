<script lang="ts">
  import type { BackMark } from "@claude-ui/protocol";
  import type { Held } from "./back-panel.types.ts";

  interface Props {
    sessionId: string;
    mark: BackMark;
    /** Prompts sent after the brief turn (staleTurns). */
    stale: number;
    /** The marked reply is no longer in the session. */
    gone?: boolean;
    /** The session's queue pause, for a queued brief. */
    held?: Held;
    request: (m: { type: "back.set" | "back.done" | "back.brief"; sessionId: string; partId: string } & Record<string, unknown>) => Promise<unknown>;
    onNotice?: (message: string) => void;
    /** Focus goes back to the reply's button once the panel is gone. */
    onRemoved?: () => void;
  }

  let { sessionId, mark, stale, gone, held, request, onNotice, onRemoved }: Props = $props();
  void [sessionId, mark, stale, gone, held, request, onNotice, onRemoved];
</script>

<div data-stub="back-panel"></div>
