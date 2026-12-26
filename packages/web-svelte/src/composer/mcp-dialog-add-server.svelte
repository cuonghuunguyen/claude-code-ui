<script lang="ts">
  import { focusOnMount } from "@/lib/focus-on-mount";
  import { tick, untrack } from "svelte";
  import type { ConfigCapabilities, ConfigScope, McpAddConfig } from "@claude-ui/protocol";
  import { cn } from "@web/lib/utils";
  import { actionError, buildAdd, projectScopeWarning, SCOPES, TRANSPORTS, type AddForm } from "@web/mcp.ts";
  import Banner from "@/components/app/config-dialog-banner.svelte";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  const field = "flex flex-col gap-1.5";
  const label = "font-medium text-[13px]";
  const inputClass =
    "w-full rounded-md bg-secondary/60 px-3 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring max-md:text-base";

  /** "Add MCP server" form. `onSubmit` rejects with the daemon's error, shown above the form. */
  type Props = { config?: ConfigCapabilities; onSubmit: (name: string, scope: ConfigScope, config: McpAddConfig) => Promise<void>; onBack: () => void; onBusy: (b: boolean) => void };
  let { config, onSubmit, onBack, onBusy }: Props = $props();

  let form = $state<AddForm>({ name: "", transport: "stdio", command: "", args: "", env: "", url: "", headers: "" });
  // An Engine with own texts keeps the neutral ones. OpenCode: Project first and the default (a User server is in a file that affects every project), User described by its file.
  const scopes = $derived(
    SCOPES.filter((o) => !config || config.mcpScopes.includes(o.value))
      .map((o) => (config && !config.texts && o.value === "project" ? { ...o, description: t("session.mcp.scopeOption.projectHintOpenCode") } : config && !config.texts && o.value === "user" ? { ...o, description: t("session.mcp.scopeOption.userHintOpenCode") } : o))
      .sort((a, b) => (config ? Number(b.value === "project") - Number(a.value === "project") : 0)),
  );
  const transports = $derived(TRANSPORTS.filter((o) => !config || config.mcpTransports.includes(o.value)));
  // First render picks the first offered scope (the list is fixed for the dialog's life).
  let scope = $state<ConfigScope>(untrack(() => scopes[0]?.value) ?? "local");
  let busy = $state(false);
  let error = $state<string>();
  let banner = $state<HTMLElement>();
  /** The form can be longer than the dialog: its button is then far below the error. */
  const fail = async (text: string) => {
    error = text;
    await tick();
    banner?.scrollIntoView?.({ block: "nearest" });
  };
  const submit = async (): Promise<void> => {
    const r = buildAdd(form);
    if ("error" in r) return fail(r.error);
    error = undefined;
    busy = true;
    onBusy(true);
    try {
      await onSubmit(r.name, scope, r.config);
    } catch (e) {
      await fail((e as Error).message || actionError("add"));
    } finally {
      busy = false;
      onBusy(false);
    }
  };
</script>

{#snippet options(name: string, list: readonly { value: string; label: string; description: string }[], value: string, onChange: (v: string) => void)}
  <div class={field}>
    <span class={label}>{name}</span>
    <div class="grid gap-1.5 sm:grid-cols-3" role="group" aria-label={name}>
      {#each list as o (o.value)}
        <button
          type="button"
          aria-pressed={value === o.value}
          onclick={() => onChange(o.value)}
          class={cn(
            "flex min-h-11 flex-col items-start gap-0.5 rounded-md px-3 py-2 text-left outline-none ring-1 ring-border hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring",
            value === o.value && "bg-secondary ring-2 ring-primary",
          )}
        >
          <span class="font-medium text-[13px]">{o.label}</span>
          <span class="text-muted-foreground text-xs">{o.description}</span>
        </button>
      {/each}
    </div>
  </div>
{/snippet}

<div class="flex flex-col items-stretch gap-3" data-testid="mcp-add-form">
  <Button variant="ghost" size="sm" class="-ml-2 self-start text-muted-foreground max-md:h-11" onclick={onBack} disabled={busy}>
    {t("session.mcpDialog.back")}
  </Button>
  <h3 class="font-medium text-[15px]">{t("session.mcpDialog.addTitle")}</h3>
  {#if error}<div bind:this={banner}><Banner kind="error">{error}</Banner></div>{/if}
  <div class={field}>
    <label class={label} for="mcp-add-name">
      {t("session.mcpDialog.name")}
    </label>
    <input id="mcp-add-name" {@attach focusOnMount} class={cn(inputClass, "h-9 max-md:h-11")} placeholder={t("session.mcpDialog.namePlaceholder")} bind:value={form.name} autocomplete="off" spellcheck={false} />
  </div>
  {@render options(t("session.mcpDialog.transport"), transports, form.transport, (transport) => (form.transport = transport as AddForm["transport"]))}
  {#if form.transport === "stdio"}
    <div class={field}>
      <label class={label} for="mcp-add-command">
        {t("session.mcpDialog.command")}
      </label>
      <input id="mcp-add-command" class={cn(inputClass, "h-9 max-md:h-11")} placeholder={t("session.mcpDialog.commandPlaceholder")} bind:value={form.command} autocomplete="off" spellcheck={false} />
    </div>
    <div class={field}>
      <label class={label} for="mcp-add-args">
        {t("session.mcpDialog.args")}
      </label>
      <textarea id="mcp-add-args" rows={3} class={cn(inputClass, "py-2 font-mono")} bind:value={form.args} spellcheck={false}></textarea>
    </div>
    <div class={field}>
      <label class={label} for="mcp-add-env">
        {t("session.mcpDialog.env")}
      </label>
      <textarea id="mcp-add-env" rows={3} class={cn(inputClass, "py-2 font-mono")} bind:value={form.env} spellcheck={false}></textarea>
    </div>
  {:else}
    <div class={field}>
      <label class={label} for="mcp-add-url">
        {t("session.mcpDialog.url")}
      </label>
      <input id="mcp-add-url" class={cn(inputClass, "h-9 max-md:h-11")} placeholder={t("session.mcpDialog.urlPlaceholder")} bind:value={form.url} autocomplete="off" spellcheck={false} />
    </div>
    <div class={field}>
      <label class={label} for="mcp-add-headers">
        {t("session.mcpDialog.headers")}
      </label>
      <textarea id="mcp-add-headers" rows={3} class={cn(inputClass, "py-2 font-mono")} bind:value={form.headers} spellcheck={false}></textarea>
    </div>
  {/if}
  {@render options(t("session.mcpDialog.scope"), scopes, scope, (v) => (scope = v as ConfigScope))}
  {#if scope === "project" && !config}<p class="rounded-md bg-warning/10 px-3 py-2 text-sm">{projectScopeWarning()}</p>{/if}
  <Button class="self-start max-md:h-11" onclick={() => void submit()} disabled={busy} data-testid="mcp-add-submit">
    {busy ? t("session.mcpDialog.adding") : t("session.mcpDialog.addServer")}
  </Button>
</div>
