<script lang="ts">
  // One terminal panel in its section (App.tsx 3908-3915, `terminalSection`), portaled into `host`. The host is read once: a host change would only move the element.
  import { untrack } from "svelte";
  import type { Client } from "@/files/terminal-panel.types.ts";
  import type { ConnectionStatus } from "@web/client.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { portal } from "./runes.svelte.ts";

  type TermProps = { run?: { command: string; n: number }; onRunStarted?: () => void; login?: boolean; onLoginStarted?: () => void; shown: boolean; quiet: boolean; ensure: boolean; onEnsured: () => void; newTick: number; focusReq: number; onEmpty: () => void; onTerminals?: (n: number) => void; onSend?: (text: string) => void };
  let { host, client, status, cwd, p, dock }: { host: Element; client: Client; status: ConnectionStatus; cwd: string; p: TermProps; dock: string } = $props();
</script>

<section class={p.shown || dock === "main" ? "flex min-h-0 flex-1 flex-col" : "hidden"} data-testid="terminal-panel" data-dock={dock} {@attach portal(() => untrack(() => host))}>
  {#await import("@/files/terminal-panel.svelte")}
    <p class="m-auto text-muted-foreground text-sm">{t("app.main.loadingTerminal")}</p>
  {:then m}
    {@const TerminalPanel = m.default}
    <TerminalPanel {client} {status} {cwd} {...p} />
  {/await}
</section>
