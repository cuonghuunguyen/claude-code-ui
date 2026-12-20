<script lang="ts">
  // Card body by tool type; tools without a purpose-built body get the generic JSON view.
  import { isPromptImage } from "@claude-ui/protocol";
  import { cn } from "@web/lib/utils";
  import type { ToolCall } from "@web/store.ts";
  import { readRange, terminalResult, terminalTool, todoItems } from "@web/tools.ts";
  import { statusText } from "@web/todo-dock-logic.ts";
  import { field, mediaOf, redact, text } from "@web/tool-card-logic.ts";
  import { ToolInput, ToolOutput } from "@/components/ai-elements/tool";
  import { t } from "@/lib/runes/i18n.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";
  import Mark from "./todo-dock-mark.svelte";
  import ArtifactBody from "./tool-card-artifact-body.svelte";
  import EditDiff from "./tool-card-edit-diff.svelte";
  import Lines from "./tool-card-lines.svelte";
  import ReadImage from "./tool-card-read-image.svelte";
  import type { ToolResult } from "./tool-card.types.ts";

  interface Props {
    call: ToolCall;
    result?: ToolResult;
    /** An ExitPlanMode call's plan (planOfPart). */
    plan?: string;
    /** The shells list: the output's cut keeps its last lines. */
    tail?: boolean;
  }

  let { call, result, plan: folded, tail }: Props = $props();
  const terminal = $derived(terminalTool(call.tool));
  const done = $derived(terminal && result && !result.isError ? terminalResult(result.output) : undefined);
  const items = $derived(call.tool === "TodoWrite" ? todoItems(call.input) : []);
  const plan = $derived(folded || field(call.input, "plan"));
  const media = $derived(mediaOf(result));
  const scope = $derived([field(call.input, "path"), field(call.input, "glob")].filter(Boolean).join(" "));
  const tr = $derived.by(() => {
    if (!terminal || !done) return undefined;
    // The terminal tools (GH-709): the same box as a shell command; a read shows the text, a list one line per terminal.
    const r = done as Record<string, unknown>;
    const body = terminal === "terminal_list" ? (Array.isArray(done) ? (done as { title?: string; cwd?: string }[]) : []).map((x) => `${x.title ?? ""}  ${x.cwd ?? ""}`).join("\n") || t("session.toolCard.noTerminals") : terminal === "terminal_open" ? `${r.title ?? ""}  ${r.cwd ?? ""}` : terminal === "terminal_close" ? String(r.title ?? "") : String(r.output ?? r.text ?? "");
    const notes = [r.truncated === true && t("session.toolCard.terminalTruncated"), typeof r.redacted === "number" && r.redacted > 0 && t("session.toolCard.terminalRedacted", { count: r.redacted }), terminal === "terminal_run" && r.quiet === false && t("session.toolCard.terminalStillRunning"), typeof r.exited === "number" && t("session.toolCard.terminalExited", { code: r.exited })].filter(Boolean);
    return { body, notes };
  });
  const kind = $derived.by(() => {
    if (tr) return "terminal";
    switch (call.tool) {
      case "Bash":
        return "bash";
      case "Read":
        return "read";
      case "Grep":
      case "Glob":
        return "search";
      case "Edit":
      case "Write":
        return "edit";
      case "TodoWrite":
        return items.length ? "todo" : "generic";
      case "Artifact":
      case "ArtifactComments":
      case "ArtifactData":
        return "artifact";
      case "ExitPlanMode":
        return plan ? "plan" : "generic";
    }
    return "generic";
  });
</script>

{#snippet output()}
  {#if result}<Lines id={call.id} text={text(result.output)} error={result.isError} plain={call.tool === "Bash"} {tail} />{/if}
{/snippet}

{#if kind === "terminal" && tr}
  <div data-testid="terminal-result" class="max-h-60 space-y-2 overflow-auto rounded-md border p-3">
    {#if terminal === "terminal_run"}
      <pre data-testid="terminal-command" class="whitespace-pre-wrap font-mono text-xs"><span class="select-none text-muted-foreground">{"$ "}</span>{field(call.input, "command")}</pre>
    {/if}
    <Lines id={call.id} text={tr.body} error={false} plain tail={terminal === "terminal_read"} />
    {#if tr.notes.length > 0}<p class="text-muted-foreground text-xs">{tr.notes.join(" · ")}</p>{/if}
  </div>
{:else if kind === "bash"}
  <!-- OpenCode shell anatomy: `$ command` and the output as plain text in one bordered box. -->
  <div class="max-h-60 space-y-2 overflow-auto rounded-md border p-3">
    <pre data-testid="bash-command" class="whitespace-pre-wrap font-mono text-xs"><span class="select-none text-muted-foreground">{"$ "}</span>{field(call.input, "command")}</pre>
    {@render output()}
  </div>
{:else if kind === "read"}
  <div class="space-y-2">
    <div data-testid="read-path" class="font-mono text-xs">
      {field(call.input, "file_path")}<span class="text-muted-foreground">{" "}{readRange(call.input, result?.output)}</span>
    </div>
    {#if media.length && !result?.isError}
      {#each media as m, i (i)}
        <figure class="space-y-1" data-testid="read-media">
          <ReadImage partId={result!.id} index={m.index} {m} alt={field(call.input, "file_path")} />
          <figcaption class="text-muted-foreground text-xs">{`${m.media}, ${m.size}`}</figcaption>
        </figure>
      {/each}
    {:else}
      {@render output()}
    {/if}
  </div>
{:else if kind === "search"}
  <div class="space-y-2">
    <div data-testid="search-pattern" class="font-mono text-xs">
      {field(call.input, "pattern")}{#if scope}<span class="text-muted-foreground">{" "}{t("session.toolCard.searchIn", { scope })}</span>{/if}
    </div>
    {@render output()}
  </div>
{:else if kind === "edit"}
  <EditDiff {call} {result} />
{:else if kind === "todo"}
  <!-- The list the call wrote, still readable after the turn (the pinned dock only shows while it runs). -->
  <ul data-testid="todo-card-list" class="space-y-1.5">
    {#each items as item, i (i)}
      <li
        data-testid="todo-card-item"
        data-status={item.status}
        class={cn(
          "flex gap-2 break-words text-[14px]/[1.3]",
          item.status === "completed" ? "text-muted-foreground line-through" : "text-foreground",
          item.status === "in_progress" && "font-medium",
        )}
      >
        <Mark status={item.status} />
        <span class="min-w-0">
          <span class="sr-only">{statusText[item.status]}{": "}</span>{item.content}
        </span>
      </li>
    {/each}
  </ul>
{:else if kind === "artifact"}
  <ArtifactBody {call} {result} />
{:else if kind === "plan"}
  <!-- The plan as the approval panel shows it; the JSON view until the input has streamed in. -->
  <div class="space-y-2">
    <div class="max-h-80 overflow-auto rounded-md border p-3" data-testid="plan">
      <MessageResponse children={plan} />
    </div>
    {#if result?.isError}<ToolOutput output={undefined} errorText={text(result.output)} />{/if}
  </div>
{:else}
  <ToolInput input={call.input} />
  {#if result}
    <ToolOutput output={result.isError ? undefined : redact(result.output)} errorText={result.isError ? text(result.output) : undefined} />
  {/if}
  {#if result && !result.isError}
    {#each media.filter((m) => isPromptImage(m.media)) as m (m.index)}
      <figure class="space-y-1" data-testid="tool-media">
        <ReadImage partId={result.id} index={m.index} {m} alt={call.tool} />
      </figure>
    {/each}
  {/if}
{/if}
