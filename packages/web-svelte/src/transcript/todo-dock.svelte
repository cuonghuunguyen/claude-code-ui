<script lang="ts">
  // Todo dock above the prompt box: the latest TodoWrite list (OpenCode session-todo-dock), on AI Elements `task`.
  import type { TodoItem } from "@claude-ui/protocol";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import { cn } from "@web/lib/utils";
  import { todoSummary } from "@web/tools.ts";
  import { loadOpen, saveOpen, statusText } from "@web/todo-dock-logic.ts";
  import { Task, TaskItem, TaskTrigger } from "@/components/ai-elements/task";
  import { CollapsibleContent } from "@/components/ui/collapsible";
  import { t } from "@/lib/runes/i18n.svelte";
  import Mark from "./todo-dock-mark.svelte";

  interface Props {
    items: TodoItem[];
    class?: string;
  }

  let { items, class: className }: Props = $props();
  // Collapsed or not, kept per browser across reloads.
  let open = $state(loadOpen());
  const active = $derived(items.find((i) => i.status === "in_progress") ?? items.find((i) => i.status === "pending"));
</script>

<Task
  {open}
  onOpenChange={(o) => {
    open = o;
    saveOpen(o);
  }}
  data-testid="todo-dock"
  class={cn("w-full overflow-hidden rounded-xl border-[0.5px] bg-muted", className)}
>
  <TaskTrigger title={t("session.todo.title")} class="flex h-[42px] w-full cursor-pointer items-center gap-2 pr-3 pl-4 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:h-11">
    <span class="shrink-0 text-muted-foreground">
      {todoSummary(items)}
    </span>
    {#if !open && active}
      <span data-testid="todo-preview" class="ml-1 min-w-0 flex-1 truncate text-muted-foreground">
        {active.content}
      </span>
    {/if}
    <!-- Down while open, up while collapsed (OpenCode). -->
    <ChevronDown
      aria-hidden="true"
      class={cn("ml-auto size-4 shrink-0 text-muted-foreground transition-transform duration-300 motion-reduce:transition-none", !open && "rotate-180")}
    />
  </TaskTrigger>
  <CollapsibleContent>
    <div role="list" class="flex max-h-[min(10.5rem,30dvh)] flex-col gap-1.5 overflow-y-auto overscroll-contain px-4 pb-3">
      {#each items as item, i (i)}
        <TaskItem
          role="listitem"
          data-status={item.status}
          class={cn("flex gap-2 break-words text-[14px]/[1.3]", item.status === "completed" ? "text-muted-foreground line-through" : "text-foreground")}
        >
          <Mark status={item.status} />
          <span class="min-w-0">
            <span class="sr-only">{statusText[item.status]}{": "}</span>
            {item.content}
          </span>
        </TaskItem>
      {/each}
    </div>
  </CollapsibleContent>
</Task>
