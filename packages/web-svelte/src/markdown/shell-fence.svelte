<script lang="ts" module>
  export const SHELL_LANGUAGES = ["bash", "sh", "shell", "zsh", "shellscript", "console"];
</script>

<script lang="ts">
  // A shell code fence with a "Run in terminal" button: the command goes to the project's terminal and runs there.
  import CheckIcon from "@lucide/svelte/icons/check";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import PlayIcon from "@lucide/svelte/icons/play";
  import { CodeBlock, CodeBlockActions, CodeBlockHeader, CodeBlockTitle } from "@/components/ai-elements/code-block";
  import { RunInTerminalContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { ringLocate } from "@web/locate.ts";
  import { tipRunInTerminal } from "@web/recommendations.ts";
  import type { FenceProps } from "./context";

  let { code, language, isIncomplete }: FenceProps = $props();
  const run = RunInTerminalContext.get();
  let copied = $state(false);
  let runBtn = $state<HTMLButtonElement>();
  const command = $derived(code.replace(/\s+$/, ""));
  const btn = "inline-flex h-6 items-center gap-1 rounded px-1.5 text-xs hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11";
  function copy() {
    void navigator.clipboard?.writeText(code).then(() => ((copied = true), setTimeout(() => (copied = false), 2000)));
    // GH-1015: the copy above is not held up by the recommendation.
    tipRunInTerminal(!!run && !isIncomplete && !!command, () => runBtn?.isConnected && (ringLocate(runBtn), runBtn.focus({ preventScroll: true })));
  }
</script>

<CodeBlock {code} language={language as never} data-testid="shell-fence">
  <CodeBlockHeader>
    <CodeBlockTitle class="font-mono">{language}</CodeBlockTitle>
    <CodeBlockActions>
      <button type="button" class={btn} data-testid="shell-copy" onclick={copy}>
        {#if copied}<CheckIcon size={12} />{:else}<CopyIcon size={12} />{/if}
        {t("session.shell.copy")}
      </button>
      {#if run}
        <button bind:this={runBtn} type="button" class={btn} data-testid="shell-run" disabled={isIncomplete || !command} onclick={() => run(command)}>
          <PlayIcon size={12} />
          {t("session.shell.run")}
        </button>
      {/if}
    </CodeBlockActions>
  </CodeBlockHeader>
</CodeBlock>
