<script lang="ts">
  import { relPath } from "@web/paths.ts";
  import type { RepoList } from "@web/repo-choice.ts";
  import { sessionDiffChoice } from "@web/diff-mode.ts";
  import type { SessionView } from "@web/store.ts";
  import { callPath } from "@web/viewer.ts";
  import { CwdContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";
  import ChangesPanel from "@/git/changes-panel.svelte";
  import CompareBody from "./viewer-dialog-compare-body.svelte";
  import DiffBody from "./viewer-dialog-diff-body.svelte";
  import Header from "./viewer-dialog-header.svelte";
  import type { Client, PopupTarget } from "./viewer-dialog.types.ts";

  interface Props {
    target: PopupTarget;
    client: Client;
    cwd: string;
    view?: SessionView;
    sessionId?: string;
    /** Changes empty-state text (the New session tab: no edits yet). */
    emptyText?: string;
    repos?: RepoList;
    ignoreSubmodules?: boolean;
    project?: string;
    onOpenInEditor: (path: string, line?: number) => void;
    onOpenInTab?: (path: string) => void;
  }
  let { target, client, cwd, view, sessionId, emptyText, repos, ignoreSubmodules, project, onOpenInEditor, onOpenInTab }: Props = $props();
  CwdContext.set({
    get current() {
      return cwd;
    },
  });
  const text = $derived(target.kind === "diff" ? relPath(callPath(target.call), cwd) : target.kind === "compare" ? relPath(target.path, cwd) : target.kind === "plan" ? t("files.viewer.plan") : t("files.viewer.changes"));
</script>

{#if target.kind === "diff"}
  {#key target.call}
    <DiffBody {client} {cwd} call={target.call} {text} {onOpenInEditor} {onOpenInTab} />
  {/key}
{:else if target.kind === "compare"}
  <Header {text} />
  <CompareBody path={target.path} old={target.old} new={target.new} />
{:else if target.kind === "plan"}
  <Header {text} />
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div tabindex="0" aria-label={t("files.viewer.plan")} data-testid="viewer-plan" class="min-h-0 flex-1 overflow-auto px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
    <MessageResponse children={target.plan} />
  </div>
{:else if target.kind === "changes"}
  <Header {text} />
  {#if view}
    <div class="flex min-h-0 flex-1 flex-col">
      <ChangesPanel {client} {view} {cwd} {repos} {ignoreSubmodules} {project} {emptyText} onOpen={onOpenInEditor} initialChoice={sessionId ? sessionDiffChoice.get(sessionId) : undefined} />
    </div>
  {:else}
    <p class="p-4 text-muted-foreground text-sm">{t("files.viewer.noSession")}</p>
  {/if}
{/if}
