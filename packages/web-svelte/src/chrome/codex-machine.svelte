<script lang="ts">
  // The Codex of one machine: the state of the program and its login. One instance per machine (`{#key}`), so nothing typed or shown for one is left for another.
  import { LOCAL_SIDE, type CodexAccountResult, type CodexStatus } from "@claude-ui/protocol";
  import { untrack } from "svelte";
  import type { Request } from "@web/client.ts";
  import { ENGINE_NAME } from "@web/engine-name.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import CodexAccount from "./codex-account.svelte";

  type Props = {
    side: string;
    /** The name of the machine, for a Side. */
    name: string;
    /** The binary path of this computer: another one is another program. */
    path: string;
    account?: CodexAccountResult;
    /** The machine does not answer now: nothing is asked of it. */
    away?: boolean;
    request: <T>(m: Request) => Promise<T>;
  };
  let { side, name, path, account, away = false, request }: Props = $props();

  // Fixed: a late answer or click never goes to another machine.
  const at = untrack(() => side);
  const send = untrack(() => request);
  const here = at === LOCAL_SIDE;
  const ask = <T,>(m: Request) => send<T>(here ? m : { ...m, side: at });

  let status = $state<CodexStatus>();
  let failed = $state<string>();
  const check = () =>
    ask<CodexStatus>({ type: "codex.status" }).then(
      (s) => ((status = s), (failed = undefined)),
      (e: Error) => (failed = e.message),
    );
  // Also after a save from another client or tab.
  const program = $derived(path);
  $effect(() => {
    void program;
    if (!away) void check();
  });
  const NAME = ENGINE_NAME.codex;
  // `old` and `failed`: the daemon's message names the versions and the way out.
  const text = $derived(
    failed ??
      (!status
        ? t("settings.engine.checking", { engine: NAME })
        : status.state === "running" || status.state === "stopped"
          ? t(`settings.engine.${status.state}`, { engine: NAME, version: status.version ?? "?" })
          : status.state === "missing"
            ? here
              ? t("settings.engine.missing")
              : status.path
                ? (status.message ?? t("settings.codex.missingSide", { name }))
                : t("settings.codex.missingSide", { name })
            : (status.message ?? t("settings.engine.failed", { engine: NAME }))),
  );
</script>

<div class="flex flex-wrap items-center gap-2 border-t py-2">
  <p class="min-w-0 flex-1 break-words text-sm" role="status" data-testid="settings-codex-status">{text}</p>
  <Button variant="secondary" size="sm" onclick={() => void check()} class="max-md:h-11" data-testid="settings-codex-check">{t("settings.engine.check")}</Button>
</div>
{#if status && ["running", "stopped", "failed"].includes(status.state)}
  <CodexAccount request={ask} remote={!here} running={status.state === "running"} pushed={account} onChanged={() => void check()} />
{/if}
