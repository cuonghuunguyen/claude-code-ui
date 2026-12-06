<script lang="ts">
  import type { OpenCodeLoginStart, OpenCodeProvider, OpenCodeProvidersResult, OpenCodeStatus } from "@claude-ui/protocol";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import type { Request } from "@web/client.ts";
  import { safeAuthUrl } from "@web/mcp.ts";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { Button } from "@/components/ui/button";
  import { focusOnMount } from "@/lib/focus-on-mount";
  import { t } from "@/lib/runes/i18n.svelte";
  import { INPUT as input, initial, shown, split, type Fail, type Phase } from "./opencode-providers.ts";

  type Props = {
    status: OpenCodeStatus | undefined;
    request: <T>(m: Request) => Promise<T>;
    onProviders: () => void;
    /** The first list loaded: the server is running now (status line). */
    onLoaded?: () => void;
  };
  let { status, request, onProviders, onLoaded }: Props = $props();

  let root = $state<HTMLDivElement>();
  let search = $state<HTMLInputElement>();
  let heading = $state<HTMLHeadingElement>();
  let providers = $state<OpenCodeProvider[]>();
  let loadError = $state<string>();
  let loading = $state(false);
  let note = $state<{ text: string; error?: boolean }>();
  let query = $state("");
  let formId = $state<string>();
  let logout = $state<OpenCodeProvider>();
  let method = $state(0);
  let values = $state<Record<string, string>>({});
  let key = $state("");
  let code = $state("");
  let phase = $state.raw<Phase>({ kind: "idle" });
  let fail = $state<Fail>();
  let focus = $state<string>();
  let attempt = 0;

  const apply = (r: OpenCodeProvidersResult) => ((providers = r.providers), (loadError = undefined), onProviders());
  const load = () => {
    loading = true;
    loadError = undefined;
    return request<OpenCodeProvidersResult>({ type: "opencode.providers" })
      .then(
        (r) => ((providers = r.providers), onLoaded?.()),
        (e: Error) => (loadError = e.message),
      )
      .finally(() => (loading = false));
  };
  const engineState = $derived(status?.state);
  $effect(() => {
    if (engineState === "running" && !providers) void load();
  });
  // The row that opened the form unmounts with focus on it: focus moves to the form heading.
  $effect(() => {
    if (formId) heading?.focus();
  });
  // Focus after a login or logout lands in the list.
  $effect(() => {
    providers;
    if (focus === undefined) return;
    const el = root?.querySelector<HTMLElement>(`[data-testid="settings-opencode-logout"][data-provider-id="${CSS.escape(focus)}"]`) ?? root?.querySelector<HTMLElement>("h4");
    el?.focus();
    focus = undefined;
  });

  const active = $derived(!!status && ["running", "stopped"].includes(status.state));
  const connected = $derived(providers?.filter((p) => p.connected) ?? []);
  const provider = $derived(providers?.find((p) => p.id === formId));
  const m = $derived(provider?.methods[method]);
  const vis = $derived((m?.prompts ?? []).filter((p) => shown(p, values)));
  const fields = $derived(["key", "code", ...(m?.prompts ?? []).map((p) => p.key)]);

  const open = (p: OpenCodeProvider) => {
    formId = p.id;
    method = 0;
    values = initial(p.methods[0]);
    key = "";
    code = "";
    phase = { kind: "idle" };
    fail = undefined;
    note = undefined;
  };
  const pick = (i: number) => {
    method = i;
    values = initial(provider!.methods[i]!);
    key = "";
    fail = undefined;
  };
  const close = () => {
    attempt++;
    formId = undefined;
    key = "";
    code = "";
    phase = { kind: "idle" };
    fail = undefined;
  };
  const done = (r: OpenCodeProvidersResult, id: string, name: string) => {
    apply(r);
    close();
    query = "";
    note = { text: t("settings.opencode.providers.connectedTo", { name }) };
    focus = id;
  };

  const keyError = (): Fail | undefined => (!key.trim() ? { field: "key", text: t("settings.opencode.providers.keyEmpty") } : /\s/.test(key) ? { field: "key", text: t("settings.opencode.providers.keySpace") } : undefined);
  /** The error of a field the user can fix, else of the form. */
  const check = (): Fail | undefined => {
    for (const p of vis) if (p.type === "text" && !(values[p.key] ?? "").trim()) return { field: p.key, text: t("settings.opencode.providers.enter", { what: p.message }) };
    if (m?.type === "api") return keyError();
  };
  const inputs = () => (vis.length ? Object.fromEntries(vis.map((p) => [p.key, values[p.key] ?? ""])) : undefined);

  const finish = (id: string, name: string, mi: number, withCode?: string) => {
    const mine = ++attempt;
    request<OpenCodeProvidersResult>({ type: "opencode.loginFinish", provider: id, method: mi, ...(withCode && { code: withCode }) }).then(
      (r) => mine === attempt && done(r, id, name),
      (e: Error & { code?: string }) => {
        if (mine !== attempt || e.code === "cancelled") return;
        // A wrong code is an error of the code field and can be retried in place; a failed browser login starts over.
        if (withCode) return (fail = { field: "code", text: split(e, fields).text });
        fail = split(e, fields);
        phase = { kind: "idle" };
      },
    );
  };

  const submit = () => {
    if (!provider || !m || phase.kind === "busy") return;
    const bad = check();
    if (bad) return (fail = bad);
    fail = undefined;
    note = undefined;
    // Opened inside the click: a tab opened after the await is blocked as a popup.
    const tab = m.type === "oauth" ? window.open("", "_blank") : null;
    if (tab) tab.opener = null;
    phase = { kind: "busy" };
    request<OpenCodeProvidersResult | OpenCodeLoginStart>({ type: "opencode.login", provider: provider.id, method, ...(m.type === "api" && { key }), ...(inputs() && { inputs: inputs() }) }).then(
      (r) => {
        if (m.type === "api") return done(r as OpenCodeProvidersResult, provider.id, provider.name);
        const start = r as OpenCodeLoginStart;
        const safe = safeAuthUrl(start.url);
        if (tab) safe ? (tab.location.href = start.url) : tab.close();
        phase = { kind: "oauth", start, unsafe: !safe };
        if (!safe) return (fail = { text: t("settings.opencode.providers.unsafeUrl", { url: start.url }) });
        if (start.mode === "auto") finish(provider.id, provider.name, method);
      },
      (e: Error) => {
        tab?.close();
        phase = { kind: "idle" };
        fail = split(e, fields);
      },
    );
  };
  const cancel = () => {
    if (!provider) return;
    attempt++;
    void request({ type: "opencode.loginCancel", provider: provider.id }).catch(() => {});
    fail = undefined;
    note = { text: t("settings.opencode.providers.cancelled") };
    // The Connect button takes Cancel's place: swapped at once, the same click lands on it (seen in Chromium) and starts a new login.
    setTimeout(() => (phase = { kind: "idle" }), 150);
  };
  const doLogout = () => {
    const p = logout!;
    logout = undefined;
    request<OpenCodeProvidersResult>({ type: "opencode.logout", provider: p.id }).then(
      (r) => {
        apply(r);
        note = { text: t("settings.opencode.providers.loggedOut", { name: p.name }) };
        focus = "";
      },
      (e: Error) => (note = { text: e.message, error: true }),
    );
  };
  const back = () => {
    close();
    setTimeout(() => search?.focus());
  };
  const onsubmit = (e: SubmitEvent) => {
    e.preventDefault();
    if (phase.kind === "oauth") {
      if (phase.start.mode !== "code") return;
      if (!code.trim()) fail = { field: "code", text: t("settings.opencode.providers.enter", { what: t("settings.opencode.providers.code") }) };
      else {
        fail = undefined;
        finish(provider!.id, provider!.name, method, code.trim());
      }
    } else submit();
  };

  const rows = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return (providers ?? []).filter((p) => !p.connected && (!q || p.id.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)));
  });
  const statusText = (p: OpenCodeProvider) => t(p.source === "env" ? "settings.opencode.providers.statusEnv" : p.source === "config" ? "settings.opencode.providers.statusConfig" : p.source === "api" ? "settings.opencode.providers.statusApi" : "settings.opencode.providers.statusConnected");
  const err = (field: string) => (fail?.field === field && fail.text) || "";
  const errProps = (field: string, id: string) => (err(field) ? { "aria-invalid": true, "aria-describedby": id } : {});
