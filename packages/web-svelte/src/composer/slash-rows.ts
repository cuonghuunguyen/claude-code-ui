// The slash rows the web app runs itself in a session or the New session tab: App commands, or the rows of a daemon before them.
import type { EngineCapabilities, ModelInfo, PermissionMode } from "@claude-ui/protocol";
import { appRows, legacyRows, type CommandRow } from "@web/commands.ts";
import type { SessionView } from "@web/store.ts";
import { effortOptions } from "@web/toolbar-options.ts";

export type SlashRowsOf = {
  caps: EngineCapabilities;
  models: ModelInfo[];
  model: string;
  modes: PermissionMode[];
  /** User messages of the loaded transcript. */
  prompts: number;
  thinking: boolean;
  timestamps: boolean;
  /** None: the New session tab. */
  view?: SessionView;
};

export function slashRows({ caps, models, model, modes, prompts, thinking, timestamps, view }: SlashRowsOf): CommandRow[] {
  const ctx = {
    variants: effortOptions(models, model, caps).length > 0,
    agents: !!caps.agents,
    share: !!caps.share,
    prompts,
    empty: !view || (view.order.length === 0 && !view.older),
    thinking,
    timestamps,
  };
  if (!caps.appCommands) return view ? legacyRows(caps, ctx) : [];
  return appRows(caps.appCommands, {
    ...ctx,
    session: !!view,
    planMode: modes.includes("plan"),
    // With a plan meter the header says why there is nothing to show; without one /usage is the context meter.
    canUsage: !!caps.planMeter || !!view?.contextUsage,
    canContext: !!view?.contextUsage,
    forkAt: !!caps.forkAt,
    forkSession: !!caps.forkSession,
    running: view?.state === "running" || view?.state === "needs_input",
  });
}
