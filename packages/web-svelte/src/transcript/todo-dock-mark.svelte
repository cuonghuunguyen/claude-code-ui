<script lang="ts">
  import type { TodoItem } from "@claude-ui/protocol";

  interface Props {
    status: TodoItem["status"];
  }

  let { status }: Props = $props();
  void [status];
</script>

<div data-stub="todo-dock-mark"></div>
