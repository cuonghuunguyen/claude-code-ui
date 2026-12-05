<script lang="ts">
  import type { BackMark } from "@claude-ui/protocol";

  interface Props {
    enabled: boolean;
    /** A session that gets no card (archived: the daemon sends no push for it either). */
    skip?: (sessionId: string) => boolean;
    /** The session's title for the card. */
    title: (sessionId: string) => string;
    /** The marks now (a card follows its mark: Done or a new reminder removes it). */
    marks: Record<string, BackMark[]>;
    onOpen: (sessionId: string, partId: string) => void;
    request: (m: Record<string, unknown>) => Promise<unknown>;
  }

  let { enabled, skip, title, marks, onOpen, request }: Props = $props();
  void [enabled, skip, title, marks, onOpen, request];
</script>

<div data-stub="back-panel-back-reminder-cards"></div>
