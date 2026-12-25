<script lang="ts">
  import type { SettingsResult } from "@claude-ui/protocol";
  import type { Request, RequestError } from "@web/client.ts";
  import { isImeKey } from "@web/ime.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  /** GH-1355: the command the launcher shortcut starts claude-ui with. */
  type Props = {
    command: string;
    saving: boolean;
    request: <T>(m: Request) => Promise<T>;
    onResult: (r: SettingsResult) => void;
    /** A failure that is not about the typed value (network, older daemon). */
    onError: (message: string) => void;
    /** The browser is not on the daemon machine: the daemon refuses a change (`not_local`). */
    readOnly?: boolean;
  };
  let { command, saving, request, onResult, onError, readOnly }: Props = $props();

  const ID = "settings-launcher-command";
  let draft = $state<string>();
  let busy = $state(false);
  let bad = $state<string>();

  const commit = async () => {
    const v = draft?.trim();
    if (v === undefined || busy) return;
    if (v === command) return void (draft = undefined);
    busy = true;
    try {
      onResult(await request<SettingsResult>({ type: "settings.set", patch: { launcher: { command: v } } }));
      bad = draft = undefined;
    } catch (e) {
      const { code, message } = e as RequestError;
      // `shortcut_failed`: the value is saved, the shortcut is not.
      if (code === "bad_settings" || code === "shortcut_failed") bad = message;
      else if (code === "not_local") bad = t("settings.launcher.command.notLocal");
      else onError(message);
    } finally {
      busy = false;
    }
  };
  // An <input> drops line breaks silently, which would join two commands.
  const onpaste = (e: ClipboardEvent) => {
    if (!/[\r\n]/.test(e.clipboardData?.getData("text").trim() ?? "")) return;
    e.preventDefault();
    bad = t("settings.launcher.command.oneLine");
  };
</script>

<label class="flex shrink-0 flex-col gap-1 border-t py-2">
  <span class="text-sm">{t("settings.launcher.command.label")}</span>
  <input
    type="text"
    value={draft ?? command}
    placeholder="claude-ui"
    oninput={(e) => ((draft = e.currentTarget.value), (bad = undefined))}
    {onpaste}
    onblur={() => void commit()}
    onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && (e.preventDefault(), e.currentTarget.blur())}
    disabled={saving || busy || readOnly}
    spellcheck={false}
    autocapitalize="off"
    autocorrect="off"
    autocomplete="off"
    aria-invalid={bad ? true : undefined}
    aria-describedby={bad ? `${ID}-hint ${ID}-error` : `${ID}-hint`}
    class="h-8 w-full min-w-0 rounded-md border bg-background px-2 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:text-base"
    data-testid={ID}
  />
  <span id={`${ID}-hint`} class="text-muted-foreground text-xs" data-testid={`${ID}-hint`}>{t("settings.launcher.command.hint")}</span>
  {#if readOnly}
    <span class="text-muted-foreground text-xs" data-testid={`${ID}-readonly`}>{t("settings.launcher.command.readOnly")}</span>
  {/if}
  {#if bad}
    <span id={`${ID}-error`} role="alert" class="text-destructive text-xs" data-testid={`${ID}-error`}>{bad}</span>
  {/if}
</label>
