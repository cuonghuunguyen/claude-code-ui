<script lang="ts">
  // Reset Current Branch to Here: the mode, the exact command and, for Hard, the files it would lose. Confirm sends `git.reset` with the shown argv. `target` undefined: closed.
  import type { GitCommitMenu } from "@claude-ui/protocol";
  import { command, ofRepo, short7 } from "@web/git-branch-model.ts";
  import type { Mode } from "@web/git-requests.ts";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { Client, OnRun } from "./git-branch-menu.types";
  import { commitMenu } from "./git-commit-menu-state.svelte";
  import LocalHistoryHint from "./local-history-hint.svelte";

  let { client, cwd, exact = false, repoName, target, onRun, onClose }: { client: Client; cwd: string; exact?: boolean; repoName?: string; target?: GitCommitMenu; onRun: OnRun; onClose: () => void } = $props();

  const branchOf = (ref?: string) => (ref ?? "").replace(/^refs\/heads\//, "");
  let mode = $state<Mode>("mixed");
  $effect(() => {
    void target?.hash;
    mode = "mixed";
  });
  const hard = $derived(mode === "hard");
  const loaded = commitMenu(() => client, () => cwd, () => exact, () => target?.hash ?? "", () => true, () => !!target && hard);
  const preview = $derived(loaded.menu);
  const info = $derived(hard ? preview : target);
  const ready = $derived(!!info?.reset && (!hard || !!info.dirty));
  const s = $derived(short7(target?.hash));
  const branch = $derived(branchOf(target?.headRef));
  const run = () => {
    const d = target;
    onClose();
    if (!d || !info?.reset) return;
    onRun(
      { type: "git.reset", cwd, ...(exact && { exact: true as const }), hash: d.hash, mode, headRef: info.headRef ?? "", headHash: info.headHash ?? "", argv: info.reset[mode], ...(hard && { dirty: info.dirty }) },
      ofRepo(t("sidebar.git.commitResetDone", { branch, hash: s, mode }), repoName),
      ofRepo(t("sidebar.git.commitResetting", { hash: s }), repoName),
    );
  };
  const lose = $derived(info?.lose ?? []);
  const MODES = [
    { m: "soft", key: "Soft" },
    { m: "mixed", key: "Mixed" },
    { m: "hard", key: "Hard" },
  ] as const;
</script>

<ConfirmDialog
  open={!!target}
  title={t("sidebar.git.commitResetTitle", { branch, hash: s })}
  description={t("sidebar.git.commitResetText")}
  confirm={t(hard ? "sidebar.git.commitResetHardConfirm" : "sidebar.git.commitResetConfirm")}
  destructive={hard}
  confirmDisabled={!ready}
  onConfirm={run}
  onCancel={onClose}
  testId="git-reset"
>
  {#snippet children()}
    <div role="radiogroup" class="flex flex-col gap-1">
      {#each MODES as { m, key } (m)}
        <label class="flex cursor-pointer items-start gap-2 text-sm max-md:min-h-11 max-md:items-center">
          <input type="radio" name="reset-mode" class="mt-1 max-md:mt-0" checked={mode === m} onchange={() => (mode = m)} data-testid={`git-reset-${m}`} />
          <span>
            <span class="font-medium">{t(`sidebar.git.commit${key}`)}</span>
            <span class="block text-muted-foreground text-xs">{t(`sidebar.git.commit${key}Text`)}</span>
          </span>
        </label>
      {/each}
    </div>
    <LocalHistoryHint trigger={hard} open={!!target} />
    {#if info?.reset}
      <pre class="max-h-24 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded bg-secondary p-2 font-mono text-muted-foreground text-xs" data-testid="git-command">{command(info.reset[mode])}</pre>
    {/if}
    {#if hard}
      <div class="text-xs" data-testid="git-reset-lose">
        {#if !preview}
          <span class="text-muted-foreground">{loaded.error ?? t("sidebar.git.loading")}</span>
        {:else if lose.length === 0}
          <span class="text-muted-foreground">{t("sidebar.git.commitLoseNone")}</span>
        {:else}
          <div class="text-destructive">{t("sidebar.git.commitLose")}</div>
          <ul class="max-h-32 overflow-y-auto font-mono [overflow-wrap:anywhere]">
            {#each lose as f (f)}
              <li>{f}</li>
            {/each}
          </ul>
          {#if (preview.loseCount ?? 0) > lose.length}
            <div class="text-muted-foreground">{t("sidebar.git.commitLoseMore", { count: (preview.loseCount ?? 0) - lose.length })}</div>
          {/if}
        {/if}
      </div>
    {/if}
  {/snippet}
</ConfirmDialog>
