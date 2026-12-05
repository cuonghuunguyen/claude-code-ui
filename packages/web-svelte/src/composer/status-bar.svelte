<script lang="ts">
  import type { SessionView } from "@web/store.ts";
  import type { GitStatus } from "@claude-ui/protocol";

  interface Props {
    view: SessionView;
    git?: () => Promise<GitStatus | null>;
    onShells?: () => void;
    /** The session's addon status entries (addon name -> text); default: the app's, by `sessionId`. */
    addonStatus?: Record<string, string>;
    sessionId?: string;
  }

  let { view, git, onShells, addonStatus, sessionId }: Props = $props();
  void [view, git, onShells, addonStatus, sessionId];
</script>

<div data-stub="status-bar"></div>
