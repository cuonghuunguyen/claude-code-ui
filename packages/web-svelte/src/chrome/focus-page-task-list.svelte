<script lang="ts">
  import type { TodoItem } from "@claude-ui/protocol";
  import type { Key } from "@web/i18n.ts";
  import { taskProgress } from "@web/focus.ts";
  import TodoDockMark from "../transcript/todo-dock-mark.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    items: TodoItem[];
  }

  /** The session's todo list in three groups, with k of n; completed items muted. */
  let { items }: Props = $props();

  const GROUPS: { status: TodoItem["status"]; label: Key }[] = [
    { status: "completed", label: "app.focusPage.taskDone" },
    { status: "in_progress", label: "app.focusPage.taskInProgress" },
    { status: "pending", label: "app.focusPage.taskNext" },
  ];
  // Screen-reader status; the mark is aria-hidden and strikethrough is not announced.
  const statusText = (s: TodoItem["status"]) => t(s === "completed" ? "session.todo.completed" : s === "in_progress" ? "session.todo.inProgress" : "session.todo.pending");
</script>

<section aria-label={t("app.focusPage.tasks")} data-testid="focus-tasks">
  <h3 class="mb-1.5 font-medium text-muted-foreground text-xs">{t("app.focusPage.tasksProgress", { progress: taskProgress(items) ?? "" })}</h3>
  <div class="flex max-h-48 flex-col gap-2 overflow-y-auto">
    {#each GROUPS as { status, label } (status)}
      {@const group = items.filter((i) => i.status === status)}
      {#if group.length}
        <div>
          <p class="mb-0.5 text-faint text-xs">{t(label)}</p>
          <ul class="flex flex-col gap-1">
            {#each group as item, n (n)}
              <li class="flex items-start gap-2 text-sm {status === 'completed' ? 'text-muted-foreground line-through' : ''}">
                <TodoDockMark status={item.status} />
                <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">{status === "in_progress" ? (item.activeForm ?? item.content) : item.content}</span>
                <span class="sr-only">{statusText(item.status)}</span>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    {/each}
  </div>
</section>
