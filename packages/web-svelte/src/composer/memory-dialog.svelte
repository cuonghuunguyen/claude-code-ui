<script lang="ts">
  // `/memory` (docs/spec.md "Config dialogs"): the instruction files in effect, by scope; a click opens the file in the editor.
  import { untrack } from "svelte";
  import type { Engine, MemoryFile, MemoryListResult } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import ConfigDialog from "@/components/app/config-dialog.svelte";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    open: boolean;
    cwd: string;
    sessionId?: string;
    engine?: Engine;
    request: <T>(m: Request) => Promise<T>;
    onOpen: (path: string) => void;
    onClose: () => void;
  }
  let { open, cwd, sessionId, engine, request, onOpen, onClose }: Props = $props();

  let load = $state.raw<{ state: "loading" } | { state: "ok"; files: MemoryFile[] } | { state: "error"; message: string }>({ state: "loading" });
  let tries = $state(0);
  // The parent passes all properties as one object: the request follows only these values.
  const isOpen = $derived(open);
  const at = $derived(JSON.stringify([cwd, sessionId, engine]));
  $effect(() => {
    void at;
    void tries;
    if (!isOpen) return;
    let live = true;
    load = { state: "loading" };
    untrack(() => request<MemoryListResult>({ type: "memory.list", cwd, ...(sessionId && { sessionId }), ...(engine && { engine }) })).then(
      (r) => live && (load = { state: "ok", files: r.files }),
      (e: Error) => live && (load = { state: "error", message: e.message }),
    );
    return () => void (live = false);
  });

  const SCOPES = ["user", "project", "local", "auto"] as const;
  const files = $derived(load.state === "ok" ? load.files : []);
  const groups = $derived(SCOPES.map((scope) => ({ scope, files: files.filter((f) => f.scope === scope) })).filter((g) => g.files.length));
  const nameOf = (path: string) => path.split(/[\\/]/).pop()!;
</script>

<ConfigDialog title={t("app.memory.title")} {open} {onClose} testId="memory-dialog">
  {#if load.state === "loading"}
    <p class="text-muted-foreground text-sm">{t("app.memory.loading")}</p>
  {:else if load.state === "error"}
    <p role="alert" class="text-destructive text-sm [overflow-wrap:anywhere]" data-testid="memory-error">{t("app.memory.failed", { message: load.message })}</p>
    <Button variant="secondary" size="sm" class="self-start max-md:h-11" data-testid="memory-retry" onclick={() => tries++}>{t("app.memory.retry")}</Button>
  {:else if groups.length === 0}
    <p class="text-muted-foreground text-sm" data-testid="memory-empty">{t("app.memory.empty")}</p>
  {:else}
    {#each groups as g (g.scope)}
      <section aria-label={t(`app.memory.${g.scope}`)} class="flex flex-col" data-testid="memory-{g.scope}">
        <h3 class="font-medium text-muted-foreground text-xs uppercase tracking-wide">{t(`app.memory.${g.scope}`)}</h3>
        {#each g.files as f (f.path)}
          <button type="button" onclick={() => onOpen(f.path)} class="flex w-full items-center gap-3 rounded-md px-2 py-1 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 pointer-coarse:min-h-11" data-testid="memory-file">
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="[overflow-wrap:anywhere]">{nameOf(f.path)}</span>
              <span class="font-mono text-muted-foreground text-xs [overflow-wrap:anywhere]">{f.path}</span>
            </span>
            {#if f.tokens !== undefined}<span class="shrink-0 text-muted-foreground text-xs tabular-nums">{t("app.memory.tokens", { count: f.tokens })}</span>{/if}
          </button>
        {/each}
      </section>
    {/each}
  {/if}
</ConfigDialog>
