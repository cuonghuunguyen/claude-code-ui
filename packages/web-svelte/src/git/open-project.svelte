<script lang="ts">
  // "Open project" dialog (OpenCode dialog-select-directory): browse folders inside the allowlisted roots with type-ahead.
  // Click a folder to list its subfolders, Enter or "Open" picks it; the daemon remembers it as a project.
  // WSL distros and Docker containers: a kind row (machine, WSL, Docker) with a distro or container dropdown above the browser picks
  // whose folders it lists (VS Code's "Connect to WSL", then the folder); Docker lists the containers first.
  import XIcon from "@lucide/svelte/icons/x";
  import { LOCAL_SIDE, type FsEntry, type SideInfo, type DockerState, type SideSetup, type SideCheck, type RecentProject } from "@claude-ui/protocol";
  import { trapTab } from "@web/focus-trap.ts";
  import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
  import { t } from "@/lib/runes/i18n.svelte";
  import Browser from "./open-project-browser.svelte";
  import SidePicker from "./open-project-side-picker.svelte";
  import UrlField from "./open-project-url-field.svelte";
  import ProjectFormView from "./open-project-project-form.svelte";
  import { ProjectFormState } from "./open-project-form.svelte.ts";
  import type { ProjectMode, CloneProgress } from "./open-project.types.ts";

  interface Props {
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
    finalFocus?: HTMLElement | null /* bindable: ref -> $bindable element */;
  }

  let { open, onOpenChange, list, onPick, recent, finalFocus = $bindable(), sides: listed, docker, ssh, onAddSshHost, onStartSide, onCheckSide, onUpdateRemote, sideOf = () => LOCAL_SIDE, mode = "open", onCreate, onClone, onCancelClone }: Props = $props();

  // A saved side the hub does not list now (a container that is not running) has a row in Settings, not here.
  const sides = $derived(listed?.filter((x) => !x.missing));
  let input = $state<HTMLInputElement | null>(null);
  // Set when a pick starts: the parent closes the dialog before onPick resolves.
  let picked = false;
  $effect(() => void (open && (picked = false)));
  const form = new ProjectFormState(
    () => mode,
    () => open,
    () => ({ onCreate, onClone, onCancelClone }),
  );
  const title = $derived(mode === "new" ? "sidebar.op.newTitle" : mode === "clone" ? "sidebar.op.cloneTitle" : "sidebar.op.title");
  const pick = async (cwd: string, side?: string) => {
    picked = true;
    try {
      await (side ? onPick(cwd, side) : onPick(cwd));
    } catch (e) {
      picked = false;
      throw e;
    }
  };
  const initialFocus = () => (mode === "clone" ? form.urlRef : mode === "new" ? (form.nameRef ?? input ?? true) : input);
</script>

{#snippet projectFooter(dir: string | undefined)}
  <ProjectFormView {mode} {form} parent={dir} />
{/snippet}

<!-- A running clone ends by its own result or Cancel: Esc and a click outside do not close the dialog. -->
<Dialog bind:open={() => open, (o) => (o || !form.running) && onOpenChange(o)}>
  <DialogContent
    {initialFocus}
    finalFocus={() => (picked && finalFocus) || true}
    onkeydown={trapTab}
    class="-translate-x-1/2 fixed top-[max(48px,calc((100dvh-480px)/2))] left-1/2 z-50 flex max-h-[min(100dvh-96px,var(--op-h,480px))] w-[min(100vw-24px,640px)] flex-col overflow-hidden rounded-2xl border bg-card text-foreground shadow-floating outline-none"
    style={mode === "open" ? undefined : "--op-h: 640px"}
    data-testid="open-project-dialog"
    aria-modal="true"
  >
    <div class="flex items-center gap-2 py-2 pr-2 pl-4">
      <DialogTitle class="flex-1 font-medium text-[15px] tracking-[-0.13px]">{t(title)}</DialogTitle>
      {#if !form.running}
        <DialogClose aria-label={t("sidebar.close")} class="grid size-7 place-items-center rounded-md text-faint outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-11">
          <XIcon class="size-4" />
        </DialogClose>
      {/if}
    </div>
    {#if mode === "clone"}<UrlField {form} />{/if}
    {#if sides && (sides.length > 1 || docker || ssh)}
      <SidePicker bind:input {list} onPick={pick} {recent} {mode} {form} {sides} {docker} {ssh} {onAddSshHost} {onStartSide} {onCheckSide} {onUpdateRemote} {sideOf} />
    {:else}
      <Browser bind:input {list} onPick={pick} recent={mode === "open" ? recent : []} footer={mode === "open" ? undefined : projectFooter} locked={form.running} />
    {/if}
  </DialogContent>
</Dialog>
