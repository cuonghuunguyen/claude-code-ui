<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    projects: string[];
    value: string;
    onChange: (cwd: string) => void;
    onOpenProject: () => void;
    onNewProject: () => void;
    onCloneRepo: () => void;
    /** The chip's content. */
    trigger: Snippet;
  }

  let { projects, value, onChange, onOpenProject, onNewProject, onCloneRepo, trigger }: Props = $props();
  void [projects, value, onChange, onOpenProject, onNewProject, onCloneRepo, trigger];
</script>

<div data-stub="project-picker"></div>
