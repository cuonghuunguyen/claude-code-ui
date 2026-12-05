<script lang="ts">
  import type { SessionView } from "@web/store.ts";
  import type { DiffMode } from "@web/diff-mode.ts";
  import type { RepoList } from "@web/repo-choice.ts";
  import type { Client } from "./changes-panel.types.ts";

  interface Props {
    client: Client;
    view: SessionView;
    cwd: string;
    onOpen: (path: string) => void;
    /** GH-612: Copy path and Copy relative path in a row's menu. */
    onCopy?: (text: string, what: string) => void;
    hidden?: boolean;
    onCount?: (n: number) => void;
    /** Keys the panel's own diff mode choice (kept in memory while the page lives). */
    sessionId?: string;
    /** The starting mode choice when the session has none (the popup copies the side panel's without writing it back). */
    initialChoice?: { mode: DiffMode; ref?: string; refRepo?: string };
    /** Shows the "Open in popup" button. */
    onPopOut?: () => void;
    /** File tree "Show changes": switches to Uncommitted (the tree's git marks) and selects the file; a new `seq` repeats it. */
    reveal?: { path: string; seq: number };
    /** Replaces "No changes in this session yet." in session mode (the new-session tab has no session yet). */
    emptyText?: string;
    /**
     * `git.repos` of the pane's cwd (App) and the key of the remembered choice. The selected repository (selector, remembered per project) is where git requests
     * go (`exact`), rows lie under its top as `cwd` spells it; an empty list: no repository (Session changes only); undefined or `list` unknown: the cwd's own repository (`git.status` check), as before.
     */
    repos?: RepoList;
    /** Settings › Git › ignoreSubmodules: no "modified content" probes of submodules. */
    ignoreSubmodules?: boolean;
    /** Reload from disk also asks `git.repos` again. */
    onReload?: () => void;
    /** Add to prompt and the selection menu (Add to chat, Quote): the text goes into the prompt box. Without it the panel offers neither. */
    onSend?: (text: string) => void;
    /** After a commit: files changed on disk's git state (the file tree marks). */
    onGitWrite?: () => void;
    /** "Resolve with Claude": gets the prompt to put into the session's prompt box (never sent). Absent: no button. */
    onResolve?: (prompt: string) => void;
    /** The project folder (key of the per-project commit message instruction). */
    project?: string;
  }

  let { client, view, cwd, onOpen, onCopy, hidden, onCount, sessionId, initialChoice, onPopOut, reveal, emptyText, repos, ignoreSubmodules, onReload, onGitWrite, onResolve, project, onSend }: Props = $props();
  void [client, view, cwd, onOpen, onCopy, hidden, onCount, sessionId, initialChoice, onPopOut, reveal, emptyText, repos, ignoreSubmodules, onReload, onGitWrite, onResolve, project, onSend];
</script>

<div data-stub="changes-panel"></div>
