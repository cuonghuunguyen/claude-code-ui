<script lang="ts">
  // The side chooser (kind row; below it the distro or container dropdown) and the browser of the chosen side (default: the last
  // used). A side that is not running is only checked (read-only) when chosen: the panel shows the result and the Install or Update
  // button; nothing is installed without it. A side that turns out installed starts at once (setup
  // never: installs nothing) and the browser opens. Docker asks for the container first. A typed path of another side switches to it and only checks it.
  import { onMount, untrack, type Snippet } from "svelte";
  import { LOCAL_SIDE, type DockerState, type FsEntry, type RecentProject, type SideCheck, type SideInfo, type SideSetup } from "@claude-ui/protocol";
  import { DOCKER_HINT, defaultTarget, fromMnt, fromWslUnc, kindsOf, loadSide, loadSideFor, localIsWindows, saveSide, saveSideFor, sideKind, sideNameOf, sideTitle, type SideKind } from "@web/side-info.ts";
  import type { PanelState, RunMode } from "@web/side-panel-logic.ts";
  import { Button } from "@/components/ui/button";
  import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
  import LabelIcon from "@/components/app/label-icon.svelte";
  import { labels } from "@/lib/runes/labels.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import Browser from "./open-project-browser.svelte";
  import ContainerStep from "./open-project-container-step.svelte";
  import KindRow from "./open-project-kind-row.svelte";
  import ProjectFormView from "./open-project-project-form.svelte";
  import SidePanel from "./side-panel.svelte";
  import type { ProjectFormState } from "./open-project-form.svelte.ts";
  import type { ProjectMode } from "./open-project.types.ts";

  type Props = {
    mode: ProjectMode;
    form: ProjectFormState;
    input?: HTMLInputElement | null;
    list: (path?: string, side?: string) => Promise<FsEntry[]>;
    onPick: (cwd: string, side?: string) => Promise<unknown>;
    recent?: RecentProject[];
    sides: SideInfo[];
    docker?: DockerState;
    ssh?: boolean;
    onAddSshHost?: (command: string) => Promise<string>;
    onStartSide?: (side: string, setup?: SideSetup) => Promise<unknown>;
    onCheckSide?: (side: string) => Promise<SideCheck>;
    /** `side.updateRemote`: updates the older Hub there that cannot work with this one; resolves once its update command succeeded. */
    onUpdateRemote?: (side: string) => Promise<unknown>;
    sideOf: (cwd: string) => string;
  };
  let { input = $bindable(null), list, onPick, recent = [], sides, docker, ssh, onAddSshHost, onStartSide, onCheckSide, onUpdateRemote, sideOf, mode, form }: Props = $props();

  /** Kinds that list their members first (the user picks one): nothing is set up for an unpicked one. */
  const LIST_FIRST: SideKind[] = ["docker", "ssh"];

  // The chosen kind and, for WSL and Docker, its side; Docker without one shows the container list.
  let chosen = $state<{ kind: SideKind; target?: string }>(
    untrack(() => {
      const last = loadSide();
      return last && sides.some((x) => x.id === last) ? { kind: sideKind(last), target: last } : { kind: "local" };
    }),
  );
  // Browser start value after a switch by a typed path; `n` remounts it.
  let start = $state<{ value?: string; n: number }>({ n: 0 });
  // Started here: ready before the next session list says so.
  let started = $state<Set<string>>(new Set());
  let panels = $state<Record<string, PanelState>>({});
  const patch = (id: string, p: PanelState) => (panels = { ...panels, [id]: { ...panels[id], ...p } });
  // The Browser's folder input takes the focus once the side became ready through a button here.
  let focusInput = $state(false);
  let targetOpen = $state(false);
  let targetRow = $state<HTMLDivElement | null>(null);
  const labelsRune = labels();
  const names = $derived(labelsRune.current.sides);
  const kinds = $derived(kindsOf(sides, docker, ssh));
  // A kind or container that left the list falls back: the machine itself, or the container list.
  const info = $derived(chosen.kind === "local" ? sides.find((s) => s.id === LOCAL_SIDE) : sides.find((s) => s.id === chosen.target && sideKind(s.id) === chosen.kind));
  const kind = $derived<SideKind>(kinds.includes(chosen.kind) && (info || LIST_FIRST.includes(chosen.kind)) ? chosen.kind : "local");
  const current = $derived(kind === chosen.kind ? info : sides.find((s) => s.id === LOCAL_SIDE));
  const side = $derived(current?.id);
  const isReady = (s: SideInfo) => s.id === LOCAL_SIDE || started.has(s.id) || s.state === "ready";
  const ready = $derived(!!current && isReady(current));
  const markStarted = (id: string) => (started = new Set(started).add(id));

  /** Runs `side.start` for a button (or an installed side). "plain": no setup field, for a daemon without side.check. */
  const run = async (id: string, runMode: RunMode) => {
    if (!onStartSide) return;
    patch(id, { busy: { mode: runMode }, error: undefined });
    try {
      await (runMode === "plain" ? onStartSide(id) : onStartSide(id, runMode));
      focusInput = true;
      markStarted(id);
      patch(id, { busy: undefined, error: undefined, failed: undefined });
    } catch (e) {
      patch(id, { busy: undefined, error: (e as Error).message, failed: runMode });
    }
  };
  /** Update there (a version mismatch): the side shows `starting` with the daemon's text until the new Hub there attaches. */
  const updateRemote = async (id: string) => {
    if (!onUpdateRemote) return;
    patch(id, { busy: { mode: "never" }, error: undefined, failed: undefined });
    try {
      await onUpdateRemote(id);
      focusInput = true;
      patch(id, { busy: undefined });
    } catch (e) {
      patch(id, { busy: undefined, error: (e as Error).message });
    }
  };
  /** The read-only check. A side that turns out installed starts by itself (setup never: installs nothing), unless a start from this dialog failed or the side is in error: its panel then shows Retry and Reinstall. */
  const runCheck = async (id: string) => {
    if (!onCheckSide) return patch(id, { legacy: true, checking: false });
    patch(id, { checking: true, checkError: undefined, legacy: false });
    try {
      const check = await onCheckSide(id);
      patch(id, { checking: false, check });
      if (check.verdict === "running") {
        focusInput = true;
        markStarted(id);
      } else if (check.verdict === "installed" && !panels[id]?.failed && sides.find((x) => x.id === id)?.state !== "error") void run(id, "never");
    } catch (e) {
      // An older hub does not know side.check: it answers unknown_type, or side_not_ready (its router forwards a message that names a side to a side that is not running). Any error reply but unknown_side means it cannot check; a timeout or a lost connection has no code.
      const err = e as Error & { code?: string };
      patch(id, err.code && err.code !== "unknown_side" ? { checking: false, legacy: true } : { checking: false, checkError: err.message });
    }
  };
  const choose = (id: string, value?: string) => {
    const k = sideKind(id);
    chosen = { kind: k, target: id };
    saveSide(id);
    if (k !== "local") saveSideFor(k, id);
    start = { value, n: start.n + 1 };
    const to = sides.find((s) => s.id === id);
    if (id === LOCAL_SIDE || started.has(id) || to?.state === "ready" || to?.state === "starting" || panels[id]?.busy) return;
    void runCheck(id);
  };
  const chooseKind = (k: SideKind) => {
    if (k === kind) return;
    if (k === "local") return void choose(LOCAL_SIDE);
    const to = defaultTarget(k, sides, loadSideFor(k));
    if (to) return void choose(to.id);
    // Docker: the user picks the container, nothing starts.
    chosen = { kind: k };
  };
  onMount(() => {
    // The side used before per-kind memory existed becomes its kind's remembered one (leaving it for another kind keeps it).
    if (current && kind !== "local") saveSideFor(kind, current.id);
    // The last used side, not running: check it; installed, it starts (setup never) and opens. A failed one shows its message and is checked under it (it is not started again).
    if (current && !ready && current.state !== "starting") void runCheck(current.id);
  });
  $effect(() => {
    if (!ready || !focusInput) return;
    focusInput = false;
    input?.focus();
  });
  const winLocal = $derived(localIsWindows(sides));
  /** A path of another side: switch to it with the path typed (Windows hub only: there is no Docker path syntax). */
  const onTyped = (v: string) => {
    const unc = fromWslUnc(v);
    if (unc && sides.some((s) => s.id === unc.side)) return void choose(unc.side, unc.path), true;
    if (winLocal && /^[a-z]:/i.test(v) && kind !== "local") return void choose(LOCAL_SIDE, v), true;
    if (winLocal && v.startsWith("/") && kind === "local") {
      // A WSL distro first (remembered, else ready, else first), else a container the user chose before or one already running.
      const to = defaultTarget("wsl", sides, loadSideFor("wsl")) ?? sides.find((s) => s.id === loadSideFor("docker") && sideKind(s.id) === "docker") ?? sides.find((s) => sideKind(s.id) === "docker" && s.state === "ready");
      if (to) return void choose(to.id, v), true;
    }
    return false;
  };
  // The popup is a portal outside the dialog: Tab there would leave it for the dialog's first control (Close). Close it, back to the trigger.
  const onPopupKey = (e: KeyboardEvent) => {
    if (e.key !== "Tab") return;
    e.preventDefault();
    e.stopPropagation();
    targetOpen = false;
    targetRow?.querySelector<HTMLElement>('[data-testid="side-target"]')?.focus();
  };
  const members = $derived(sides.filter((s) => sideKind(s.id) === kind));
  const stateWord = (s: SideInfo) => {
    const p = panels[s.id];
    // The Hub there ended: its reason (off with a message) shows until the next start.
    if (!isReady(s) && !p?.busy && s.state === "off" && s.message) return s.message;
    return isReady(s) ? undefined : p?.busy || s.state === "starting" ? t("sidebar.op.settingUp") : p?.error || s.state === "error" ? t("sidebar.op.error") : t("sidebar.op.notSetUp");
  };
  const localSide = $derived(sides.find((s) => s.id === LOCAL_SIDE));
  const kindLabel = (k: SideKind) => (k === "local" ? ((localSide && sideTitle(localSide, names)) ?? t("sidebar.op.thisMachine")) : k === "wsl" ? "WSL" : k === "ssh" ? "SSH" : "Docker");
