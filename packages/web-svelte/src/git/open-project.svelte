<script lang="ts">
  import type { FsEntry, SideInfo, DockerState, SideSetup, SideCheck, RecentProject } from "@claude-ui/protocol";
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

  let { open, onOpenChange, list, onPick, recent, finalFocus = $bindable(), sides, docker, ssh, onAddSshHost, onStartSide, onCheckSide, onUpdateRemote, sideOf, mode, onCreate, onClone, onCancelClone }: Props = $props();
  void [open, onOpenChange, list, onPick, recent, finalFocus, sides, docker, ssh, onAddSshHost, onStartSide, onCheckSide, onUpdateRemote, sideOf, mode, onCreate, onClone, onCancelClone];
</script>

<div data-stub="open-project"></div>
