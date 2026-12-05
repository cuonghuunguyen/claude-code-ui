<script lang="ts">
  import AppWindowIcon from "@lucide/svelte/icons/app-window";
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import FolderIcon from "@lucide/svelte/icons/folder";
  import GitGraphIcon from "@lucide/svelte/icons/git-graph";
  import LayoutGridIcon from "@lucide/svelte/icons/layout-grid";
  import ListTodoIcon from "@lucide/svelte/icons/list-todo";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import PuzzleIcon from "@lucide/svelte/icons/puzzle";
  import SquarePenIcon from "@lucide/svelte/icons/square-pen";
  import SquareTerminalIcon from "@lucide/svelte/icons/square-terminal";
  import type { PaneKind } from "@web/pane-ref.ts";
  import type { TabStatus } from "@web/tab-status.ts";
  import FileIcon from "@/components/app/file-icon.svelte";
  import LoaderMark from "@/components/app/slots-loader-mark.svelte";
  import ProjectAvatar from "./tabs-bar-project-avatar.svelte";

  /** The icon of a tab: its pane kind's icon, else its status (running / needs input), else the project avatar. */
  let { s, cwd, kind, path }: { s: TabStatus; cwd?: string; kind?: PaneKind; path?: string } = $props();
</script>

{#if kind === "file" && path}
  <FileIcon {path} class="size-4 shrink-0" />
{:else if kind === "artifact"}
  <AppWindowIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
{:else if kind === "artifacts"}
  <LayoutGridIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
{:else if kind === "plan"}
  <ListTodoIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
{:else if kind === "files"}
  <FolderIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
{:else if kind === "graph"}
  <GitGraphIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
{:else if kind === "terminal"}
  <SquareTerminalIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
{:else if kind && kind.startsWith("addon:")}
  <PuzzleIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
{:else if s === "new"}
  <SquarePenIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
{:else if s === "running"}
  <LoaderMark><LoaderCircleIcon class="size-4 shrink-0 animate-spin text-faint motion-reduce:animate-none" aria-hidden="true" /></LoaderMark>
{:else if s === "needs_input"}
  <!-- Needs input gets its own shape, not only another dot colour than unread. -->
  <CircleAlertIcon class="size-4 shrink-0 text-warning" aria-hidden="true" />
{:else if !cwd}
  <span class="size-4 shrink-0 rounded-[3px] border border-border" aria-hidden="true"></span>
{:else}
  <ProjectAvatar {cwd} unread={s === "unread"} />
{/if}