</script>

{#snippet hint(typed: string)}
  {@const win = kind === "wsl" ? fromMnt(typed) : undefined}
  {#if win}
    <div class="mx-3 mb-2 flex flex-wrap items-center gap-2 rounded-md bg-secondary/60 px-3 py-2 text-sm" data-testid="mnt-hint">
      <span class="min-w-0 flex-1">{t("sidebar.op.windowsFolder")}</span>
      <Button size="sm" variant="outline" class="max-md:h-11" onclick={() => choose(LOCAL_SIDE, win)} data-testid="open-as-windows">
        {t("sidebar.op.openOnWindows", { path: win })}
      </Button>
    </div>
  {/if}
{/snippet}

{#snippet footer(dir: string | undefined)}
  <ProjectFormView {mode} {form} parent={dir} {side} sideLabel={kindLabel(kind)} />
{/snippet}

<div class="flex items-center gap-1 px-3 pb-2 max-md:flex-wrap" inert={form.running || undefined}>
  <KindRow {kinds} {kind} label={kindLabel} localIcon={names[LOCAL_SIDE]?.icon} onChoose={chooseKind} />
</div>
{#if kind !== "local" && current}
  <div bind:this={targetRow} class="flex items-center gap-1 px-3 pb-2 max-md:flex-wrap" inert={form.running || undefined}>
    <Select value={side ?? ""} onValueChange={(id) => id && choose(id)} bind:open={targetOpen}>
      <SelectTrigger aria-label={t(kind === "wsl" ? "sidebar.op.wslDistro" : kind === "ssh" ? "sidebar.op.sshHost" : "sidebar.op.dockerContainer")} size="sm" class="min-w-0 max-w-full max-md:h-11! max-md:flex-1" data-testid="side-target">
        <span class="flex min-w-0 items-center gap-1.5 truncate">{#if names[current.id]?.icon}<LabelIcon icon={names[current.id]!.icon!} class="size-4 text-[13px]" />{/if}{sideNameOf(current, names)}</span>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} side="bottom" align="start" class="w-auto min-w-56 max-w-[calc(100vw-2rem)] rounded-md p-0.5" onkeydown={onPopupKey}>
        {#each members as s (s.id)}
          {@const word = stateWord(s)}
          <SelectItem value={s.id} label={sideNameOf(s, names)} class="h-8 max-md:h-11" data-testid="side-target-item">
            <span class="flex min-w-0 flex-1 items-center gap-1.5 truncate">{#if names[s.id]?.icon}<LabelIcon icon={names[s.id]!.icon!} class="size-4 text-[13px]" />{/if}{sideNameOf(s, names)}</span>
            {#if word}<span class="min-w-0 max-w-56 truncate text-muted-foreground text-xs leading-none" title={word}>{word}</span>{/if}
          </SelectItem>
        {/each}
      </SelectContent>
    </Select>
  </div>
{/if}
{#if !current && !members.length && kind === "docker" && docker && docker !== "ok"}
  <p role="status" class="px-4 py-3 text-sm text-muted-foreground" data-testid="docker-hint">{DOCKER_HINT[docker]}</p>
{:else if !current}
  <ContainerStep {kind} bind:input containers={members} {stateWord} {isReady} onPick={(id) => void choose(id)} onAddHost={kind === "ssh" ? onAddSshHost : undefined} />
{:else if !ready}
  {#key current.id}
    <SidePanel side={current} state={panels[current.id] ?? {}} onRun={(m) => void run(current.id, m)} onCheck={() => void runCheck(current.id)} onUpdateRemote={onUpdateRemote && (() => void updateRemote(current.id))} />
  {/key}
{:else}
  {#if current.message}
    <p role="status" class="px-4 py-2 text-xs text-muted-foreground [overflow-wrap:anywhere]" data-testid="side-notice">{current.message}</p>
  {/if}
  {#key `${side}:${start.n}`}
    <Browser
      bind:input
      list={(path) => list(path, side)}
      onPick={(cwd) => onPick(cwd, side)}
      onPickRecent={(cwd) => onPick(cwd, sideOf(cwd))}
      recent={mode === "open" ? recent : []}
      footer={mode === "open" ? undefined : footer}
      locked={form.running}
      initial={start.value}
      {onTyped}
      {hint}
    />
  {/key}
{/if}
