<script lang="ts" module>
  /** Menu items shown for the tags of one commit: the chip menu covers the rest. */
  export const MAX_TAG_ITEMS = 5;
  export type { TagRequest } from "@web/git-requests.ts";
</script>

<script lang="ts">
  import { focusOnMount } from "@/lib/focus-on-mount";
  // New Tag of the Graph's context menu (docs/spec.md "Layout", Graph tab; GH-666): behind a dialog that shows the exact git command. The argv builders live in the
  // protocol package: the daemon runs the request only when it computes the same argv. Remove Tag: git-tag-remove-tag-dialog.svelte; the menu section: git-tag-tag-items.svelte.
  import { tagCreateArgv, type GitTagSigning, type GitTagSigningResult } from "@claude-ui/protocol";
  import type { connect, RequestError } from "@web/client.ts";
  import { command, ofRepo } from "@web/git-branch-menu-text.ts";
  import type { RemoteRequest, TagRequest } from "@web/git-requests.ts";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  type Client = ReturnType<typeof connect>;
  type Run = (msg: RemoteRequest, done: string, running: string, onFail?: (e: RequestError) => boolean, onDone?: () => void) => void;

  const short7 = (h: string) => h.slice(0, 7);
  const PRE = "max-h-48 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded bg-secondary p-2 font-mono text-muted-foreground text-xs";

  /**
   * Name field, optional message, the signing toggle and the live command; mounted only while open, so each open starts blank.
   * The toggle starts at the repository's `tag.gpgSign` (read when the dialog opens). A signed create keeps the dialog open
   * (the signer may wait for a passphrase) with a Cancel that stops it; a failure shows here, a success closes the dialog.
   */
  type Props = { client: Client; cwd: string; exact?: boolean; repoName?: string; hash: string; onRun: Run; onClose: () => void };
  let { client, cwd, exact = false, repoName, hash, onRun, onClose }: Props = $props();

  let n = $state("");
  let m = $state("");
  /** undefined: still reading; null: unknown (the read failed): the daemon then decides by the config. */
  let cfg = $state<GitTagSigning | null | undefined>(undefined);
  let pick = $state<boolean>();
  let waiting = $state(false);
  let error = $state<string>();
  let live = true;
  $effect(() => {
    const [c, at, ex] = [client, cwd, exact];
    live = true;
    c.request<GitTagSigningResult>({ type: "git.tagSigning", cwd: at, ...(ex && { exact: true as const }) }).then(
      (r) => live && (cfg = r.signing ?? null),
      () => live && (cfg = null),
    );
    return () => void (live = false);
  });
  const name = $derived(n.trim());
  const signing = $derived(pick ?? cfg?.gpgSign ?? false);
  // true: sign; false: tag.gpgSign is on and the user turned it off; undefined: git's config decides.
  const sign = $derived(signing ? true : cfg?.gpgSign ? false : undefined);
  const message = $derived(m.trim() ? m : undefined);
  const cancel = () => {
    if (waiting) client.request({ type: "git.tagCancel", cwd, ...(exact && { exact: true as const }) }).catch(() => {});
    onClose();
  };
  const go = () => {
    if (!name || cfg === undefined || waiting) return;
    const msg: TagRequest = { type: "git.tagCreate", cwd, ...(exact && { exact: true as const }), hash, name, ...(message && { message }), ...(sign !== undefined && { sign }), argv: tagCreateArgv(name, hash, message, sign) };
    const done = ofRepo(t("sidebar.git.tagCreated", { name, at: short7(hash) }), repoName);
    const running = ofRepo(t("sidebar.git.tagCreating", { name }), repoName);
    if (sign !== true) {
      onClose();
      return onRun(msg, done, running);
    }
    error = undefined;
    waiting = true;
    onRun(
      msg,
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
</script>

<ConfirmDialog open title={t("sidebar.git.tagNewTitle")} description={t("sidebar.git.tagNewText", { at: short7(hash) })} confirm={t("sidebar.git.tagCreate")} confirmDisabled={!name || cfg === undefined || waiting} onConfirm={go} onCancel={cancel} testId="git-new-tag">
  <input
    {@attach focusOnMount}
    aria-label={t("sidebar.git.tagName")}
    placeholder={t("sidebar.git.tagName")}
    value={n}
    disabled={waiting}
    oninput={(e) => {
      n = e.currentTarget.value;
      error = undefined;
    }}
    onkeydown={(e) => e.key === "Enter" && (e.preventDefault(), go())}
    class="h-9 rounded-md border bg-transparent px-2 text-sm max-md:h-11 focus-visible:outline-2 focus-visible:outline-ring"
    data-testid="git-new-tag-name"
  />
  <textarea rows={3} aria-label={t("sidebar.git.tagMessage")} placeholder={t("sidebar.git.tagMessage")} bind:value={m} disabled={waiting} class="rounded-md border bg-transparent px-2 py-1.5 text-sm max-md:min-h-11 focus-visible:outline-2 focus-visible:outline-ring" data-testid="git-new-tag-message"></textarea>
  <label class="flex items-center gap-2 text-sm max-md:min-h-11" data-testid="git-new-tag-signing">
    <input
      type="checkbox"
      class="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-ring"
      checked={signing}
      disabled={waiting || cfg === undefined}
      onchange={() => {
        pick = !signing;
        error = undefined;
      }}
      data-testid="git-new-tag-sign"
    />
    <span class="[overflow-wrap:anywhere]">{t(cfg?.gpgSign ? "sidebar.git.tagSignConfigured" : "sidebar.git.tagSign", { how: cfg ? `${cfg.format}${cfg.key ? `, ${cfg.key}` : ""}` : "git" })}</span>
  </label>
  {#if waiting}
    <div role="status" class="text-muted-foreground text-xs" data-testid="git-new-tag-waiting">
      {t("sidebar.git.tagSigningWait")}
    </div>
  {/if}
  {#if error}
    <div role="alert" class="whitespace-pre-wrap text-destructive text-xs [overflow-wrap:anywhere]" data-testid="git-new-tag-error">
      {error}
    </div>
  {/if}
  <pre class={PRE} data-testid="git-command">{command(tagCreateArgv(name || "<name>", hash, m, sign))}</pre>
</ConfirmDialog>
