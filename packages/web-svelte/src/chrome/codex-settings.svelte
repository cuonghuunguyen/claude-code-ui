<script lang="ts">
  import { type CodexAccountResult, type CodexStatus, type Settings, type SettingsPatch } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import { ENGINE_NAME } from "@web/engine-name.ts";
  import { isImeKey } from "@web/ime.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import CodexAccount from "./codex-account.svelte";

  type Props = {
    codex: Settings["codex"];
    /** The last push about the login. */
    account?: CodexAccountResult;
    saving: boolean;
    /** `quiet`: a refusal throws and is not shown in the dialog banner (the caller shows it). */
    save: (patch: SettingsPatch, field?: string, rethrow?: boolean, quiet?: boolean) => Promise<void>;
    request: <T>(m: Request) => Promise<T>;
  };
  let { codex, account, saving, save, request }: Props = $props();

  let draft = $state<string>();
  // The daemon alone judges the path: its refusal shows under the field.
  let invalid = $state<string>();
  let status = $state<CodexStatus>();
  let failed = $state<string>();
  const check = () =>
    request<CodexStatus>({ type: "codex.status" }).then(
      (s) => ((status = s), (failed = undefined)),
      (e: Error) => (failed = e.message),
    );
  // Also after a save from another client or tab.
  const path = $derived(codex.path);
  $effect(() => {
    void path;
    void check();
  });

  const commit = () => {
    if (draft === undefined) return;
    const v = draft.trim();
    invalid = undefined;
    if (v === codex.path) return (draft = undefined);
    save({ codex: { path: v } }, undefined, true, true).then(
      () => ((draft = undefined), check()),
      (e: Error) => (invalid = e.message),
    );
  };
  const NAME = ENGINE_NAME.codex;
  // `old` and `failed`: the daemon's message names the versions and the way out.
  const text = $derived(
    failed ??
      (!status
        ? t("settings.engine.checking", { engine: NAME })
        : status.state === "running" || status.state === "stopped"
          ? t(`settings.engine.${status.state}`, { engine: NAME, version: status.version ?? "?" })
          : status.state === "missing"
            ? t("settings.engine.missing")
            : (status.message ?? t("settings.engine.failed", { engine: NAME }))),
  );
</script>

<section aria-labelledby="settings-codex" class="flex flex-col" data-testid="settings-codex">
  <h3 id="settings-codex" class="pb-1 font-medium text-[13px] text-muted-foreground">{NAME}</h3>
  <p class="border-t py-2 text-muted-foreground text-xs">{t("settings.codex.experimental")}</p>
  <label class="flex flex-col gap-1 border-t py-2">
    <span class="text-sm">{t("settings.engine.path.label", { engine: NAME })}</span>
    <input
      value={draft ?? codex.path}
      oninput={(e) => ((draft = e.currentTarget.value), (invalid = undefined))}
      onblur={commit}
      onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && (e.preventDefault(), e.currentTarget.blur())}
      disabled={saving}
      aria-invalid={!!invalid}
      aria-describedby="settings-codex-path-hint settings-codex-path-error"
      class="h-8 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
      data-testid="settings-codex-path"
    />
    <span id="settings-codex-path-hint" class="text-muted-foreground text-xs">{t("settings.engine.path.hint", { binary: "codex" })}</span>
    {#if invalid}
      <span id="settings-codex-path-error" role="alert" class="text-destructive text-xs" data-testid="settings-codex-path-error">{invalid}</span>
    {/if}
  </label>
  <div class="flex flex-wrap items-center gap-2 border-t py-2">
    <p class="min-w-0 flex-1 break-words text-sm" role="status" data-testid="settings-codex-status">{text}</p>
    <Button variant="secondary" size="sm" onclick={() => void check()} class="max-md:h-11" data-testid="settings-codex-check">{t("settings.engine.check")}</Button>
  </div>
  {#if status && ["running", "stopped", "failed"].includes(status.state)}
    <CodexAccount {request} pushed={account} onChanged={() => void check()} />
  {/if}
</section>
