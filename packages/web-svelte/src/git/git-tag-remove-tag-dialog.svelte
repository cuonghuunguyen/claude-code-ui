<script lang="ts">
  // Remove Tag: the local delete always, one opt-in box per remote that has the tag; mounted only while open.
  import { tagDeleteArgv, tagDeleteRemoteArgv } from "@claude-ui/protocol";
  import type { connect, RequestError } from "@web/client.ts";
  import { command, ofRepo } from "@web/git-branch-menu-text.ts";
  import type { RemoteRequest } from "@web/git-requests.ts";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { tagRemotes } from "./git-tag-remotes.svelte";

  type Client = ReturnType<typeof connect>;
  type Run = (msg: RemoteRequest, done: string, running: string, onFail?: (e: RequestError) => boolean, onDone?: () => void) => void;
  const short7 = (h: string) => h.slice(0, 7);
  const PRE = "max-h-48 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded bg-secondary p-2 font-mono text-muted-foreground text-xs";

  type Props = { client: Client; cwd: string; exact?: boolean; repoName?: string; name: string; onRun: Run; onClose: () => void };
  let { client, cwd, exact = false, repoName, name, onRun, onClose }: Props = $props();

  const found = tagRemotes(() => client, () => cwd, () => exact, () => name);
  let checked = $state<string[]>([]);
  const toggle = (r: string) => (checked = checked.includes(r) ? checked.filter((x) => x !== r) : [...checked, r]);
  const tag = $derived(found.tag);
  const remotes = $derived(found.remotes);
  const list = $derived(tag ? tag.remotes : []);
  const picked = $derived(list.filter((r) => checked.includes(r) && remotes[r]?.state === "has"));
  const withRemote = $derived(
    picked.map((remote) => {
      const rs = remotes[remote] as { state: "has"; hash: string };
      return { remote, hash: rs.hash, argv: tagDeleteRemoteArgv(remote, name, rs.hash) };
    }),
  );
  const lines = $derived([...withRemote.map((r) => command(r.argv)), command(tagDeleteArgv(name))]);
  const go = () => {
    if (!tag) return;
    onRun(
      { type: "git.tagDelete", cwd, ...(exact && { exact: true as const }), name, hash: tag.hash, argv: tagDeleteArgv(name), ...(withRemote.length && { remotes: withRemote }) },
      ofRepo(withRemote.length ? t("sidebar.git.tagRemovedRemote", { name, remotes: picked.join(", ") }) : t("sidebar.git.tagRemoved", { name }), repoName),
      ofRepo(t("sidebar.git.tagRemoving", { name }), repoName),
    );
    // After the reads of `name`: closing unmounts the dialog, and its `name` prop reads the host's target (gone by then).
    onClose();
  };
</script>

<ConfirmDialog open title={t("sidebar.git.tagRemoveTitle", { name })} description={found.error ?? (tag ? t("sidebar.git.tagRemoveText", { name, at: short7(tag.commit) }) : t("sidebar.git.loading"))} confirm={t("sidebar.git.tagRemove")} destructive confirmDisabled={!tag} onConfirm={go} onCancel={onClose} testId="git-remove-tag">
  {#each list as r (r)}
    {@const s = remotes[r]}
    {#if !s}
      <!-- nothing yet -->
    {:else if s.state === "absent"}
      <div class="text-muted-foreground text-xs">{t("sidebar.git.tagRemoteAbsent", { remote: r })}</div>
    {:else if s.state === "checking"}
      <div class="text-muted-foreground text-xs">{t("sidebar.git.tagRemoteCheck", { remote: r })}</div>
    {:else if s.state === "error"}
      <div class="text-muted-foreground text-xs [overflow-wrap:anywhere]">{t("sidebar.git.tagRemoteFailed", { remote: r, reason: s.reason })}</div>
    {:else}
      <label class="flex items-center gap-2 text-sm max-md:min-h-11">
        <input type="checkbox" class="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-ring" checked={checked.includes(r)} onchange={() => toggle(r)} data-testid={`git-remove-tag-remote-${r}`} />
        {t("sidebar.git.tagRemoteAlso", { remote: r })}
      </label>
    {/if}
  {/each}
  <pre class={PRE} data-testid="git-command">{lines.join("\n")}</pre>
</ConfirmDialog>
