// "Open project" dialog (OpenCode dialog-select-directory): browse folders inside the allowlisted roots with type-ahead.
// Click a folder to list its subfolders, Enter or "Open" picks it; the daemon remembers it as a project.
// WSL distros and Docker containers: a kind row (machine, WSL, Docker) with a distro or container dropdown above the browser picks
// whose folders it lists (VS Code's "Connect to WSL", then the folder); Docker lists the containers first.
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { AddSshHost } from "./add-ssh-host.tsx";
import { BoxIcon, FolderIcon, SearchIcon, XIcon } from "lucide-react";
import { repoFolderName } from "./repo-name.ts";
import { LOCAL_SIDE, type FsEntry, type RecentProject, type DockerState, type SideCheck, type SideInfo, type SideSetup } from "@claude-ui/protocol";
import { SidePanel, type PanelState, type RunMode } from "./side-panel.tsx";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { trapTab } from "./focus-trap.ts";
import { browse, matchFolders } from "./folders.ts";
import { sepOf, withSep } from "./paths.ts";
import { isImeKey } from "./ime.ts";
import { timeAgo } from "./sessions.ts";
import { t } from "./i18n.ts";
import { useT } from "./i18n-react.ts";
import { projectName } from "./tabs.ts";
import { baseName } from "./paths.ts";
import { LabelIcon } from "./label-icon.tsx";
import { useLabels } from "./labels-react.ts";
import { defaultTarget, DOCKER_HINT, fromMnt, fromWslUnc, kindsOf, loadSide, loadSideFor, localIsWindows, saveSide, saveSideFor, SideBadge, sideKind, sideName, sideNameOf, sideTitle, type SideKind } from "./sides.tsx";

/**
 * `list()`: the roots; `list(path)`: the entries of a directory inside them; `side`: of that side. `onPick` rejects when the
 * daemon refuses. `sides`: every side (more than one shows the chooser); `onCheckSide` is the read-only check of a side;
 * `onStartSide` sets one up (`setup` absent: a daemon without side.check), rejecting with the next step.
 */
