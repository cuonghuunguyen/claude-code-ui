<script lang="ts">
  // `/status` (GH-1310): OpenCode's server, the session's MCP servers and the providers, one section each; a failed section shows its own error.
  import { OPENCODE2_MIN, OPENCODE_MIN, type McpListResult, type OpenCodeProvidersResult, type OpenCodeStatus } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import { paletteOrder, statusIcon, statusLabel } from "@web/mcp.ts";
  import ConfigDialog from "@/components/app/config-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    open: boolean;
    cwd: string;
    sessionId: string;
    request: <T>(m: Request) => Promise<T>;
    onClose: () => void;
  }
  let { open, cwd, sessionId, request, onClose }: Props = $props();

  type Load<T> = { state: "loading" } | { state: "ok"; value: T } | { state: "error"; message: string };
  let server = $state.raw<Load<OpenCodeStatus>>({ state: "loading" });
  let mcp = $state.raw<Load<McpListResult>>({ state: "loading" });
  let providers = $state.raw<Load<OpenCodeProvidersResult>>({ state: "loading" });

  // Each section loads on its own: one that fails does not hide the others.
  const load = <T,>(run: () => Promise<T>, set: (l: Load<T>) => void) => {
    set({ state: "loading" });
    run().then(
      (value) => set({ state: "ok", value }),
      (e: Error) => set({ state: "error", message: e.message }),
    );
  };
  $effect(() => {
    if (!open) return;
    load(() => request<OpenCodeStatus>({ type: "opencode.status" }), (l) => (server = l));
    load(() => request<McpListResult>({ type: "mcp.list", cwd, sessionId }), (l) => (mcp = l));
    load(() => request<OpenCodeProvidersResult>({ type: "opencode.providers" }), (l) => (providers = l));
  });

  const serverText = (s: OpenCodeStatus) =>
    s.state === "missing"
      ? t("settings.engine.missing")
      : s.state === "old"
        ? t("settings.engine.old", { version: s.version ?? "?", min: s.major === 2 ? OPENCODE2_MIN : OPENCODE_MIN })
        : s.state === "failed"
          ? (s.message ?? t("settings.engine.failed", { engine: "OpenCode" }))
          : t(s.state === "running" ? "settings.engine.running" : "settings.engine.stopped", { engine: "OpenCode", version: s.version ?? "?" });
  const connected = (r: OpenCodeProvidersResult) => r.providers.filter((p) => p.connected);
  const heading = "font-medium text-muted-foreground text-xs uppercase tracking-wide";
</script>

{#snippet section<T>(id: string, title: string, l: Load<T>, body: import("svelte").Snippet<[T]>)}
  <section aria-label={title} class="flex flex-col gap-1" data-testid="status-{id}">
    <h3 class={heading}>{title}</h3>
    {#if l.state === "loading"}
      <p class="text-muted-foreground text-sm">{t("app.status.loading")}</p>
    {:else if l.state === "error"}
      <p role="alert" class="text-destructive text-sm" data-testid="status-{id}-error">{t("app.status.failed", { message: l.message })}</p>
    {:else}
      {@render body(l.value)}
    {/if}
  </section>
{/snippet}

{#snippet serverBody(s: OpenCodeStatus)}
  <p class="text-sm">{serverText(s)}</p>
  {#if s.path}<p class="break-all font-mono text-muted-foreground text-xs">{s.path}</p>{/if}
{/snippet}
{#snippet mcpBody(r: McpListResult)}
  {#if r.servers.length === 0}
    <p class="text-muted-foreground text-sm">{t("app.status.noMcp")}</p>
  {:else}
    <ul class="flex flex-col">
      {#each paletteOrder(r.servers) as x (x.name)}
        <li class="flex min-h-9 items-center gap-2 text-sm max-md:min-h-11">
          <span class="min-w-0 flex-1 truncate">{x.name}</span>
          <span class="shrink-0 text-muted-foreground"><span aria-hidden="true">{statusIcon(x.status)}</span> {statusLabel(x.status)}</span>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}
{#snippet providersBody(r: OpenCodeProvidersResult)}
  {@const on = connected(r)}
  {#if on.length === 0}
    <p class="text-muted-foreground text-sm">{t("app.status.noProviders")}</p>
  {:else}
    <ul class="flex flex-col">
      {#each on as p (p.id)}
        <li class="flex min-h-9 items-center gap-2 text-sm max-md:min-h-11">
          <span class="min-w-0 flex-1 truncate">{p.name}</span>
          {#if p.source}<span class="shrink-0 text-muted-foreground">{p.source}</span>{/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if r.providers.length > on.length}<p class="text-muted-foreground text-sm">{t("app.status.notConnected", { count: r.providers.length - on.length })}</p>{/if}
{/snippet}
<ConfigDialog title={t("app.status.title")} {open} {onClose} testId="status-dialog">
  {@render section("opencode", t("app.status.opencode"), server, serverBody)}
  {@render section("mcp", t("app.status.mcp"), mcp, mcpBody)}
  {@render section("providers", t("app.status.providers"), providers, providersBody)}
</ConfigDialog>
