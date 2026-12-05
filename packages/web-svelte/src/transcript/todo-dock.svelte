<script lang="ts">
  import type { TodoItem } from "@claude-ui/protocol";

  interface Props {
    items: TodoItem[];
    class?: string;
  }

  let { items, class: className }: Props = $props();
  void [items, className];
</script>

<div data-stub="todo-dock"></div>
