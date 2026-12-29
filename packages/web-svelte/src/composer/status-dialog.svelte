<script lang="ts">
  // `/status`: the session and its MCP servers; OpenCode also its server and providers. A failed section shows its own error.
  import { OPENCODE2_MIN, OPENCODE_MIN, type Engine, type EngineCapabilities, type PermissionMode, type McpListResult, type OpenCodeProvidersResult, type OpenCodeStatus } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import { paletteOrder, statusIcon, statusLabel } from "@web/mcp.ts";
  import { engineName } from "@web/engine-name.ts";
  import { MODE_KEYS } from "@web/toolbar-options.ts";
  import { untrack } from "svelte";
  import ConfigDialog from "@/components/app/config-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    open: boolean;
    cwd: string;
    sessionId: string;
    caps: EngineCapabilities;
    engine: Engine;
    model: string;
    mode: PermissionMode;
    request: <T>(m: Request) => Promise<T>;
    onClose: () => void;
  }
  let { open, cwd, sessionId, caps, engine, model, mode, request, onClose }: Props = $props();
  const about = $derived<[string, string][]>([
    [t("app.status.engine"), engineName(engine)],
    [t("app.status.model"), model],
    [t("app.status.mode"), t(MODE_KEYS[mode].label)],
    [t("app.status.folder"), cwd],
    [t("app.status.sessionId"), sessionId],
  ]);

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
  // The parent passes all properties as one object: the requests follow only these values.
  const isOpen = $derived(open);
  const openCode = $derived(!!caps.providers);
  const at = $derived(JSON.stringify([cwd, sessionId, engine]));
  $effect(() => {
    void at;
    if (!isOpen) return;
    const withOpenCode = openCode;
    untrack(() => {
      load(() => request<McpListResult>({ type: "mcp.list", cwd, sessionId, engine }), (l) => (mcp = l));
      if (!withOpenCode) return;
      load(() => request<OpenCodeStatus>({ type: "opencode.status" }), (l) => (server = l));
      load(() => request<OpenCodeProvidersResult>({ type: "opencode.providers" }), (l) => (providers = l));
    });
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
  <section aria-label={t("app.status.session")} class="flex flex-col gap-1" data-testid="status-session">
    <h3 class={heading}>{t("app.status.session")}</h3>
    <dl class="flex flex-col gap-1 text-sm">
      {#each about as [name, value] (name)}
        <div class="flex gap-3">
          <dt class="w-32 shrink-0 text-muted-foreground">{name}</dt>
          <dd class="min-w-0 flex-1 [overflow-wrap:anywhere]">{value}</dd>
        </div>
      {/each}
    </dl>
  </section>
  {#if caps.providers}{@render section("opencode", t("app.status.opencode"), server, serverBody)}{/if}
  {@render section("mcp", t("app.status.mcp"), mcp, mcpBody)}
  {#if caps.providers}{@render section("providers", t("app.status.providers"), providers, providersBody)}{/if}
</ConfigDialog>
