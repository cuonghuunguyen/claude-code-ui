<script lang="ts">
  import { ignoredText, rowLabel, rowSafety, type Row } from "@web/cleanup.ts";
  import { cn } from "@web/lib/utils";
  import { stateName, timeAgo } from "@web/sessions.ts";
  import SideIcon from "@/components/app/sides-side-icon.svelte";
  import { Badge } from "@/components/ui/badge";
  import { t } from "@/lib/runes/i18n.svelte";

  const BADGE = { safe: "secondary", has_work: "outline", blocked: "destructive", checking: "ghost" } as const;

  type Props = {
    r: Row;
    /** The scope spans several Sides: a worktree row shows its Side icon. */
    sideIcon: boolean;
    ids: string;
    now: number;
    on: boolean;
    busy: boolean;
    rows: Row[];
    safetyOf: (r: Row) => string;
    isOn: (r: Row) => boolean;
    shown: (r: Row) => boolean;
    set: (key: string, on: boolean) => void;
    deleteBranch: boolean;
    setDeleteBranch: (on: boolean) => void;
  };
  let { r, sideIcon, ids, now, on, busy, rows, safetyOf, isOn, shown, set, deleteBranch, setDeleteBranch }: Props = $props();

  const sf = $derived(rowSafety(r));
  const safety = $derived(sf.safety);
  const label = (s: string, why?: string) => (s === "safe" ? t("sidebar.cl.safe") : s === "has_work" ? t("sidebar.cl.hasWork", { why: why ?? "" }) : s === "blocked" ? t("sidebar.cl.blockedWhy", { why: why ?? "" }) : t("sidebar.cl.checking"));
  const text = $derived(sf.cached ? t("sidebar.cl.checkingAgain", { label: label(sf.cached.safety, sf.cached.reason) }) : label(safety, sf.reason));
  const checkedAt = $derived(r.kind === "worktree" ? (r.status ?? r.cached)?.checkedAt : undefined);
  const act = $derived(r.kind === "worker" ? r.lastActivity : Math.max(r.lastActivity ?? 0, r.status?.headTime ?? 0) || undefined);
  const meta = $derived(
    [
      r.kind === "worktree" ? t("sidebar.op.sessionCount", { count: r.sessions }) : undefined,
      act ? timeAgo(act, now) : undefined,
      checkedAt && now - checkedAt > 5000 ? t("sidebar.cl.checkedAgo", { time: timeAgo(checkedAt, now) }) : undefined,
      r.kind === "worktree" && r.status && r.status.ignored === undefined ? t("sidebar.cl.ignoredAtRemoval") : undefined,
      r.kind === "worktree" && r.status?.ignored ? t("sidebar.cl.willDelete", { ignored: ignoredText(r.status.ignored) }) : undefined,
      r.kind === "worktree" && r.status?.upstreamGone ? t("sidebar.cl.remoteGone") : undefined,
      safety === "safe" ? sf.reason : undefined,
      r.kind === "worker" ? stateName(r.state) : r.outsideRoots ? t("sidebar.cl.outsideRoots") : r.locked ? t("sidebar.cl.lockedShort") : r.status ? t(r.status.safety === "has_work" ? "sidebar.cl.hasWorkShort" : "sidebar.cl.clean") : undefined,
    ].filter(Boolean),
  );
  const wt = $derived(r.kind === "worker" && r.worktree ? rows.find((x) => x.kind === "worktree" && x.path === r.worktree) : undefined);
  const wtHidden = $derived(!!wt && !shown(wt));
  const wtOk = $derived(wt && !wtHidden && !["blocked", "checking"].includes(safetyOf(wt)));
  const keptBranch = $derived(r.kind === "worktree" && r.branch && !r.status?.createdBranch && r.status?.branchMerged);
</script>

<li class="flex min-h-8 flex-col justify-center py-1 max-md:min-h-11" data-testid="cleanup-row" data-key={r.key}>
  <div class="flex items-start gap-2">
    <input
      type="checkbox"
      class="mt-1 size-4 max-md:mt-3"
      aria-label={rowLabel(r)}
      aria-describedby={`${ids}-safety`}
      checked={on}
      disabled={busy || safety === "blocked" || safety === "checking"}
      onchange={(e) => set(r.key, e.currentTarget.checked)}
      data-testid="cleanup-check"
    />
    <div class="flex min-w-0 flex-1 flex-col">
      <div class="flex min-w-0 flex-wrap items-center gap-x-2">
        {#if sideIcon && r.kind === "worktree"}<SideIcon cwd={r.project} />{/if}
        <span class="truncate text-sm">{rowLabel(r)}</span>
        {#if r.kind === "worktree" && r.external}<Badge variant="outline">{t("sidebar.cl.external")}</Badge>{/if}
        <Badge variant={BADGE[safety]} id={`${ids}-safety`} data-testid="cleanup-badge">
          {text}
        </Badge>
      </div>
      <span class="text-muted-foreground text-xs">{meta.join(" · ")}</span>
    </div>
  </div>
  {#if keptBranch && on}
    <label class={cn("ml-6 flex items-center gap-2 text-sm max-md:min-h-11")}>
      <input type="checkbox" disabled={busy} checked={deleteBranch} onchange={(e) => setDeleteBranch(e.currentTarget.checked)} data-testid="cleanup-delete-branch" />
      <span>{t("sidebar.cl.alsoDeleteBranch", { name: r.kind === "worktree" ? (r.branch ?? "") : "" })}</span>
    </label>
  {/if}
  {#if wt}
    <label class="ml-6 flex items-center gap-2 text-sm max-md:min-h-11">
      <input type="checkbox" disabled={busy || !wtOk} checked={isOn(wt)} onchange={(e) => set(wt.key, e.currentTarget.checked)} data-testid="cleanup-also-worktree" />
      <span>{t("sidebar.cl.alsoRemoveWt")}{#if wtHidden}<span class="text-muted-foreground">{t("sidebar.cl.hiddenByFilter")}</span>{/if}</span>
    </label>
  {/if}
</li>