</script>

{#snippet head(name: string)}
  <div class="flex flex-wrap items-center gap-2">
    <h5 bind:this={heading} tabindex="-1" class="min-w-0 flex-1 font-medium text-sm outline-none">{t("settings.opencode.providers.connectTo", { name })}</h5>
    <Button type="button" variant="ghost" size="sm" onclick={back} class="max-md:h-11">{t("settings.opencode.providers.back")}</Button>
  </div>
{/snippet}

{#if status && active}
  <div bind:this={root} class="flex flex-col border-t py-2" data-testid="settings-opencode-providers">
    <h4 tabindex="-1" class="pb-1 font-medium text-[13px] text-muted-foreground outline-none">{t("settings.opencode.providers.title")}</h4>
    {#if note}
      <p role={note.error ? "alert" : "status"} class={`pb-1 text-sm ${note.error ? "text-destructive" : ""}`} data-testid="settings-opencode-providers-message">{note.text}</p>
    {/if}
    {#if loading}
      <p role="status" class="flex items-center gap-2 text-muted-foreground text-sm" data-testid="settings-opencode-providers-loading">
        <LoaderCircleIcon class="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        {t("settings.opencode.providers.loading")}
      </p>
    {/if}
    {#if !providers && !loading && status.state === "stopped" && !loadError}
      <div class="flex flex-wrap items-center gap-2">
        <p class="min-w-0 flex-1 text-sm text-muted-foreground">{t("settings.opencode.providers.notRunning")}</p>
        <Button variant="secondary" size="sm" onclick={() => void load()} class="max-md:h-11" data-testid="settings-opencode-providers-load">{t("settings.opencode.providers.show")}</Button>
      </div>
    {/if}
    {#if loadError}
      <div class="flex flex-wrap items-center gap-2">
        <p role="alert" class="min-w-0 flex-1 text-destructive text-sm">{loadError}</p>
        <Button variant="secondary" size="sm" onclick={() => void load()} class="max-md:h-11" data-testid="settings-opencode-providers-load">{t("settings.opencode.providers.retry")}</Button>
      </div>
    {/if}
    {#if providers && !provider}
      {#each connected as p (p.id)}
        <div class="flex flex-wrap items-center gap-2 py-1" data-testid="settings-opencode-provider-row" data-provider-id={p.id} data-connected="true">
          <span class="min-w-0 flex-1 break-words text-sm">{p.name}</span>
          <span class="text-muted-foreground text-xs" data-testid="settings-opencode-provider-status">{statusText(p)}</span>
          {#if p.source === "api" || p.source === "custom"}
            <Button variant="outline" size="sm" onclick={() => (logout = p)} class="max-md:h-11" data-testid="settings-opencode-logout" data-provider-id={p.id}>{t("settings.opencode.providers.logout")}</Button>
          {/if}
        </div>
      {/each}
      {#if !connected.length}
        <div class="flex flex-wrap items-center gap-2 py-1">
          <p class="min-w-0 flex-1 text-sm text-muted-foreground" data-testid="settings-opencode-providers-empty">{t("settings.opencode.providers.empty")}</p>
          <Button variant="secondary" size="sm" onclick={() => search?.focus()} class="max-md:h-11" data-testid="settings-opencode-providers-connect">{t("settings.opencode.providers.connectAProvider")}</Button>
        </div>
      {/if}
      <label class="flex flex-col gap-1 pt-2">
        <span class="text-sm">{t("settings.opencode.providers.search")}</span>
        <input bind:this={search} bind:value={query} class={input} autocomplete="off" spellcheck={false} data-testid="settings-opencode-connect-search" />
      </label>
      <div class="mt-1 max-h-80 overflow-y-auto rounded-md border">
        {#each rows as p (p.id)}
          <button type="button" onclick={() => open(p)} class="flex min-h-8 w-full cursor-pointer items-center gap-2 px-2 py-1 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11" data-testid="settings-opencode-connect-row" data-provider-id={p.id}>
            <span class="min-w-0 flex-1 break-words">{p.name}</span>
            <span class="text-muted-foreground text-xs">{t("settings.opencode.providers.connect")}</span>
          </button>
        {/each}
        {#if !rows.length}<p class="px-2 py-2 text-muted-foreground text-sm">{t("settings.opencode.providers.noMatch")}</p>{/if}
      </div>
    {/if}
    {#if provider && !m}
      <div class="flex flex-col gap-2" data-testid="settings-opencode-connect-form">
        {@render head(provider.name)}
        <!-- OpenCode 2: no login method claude-ui can run; the daemon says where to connect it. -->
        <p class="select-text text-muted-foreground text-sm" data-testid="settings-opencode-unavailable">{provider.unavailable}</p>
      </div>
    {/if}
    {#if provider && m}
      <form class="flex flex-col gap-2" novalidate {onsubmit} data-testid="settings-opencode-connect-form">
        {@render head(provider.name)}
        {#if phase.kind !== "oauth" && provider.methods.length > 1}
          <fieldset class="flex flex-col gap-1">
            <legend class="pb-1 text-sm">{t("settings.opencode.providers.method")}</legend>
            {#each provider.methods as x, i (i)}
              <label class="flex min-h-8 items-center gap-2 text-sm max-md:min-h-11">
                <input type="radio" name="opencode-method" checked={i === method} onchange={() => pick(i)} disabled={phase.kind === "busy"} data-testid="settings-opencode-method" />
                {x.label}
              </label>
            {/each}
          </fieldset>
        {/if}
        {#if phase.kind !== "oauth"}
          {#each vis as p (p.key)}
            <label class="flex flex-col gap-1">
              <span class="text-sm">{p.message}</span>
              {#if p.type === "select"}
                <select value={values[p.key] ?? ""} onchange={(e) => (values = { ...values, [p.key]: e.currentTarget.value })} class={input} data-testid={`settings-opencode-prompt-${p.key}`}>
                  {#each p.options as o (o.value)}
                    <option value={o.value}>{o.label}</option>
                  {/each}
                </select>
              {:else}
                <input value={values[p.key] ?? ""} oninput={(e) => (values = { ...values, [p.key]: e.currentTarget.value })} placeholder={p.placeholder} class={input} autocomplete="off" {...errProps(p.key, `opencode-prompt-${p.key}-error`)} data-testid={`settings-opencode-prompt-${p.key}`} />
              {/if}
              {#if err(p.key)}
                <span id={`opencode-prompt-${p.key}-error`} role="alert" class="text-destructive text-xs">{err(p.key)}</span>
              {/if}
            </label>
          {/each}
        {/if}
        {#if m.type === "api"}
          <label class="flex flex-col gap-1">
            <span class="text-sm">{t("settings.opencode.providers.apiKey")}</span>
            <input
              type="password"
              value={key}
              oninput={(e) => ((key = e.currentTarget.value), fail?.field === "key" && (fail = undefined))}
              onblur={() => (fail = keyError() ?? (fail?.field === "key" ? undefined : fail))}
              autocomplete="off"
              spellcheck={false}
              disabled={phase.kind === "busy"}
              class={input}
              {...errProps("key", "opencode-key-error")}
              data-testid="settings-opencode-key"
            />
            {#if err("key")}
              <span id="opencode-key-error" role="alert" class="text-destructive text-xs" data-testid="settings-opencode-key-error">{err("key")}</span>
            {:else}
              <span class="text-muted-foreground text-xs">{t("settings.opencode.providers.keyHint")}</span>
            {/if}
          </label>
        {/if}
        {#if phase.kind === "oauth" && !phase.unsafe}
          <div class="flex flex-col gap-2">
            <p class="select-text whitespace-pre-wrap break-words text-sm">{phase.start.instructions}</p>
            {#if phase.start.mode === "auto"}
              <p role="status" class="flex items-center gap-2 text-muted-foreground text-sm" data-testid="settings-opencode-oauth-wait">
                <LoaderCircleIcon class="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                {t("settings.opencode.providers.waiting")}
              </p>
            {:else}
              <label class="flex flex-col gap-1">
                <span class="text-sm">{t("settings.opencode.providers.code")}</span>
                <input {@attach focusOnMount} bind:value={code} autocomplete="off" spellcheck={false} class={input} {...errProps("code", "opencode-code-error")} data-testid="settings-opencode-oauth-code" />
                {#if err("code")}
                  <span id="opencode-code-error" role="alert" class="text-destructive text-xs">{err("code")}</span>
                {/if}
              </label>
            {/if}
            <a href={phase.start.url} target="_blank" rel="noopener noreferrer" class="text-sm underline max-md:inline-flex max-md:min-h-11 max-md:items-center">{t("settings.opencode.providers.again")}</a>
          </div>
        {/if}
        {#if phase.kind === "oauth" && phase.unsafe}<p class="select-text break-all text-sm">{phase.start.url}</p>{/if}
        {#if fail && !fail.field}
          <p role="alert" class="text-destructive text-sm" data-testid="settings-opencode-login-error">{fail.text}</p>
        {/if}
        <div class="flex flex-wrap gap-2">
          {#if phase.kind === "oauth"}
            {#if phase.start.mode === "code" && !phase.unsafe}
              <Button type="submit" size="sm" class="max-md:h-11" data-testid="settings-opencode-login-submit">{t("settings.opencode.providers.submit")}</Button>
            {/if}
            <Button type="button" variant="outline" size="sm" onclick={cancel} class="max-md:h-11" data-testid="settings-opencode-login-cancel">{t("sidebar.cancel")}</Button>
          {:else}
            <Button type="submit" size="sm" disabled={phase.kind === "busy"} aria-busy={phase.kind === "busy"} class="max-md:h-11" data-testid="settings-opencode-login-submit">
              {#if phase.kind === "busy"}<LoaderCircleIcon class="animate-spin motion-reduce:animate-none" aria-hidden="true" />{/if}
              {t("settings.opencode.providers.submit")}
            </Button>
          {/if}
        </div>
      </form>
    {/if}
    <ConfirmDialog
      open={!!logout}
      title={t("settings.opencode.providers.logoutTitle", { name: logout?.name ?? "" })}
      description={t("settings.opencode.providers.logoutBody", { name: logout?.name ?? "" })}
      confirm={t("settings.opencode.providers.logout")}
      destructive
      onConfirm={doLogout}
      onCancel={() => (logout = undefined)}
      testId="settings-opencode-logout"
    />
  </div>
{/if}
