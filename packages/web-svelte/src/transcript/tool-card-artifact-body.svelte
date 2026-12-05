<script lang="ts">
  // Bodies of Artifact, ArtifactComments and ArtifactData calls: summary fields from the input, the result as plain text
  // (comment text is written by viewers: never markdown or HTML). Result formats are unverified, so nothing is parsed
  // beyond the claude.ai URL; the result text is always shown when there is no better field.
  import type { ToolCall } from "@web/store.ts";
  import { artifactPreviewable, artifactSummary, artifactTitle, claudeUrl, isClaudeUrl } from "@web/tools.ts";
  import { field, LINK, text } from "@web/tool-card-logic.ts";
  import { ArtifactOpenedContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import ArtifactLinkMenu from "./artifact-preview-artifact-link-menu.svelte";
  import ArtifactPreview from "./artifact-preview.svelte";
  import ArtifactLink from "./tool-card-artifact-link.svelte";
  import Lines from "./tool-card-lines.svelte";
  import type { ToolResult } from "./tool-card.types.ts";

  let { call, result }: { call: ToolCall; result?: ToolResult } = $props();
  const out = $derived(text(result?.output));
  const failed = $derived(result?.isError === true);
  const action = $derived(field(call.input, "action") || (call.tool === "Artifact" ? "publish" : ""));
  const url = $derived(field(call.input, "url"));
  // The card's preview open state, shared with `opened` (see ArtifactOpenedContext); without a provider (a bare card): this card only.
  const opened = ArtifactOpenedContext.get() ?? new Set<string>();
  // svelte-ignore state_referenced_locally
  let previewOpen = $state(opened.has(call.id));
  const setPreviewOpen = (o: boolean) => {
    if (o) opened.add(call.id);
    else opened.delete(call.id);
    previewOpen = o;
  };
  const input = $derived(call.input as Record<string, unknown> | null);
  const data = $derived(input?.data ?? input?.writes);
  const thread = $derived(field(call.input, "thread_id"));
  // A resolve of a thread not activated for Claude returns guidance without an error: only a result that says so confirms it.
  const resolved = $derived(result !== undefined && !failed && /resolved/i.test(out) && !/activat/i.test(out));
  // The input URL (update in place) first, else the one in the result; none for a failed call.
  const link = $derived(failed ? undefined : isClaudeUrl(url) ? url : claudeUrl(out));
  const title = $derived(field(call.input, "title"));
  const description = $derived(field(call.input, "description"));
  const file = $derived(field(call.input, "file_path"));
  const previewable = $derived(artifactPreviewable(call));
</script>

{#snippet output(wrap = true)}
  {#if result}<Lines id={call.id} text={out} error={failed} {wrap} />{/if}
{/snippet}

{#if call.tool === "ArtifactData"}
  <div class="space-y-2">
    <div data-testid="artifact-summary" class="font-mono text-xs">
      {artifactSummary(call.tool, call.input)}
    </div>
    {#if data !== undefined}<pre class="max-h-60 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted/50 p-2 font-mono text-xs">{JSON.stringify(data, null, 2)}</pre>{/if}
    {@render output()}
  </div>
{:else if call.tool === "ArtifactComments"}
  <div class="space-y-2">
    {#if url}<ArtifactLink {url} />{/if}
    {#if action === "reply"}
      <div data-testid="artifact-reply" class="space-y-1">
        {#if thread}<div class="text-muted-foreground text-xs">{t("session.toolCard.replyThread", { thread })}</div>{/if}
        <p class="whitespace-pre-wrap break-words rounded-md border p-2 text-sm">{field(call.input, "text")}</p>
      </div>
    {/if}
    {#if action === "resolve"}<div class="text-xs">{!result ? t("session.toolCard.resolving", { thread }) : resolved ? t("session.toolCard.resolved", { thread }) : ""}</div>{/if}
    {@render output()}
  </div>
{:else if action === "publish"}
  <div class="space-y-2">
    <div data-testid="artifact-publish" class="space-y-1">
      {#if title}<div class="font-medium text-sm">{title}</div>{/if}
      {#if description}<p class="whitespace-pre-wrap text-muted-foreground text-xs">{description}</p>{/if}
      {#if link}
        {#if previewable}<ArtifactLinkMenu url={link} partId={call.id} onPreview={() => setPreviewOpen(true)} class={LINK} />{:else}<ArtifactLink url={link} />{/if}
      {/if}
      {#if file}
        <div title={file} class="break-all font-mono text-muted-foreground text-xs">
          {file}
        </div>
      {/if}
      {#if previewable}<ArtifactPreview partId={call.id} title={artifactTitle(call) || file} open={previewOpen} onOpenChange={setPreviewOpen} />{/if}
    </div>
    {@render output()}
  </div>
{:else}
  <div class="space-y-2">
    {#if isClaudeUrl(url)}<ArtifactLink {url} />{/if}
    {@render output()}
  </div>
{/if}
