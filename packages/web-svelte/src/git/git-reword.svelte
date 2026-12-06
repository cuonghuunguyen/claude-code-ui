<script lang="ts">
  import { focusOnMount } from "@/lib/focus-on-mount";
  // Edit Commit Message of the Graph's commit menu (docs/spec.md "Layout", Graph tab; GH-667): a dialog with the full message and the exact git
  // command(s). The argv builder lives in the protocol package: the daemon runs the request only when it computes the same argv.
  import { rewordArgv, type GitCommitMenu, type GitCommitResult } from "@claude-ui/protocol";
  import type { connect, RequestError } from "@web/client.ts";
  import { command, ofRepo } from "@web/git-branch-menu-text.ts";
  import type { RemoteRequest, RewordRequest } from "@web/git-requests.ts";
  import type { OpReply } from "@web/git-remote-ops.ts";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  type Client = ReturnType<typeof connect>;
  type Done = string | ((r: OpReply) => string);
  type Run = (msg: RemoteRequest, done: Done, running: string, onFail?: (e: RequestError) => boolean, onDone?: () => void) => void;

  const short7 = (h: string) => h.slice(0, 7);
  const branchOf = (ref?: string) => (ref ?? "").replace(/^refs\/heads\//, "");
  const PRE = "max-h-32 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded bg-secondary p-2 font-mono text-muted-foreground text-xs";

  /**
   * Message field (prefilled from `git.commit`) and the live command(s); mounted only while open. A signing edit (`target.signs`) keeps the
   * dialog open (the signer may wait for a passphrase) with a Cancel that stops it; a failure shows here, a success closes the dialog.
   * An unsigned edit closes at once and reports through the result line.
   */
  type Props = { client: Client; cwd: string; exact?: boolean; repoName?: string; target: GitCommitMenu; onRun: Run; onClose: () => void };
  let { client, cwd, exact = false, repoName, target, onRun, onClose }: Props = $props();

  const hash = $derived(target.hash);
  const mode = $derived(target.reword);
  const s = $derived(short7(hash));
  /** undefined: still loading. */
  let orig = $state<string>();
  let msg = $state("");
  let loadError = $state<string>();
  let waiting = $state(false);
  let error = $state<string>();
  let live = true;
  // The props come through the host's getter object (`busy` among them): deriveds keep the load from rerunning, and wiping the typed message, when only `busy` changes (a running op).
  const theClient = $derived(client);
  const theCwd = $derived(cwd);
  const theExact = $derived(exact);
  $effect(() => {
    const [c, at, ex, h] = [theClient, theCwd, theExact, hash];
    live = true;
    c.request<GitCommitResult>({ type: "git.commit", cwd: at, ...(ex && { exact: true as const }), hash: h }).then(
      (r) => {
        if (!live) return;
        const m = r.commit.message.trimEnd();
        orig = m;
        msg = m;
      },
      (e: RequestError) => live && (loadError = e.message || t("sidebar.git.failed")),
    );
    return () => void (live = false);
  });
  const message = $derived(msg.trimEnd());
  const ready = $derived(orig !== undefined && !!mode && !!message.trim() && message !== orig && !waiting);
  const argv = $derived(mode ? rewordArgv(mode, hash, message, target.parent) : []);
  const cancel = () => {
    if (waiting) client.request({ type: "git.rewordCancel", cwd, ...(exact && { exact: true as const }) }).catch(() => {});
    onClose();
  };
  const go = () => {
    if (!ready || !mode) return;
    const req: RewordRequest = { type: "git.reword", cwd, ...(exact && { exact: true as const }), hash, message, headRef: target.headRef ?? "", headHash: target.headHash ?? "", argv };
    const done = (r: OpReply) => ofRepo(t(r.written?.operation ? "sidebar.git.rewordStopped" : "sidebar.git.reworded", { hash: s }), repoName);
    const running = ofRepo(t("sidebar.git.rewording", { hash: s }), repoName);
    if (!target.signs) {
      onClose();
      return onRun(req, done, running);
    }
    error = undefined;
    waiting = true;
    onRun(
      req,
      done,
      running,
      (e) => {
        if (live && e.code !== "cancelled") {
          error = e.message || t("sidebar.git.failed");
          waiting = false;
        }
        return true;
      },
      onClose,
    );
  };
  const description = $derived(mode === "rebase" ? t("sidebar.git.rewordTextRebase", { hash: s, branch: branchOf(target.headRef) }) : t("sidebar.git.rewordText", { hash: s }));
</script>

<ConfirmDialog open title={t("sidebar.git.rewordTitle")} {description} confirm={t("sidebar.git.rewordSave")} confirmDisabled={!ready} onConfirm={go} onCancel={cancel} testId="git-reword">
  <label class="flex flex-col gap-1 text-sm">
    {t("sidebar.git.rewordMessage")}
    <textarea
      {@attach focusOnMount}
      rows={6}
      value={orig === undefined ? "" : msg}
      disabled={orig === undefined || waiting}
      placeholder={orig === undefined && !loadError ? t("sidebar.git.loading") : undefined}
      oninput={(e) => {
        msg = e.currentTarget.value;
        error = undefined;
      }}
      onkeydown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && (e.preventDefault(), go())}
      class="rounded-md border bg-transparent px-2 py-1.5 font-mono text-sm max-md:min-h-11 focus-visible:outline-2 focus-visible:outline-ring"
      data-testid="git-reword-message"
    ></textarea>
  </label>
  {#if loadError}
    <div role="alert" class="whitespace-pre-wrap text-destructive text-xs [overflow-wrap:anywhere]" data-testid="git-reword-load-error">
      {loadError}
    </div>
  {/if}
  {#if waiting}
    <div role="status" class="text-muted-foreground text-xs" data-testid="git-reword-waiting">
      {t("sidebar.git.rewordSigningWait")}
    </div>
  {/if}
  {#if error}
    <div role="alert" class="whitespace-pre-wrap text-destructive text-xs [overflow-wrap:anywhere]" data-testid="git-reword-error">
      {error}
    </div>
  {/if}
  <pre class={PRE} data-testid="git-command">{argv.map(command).join("\n")}</pre>
</ConfirmDialog>
