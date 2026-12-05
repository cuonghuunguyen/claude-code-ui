<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type { SessionState } from "@claude-ui/protocol";
  import { sessionInfo, MODELS } from "@web/addon-preview-data.ts";
  import type { SessionView } from "@web/store.ts";
  import SessionArea from "./addon-preview-session-area.svelte";
  import SessionPane from "./session-pane.svelte";

  type PaneProps = Partial<ComponentProps<typeof SessionPane>>;
  /** A real SessionPane over a sample view, inside the session area stand-in. */
  let { id, view, state, connected = true, ...over }: { id: string; view: SessionView; state: SessionState; connected?: boolean } & PaneProps = $props();

  const noop = () => {};
  const asyncNoop = async () => {};
  /** The status bar's branch field: a sample repository state. */
  const sampleGit = async () => ({ branch: "feature/sign-in", added: 12, removed: 4 });
</script>

<SessionArea {id} {view}>
  <SessionPane
    active={false}
    scrollKey={0}
    onInserted={noop}
    {connected}
    session={sessionInfo(id, state)}
    {view}
    models={MODELS}
    onModel={noop}
    onMode={noop}
    onEffort={noop}
    onUpload={async () => ""}
    onPrompt={asyncNoop}
    onSearch={async () => []}
    onInterrupt={noop}
    onRewindPreview={async () => ({ filesChanged: [], insertions: 0, deletions: 0, conversation: false })}
    onRewind={asyncNoop}
    onRespond={noop}
    onAnswer={noop}
    onAllowDenied={asyncNoop}
    onAlwaysAllowDenied={asyncNoop}
    onStopRun={asyncNoop}
    onGitStatus={sampleGit}
    {...over}
  />
</SessionArea>
