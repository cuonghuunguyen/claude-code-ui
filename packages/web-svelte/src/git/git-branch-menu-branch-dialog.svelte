<script lang="ts">
  // The dialog before a push, force push, pull, merge or rebase: the exact git command; Confirm sends it with the hashes the menu showed. `dialog` undefined: closed.
  import type { GitBranchInfo } from "@claude-ui/protocol";
  import { command, commits, name, ofRepo, ownerSentence, short7, type Kind } from "@web/git-branch-model.ts";
  import type { OpReply } from "@web/git-remote-ops.ts";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { OnRun } from "./git-branch-menu.types";

  let { dialog, cwd, exact = false, repoName, onRun, onClose }: { dialog?: { kind: Kind; info: GitBranchInfo }; cwd: string; exact?: boolean; repoName?: string; onRun: OnRun; onClose: () => void } = $props();

  const of = (text: string) => ofRepo(text, repoName);
  const run = () => {
    const d = dialog;
    onClose();
    if (!d) return;
    const { info } = d;
    const x = name(info.ref);
    // The command the dialog showed goes with the confirm: the daemon runs it only when it computes the same.
    if (d.kind === "merge" || d.kind === "rebase") {
      const verb = d.kind === "merge" ? "merge" : "rebase";
      const stopped = (r: OpReply) => !!r.written?.operation;
      const line = (stop: string, ok: string) => (r: OpReply) => (stopped(r) ? stop : ok);
      return onRun(
        { type: `git.${verb}`, cwd, ...(exact && { exact: true as const }), ref: info.ref, local: info.local, headRef: info.headRef ?? "", headHash: info.headHash ?? "", argv: (d.kind === "merge" ? info.merge : info.rebase) ?? [] },
        line(of(t(`sidebar.git.${verb}Stopped`, { target: x })), of(t(`sidebar.git.${verb}Done`, { target: x }))),
        t(`sidebar.git.${verb}Running`, { target: of(x) }),
      );
    }
    if (d.kind === "pull")
      return onRun({ type: "git.pull", cwd, ...(exact && { exact: true as const }), ref: info.ref, local: info.local, argv: info.pull ?? [], ...(info.upstreamHash && { tracking: info.upstreamHash }) }, t("sidebar.git.pulled", { target: of(x) }), t("sidebar.git.pulling", { target: of(x) }));
    const force = d.kind === "force";
    onRun(
      { type: "git.push", cwd, ...(exact && { exact: true as const }), ref: info.ref, local: info.local, argv: (force ? info.forcePush : info.push) ?? [], ...(force && { lease: info.trackingHash }), ...(info.trackingHash && { tracking: info.trackingHash }) },
      t(force ? "sidebar.git.pushedForced" : "sidebar.git.pushed", { target: of(x), remote: info.remote ?? "" }),
      t("sidebar.git.pushing", { target: of(x) }),
    );
  };
  const argv = $derived(dialog && { push: dialog.info.push, force: dialog.info.forcePush, pull: dialog.info.pull, merge: dialog.info.merge, rebase: dialog.info.rebase }[dialog.kind]);
  const i = $derived(dialog?.info);
  const x = $derived(i ? name(i.ref) : "");
  const target = $derived(i?.tracking ? i.tracking.replace(/^refs\/remotes\//, "") : i?.remote);
  // The title names the branch and the remote; the text adds only what the title does not: hashes, counts, where the remote
  // branch lands when its name differs, and where the branch is checked out.
  const lands = $derived(i && target && target !== `${i.remote}/${x}` ? ` ${t("sidebar.git.lands", { target })}` : "");
  const cur = $derived(i?.headRef ? name(i.headRef) : "");
  const text = $derived.by(() => {
    if (!i || !dialog) return "";
    if (dialog.kind === "merge" || dialog.kind === "rebase") return t(dialog.kind === "merge" ? "sidebar.git.mergeText" : "sidebar.git.rebaseText", { branch: x, current: cur, localHash: short7(i.local), headHash: short7(i.headHash) });
    if (dialog.kind === "force")
      return `${t("sidebar.git.forceText", { remoteHash: short7(i.trackingHash), localHash: short7(i.local), commits: commits(i.behind ?? 0, t) })}${lands}${i.isDefault ? ` ${t("sidebar.git.defaultBranch")}` : ""}${ownerSentence(i, t)}`;
    if (dialog.kind === "push") return t(i.ahead !== undefined ? "sidebar.git.pushTextCounts" : "sidebar.git.pushText", { localHash: short7(i.local), ahead: commits(i.ahead ?? 0, t), behind: i.behind ?? 0 }) + lands + ownerSentence(i, t);
    // Pull is unavailable from another worktree, so its text covers both cases left.
    return t(i.checkedOut ? "sidebar.git.pullDiverge" : "sidebar.git.pullNotCheckedOut", { upstream: i.upstream ?? "" });
  });
  const title = $derived.by(() => {
    if (!i || !dialog) return "";
    if (dialog.kind === "merge" || dialog.kind === "rebase") return t(dialog.kind === "merge" ? "sidebar.git.titleMerge" : "sidebar.git.titleRebase", { branch: x, current: cur });
    if (dialog.kind === "pull") return t("sidebar.git.titlePull", { branch: x });
    return t(dialog.kind === "force" ? "sidebar.git.titleForce" : "sidebar.git.titlePush", { branch: x, remote: i.remote ?? "" });
  });
  const confirm = $derived(t(dialog?.kind === "force" ? "sidebar.git.forcePush" : dialog?.kind === "pull" ? "sidebar.git.pull" : dialog?.kind === "merge" ? "sidebar.git.merge" : dialog?.kind === "rebase" ? "sidebar.git.rebase" : "sidebar.git.push"));
  const testId = $derived(dialog?.kind === "force" ? "git-force-push" : dialog?.kind === "pull" ? "git-pull" : dialog?.kind === "merge" ? "git-merge" : dialog?.kind === "rebase" ? "git-rebase" : "git-push");
</script>

<ConfirmDialog open={!!dialog} {title} description={text} {confirm} destructive={dialog?.kind === "force"} onConfirm={run} onCancel={onClose} {testId}>
  {#snippet children()}
    {#if argv}
      <pre class="max-h-24 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded bg-secondary p-2 font-mono text-muted-foreground text-xs" data-testid="git-command">{command(argv)}</pre>
    {/if}
  {/snippet}
</ConfirmDialog>
