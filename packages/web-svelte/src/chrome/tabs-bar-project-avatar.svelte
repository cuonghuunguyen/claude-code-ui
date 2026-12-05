<script lang="ts">

  interface Props {
    cwd: string;
    unread?: boolean;
  }

  let { cwd, unread }: Props = $props();
  void [cwd, unread];
</script>

<div data-stub="tabs-bar-project-avatar"></div>
