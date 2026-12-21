<script lang="ts">
  import { untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { LOCAL_SIDE, type Effort, type Engine, type GitBranchInfo, type GitCommitMessageResult, type GitFileChange, type PermissionMode, type ProjectOpenResult, type Part } from "@claude-ui/protocol";
  import type { CloneProgressMessage } from "@web/client.ts";
  import { handoffMissing, handoffOf, matchProjects, modesFor, pickTarget, sideChoices } from "@web/continue-side.ts";
  import { commitAndPush, pathsOf, pushKind, randomKey, readMaterials, startOnTarget, type Materials, type Req, type StartRow } from "@web/continue-side-run.ts";
  import { trapTab } from "@web/focus-trap.ts";
  import { getLabels } from "@web/labels.ts";
  import { repoFolderName } from "@web/repo-name.ts";
  import { cn } from "@web/lib/utils";
  import { Button } from "@/components/ui/button";
  import { DialogBackdrop, DialogDescription, DialogPopup, DialogPortal, DialogTitle } from "@/components/ui/dialog";
  import { t } from "@/lib/runes/i18n.svelte";
  import { MODE_LABEL } from "@/composer/toolbar-mode-label.ts";
  import { useApp } from "@/shell/app-context.ts";
  import CheckIcon from "@lucide/svelte/icons/check";
  import CircleIcon from "@lucide/svelte/icons/circle";
  import LoaderIcon from "@lucide/svelte/icons/loader-circle";
  import XIcon from "@lucide/svelte/icons/circle-x";

  let { sessionId, onClose }: { sessionId: string; onClose: () => void } = $props();
  const app = useApp();
  const req: Req = (m) => app.conn.request(m);
  const SELECT = "h-9 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11";
  const FIELD = "w-full rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const STEPS = ["target", "handoff", "materials", "start"] as const;

  const source = $derived(app.conn.list.find((s) => s.id === sessionId));
  const info = $derived(app.conn.infos[sessionId] ?? source);
  const sourceCwd = $derived(source?.cwd ?? "");
  const sourceSide = $derived(app.conn.cwdSides[sourceCwd] ?? LOCAL_SIDE);
  const modeNow = $derived(app.conn.views[sessionId]?.permissionMode ?? info?.permissionMode ?? "default");

  let step = $state<0 | 1 | 2 | 3>(0);
  let stepState = $state<("pending" | "running" | "done" | "failed")[]>(["running", "pending", "pending", "pending"]);
  const go = (n: 0 | 1 | 2 | 3) => (step = n);

  // ---- Step 1: Target ----
  let sideId = $state<string>();
  const choices = $derived(sideChoices(app.conn.sides ?? [], sourceSide, getLabels().sides));
  const side = $derived(choices.find((c) => c.id === sideId));
  const matches = $derived(sideId ? matchProjects({ side: sideId, sourceCwd, projects: app.conn.projects, cwdSides: app.conn.cwdSides, origins: app.conn.origins, labels: getLabels().projects, worktrees: app.conn.worktrees }) : []);
  let picked = $state<string>();
  let cloned = $state<string>();
  const project = $derived(cloned ?? (matches.some((m) => m.cwd === picked) ? picked : matches[0]?.cwd));
  let remote = $state<{ url: string | null; remote?: string } | { error: string }>();
  let cloneParent = $state("");
  let cloneState = $state<{ running: boolean; line?: string; percent?: number; error?: string }>({ running: false });
  const remoteUrl = () => (remote && "url" in remote ? (remote.url ?? undefined) : undefined);
  const repoKey = $derived(app.conn.origins[sourceCwd] ?? remoteUrl()?.replace(/^.*?[:/](?:\/)?/, ""));
  const cloneName = $derived(repoFolderName(remoteUrl() ?? ""));
  const clonePath = $derived(`${cloneParent.replace(/[\\/]+$/, "")}${cloneParent.includes("\\") ? "\\" : "/"}${cloneName}`);
  // Engine, model and permission mode: the session's own where the target offers them (pickTarget); a pick of the user wins while it stays valid.
  let choice = $state<{ engine: Engine; model: string; mode: PermissionMode }>();
  const engines = $derived(project ? app.conn.enginesOf(project) : []);
  const modelValues = (e: Engine) => (project ? app.conn.modelsOf(e, project).map((m) => m.value) : []);
  const picked_ = $derived(pickTarget(engines, modelValues, { engine: info?.engine ?? "claude", model: app.conn.views[sessionId]?.model ?? info?.model ?? "default", mode: modeNow }, choice));
  const engine = $derived(picked_.engine);
  const model = $derived(picked_.model);
  const mode = $derived(picked_.mode);
  const models = $derived(project ? app.conn.modelsOf(engine, project) : []);
  const modes = $derived(modesFor(engines, engine, model, { engine: info?.engine ?? "claude", model: app.conn.views[sessionId]?.model ?? info?.model ?? "default", mode: modeNow }));
  const pick = (over: Partial<{ engine: Engine; model: string; mode: PermissionMode }>) => (choice = { engine, model, mode, ...over });

  $effect(() => {
    untrack(() => {
      req<{ url: string | null; remote?: string }>({ type: "git.remoteUrl", cwd: sourceCwd }).then(
        (r) => (remote = r),
        (e: Error) => (remote = { error: e.message }),
      );
    });
  });
  $effect(() => {
    const s = sideId;
    if (!s) return;
    cloned = undefined;
    cloneState = { running: false };
    untrack(() => {
      req<{ entries: { path: string }[] }>({ type: "fs.list", side: s }).then((r) => (cloneParent = r.entries[0]?.path ?? ""), () => (cloneParent = ""));
    });
  });
  async function clone() {
    const url = remoteUrl();
    if (!url || !sideId) return;
    cloneState = { running: true };
    try {
      const r = await app.conn.client!.stream<ProjectOpenResult, CloneProgressMessage>({ type: "project.clone", path: cloneParent, url, name: cloneName, id: randomKey(), side: sideId }, (p) => (cloneState = { running: true, line: p.line, percent: p.percent }));
      await app.conn.refreshList();
      cloned = r.cwd;
      cloneState = { running: false };
    } catch (e) {
      cloneState = { running: false, error: t("app.continue.cloneFailed", { message: (e as Error).message }) };
    }
  }
  const targetReady = $derived(!!side?.ready && !!project && remote !== undefined && "url" in remote && !!remote.url);

  // ---- Step 2: Handoff ----
  let handoffId = $state<string>();
  let handoffError = $state<string>();
  let text = $state("");
  let edited = $state(false);
  let previewing = $state(false);
  const parts = $derived.by((): Part[] => {
    const v = app.conn.views[sessionId];
    return v ? v.order.map((id) => v.parts.get(id)!).filter(Boolean) : [];
  });
  const ho = $derived(handoffId ? handoffOf(parts, handoffId) : undefined);
  $effect(() => {
    const h = ho;
    untrack(() => {
      if (h?.state === "done" && h.text && !edited) text = h.text;
    });
  });
  async function writeHandoff() {
    handoffError = undefined;
    handoffId = undefined;
    edited = false;
    try {
      handoffId = (await req<{ id: string }>({ type: "session.handoff", sessionId, to: side?.label })).id;
    } catch (e) {
      handoffError = (e as Error & { code?: string }).code === "session_busy" ? t("app.continue.busy") : (e as Error).message;
    }
  }
  const missing = $derived(handoffMissing(text));

  // ---- Step 3: Materials ----
  let mat = $state<Materials>();
  let matError = $state<string>();
  const checked = new SvelteSet<string>();
  let message = $state("");
  let running = $state(false);
  let runError = $state<string>();
  let committed = $state<string>();
  let pushed = $state(false);
  let head = $state("");
  async function loadMaterials() {
    matError = undefined;
    mat = undefined;
    try {
      const m = await readMaterials(req, sourceCwd);
      mat = m;
      head = m.head;
      checked.clear();
      for (const f of m.files) checked.add(f.path);
      message = t("app.continue.wip", { side: side?.label ?? "" });
      if (m.files.length)
        req<GitCommitMessageResult>({ type: "git.commitMessage", cwd: sourceCwd, paths: pathsOf(m.files), project: sourceCwd }).then(
          (r) => untrack(() => message === t("app.continue.wip", { side: side?.label ?? "" }) && (message = r.message)),
          () => {},
        );
    } catch (e) {
      matError = (e as Error).message;
    }
  }
  const picked_files = $derived(mat?.files.filter((f) => checked.has(f.path)) ?? []);
  const kind = $derived(mat ? pushKind(mat.info, picked_files.length > 0) : undefined);
  const bypass = $derived(modeNow === "bypassPermissions");
  const nothing = $derived(!!mat && picked_files.length === 0 && kind?.kind === "none");
  async function materialsRun() {
    if (!mat) return;
    running = true;
    runError = undefined;
    try {
      // This click is the approval (Bypass permissions allows it without; every other mode needs the click).
      const r = await commitAndPush(req, { cwd: sourceCwd, branch: mat.branch, paths: committed ? [] : pathsOf(picked_files), message, approved: true, push: kind?.kind !== "none" || !!committed, onCommitted: (h) => (committed = h) });
      head = r.head;
      pushed = true;
      stepState[2] = "done";
      go(3);
      void start();
    } catch (e) {
      const c = (e as { committed?: string }).committed ?? committed;
      runError = c ? t("app.continue.committed", { hash: c.slice(0, 8), message: (e as Error).message }) : (e as Error).message;
    } finally {
      running = false;
    }
  }
  function skipMaterials() {
    stepState[2] = "done";
    go(3);
    void start();
  }

  // ---- Step 4: Start ----
  const ROWS: StartRow[] = ["branch", "session", "files", "prompt", "link"];
  let rowState = $state<Record<string, "pending" | "run" | "done" | "failed">>({ branch: "pending", session: "pending", files: "pending", prompt: "pending", link: "pending" });
  let startError = $state<string>();
  let created = $state<string>();
  const once = randomKey();
  let result = $state<{ sessionId: string; cwd: string; warnings: string[] }>();
  async function start() {
    startError = undefined;
    stepState[3] = "running";
    for (const r of ROWS) if (rowState[r] !== "done") rowState[r] = "pending";
    try {
      const wt = app.conn.worktrees[project!] ?? [];
      result = await startOnTarget(
        req,
        {
          source: { sessionId, cwd: sourceCwd, head },
          target: { side: sideId!, sideLabel: side!.label, project: project!, engine, model, effort: (info?.effort ?? "default") as Effort, mode },
          branch: mat!.branch,
          handoff: text,
          handoffId: handoffId!,
          worktrees: wt,
          liveIn: (cwd) => app.conn.list.some((s) => s.cwd === cwd && s.live !== false && s.state !== "closed"),
          created,
          once,
          onSession: (id) => (created = id),
        },
        (row, st) => (rowState[row] = st === "run" ? "run" : "done"),
      );
      stepState[3] = "done";
      void app.conn.refreshList();
    } catch (e) {
      const row = (e as { row?: StartRow }).row;
      if (row) rowState[row] = "failed";
      startError = (e as Error).message;
      stepState[3] = "failed";
    }
  }

  // ---- Navigation ----
  async function toHandoff() {
    stepState[0] = "done";
    stepState[1] = "running";
    go(1);
    if (!handoffId) await writeHandoff();
  }
  async function toMaterials() {
    stepState[1] = "done";
    stepState[2] = "running";
    go(2);
    await loadMaterials();
  }
  function back() {
    if (step === 1) (stepState[1] = "pending"), (stepState[0] = "running"), go(0);
    else if (step === 2) (stepState[2] = "pending"), (stepState[1] = "running"), go(1);
  }
  function cancel() {
    if (edited && step === 1 && !confirm(t("app.continue.discard"))) return;
    onClose();
  }
  const open = () => {
    const id = result?.sessionId;
    onClose();
    if (id) app.ws.open(id);
  };
  const stepLabel = (s: (typeof STEPS)[number]) => t(`app.continue.step.${s}`);
  const filesOf = (fs: GitFileChange[]) => fs;
  const info2 = (m: Materials): GitBranchInfo => m.info;
</script>

<DialogPortal>
  <DialogBackdrop class="fixed inset-0 z-50 bg-overlay" />
  <DialogPopup
    onkeydown={trapTab}
    class="-translate-x-1/2 fixed top-[max(48px,calc((100dvh-720px)/2))] left-1/2 z-50 flex max-h-[min(100dvh-96px,720px)] w-[min(100vw-24px,672px)] flex-col rounded-2xl border bg-card text-foreground shadow-floating outline-none max-sm:top-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:w-screen max-sm:rounded-none"
    data-testid="continue-side-dialog"
    aria-modal="true"
  >
    <div class="flex flex-col gap-2 px-4 pt-4 pb-2">
      <DialogTitle class="font-medium text-[15px] tracking-[-0.13px]">{t("app.continue.title")}</DialogTitle>
      <DialogDescription class="sr-only">{source?.title ?? ""}</DialogDescription>
      <ol class="flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label={t("app.continue.steps")} data-testid="continue-steps">
        {#each STEPS as s, i (s)}
          <li class={cn("flex items-center gap-1", i === step ? "font-medium text-foreground" : "text-muted-foreground")} aria-current={i === step ? "step" : undefined}>
            {#if stepState[i] === "done"}<CheckIcon class="size-3.5" aria-hidden="true" />
            {:else if stepState[i] === "running"}<LoaderIcon class="size-3.5 motion-safe:animate-spin" aria-hidden="true" />
            {:else if stepState[i] === "failed"}<XIcon class="size-3.5 text-destructive" aria-hidden="true" />
            {:else}<CircleIcon class="size-3.5" aria-hidden="true" />{/if}
            {i + 1}. {stepLabel(s)}
            <span class="sr-only">{stepState[i]}</span>
          </li>
        {/each}
      </ol>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto px-4 py-2">
      {#if step === 0}
        <div class="flex flex-col gap-3" data-testid="continue-target">
          <div role="radiogroup" aria-label={t("app.continue.sides")} class="flex flex-col gap-1">
            {#each choices as c (c.id)}
              <label class={cn("flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm max-md:min-h-11", sideId === c.id && "border-ring bg-secondary", !c.ready && "cursor-not-allowed opacity-60")}>
                <input type="radio" name="continue-side" value={c.id} disabled={!c.ready} checked={sideId === c.id} onchange={() => (sideId = c.id)} data-testid={`continue-side-${c.id}`} />
                <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">{c.label}</span>
                <span class="text-muted-foreground text-xs">{c.ready ? c.state : c.why}</span>
              </label>
            {/each}
            {#if choices.some((c) => !c.ready)}<p class="text-muted-foreground text-xs">{t("app.continue.sidesHint")}</p>{/if}
          </div>
          {#if remote && "error" in remote}
            <p class="text-destructive text-sm" role="alert">{remote.error}</p>
          {:else if remote && !remote.url}
            <p class="text-destructive text-sm" role="alert" data-testid="continue-no-remote">{t("app.continue.noRemote")}</p>
          {/if}
          {#if side?.ready && remote && "url" in remote && remote.url}
            {#if matches.length || cloned}
              <label class="flex flex-col gap-1 text-sm">
                {t("app.continue.project", { side: side.label })}
                {#if matches.length > 1 && !cloned}
                  <select class={SELECT} bind:value={picked} data-testid="continue-project">
                    {#each matches as m (m.cwd)}<option value={m.cwd}>{m.cwd}</option>{/each}
                  </select>
                {:else}
                  <span class="[overflow-wrap:anywhere]" data-testid="continue-project">{project}</span>
                {/if}
                {#if !cloned && matches[0]}<span class="text-muted-foreground text-xs">{t(matches[0].by === "origin" ? "app.continue.byOrigin" : "app.continue.byLabel")}</span>{/if}
              </label>
            {:else}
              <div class="flex flex-col gap-2 rounded-md border bg-secondary/40 p-3 text-sm" data-testid="continue-clone">
                <p>{t("app.continue.noClone", { repo: repoKey ?? remote.url, side: side.label })}</p>
                <label class="flex flex-col gap-1 text-xs">
                  {t("app.continue.cloneParent", { side: side.label })}
                  <input class={FIELD} bind:value={cloneParent} disabled={cloneState.running} data-testid="continue-clone-parent" />
                </label>
                {#if cloneState.running}
                  <p class="text-muted-foreground text-xs" aria-live="polite">{t("app.continue.cloning")} {cloneState.line ?? ""}</p>
                  <progress class="h-1.5 w-full" max="100" value={cloneState.percent ?? 0}></progress>
                {/if}
                {#if cloneState.error}<p class="text-destructive text-xs [overflow-wrap:anywhere]" role="alert">{cloneState.error}</p>{/if}
                <div><Button disabled={cloneState.running || !cloneParent || !cloneName} onclick={clone} data-testid="continue-clone-run">{t("app.continue.cloneTo", { path: clonePath })}</Button></div>
              </div>
            {/if}
          {/if}
          {#if project && engines.length}
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <label class="flex flex-col gap-1 text-xs">{t("app.continue.engine")}
                <select class={SELECT} value={engine} onchange={(e) => pick({ engine: e.currentTarget.value as Engine })}>{#each engines as e (e.engine)}<option value={e.engine}>{e.engine}</option>{/each}</select>
              </label>
              <label class="flex flex-col gap-1 text-xs">{t("app.continue.model")}
                <select class={SELECT} value={model} onchange={(e) => pick({ model: e.currentTarget.value })}>{#each models as m (m.value)}<option value={m.value}>{m.displayName ?? m.value}</option>{/each}</select>
              </label>
              <label class="flex flex-col gap-1 text-xs">{t("app.continue.mode")}
                <select class={SELECT} value={mode} onchange={(e) => pick({ mode: e.currentTarget.value as PermissionMode })}>{#each modes as m (m)}<option value={m}>{t(MODE_LABEL[m].label)}</option>{/each}</select>
              </label>
            </div>
          {/if}
        </div>
      {:else if step === 1}
        <div class="flex flex-col gap-2" data-testid="continue-handoff">
          {#if handoffError}
            <p class="text-destructive text-sm" role="alert">{handoffError}</p>
            <div><Button onclick={writeHandoff}>{t("app.continue.retry")}</Button></div>
          {:else if !ho || ho.state === "queued" || ho.state === "running"}
            <p class="text-muted-foreground text-sm" aria-live="polite">{t("app.continue.handoffWriting")}</p>
            <div class="h-24 animate-pulse rounded-md bg-secondary motion-reduce:animate-none"></div>
          {:else if ho.state === "failed"}
            <p class="text-destructive text-sm" role="alert">{ho.why}</p>
            <div><Button onclick={writeHandoff} data-testid="continue-handoff-retry">{t("app.continue.retry")}</Button></div>
          {:else}
            <label class="flex flex-col gap-1 text-xs">
              {t("app.continue.handoffLabel")}
              {#if previewing}
                <pre class="max-h-[40vh] overflow-auto whitespace-pre-wrap rounded-md border p-2 text-sm [overflow-wrap:anywhere]">{text}</pre>
              {:else}
                <textarea class={cn(FIELD, "min-h-[12lh] resize-y")} rows="12" bind:value={text} oninput={() => (edited = true)} data-testid="continue-handoff-text"></textarea>
              {/if}
            </label>
            {#if missing.length}<p class="text-warning text-xs" data-testid="continue-handoff-missing">{t("app.continue.handoffMissing", { sections: missing.join(", ") })}</p>{/if}
            <div class="flex gap-2">
              <Button variant="outline" onclick={() => (previewing = !previewing)}>{t(previewing ? "app.continue.edit" : "app.continue.preview")}</Button>
              <Button variant="outline" onclick={writeHandoff} data-testid="continue-handoff-regenerate">{t("app.continue.regenerate")}</Button>
            </div>
          {/if}
        </div>
      {:else if step === 2}
        <div class="flex flex-col gap-3" data-testid="continue-materials">
          {#if matError}
            <p class="text-destructive text-sm" role="alert" data-testid="continue-materials-error">{matError}</p>
            <div><Button variant="outline" onclick={loadMaterials}>{t("app.continue.retry")}</Button></div>
          {:else if !mat}
            <p class="text-muted-foreground text-sm" aria-live="polite">{t("app.continue.materialsLoading")}</p>
          {:else}
            {#if mat.files.length}
              <fieldset class="flex flex-col gap-1">
                <legend class="mb-1 text-xs">{t("app.continue.files")}</legend>
                {#each filesOf(mat.files) as f (f.path)}
                  <label class="flex items-center gap-2 text-sm max-md:min-h-11">
                    <input type="checkbox" checked={checked.has(f.path)} disabled={running} onchange={() => (checked.has(f.path) ? checked.delete(f.path) : checked.add(f.path))} />
                    <span class="w-4 text-muted-foreground text-xs">{f.status}</span>
                    <span class="min-w-0 [overflow-wrap:anywhere]">{f.path}</span>
                  </label>
                {/each}
                {#if picked_files.length < mat.files.length}<p class="text-muted-foreground text-xs">{t("app.continue.filesLeft", { side: side?.label ?? "" })}</p>{/if}
              </fieldset>
              <label class="flex flex-col gap-1 text-xs">{t("app.continue.message")}
                <textarea class={cn(FIELD, "resize-y")} rows="3" bind:value={message} disabled={running} data-testid="continue-message"></textarea>
              </label>
            {/if}
            <div class="flex flex-col gap-1 rounded-md border p-3 text-sm" data-testid="continue-push">
              {#if nothing}
                <p>{t("app.continue.upToDate", { branch: mat.branch, upstream: mat.info.upstream ?? "" })}</p>
              {:else if kind?.kind === "new"}
                <p>{t("app.continue.pushNew", { branch: mat.branch, remote: mat.info.remote ?? "" })}</p>
              {:else if kind?.kind === "ahead"}
                <p>{t(kind.n === 1 ? "app.continue.pushAhead1" : "app.continue.pushAhead", { n: kind.n, branch: mat.branch, remote: mat.info.remote ?? "" })}</p>
              {/if}
              {#if mat.info.push && !nothing}
                <p class="text-muted-foreground text-xs">{t("app.continue.command")}: <code class="[overflow-wrap:anywhere]">git {mat.info.push.join(" ")}</code></p>
              {/if}
              {#if !nothing}<p class="text-muted-foreground text-xs">{bypass ? t("app.continue.bypass") : t("app.continue.pushAsk", { branch: mat.branch, remote: mat.info.remote ?? "" })}</p>{/if}
            </div>
            {#if runError}<p class="text-destructive text-sm [overflow-wrap:anywhere]" role="alert" data-testid="continue-push-error">{runError}</p>{/if}
          {/if}
        </div>
      {:else}
        <div class="flex flex-col gap-3" data-testid="continue-start">
          <ul class="flex flex-col gap-1.5 text-sm">
            {#each ROWS as r (r)}
              <li class="flex items-center gap-2" data-state={rowState[r]}>
                {#if rowState[r] === "done"}<CheckIcon class="size-4 text-success" aria-hidden="true" />
                {:else if rowState[r] === "run"}<LoaderIcon class="size-4 motion-safe:animate-spin" aria-hidden="true" />
                {:else if rowState[r] === "failed"}<XIcon class="size-4 text-destructive" aria-hidden="true" />
                {:else}<CircleIcon class="size-4 text-muted-foreground" aria-hidden="true" />{/if}
                <span>{t(`app.continue.start.${r}`, { side: side?.label ?? "", branch: mat?.branch ?? "" })}</span>
                <span class="sr-only">{rowState[r]}</span>
              </li>
            {/each}
          </ul>
          {#if startError}<p class="text-destructive text-sm [overflow-wrap:anywhere]" role="alert" data-testid="continue-start-error">{startError}</p>{/if}
          {#if result}
            <p class="font-medium text-sm" data-testid="continue-done">{t("app.continue.done", { side: side?.label ?? "" })}</p>
            {#if result.warnings.length}
              <div class="text-warning text-xs"><p>{t("app.continue.warnings")}</p><ul class="list-disc pl-4">{#each result.warnings as w (w)}<li class="[overflow-wrap:anywhere]">{w}</li>{/each}</ul></div>
            {/if}
          {/if}
        </div>
      {/if}
    </div>

    <div class="flex flex-wrap items-center gap-2 border-t px-4 py-3">
      <Button variant="ghost" onclick={cancel} data-testid="continue-cancel">{result ? t("app.continue.stay") : t("app.continue.cancel")}</Button>
      <div class="ml-auto flex gap-2">
        {#if (step === 1 || step === 2) && !running}<Button variant="outline" onclick={back} data-testid="continue-back">{t("app.continue.back")}</Button>{/if}
        {#if step === 0}
          <Button disabled={!targetReady} onclick={toHandoff} data-testid="continue-primary">{t("app.continue.writeHandoff")}</Button>
        {:else if step === 1}
          <Button disabled={ho?.state !== "done" || !text.trim()} onclick={toMaterials} data-testid="continue-primary">{t("app.continue.next")}</Button>
        {:else if step === 2}
          {#if nothing}
            <Button onclick={skipMaterials} data-testid="continue-primary">{t("app.continue.next")}</Button>
          {:else}
            <Button disabled={!mat || running || (picked_files.length > 0 && !message.trim())} onclick={materialsRun} data-testid="continue-primary">
              {running ? "…" : runError && committed ? t("app.continue.retryPush") : picked_files.length ? t("app.continue.commitPush") : t("app.continue.push")}
            </Button>
          {/if}
        {:else if startError}
          <Button onclick={start} data-testid="continue-primary">{t("app.continue.retry")}</Button>
        {:else if result}
          <Button onclick={open} data-testid="continue-primary">{t("app.continue.open")}</Button>
        {/if}
      </div>
    </div>
  </DialogPopup>
</DialogPortal>
