<script lang="ts">
  import { OPENCODE_MIN, OPENCODE2_MIN, type OpenCodeStatus, type Settings, type SettingsPatch } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import { isImeKey } from "@web/ime.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import OpenCodeProviders from "./opencode-providers.svelte";

  type Props = {
    opencode: Settings["opencode"];
    saving: boolean;
    /** `quiet`: a refusal throws and is not shown in the dialog banner (the caller shows it). */
    save: (patch: SettingsPatch, field?: string, rethrow?: boolean, quiet?: boolean) => Promise<void>;
    request: <T>(m: Request) => Promise<T>;
    /** The provider set changed (login, logout): model lists of OpenCode are stale. */
    onProviders?: () => void;
  };
  let { opencode, saving, save, request, onProviders }: Props = $props();

  let draft = $state<string>();
  // The daemon alone judges the path (its platform decides what is absolute): its refusal shows under the field.
  let invalid = $state<string>();
  // The Auto mode classifier model: same pattern (an older daemon has no such setting).
  let autoDraft = $state<string>();
  let autoInvalid = $state<string>();
  const autoModel = $derived(opencode.autoModel ?? "");
  let status = $state<OpenCodeStatus>();
  let failed = $state<string>();
  const check = () =>
    request<OpenCodeStatus>({ type: "opencode.status" }).then(
      (s) => ((status = s), (failed = undefined)),
      (e: Error) => (failed = e.message),
    );
  // Also after a save from another client or tab.
  // Keyed by the path string (a $derived only notifies on a change of the value): every settings update replaces the `opencode` object.
  const path = $derived(opencode.path);
  $effect(() => {
    void path;
    void check();
  });
  let restarting = $state(false);
  // The daemon broadcasts opencode.providersChanged after the restart: the model lists reload from there.
  const restart = () => {
    restarting = true;
    return request({ type: "opencode.restart" })
      .then(check, (e: Error) => (failed = e.message))
      .finally(() => (restarting = false));
  };

  const commit = () => {
    if (draft === undefined) return;
    const v = draft.trim();
    invalid = undefined;
    if (v === opencode.path) return (draft = undefined);
    save({ opencode: { path: v } }, undefined, true, true).then(
      () => ((draft = undefined), check()),
      (e: Error) => (invalid = e.message),
    );
  };
  const commitAuto = () => {
    if (autoDraft === undefined) return;
    const v = autoDraft.trim();
    autoInvalid = undefined;
    if (v === autoModel) return (autoDraft = undefined);
    save({ opencode: { autoModel: v } }, undefined, true, true).then(
      () => (autoDraft = undefined),
      (e: Error) => (autoInvalid = e.message),
    );
  };
  const text = $derived(
    failed ??
      (!status
        ? t("settings.engine.checking", { engine: "OpenCode" })
        : status.state === "missing"
          ? t("settings.engine.missing")
          : status.state === "old"
            ? t("settings.engine.old", { version: status.version ?? "?", min: status.major === 2 ? OPENCODE2_MIN : OPENCODE_MIN })
            : status.state === "failed"
              ? (status.message ?? t("settings.engine.failed", { engine: "OpenCode" }))
              : t(status.state === "running" ? "settings.engine.running" : "settings.engine.stopped", { engine: "OpenCode", version: status.version ?? "?" })),
  );
</script>

<section aria-labelledby="settings-opencode" class="flex flex-col" data-testid="settings-opencode">
  <h3 id="settings-opencode" class="pb-1 font-medium text-[13px] text-muted-foreground">OpenCode</h3>
  <label class="flex flex-col gap-1 border-t py-2">
    <span class="text-sm">{t("settings.engine.path.label", { engine: "OpenCode" })}</span>
    <input
      value={draft ?? opencode.path}
      oninput={(e) => ((draft = e.currentTarget.value), (invalid = undefined))}
      onblur={commit}
      onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && (e.preventDefault(), e.currentTarget.blur())}
      disabled={saving}
      aria-invalid={!!invalid}
      aria-describedby="settings-opencode-path-hint settings-opencode-path-error"
      class="h-8 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
      data-testid="settings-opencode-path"
    />
    <span id="settings-opencode-path-hint" class="text-muted-foreground text-xs">{t("settings.engine.path.hint", { binary: "opencode" })}</span>
    {#if invalid}
      <span id="settings-opencode-path-error" role="alert" class="text-destructive text-xs" data-testid="settings-opencode-path-error">{invalid}</span>
    {/if}
  </label>
  <label class="flex flex-col gap-1 border-t py-2">
    <span class="text-sm">{t("settings.opencode.autoModel.label")}</span>
    <input
      value={autoDraft ?? autoModel}
      oninput={(e) => ((autoDraft = e.currentTarget.value), (autoInvalid = undefined))}
      onblur={commitAuto}
      onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && (e.preventDefault(), e.currentTarget.blur())}
      disabled={saving}
      placeholder={t("settings.opencode.autoModel.placeholder")}
      aria-invalid={!!autoInvalid}
      aria-describedby="settings-opencode-auto-model-hint settings-opencode-auto-model-error"
      class="h-8 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
      data-testid="settings-opencode-auto-model"
    />
    <span id="settings-opencode-auto-model-hint" class="text-muted-foreground text-xs">{t("settings.opencode.autoModel.hint")}</span>
    {#if autoInvalid}
      <span id="settings-opencode-auto-model-error" role="alert" class="text-destructive text-xs" data-testid="settings-opencode-auto-model-error">{autoInvalid}</span>
    {/if}
  </label>
  <div class="flex flex-wrap items-center gap-2 border-t py-2">
    <p class="min-w-0 flex-1 text-sm" role="status" data-testid="settings-opencode-status">{text}</p>
    <Button variant="secondary" size="sm" onclick={() => void check()} class="max-md:h-11" data-testid="settings-opencode-check">{t("settings.engine.check")}</Button>
    <Button variant="secondary" size="sm" onclick={() => void restart()} disabled={restarting} class="max-md:h-11" data-testid="settings-opencode-restart">{t("settings.opencode.restart")}</Button>
  </div>
  <OpenCodeProviders {status} {request} onProviders={onProviders ?? (() => {})} onLoaded={() => void check()} />
</section>
