// Permission panel (replaces the prompt box) and its timeline marker (docs/spec.md "Permission bridge").
import { use, useState, type FormEvent, type ReactNode } from "react";
import type { PermissionUpdate } from "@claude-ui/protocol";
import { FileDiffIcon, ListTodoIcon, Maximize2Icon, PanelsTopLeftIcon, PencilIcon, ShieldAlertIcon, SquareIcon, TriangleAlertIcon } from "lucide-react";
import { MessageResponse } from "@/components/ai-elements/message";
import { Button } from "@/components/ui/button";
import { t as tr } from "./i18n.ts";
import { useT } from "./i18n-react.ts";
import type { PermissionRequest } from "./store.ts";
import { InputDiff } from "./tool-card.tsx";
import { ENGINE_NAME } from "./engine-tag.tsx";
import { PlanTabContext, SessionEngineContext, ViewerContext } from "./viewer-react.ts";

export type PermissionAnswer = {
  decision: "allow" | "allow_always" | "deny";
  ruleIndex?: number;
  message?: string;
  updatedInput?: Record<string, unknown>;
};

/** The input field the user may edit before accepting (docs/spec.md "Permission bridge" 4). */
const EDIT_FIELD: Record<string, string> = { Edit: "new_string", Write: "content" };

const proposed = (part: PermissionRequest) => {
  const v = (part.input as Record<string, unknown> | null)?.[EDIT_FIELD[part.tool]];
  return typeof v === "string" ? v : undefined;
};

/** The full input with the edited content, or undefined when unchanged (then Yes behaves as a normal Yes). */
export function editedInput(part: PermissionRequest, draft: string): Record<string, unknown> | undefined {
  const field = EDIT_FIELD[part.tool];
  const old = proposed(part);
  return old === undefined || draft === old ? undefined : { ...(part.input as Record<string, unknown>), [field]: draft };
}

/** A suggested rule as Claude Code writes it, e.g. `Bash(npm test:*)`. */
export function ruleLabel(s: PermissionUpdate): string {
  switch (s.type) {
    case "addRules":
    case "replaceRules":
    case "removeRules":
      return s.rules.map((r) => (r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName)).join(", ");
    case "addDirectories":
    case "removeDirectories":
      return s.directories.join(", ");
    case "setMode":
      return s.mode === "acceptEdits" ? tr("session.permission.rule.allEdits") : tr("session.permission.rule.mode", { mode: s.mode });
  }
}

const inputText = (input: unknown) => {
  const command = (input as { command?: unknown } | null)?.command;
  return typeof command === "string" ? command : JSON.stringify(input, null, 2);
};

/** ExitPlanMode's plan (markdown), shown with Claude Code's plan approval options. */
const planOf = (part: PermissionRequest) => {
  if (part.tool !== "ExitPlanMode") return undefined;
  // The daemon's `plan` is display data (the plan file folded as the Plan pane does: planOfCall); the CLI's input has none or a plan read before an Edit of the same message ran.
  const plan = part.plan || (part.input as { plan?: unknown } | null)?.plan;
  return typeof plan === "string" && plan ? plan : undefined;
};

/** Dock tray (OpenCode DockTray): actions right-aligned under the dock body. */
export const DOCK = "flex flex-col overflow-hidden rounded-xl border bg-card text-sm shadow-sm";
export const TRAY = "@container flex flex-wrap items-center justify-end gap-2 border-t bg-muted px-2 py-2 max-md:[&_button]:h-11 pointer-coarse:[&_button]:h-11";

