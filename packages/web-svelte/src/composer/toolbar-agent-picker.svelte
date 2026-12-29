<script lang="ts">
  import type { AgentInfo } from "@claude-ui/protocol";
  import BotIcon from "@lucide/svelte/icons/bot";
  import { agentLabel } from "@web/toolbar-logic.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import Chooser from "./toolbar-chooser.svelte";

  /** Agent chooser (Engines with `agents`, OpenCode): the primary agents the session can run as. Shift+Tab cycles them in the prompt box.
   *  The chooser shows the current agent while the list is unknown or failed to load; a failed list adds a "Retry" entry (never no chooser). */
  interface Props {
    agent: string;
    agents: AgentInfo[];
    onAgent: (agent: string) => void;
    /** Given when the list failed to load: a "Retry" entry asks again. */
    onRetry?: () => void;
    class?: string;
    disabled?: boolean;
    shortcut?: boolean;
    /** `/agents` (GH-1310): each new number opens the chooser. */
    openSeq?: number;
    /** Where the focus goes when a popup a slash command opened closes (default: its trigger). */
    returnFocus?: () => HTMLElement | null;
  }

  const RETRY = "\0retry";
  let { agent, agents, onAgent, onRetry, class: className = "shrink-0", disabled, shortcut = true, openSeq, returnFocus }: Props = $props();
  const all = $derived<{ name: string; description?: string }[]>(agents.some((a) => a.name === agent) ? agents : [{ name: agent }, ...agents]);
  const items = $derived([...all.map((a) => ({ value: a.name, label: agentLabel(a.name), description: a.description })), ...(onRetry ? [{ value: RETRY, label: t("app.toolbar.agentRetry") }] : [])]);
</script>

<Chooser
  label={shortcut ? t("app.toolbar.agentKey") : t("app.toolbar.agent")}
  testId="agent-select"
  value={agent}
  onChange={(v) => (v === RETRY ? onRetry?.() : onAgent(v))}
  icon={BotIcon}
  {items}
  class={className}
  {disabled}
  {openSeq}
  {returnFocus}
/>