export function OpenProjectDialog({
  open,
  onOpenChange,
  list,
  onPick,
  recent,
  finalFocus,
  sides: listed,
  docker,
  ssh,
  onAddSshHost,
  onStartSide,
  onCheckSide,
  onUpdateRemote,
  sideOf = () => LOCAL_SIDE,
  mode = "open",
  onCreate,
  onClone,
  onCancelClone,
}: {
  /** `new` and `clone` (GH-1018): the browser picks the parent folder and a form below it (the repository URL above it) replaces "Open". */
  mode?: ProjectMode;
  /** New project: rejects with the daemon's refusal. */
  onCreate?: (a: { parent: string; name: string; gitInit: boolean; side?: string }) => Promise<unknown>;
  /** Clone: `id` names it for `onCancelClone`; `onProgress` gets the progress lines. Rejects with the daemon's refusal (`cancelled` after a cancel). */
  onClone?: (a: { parent: string; url: string; name: string; id: string; side?: string }, onProgress: (p: CloneProgress) => void) => Promise<unknown>;
  onCancelClone?: (a: { parent: string; id: string; side?: string }) => Promise<unknown>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  list: (path?: string, side?: string) => Promise<FsEntry[]>;
  onPick: (cwd: string, side?: string) => Promise<unknown>;
  sides?: SideInfo[];
  /** The Docker engine as the hub sees it: any value shows the Docker kind (even with no container), absent: no docker command or an older daemon. */
  docker?: DockerState;
  /** The hub has ssh: the SSH kind shows with no host, and its list offers Add SSH host (`onAddSshHost`, rejecting with the reason). */
  ssh?: boolean;
  onAddSshHost?: (command: string) => Promise<string>;
  onStartSide?: (side: string, setup?: SideSetup) => Promise<unknown>;
  onCheckSide?: (side: string) => Promise<SideCheck>;
  /** `side.updateRemote`: updates the older Hub there that cannot work with this one; resolves once its update command succeeded. */
  onUpdateRemote?: (side: string) => Promise<unknown>;
  /** Side of a recent project. */
  sideOf?: (cwd: string) => string;
  /** Projects that are not added but have sessions, newest first: offered above the folders (OpenCode's "Recent projects"). */
  recent?: RecentProject[];
  /** Gets the focus when the dialog closes after a pick, when it exists; a cancel gives it back to the opener. */
  finalFocus?: React.RefObject<HTMLElement | null>;
}) {
  // A saved side the hub does not list now (a container that is not running) has a row in Settings, not here.
  const t = useT();
  const sides = listed?.filter((x) => !x.missing);
  const input = useRef<HTMLInputElement>(null);
  // Set when a pick starts: the parent closes the dialog before onPick resolves.
  const picked = useRef(false);
  useEffect(() => void (open && (picked.current = false)), [open]);
  const form = useProjectForm(mode, open, { onCreate, onClone, onCancelClone });
  const title = mode === "new" ? "sidebar.op.newTitle" : mode === "clone" ? "sidebar.op.cloneTitle" : "sidebar.op.title";
  const pick = async (cwd: string, side?: string) => {
    picked.current = true;
    try {
      await (side ? onPick(cwd, side) : onPick(cwd));
    } catch (e) {
      picked.current = false;
      throw e;
    }
  };
  return (
    // A running clone ends by its own result or Cancel: Esc and a click outside do not close the dialog.
    <Dialog.Root open={open} onOpenChange={(o) => (o || !form.running) && onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-overlay" />
        <Dialog.Popup
          initialFocus={mode === "clone" ? form.urlRef : mode === "new" ? () => form.nameRef.current ?? input.current ?? true : input}
          finalFocus={() => (picked.current && finalFocus?.current) || true}
          onKeyDown={trapTab}
          className="-translate-x-1/2 fixed top-[max(48px,calc((100dvh-480px)/2))] left-1/2 z-50 flex max-h-[min(100dvh-96px,var(--op-h,480px))] w-[min(100vw-24px,640px)] flex-col overflow-hidden rounded-2xl border bg-card text-foreground shadow-floating outline-none"
          style={mode === "open" ? undefined : ({ "--op-h": "640px" } as React.CSSProperties)}
          data-testid="open-project-dialog"
          // App shortcuts and Esc (stop turn) skip while an aria-modal dialog shows; Base UI does not set it.
          aria-modal="true"
        >
          <div className="flex items-center gap-2 py-2 pr-2 pl-4">
            <Dialog.Title className="flex-1 font-medium text-[15px] tracking-[-0.13px]">{t(title)}</Dialog.Title>
            {!form.running && <Dialog.Close
              aria-label={t("sidebar.close")}
              className="grid size-7 place-items-center rounded-md text-faint outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-11"
            >
              <XIcon className="size-4" />
            </Dialog.Close>}
          </div>
          {mode === "clone" && <UrlField form={form} />}
          {sides && (sides.length > 1 || docker || ssh) ? (
            <SidePicker input={input} list={list} onPick={pick} recent={recent} mode={mode} form={form} sides={sides} docker={docker} ssh={ssh} onAddSshHost={onAddSshHost} onStartSide={onStartSide} onCheckSide={onCheckSide} onUpdateRemote={onUpdateRemote} sideOf={sideOf} />
          ) : (
            <Browser input={input} list={list} onPick={pick} recent={mode === "open" ? recent : []} footer={mode === "open" ? undefined : (dir) => <ProjectForm mode={mode} form={form} parent={dir} />} locked={form.running} />
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * The side chooser (kind row; below it the distro or container dropdown) and the browser of the chosen side (default: the last
 * used). A side that is not running is only checked (read-only) when chosen: the panel shows the result and the Install or Update
 * button; nothing is installed without it. A side that turns out installed starts at once (setup
 * never: installs nothing) and the browser opens. Docker asks for the container first. A typed path of another side switches to it and only checks it.
 */
function SidePicker({
  input,
  list,
  onPick,
  recent = [],
  sides,
  docker,
  ssh,
  onAddSshHost,
  onStartSide,
  onCheckSide,
  onUpdateRemote,
  sideOf,
  mode,
  form,
}: {
  mode: ProjectMode;
  form: ProjectFormState;
  input: React.RefObject<HTMLInputElement | null>;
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
}) {
  // The chosen kind and, for WSL and Docker, its side; Docker without one shows the container list.
  const [chosen, setChosen] = useState<{ kind: SideKind; target?: string }>(() => {
    const last = loadSide();
    return last && sides.some((x) => x.id === last) ? { kind: sideKind(last), target: last } : { kind: "local" };
  });
  const t = useT();
  // Browser start value after a switch by a typed path; `n` remounts it.
  const [start, setStart] = useState<{ value?: string; n: number }>({ n: 0 });
  // Started here: ready before the next session list says so.
  const [started, setStarted] = useState<Set<string>>(new Set());
  const [panels, setPanels] = useState<Record<string, PanelState>>({});
  const patch = (id: string, p: PanelState) => setPanels((all) => ({ ...all, [id]: { ...all[id], ...p } }));
  // The Browser's folder input takes the focus once the side became ready through a button here.
  const focusInput = useRef(false);
  const [targetOpen, setTargetOpen] = useState(false);
  const targetTrigger = useRef<HTMLButtonElement>(null);
  const kinds = kindsOf(sides, docker, ssh);
  // A kind or container that left the list falls back: the machine itself, or the container list.
  const info = chosen.kind === "local" ? sides.find((s) => s.id === LOCAL_SIDE) : sides.find((s) => s.id === chosen.target && sideKind(s.id) === chosen.kind);
  const kind: SideKind = kinds.includes(chosen.kind) && (info || LIST_FIRST.includes(chosen.kind)) ? chosen.kind : "local";
  const current = kind === chosen.kind ? info : sides.find((s) => s.id === LOCAL_SIDE);
  const side = current?.id;
  const isReady = (s: SideInfo) => s.id === LOCAL_SIDE || started.has(s.id) || s.state === "ready";
  const ready = !!current && isReady(current);
  /** Runs `side.start` for a button (or an installed side). "plain": no setup field, for a daemon without side.check. */
  const run = async (id: string, mode: RunMode) => {
    if (!onStartSide) return;
    patch(id, { busy: { mode }, error: undefined });
    try {
      await (mode === "plain" ? onStartSide(id) : onStartSide(id, mode));
      focusInput.current = true;
      setStarted((s) => new Set(s).add(id));
      patch(id, { busy: undefined, error: undefined, failed: undefined });
    } catch (e) {
      patch(id, { busy: undefined, error: (e as Error).message, failed: mode });
    }
  };
  /** Update there (a version mismatch): the side shows `starting` with the daemon's text until the new Hub there attaches. */
  const updateRemote = async (id: string) => {
    if (!onUpdateRemote) return;
    patch(id, { busy: { mode: "never" }, error: undefined, failed: undefined });
    try {
      await onUpdateRemote(id);
      focusInput.current = true;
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
        focusInput.current = true;
        setStarted((s) => new Set(s).add(id));
      } else if (check.verdict === "installed" && !panels[id]?.failed && sides.find((x) => x.id === id)?.state !== "error") void run(id, "never");
    } catch (e) {
      // An older hub does not know side.check: it answers unknown_type, or side_not_ready (its router forwards a message that names a side to a side that is not running). Any error reply but unknown_side means it cannot check; a timeout or a lost connection has no code.
      const err = e as Error & { code?: string };
      patch(id, err.code && err.code !== "unknown_side" ? { checking: false, legacy: true } : { checking: false, checkError: err.message });
    }
  };
  const choose = (id: string, value?: string) => {
    const k = sideKind(id);
    setChosen({ kind: k, target: id });
    saveSide(id);
    if (k !== "local") saveSideFor(k, id);
    setStart((s) => ({ value, n: s.n + 1 }));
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
    setChosen({ kind: k });
  };
  // The side used before per-kind memory existed becomes its kind's remembered one (leaving it for another kind keeps it).
  useEffect(() => void (current && kind !== "local" && saveSideFor(kind, current.id)), []);
  // The last used side, not running: check it; installed, it starts (setup never) and opens. A failed one shows its message and is checked under it (it is not started again).
  useEffect(() => void (current && !ready && current.state !== "starting" && runCheck(current.id)), []);
  useEffect(() => {
    if (!ready || !focusInput.current) return;
    focusInput.current = false;
    input.current?.focus();
  });
  const winLocal = localIsWindows(sides);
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
  const hint = (typed: string) => {
    const win = kind === "wsl" ? fromMnt(typed) : undefined;
    if (!win) return null;
    return (
      <div className="mx-3 mb-2 flex flex-wrap items-center gap-2 rounded-md bg-secondary/60 px-3 py-2 text-sm" data-testid="mnt-hint">
        <span className="min-w-0 flex-1">{t("sidebar.op.windowsFolder")}</span>
        <Button size="sm" variant="outline" className="max-md:h-11" onClick={() => choose(LOCAL_SIDE, win)} data-testid="open-as-windows">
          {t("sidebar.op.openOnWindows", { path: win })}
        </Button>
      </div>
    );
  };
  // The popup is a portal outside the dialog: Tab there would leave it for the dialog's first control (Close). Close it, back to the trigger.
  const onPopupKey = (e: KeyboardEvent) => {
    if (e.key !== "Tab") return;
    e.preventDefault();
    e.stopPropagation();
    setTargetOpen(false);
    targetTrigger.current?.focus();
  };
  const members = sides.filter((s) => sideKind(s.id) === kind);
  const stateWord = (s: SideInfo) => {
    const p = panels[s.id];
    // The Hub there ended: its reason (off with a message) shows until the next start.
    if (!isReady(s) && !p?.busy && s.state === "off" && s.message) return s.message;
    return isReady(s) ? undefined : p?.busy || s.state === "starting" ? t("sidebar.op.settingUp") : p?.error || s.state === "error" ? t("sidebar.op.error") : t("sidebar.op.notSetUp");
  };
  const names = useLabels().sides;
  const localSide = sides.find((s) => s.id === LOCAL_SIDE);
  const kindLabel = (k: SideKind) => (k === "local" ? ((localSide && sideTitle(localSide, names)) ?? t("sidebar.op.thisMachine")) : k === "wsl" ? "WSL" : k === "ssh" ? "SSH" : "Docker");
  return (
    <>
      <div className="flex items-center gap-1 px-3 pb-2 max-md:flex-wrap" inert={form.running || undefined}>
        <KindRow kinds={kinds} kind={kind} label={kindLabel} localIcon={names[LOCAL_SIDE]?.icon} onChoose={chooseKind} />
      </div>
      {kind !== "local" && current && (
        <div className="flex items-center gap-1 px-3 pb-2 max-md:flex-wrap" inert={form.running || undefined}>
          <Select value={side ?? null} onValueChange={(id) => id && choose(id)} open={targetOpen} onOpenChange={setTargetOpen}>
            <SelectTrigger ref={targetTrigger} aria-label={t(kind === "wsl" ? "sidebar.op.wslDistro" : kind === "ssh" ? "sidebar.op.sshHost" : "sidebar.op.dockerContainer")} size="sm" className="min-w-0 max-w-full max-md:h-11! max-md:flex-1" data-testid="side-target">
              <span className="flex min-w-0 items-center gap-1.5 truncate">{names[current.id]?.icon && <LabelIcon icon={names[current.id]!.icon!} className="size-4 text-[13px]" />}{sideNameOf(current, names)}</span>
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false} side="bottom" align="start" className="w-auto min-w-56 max-w-[calc(100vw-2rem)] rounded-md p-0.5" onKeyDown={onPopupKey}>
              {members.map((s) => (
                <SelectItem key={s.id} value={s.id} className="h-8 max-md:h-11" data-testid="side-target-item">
                  <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate">{names[s.id]?.icon && <LabelIcon icon={names[s.id]!.icon!} className="size-4 text-[13px]" />}{sideNameOf(s, names)}</span>
                  {stateWord(s) && <span className="min-w-0 max-w-56 truncate text-muted-foreground text-xs leading-none" title={stateWord(s)}>{stateWord(s)}</span>}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {!current && !members.length && kind === "docker" && docker && docker !== "ok" ? (
        <p role="status" className="px-4 py-3 text-sm text-muted-foreground" data-testid="docker-hint">
          {DOCKER_HINT[docker]}
        </p>
      ) : !current ? (
        <ContainerStep kind={kind} input={input} containers={members} stateWord={stateWord} isReady={isReady} onPick={(id) => void choose(id)} onAddHost={kind === "ssh" ? onAddSshHost : undefined} />
      ) : !ready ? (
        <SidePanel key={current.id} side={current} state={panels[current.id] ?? {}} onRun={(m) => void run(current.id, m)} onCheck={() => void runCheck(current.id)} onUpdateRemote={onUpdateRemote && (() => void updateRemote(current.id))} />
      ) : (
        <>
          {current?.message && (
            <p role="status" className="px-4 py-2 text-xs text-muted-foreground [overflow-wrap:anywhere]" data-testid="side-notice">
              {current.message}
            </p>
          )}
          <Browser
            key={`${side}:${start.n}`}
            input={input}
            list={(path) => list(path, side)}
            onPick={(cwd) => onPick(cwd, side)}
            onPickRecent={(cwd) => onPick(cwd, sideOf(cwd))}
            recent={mode === "open" ? recent : []}
            footer={mode === "open" ? undefined : (dir) => <ProjectForm mode={mode} form={form} parent={dir} side={side} sideLabel={kindLabel(kind)} />}
            locked={form.running}
            initial={start.value}
            onTyped={onTyped}
            hint={hint}
          />
        </>
      )}
    </>
  );
}

/** One chip per kind (the machine, WSL, Docker). Arrows move the focus between them, Enter or Space picks: moving never sets a side up. */
function KindRow({ kinds, kind, label, localIcon, onChoose }: { kinds: SideKind[]; kind: SideKind; label: (k: SideKind) => string; localIcon?: string; onChoose: (k: SideKind) => void }) {
  const t = useT();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (e: KeyboardEvent, i: number) => {
    const to = e.key === "ArrowRight" || e.key === "ArrowDown" ? i + 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? kinds.length - 1 : undefined;
    if (to === undefined) return;
    e.preventDefault();
    refs.current[(to + kinds.length) % kinds.length]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={t("sidebar.op.whereToOpen")} className="flex shrink-0 gap-1" data-testid="side-chooser">
      {kinds.map((k, i) => (
        <button
          key={k}
          ref={(el) => void (refs.current[i] = el)}
          role="radio"
          aria-checked={k === kind}
          tabIndex={k === kind ? 0 : -1}
          onClick={() => onChoose(k)}
          onKeyDown={(e) => onKeyDown(e, i)}
          className={cn(
            "h-7 rounded-md px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11",
            k === kind ? "bg-secondary font-medium text-foreground" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
          )}
          data-testid="side-kind"
        >
          {k === "local" && localIcon && <LabelIcon icon={localIcon} className="mr-1.5 inline-grid size-4 align-text-bottom text-[13px]" />}
          {label(k)}
        </button>
      ))}
    </div>
  );
}

/** Kinds that list their members first (the user picks one): nothing is set up for an unpicked one. */
const LIST_FIRST: SideKind[] = ["docker", "ssh"];

/** The Docker container or SSH host list: filter by name, pick one (Enter on the highlighted row). Nothing is set up until then. */
function ContainerStep({
  kind,
  input,
  containers,
  stateWord,
  isReady,
  onPick,
  onAddHost,
}: {
  kind: SideKind;
  input: React.RefObject<HTMLInputElement | null>;
  containers: SideInfo[];
  stateWord: (s: SideInfo) => string | undefined;
  isReady: (s: SideInfo) => boolean;
  onPick: (id: string) => void;
  onAddHost?: (command: string) => Promise<string>;
}) {
  const t = useT();
  const ssh = kind === "ssh";
  const names = useLabels().sides;
  const [query, setQuery] = useState("");
  // The first match is highlighted: with a single container Enter confirms it, it never starts on its own.
  const [at, setAt] = useState(0);
  // A host just added: once the list has it, it is the highlighted row (the filter is cleared).
  const [added, setAdded] = useState<string>();
  useEffect(() => input.current?.focus(), []);
  const q = query.trim().toLowerCase();
  const rows = [...containers.filter((c) => isReady(c)), ...containers.filter((c) => !isReady(c))].filter((c) => `${sideNameOf(c, names)} ${sideName(c)}`.toLowerCase().includes(q));
  const selected = Math.min(at, rows.length - 1);
  const addedAt = added === undefined ? -1 : rows.findIndex((c) => c.id === added);
  useEffect(() => {
    if (addedAt < 0) return;
    setAt(addedAt);
    setAdded(undefined);
  }, [addedAt]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (isImeKey(e.nativeEvent)) return;
    const keys: Record<string, (() => unknown) | undefined> = {
      ArrowDown: rows.length ? () => setAt((selected + 1) % rows.length) : undefined,
      ArrowUp: rows.length ? () => setAt(selected <= 0 ? rows.length - 1 : selected - 1) : undefined,
      Enter: rows[selected] ? () => onPick(rows[selected]!.id) : undefined,
    };
    const run = keys[e.key];
    if (!run) return;
    e.preventDefault();
    run();
  };
  return (
    <>
      <div className="px-1.5">
        <label className="relative flex items-center">
          <SearchIcon className="pointer-events-none absolute left-3 size-4 text-faint" aria-hidden />
          <input
            ref={input}
            role="combobox"
            aria-expanded
            aria-controls="container-list"
            aria-activedescendant={rows[selected] ? `container-${selected}` : undefined}
            aria-label={t(ssh ? "sidebar.op.filterHostsAria" : "sidebar.op.filterContainersAria")}
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => (setQuery(e.target.value), setAt(0))}
            onKeyDown={onKeyDown}
            placeholder={t(ssh ? "sidebar.op.filterHosts" : "sidebar.op.filterContainers")}
            className="h-9 w-full rounded-md bg-secondary/60 pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:text-base"
            data-testid="container-filter"
          />
        </label>
      </div>
      <div className="flex min-h-30 flex-1 flex-col overflow-y-auto px-1.5 pt-1.5 pb-2">
        <ul id="container-list" role="listbox" aria-label={t(ssh ? "sidebar.op.sshHosts" : "sidebar.op.runningContainers")} className="flex flex-col gap-px" data-testid="container-list">
          {rows.map((c, i) => (
            <li
              key={c.id}
              id={`container-${i}`}
              role="option"
              aria-selected={i === selected}
              ref={(el) => void (i === selected && el?.scrollIntoView?.({ block: "nearest" }))}
              onMouseDown={(ev) => ev.preventDefault()}
              onMouseMove={() => setAt(i)}
              onClick={() => onPick(c.id)}
              className={cn("flex h-9 cursor-pointer items-center gap-2 rounded-md px-3 text-sm max-md:h-11", i === selected && "bg-secondary")}
              data-testid="container-row"
            >
              {names[c.id]?.icon ? <LabelIcon icon={names[c.id]!.icon!} className="size-4 text-[13px]" /> : <BoxIcon className="size-4 shrink-0 text-faint" aria-hidden />}
              <span className="min-w-0 flex-1 truncate font-medium">{sideNameOf(c, names)}</span>
              {sideNameOf(c, names) !== sideName(c) && <span className="min-w-0 max-w-1/2 shrink truncate text-muted-foreground text-xs" data-testid="container-raw-name">{sideName(c)}</span>}
              {stateWord(c) && <span className="min-w-0 max-w-56 truncate text-muted-foreground text-xs" title={stateWord(c)}>{stateWord(c)}</span>}
            </li>
          ))}
        </ul>
        {!rows.length && <p className="m-auto py-6 text-muted-foreground text-sm">{t(ssh ? "sidebar.op.noHost" : "sidebar.op.noContainer")}</p>}
        {onAddHost && <AddSshHost onAdd={onAddHost} onAdded={(id) => (setQuery(""), setAdded(id))} focusAfterAdd={() => input.current} />}
      </div>
    </>
  );
}

/** Recent projects shown while nothing is typed; a typed name shows every match. */
const RECENT_SHOWN = 5;
const ago = (ms: number) => ((time) => (time === t("common.time.now") ? t("sidebar.op.justNow") : t("sidebar.op.ago", { time })))(timeAgo(ms));

/** `initial`: start value instead of the only root. `onTyped`: true when it took the typed value (another side's path). */
function Browser({
  input,
  list,
  onPick,
  onPickRecent = onPick,
  recent = [],
  initial,
  onTyped,
  hint,
  footer,
  locked,
}: {
  /** New project / Clone: the form that replaces the "Open" footer. Enter and a double click go into the folder, nothing opens. */
  footer?: (dir: string | undefined) => ReactNode;
  /** A clone runs: the browser keeps its folder and takes no input. */
  locked?: boolean;
  input: React.RefObject<HTMLInputElement | null>;
  list: (path?: string) => Promise<FsEntry[]>;
  onPick: (cwd: string) => Promise<unknown>;
  onPickRecent?: (cwd: string) => Promise<unknown>;
  recent?: RecentProject[];
  initial?: string;
  onTyped?: (value: string) => boolean;
  /** Shown above the footer for the typed value. */
  hint?: (value: string) => ReactNode;
}) {
  const t = useT();
  const [roots, setRoots] = useState<FsEntry[]>();
  const [value, setValue] = useState(initial ?? "");
  const [entries, setEntries] = useState<FsEntry[]>([]);
  // Undefined: follows the typing: nothing highlighted (Enter opens the listed folder itself), or the best matching folder.
  const [picked, setPicked] = useState<number>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const rootPaths = roots?.map((r) => r.path) ?? [];
  // A path set by the browser (start, Tab, click) shows its end: the caret moves there and the input scrolls to it.
  const toEnd = useRef(false);
  useLayoutEffect(() => {
    const el = input.current;
    if (!toEnd.current || !el) return;
    toEnd.current = false;
    el.setSelectionRange(value.length, value.length);
    el.scrollLeft = el.scrollWidth;
  }, [value]);
  const { dir, prefix } = browse(value, rootPaths);
  // Recent projects belong to the start level: inside the only root, or the list of roots.
  const atStart = rootPaths.length === 1 ? dir === rootPaths[0]!.replace(/(.)\/$/, "$1") : !dir;

  useEffect(() => {
    list().then(
      (r) => {
        setRoots(r);
        // One root: start inside it, so no absolute path needs typing.
        if (initial) (toEnd.current = true), input.current?.focus();
        else if (r.length === 1) (toEnd.current = true), setValue(withSep(r[0]!.path));
      },
      (e: Error) => setError(e.message),
    );
  }, []);
  useEffect(() => {
    if (!dir) return void setEntries(roots ?? []);
    let stale = false;
    list(dir).then(
      (r) => !stale && setEntries(r),
      // A typed path that does not exist lists nothing.
      () => !stale && setEntries([]),
    );
    return () => void (stale = true);
  }, [dir, roots]);

  // Only at the start level; the typed text filters them by name. They never take Tab or Enter from the typed folder (below).
  const q = prefix.toLowerCase();
  const recents = atStart ? recent.filter((r) => `${projectName(r.cwd)}\n${baseName(r.cwd)}`.toLowerCase().includes(q)).slice(0, prefix ? undefined : RECENT_SHOWN) : [];
  // Idle: a recent project is not listed again as a folder. Typed: the folder row stays, it is what Tab and Enter act on.
  const folders = matchFolders(entries, prefix).filter((e) => prefix || !recents.some((r) => r.cwd === e.path));
  // One keyboard list: recent projects first, then folders.
  const rows: { path: string; recent?: RecentProject; entry?: FsEntry }[] = [...recents.map((r) => ({ path: r.cwd, recent: r })), ...folders.map((e) => ({ path: e.path, entry: e }))];
  // Typing a filter highlights the best matching folder, never a recent project.
  const selected = picked ?? (prefix ? rows.findIndex((r) => r.entry) : -1);
  const edit = (v: string) => {
    if (onTyped?.(v)) return;
    setValue(v);
    setPicked(undefined);
    setError(undefined);
  };
  const descend = (e: Pick<FsEntry, "path">) => {
    toEnd.current = true;
    edit(withSep(e.path));
    input.current?.focus();
  };
  const pick = async (cwd: string, recent = false) => {
    setBusy(true);
    setError(undefined);
    try {
      await (recent ? onPickRecent : onPick)(cwd);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (isImeKey(e.nativeEvent)) return;
    const row = rows[selected];
    // Nothing selected: the first folder, never a recent project.
    const tabTo = row ?? rows.find((r) => r.entry);
    const keys: Record<string, (() => unknown) | undefined> = {
      ArrowDown: rows.length ? () => setPicked((selected + 1) % rows.length) : undefined,
      ArrowUp: rows.length ? () => setPicked(selected <= 0 ? rows.length - 1 : selected - 1) : undefined,
      Tab: tabTo && !e.shiftKey ? () => descend(tabTo) : undefined,
      Enter: footer ? (row?.entry ? () => descend(row.entry!) : undefined) : row ? () => pick(row.path, !!row.recent) : dir ? () => pick(dir) : undefined,
    };
    const run = keys[e.key];
    if (!run) return;
    e.preventDefault();
    run();
  };

  return (
    <>
      <div className="px-1.5">
        <label className="relative flex items-center">
          <SearchIcon className="pointer-events-none absolute left-3 size-4 text-faint" aria-hidden />
          <input
            ref={input}
            role="combobox"
            aria-expanded
            aria-controls="folder-list"
            aria-activedescendant={rows[selected] ? `folder-${selected}` : undefined}
            aria-label={t("sidebar.op.folderAria")}
            autoComplete="off"
            spellCheck={false}
            value={value}
            readOnly={locked}
            onChange={(e) => edit(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t("sidebar.op.folderPlaceholder")}
            className="h-9 w-full rounded-md bg-secondary/60 pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:text-base"
            data-testid="folder-input"
          />
        </label>
      </div>
      <div className={cn("flex flex-1 flex-col overflow-y-auto px-1.5 pt-1.5 pb-2", footer ? "min-h-16" : "min-h-30")} inert={locked || undefined}>
        <ul id="folder-list" role="listbox" aria-label={t("sidebar.op.recentAndFolders")} className="flex flex-col gap-px" data-testid="folder-list">
          {rows.map((row, i) => {
            const common = {
              id: `folder-${i}`,
              role: "option",
              "aria-selected": i === selected,
              ref: (el: HTMLElement | null) => void (i === selected && el?.scrollIntoView?.({ block: "nearest" })),
              onMouseDown: (ev: React.MouseEvent) => ev.preventDefault(),
              onMouseMove: () => setPicked(i),
            };
            const heading = (text: string, id: string) => (
              <li role="presentation" id={id} className="mt-1.5 mb-1.5 px-3 text-muted-foreground text-sm">
                {text}
              </li>
            );
            return (
              <Fragment key={`${row.recent ? "recent" : "folder"}:${row.path}`}>
                {i === 0 && row.recent && heading(t("sidebar.op.recentProjects"), "recent-label")}
                {i === recents.length && row.entry && heading(dir ? t("sidebar.op.foldersIn", { name: baseName(dir) }) : t("sidebar.op.allowedRoots"), "folder-list-label")}
                {row.recent ? (
                  <li
                    {...common}
                    className={cn("flex h-9 cursor-pointer items-center gap-2 rounded-md px-3 text-sm max-md:h-11", i === selected && "bg-secondary")}
                    title={t("sidebar.op.clickToAdd", { path: row.path })}
                    onClick={() => pick(row.path, true)}
                    data-testid="recent-row"
                  >
                    <FolderIcon className="size-4 shrink-0 text-faint" aria-hidden />
                    <span className="min-w-0 truncate font-medium max-md:flex-1">{projectName(row.path)}</span>
                    <SideBadge cwd={row.path} />
                    <span className="min-w-0 flex-1 truncate text-muted-foreground max-md:hidden">{row.path}</span>
                    <span className="shrink-0 text-muted-foreground text-xs">
                      {t("sidebar.op.sessionCount", { count: row.recent.sessionCount })} · {ago(row.recent.lastActivity)}
                    </span>
                  </li>
                ) : (
                  <li
                    {...common}
                    className={cn("flex h-9 cursor-pointer items-center gap-2 rounded-md px-3 text-sm max-md:h-11", i === selected && "bg-secondary")}
                    title={t("sidebar.op.clickToList", { path: row.path })}
                    onClick={() => descend(row.entry!)}
                    onDoubleClick={footer ? undefined : () => pick(row.path)}
                    data-testid="folder-row"
                  >
                    <FolderIcon className="size-4 shrink-0 text-faint" aria-hidden />
                    <span className="truncate font-medium">
                      {dir ? row.entry!.name : row.path}
                      <span className="font-normal text-faint">{sepOf(row.path)}</span>
                    </span>
                  </li>
                )}
              </Fragment>
            );
          })}
        </ul>
        {roots && !rows.length && <p className="m-auto py-6 text-muted-foreground text-sm">{t("sidebar.op.noFolder", { prefix })}</p>}
      </div>
      {hint?.(value)}
      {footer ? footer(dir) : (
        <div className="flex items-center gap-2 border-t px-4 py-2">
          <p
            className={cn("min-w-0 flex-1 text-sm", error ? "max-h-[min(6rem,20dvh)] select-text overflow-y-auto [overflow-wrap:anywhere]" : "truncate")}
            role={error ? "alert" : undefined}
          >
            {error ? <span className="text-destructive">{error}</span> : <span className="text-muted-foreground">{dir}</span>}
          </p>
          <Button size="sm" disabled={!dir || busy} onClick={() => dir && pick(dir)} data-testid="open-folder" className="max-md:h-11">
            {dir ? t("sidebar.op.openNamed", { name: baseName(dir) }) : t("sidebar.op.open")}
          </Button>
        </div>
      )}
    </>
  );
}

export type ProjectMode = "open" | "new" | "clone";
export type CloneProgress = { line: string; phase?: string; percent?: number };
type FormHandlers = {
  onCreate?: (a: { parent: string; name: string; gitInit: boolean; side?: string }) => Promise<unknown>;
  onClone?: (a: { parent: string; url: string; name: string; id: string; side?: string }, onProgress: (p: CloneProgress) => void) => Promise<unknown>;
  onCancelClone?: (a: { parent: string; id: string; side?: string }) => Promise<unknown>;
};

/** State of the New project and Clone forms. It lives in the dialog (the URL field is above the Side chooser, the rest below the browser) and starts empty at every open. */
function useProjectForm(mode: ProjectMode, open: boolean, h: FormHandlers) {
  const t = useT();
  const urlRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState("");
  // The name follows the URL until the user types in it.
  const [typedName, setTypedName] = useState<string>();
  const [gitInit, setGitInit] = useState(true);
  const [touched, setTouched] = useState({ url: false, name: false });
  const [run, setRun] = useState<{ id: string; parent: string; side?: string; progress?: CloneProgress; cancelling?: boolean }>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!open) return;
    setUrl("");
    setTypedName(undefined);
    setGitInit(true);
    setTouched({ url: false, name: false });
    setError(undefined);
  }, [open, mode]);
  const name = typedName ?? (mode === "clone" ? repoFolderName(url) : "");
  const submit = async (parent: string, side: string | undefined, sideLabel: string) => {
    setError(undefined);
    setTouched({ url: true, name: true });
    if (!name.trim() || (mode === "clone" && !url.trim())) return;
    const at = side ? { side } : {};
    try {
      if (mode === "new") await h.onCreate?.({ parent, name: name.trim(), gitInit, ...at });
      else {
        const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
        setRun({ id, parent, ...at });
        await h.onClone?.({ parent, url: url.trim(), name: name.trim(), id, ...at }, (progress) => setRun((r) => r && { ...r, progress }));
      }
    } catch (e) {
      const err = e as Error & { code?: string };
      // The daemon of that Side is older than this one: nothing to fall back to.
      if (err.code === "cancelled") setError(undefined);
      else setError(err.code === "unknown_type" ? t("sidebar.op.updateSide", { side: sideLabel }) : err.message);
    }
    setRun(undefined);
  };
  const cancel = () => {
    if (!run || run.cancelling) return;
    setRun({ ...run, cancelling: true });
    void h.onCancelClone?.({ parent: run.parent, id: run.id, ...(run.side && { side: run.side }) })?.catch(() => {});
  };
  return { urlRef, nameRef, url, setUrl: (v: string) => (setUrl(v), setError(undefined)), name, setName: (v: string) => (setTypedName(v), setError(undefined)), gitInit, setGitInit, touched, touch: (k: "url" | "name") => setTouched((x) => ({ ...x, [k]: true })), run, running: !!run, error, submit, cancel };
}
type ProjectFormState = ReturnType<typeof useProjectForm>;

const FIELD = "h-9 w-full min-w-0 rounded-md bg-secondary/60 px-3 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring read-only:opacity-60 max-md:h-11 max-md:text-base";

/** Clone: the repository URL, above the Side chooser. */
function UrlField({ form }: { form: ProjectFormState }) {
  const t = useT();
  const bad = form.touched.url && !form.url.trim();
  return (
    <div className="px-3 pb-2">
      <label className="flex flex-col gap-1 text-muted-foreground text-xs">
        {t("sidebar.op.urlLabel")}
        <input
          ref={form.urlRef}
          type="text"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={form.url}
          readOnly={form.running}
          onChange={(e) => form.setUrl(e.target.value)}
          onBlur={() => form.touch("url")}
          placeholder={t("sidebar.op.urlPlaceholder")}
          aria-invalid={bad || undefined}
          aria-describedby={bad ? "clone-url-error" : undefined}
          className={FIELD}
          data-testid="clone-url"
        />
      </label>
      {bad && (
        <p id="clone-url-error" className="mt-1 text-destructive text-xs">
          {t("sidebar.op.urlRequired")}
        </p>
      )}
    </div>
  );
}

/** The footer of the New project and Clone dialogs: name, git init (new), the target path, progress and Cancel (clone), the daemon's refusal, and the button. */
function ProjectForm({ mode, form, parent, side, sideLabel = "" }: { mode: ProjectMode; form: ProjectFormState; parent: string | undefined; side?: string; sideLabel?: string }) {
  const t = useT();
  const { run, running } = form;
  const target = parent && form.name.trim() ? `${withSep(parent)}${form.name.trim()}` : undefined;
  const bad = form.touched.name && !form.name.trim();
  const empty = !form.name.trim() || (mode === "clone" && !form.url.trim());
  const percent = run?.progress?.percent;
  return (
    <form
      className="flex shrink-0 flex-col gap-2 border-t px-4 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (parent && !running) void form.submit(parent, side, sideLabel);
      }}
      data-testid="project-form"
    >
      <label className="flex flex-col gap-1 text-muted-foreground text-xs">
        {t("sidebar.op.nameLabel")}
        <input
          ref={form.nameRef}
          type="text"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={form.name}
          readOnly={running}
          onChange={(e) => form.setName(e.target.value)}
          onBlur={() => form.touch("name")}
          aria-invalid={bad || undefined}
          aria-describedby={bad ? "project-name-error" : undefined}
          className={FIELD}
          data-testid="project-name"
        />
      </label>
      {bad && (
        <p id="project-name-error" className="text-destructive text-xs">
          {t("sidebar.op.nameRequired")}
        </p>
      )}
      {mode === "new" && (
        <label className="flex min-h-6 items-center gap-2 text-sm max-md:min-h-11">
          <input type="checkbox" checked={form.gitInit} onChange={(e) => form.setGitInit(e.target.checked)} className="size-4 accent-primary" data-testid="project-git-init" />
          {t("sidebar.op.gitInit")}
        </label>
      )}
      <p className="min-w-0 truncate text-muted-foreground text-xs" title={target} data-testid="project-target">
        {target ? t("sidebar.op.willCreate", { path: target }) : t("sidebar.op.pickParent")}
      </p>
      {running && (
        <div className="flex flex-col gap-1" data-testid="clone-progress" role="status">
          <div
            role="progressbar"
            aria-label={t("sidebar.op.cloning", { name: form.name })}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-1.5 overflow-hidden rounded-full bg-secondary"
          >
            <div className={cn("h-full rounded-full bg-primary", percent === undefined && "w-1/3 animate-pulse")} style={percent === undefined ? undefined : { width: `${percent}%` }} />
          </div>
          <p className="truncate text-muted-foreground text-xs" title={run?.progress?.line}>
            {run?.progress?.line ?? t("sidebar.op.cloning", { name: form.name })}
          </p>
        </div>
      )}
      {form.error && (
        <p role="alert" className="max-h-[min(6rem,20dvh)] select-text overflow-y-auto text-destructive text-sm [overflow-wrap:anywhere]" data-testid="project-error">
          {form.error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {running && (
          <Button type="button" size="sm" variant="outline" disabled={run?.cancelling} onClick={form.cancel} data-testid="clone-cancel" className="max-md:h-11">
            {t("sidebar.op.cancelClone")}
          </Button>
        )}
        {!running && (
          <Button type="submit" size="sm" disabled={!parent || empty} data-testid="project-submit" className="max-md:h-11">
            {mode === "new" ? t("sidebar.op.create") : t("sidebar.op.cloneAction")}
          </Button>
        )}
      </div>
    </form>
  );
}