/** OpenCode permission dock: header, hint, content, rule patterns; tray Deny · Allow always · Allow once. */
export function PermissionPanel({ part, onRespond, mode, onStop, tier }: { part: PermissionRequest; onRespond: (a: PermissionAnswer) => void; mode?: ReactNode; /** Stops the turn (Esc). The panel replaces the prompt box, so without it a phone could not (GH-165). */ onStop?: () => void; /** The Focus page (GH-159): a "high" request shows "High tier · always asks" and offers no Always allow; "low" words the rule line as what Always allow saves. Absent: the session's own panel. */ tier?: "low" | "high" }) {
  const t = useT();
  const [feedback, setFeedback] = useState("");
  const [draft, setDraft] = useState(() => proposed(part));
  const [editing, setEditing] = useState(false);
  const updatedInput = draft === undefined ? undefined : editedInput(part, draft);
  const plan = planOf(part);
  // Absent outside a session tab (the Focus page): no popup button there.
  const openViewer = use(ViewerContext);
  // Absent on the Focus page: no "Open in tab" there.
  const showPlan = use(PlanTabContext);
  const deny = (e: FormEvent) => {
    e.preventDefault();
    onRespond({ decision: "deny", message: feedback.trim() || undefined });
  };
  const always = part.suggestions.length > 0 && tier !== "high";
  // The session's Engine does the work: an OpenCode session's card names OpenCode (GH-1102).
  const engine = ENGINE_NAME[use(SessionEngineContext)];
  const noLabel = plan !== undefined ? t("session.permission.noKeepPlanningHint", { engine }) : t("session.permission.noHint", { engine });
  return (
    <form onSubmit={deny} className={`${DOCK} max-h-[60dvh]`} data-testid="permission-panel" data-part="permission-panel" aria-label={t("session.permission.label")}>
      {/* The body scrolls inside the bounded panel; the tray below stays in view (same as the question panel). */}
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain p-3">
        <div className="flex items-center gap-2">
          <p className="flex min-w-0 flex-1 items-center gap-2 font-medium">
            {plan !== undefined ? <ListTodoIcon className="size-4 shrink-0 text-muted-foreground" /> : <TriangleAlertIcon className="size-4 shrink-0 text-warning" />}
            {plan !== undefined ? t("session.permission.planTitle", { engine }) : t("session.permission.title")}
          </p>
          {plan && showPlan && (
            <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 pointer-coarse:size-11" aria-label={t("session.permission.openPlanTab")} title={t("session.permission.openTab")} data-testid="plan-open-tab" onClick={() => showPlan()}>
              <PanelsTopLeftIcon aria-hidden className="size-4" />
            </Button>
          )}
          {plan && openViewer && (
            <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 pointer-coarse:size-11" aria-label={t("session.permission.openPlanPopup")} title={t("session.permission.openPopup")} data-testid="plan-open" onClick={(e) => openViewer({ kind: "plan", plan }, e.currentTarget)}>
              <Maximize2Icon aria-hidden className="size-4" />
            </Button>
          )}
          {onStop && (
            <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 pointer-coarse:size-11" aria-label={t("session.permission.stop")} title={t("session.permission.stopEsc")} data-testid="permission-stop" onClick={onStop}>
              <SquareIcon aria-hidden className="size-3 fill-current" />
            </Button>
          )}
        </div>
        {plan === undefined && <p className="text-muted-foreground">{part.title ?? t("session.permission.wantsTool", { engine, tool: part.tool })}</p>}
        {tier === "high" && (
          <p className="flex w-fit items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 text-xs" data-testid="permission-high-tier">
            <ShieldAlertIcon className="size-3.5 shrink-0 text-warning" aria-hidden />
            {t("session.permission.highTier")}
          </p>
        )}
        {plan !== undefined ? (
          <div className="max-h-80 overflow-auto rounded-md bg-muted p-3" data-testid="plan">
            <MessageResponse>{plan}</MessageResponse>
          </div>
        ) : draft === undefined ? (
          <pre className="max-h-48 overflow-auto rounded-md bg-muted p-2 font-mono text-xs">{inputText(part.input)}</pre>
        ) : (
          <>
            {/* One view of the content at a time (GH-86): the diff, or on "Edit content" the editable text. */}
            {editing ? (
              <textarea
                className="max-h-64 min-h-40 rounded-md border bg-transparent p-2 font-mono text-xs pointer-coarse:text-base"
                aria-label={t("session.permission.proposed")}
                spellCheck={false}
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            ) : (
              <div className="max-h-64 overflow-auto">
                <InputDiff tool={part.tool} input={updatedInput ?? part.input} />
              </div>
            )}
            {!part.noEdit && (
              <Button type="button" variant="ghost" size="sm" className="self-end max-md:h-11 pointer-coarse:h-11" aria-pressed={editing} onClick={() => setEditing(!editing)}>
                {editing ? <FileDiffIcon /> : <PencilIcon />}
                {editing ? t("session.permission.showDiff") : t("session.permission.editContent")}
              </Button>
            )}
          </>
        )}
        {/* Like Claude Code: "Allow always" applies every SDK suggestion (e.g. the Bash rule plus its directory). */}
        {plan === undefined && always && (
          <p className="text-muted-foreground text-xs" data-testid="permission-rules">
            {tier ? t("session.permission.alwaysSaves") : t("session.permission.alwaysRule")} <code className="font-mono">{part.suggestions.map(ruleLabel).join(", ")}</code>
          </p>
        )}
        <input
          className="min-w-0 rounded-md border bg-transparent px-2 py-1.5 pointer-coarse:text-base"
          placeholder={noLabel}
          aria-label={noLabel}
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
        />
      </div>
      <div className={TRAY}>
        {/* Changing the mode does not answer the request (GH-145). */}
        {mode && <span className="mr-auto min-w-0">{mode}</span>}
        {/* One group: on a narrow tray the answer buttons wrap together, below the picker. */}
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          <Button type="submit" variant="ghost" className="max-md:h-11 pointer-coarse:h-11">
            {plan !== undefined ? t("session.permission.keepPlanning") : t("session.permission.deny")}
          </Button>
          {always && (
            <Button type="button" variant="outline" className="max-md:h-11 pointer-coarse:h-11" onClick={() => onRespond({ decision: "allow_always", updatedInput })}>
              {plan !== undefined ? t("session.permission.autoAccept") : t("session.permission.allowAlways")}
            </Button>
          )}
          <Button type="button" className="max-md:h-11 pointer-coarse:h-11" onClick={() => onRespond({ decision: "allow", updatedInput })}>
            {plan !== undefined ? t("session.permission.manualApprove") : t("session.permission.allowOnce")}
          </Button>
        </div>
      </div>
    </form>
  );
}
