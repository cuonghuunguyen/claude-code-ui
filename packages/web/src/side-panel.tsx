// The panel of a WSL distro or Docker container that is not ready (Open project): the read-only check result, the one action
// (Install, Update, Reinstall) and the progress or the failure of that action. It never starts anything by
// itself: the owner calls onRun when a button is pressed (docs/spec.md "Sides").
import { useEffect, useRef, useState } from "react";
import { CheckIcon, LoaderCircleIcon, MinusIcon, TriangleAlertIcon } from "lucide-react";
import type { SideInfo } from "@claude-ui/protocol";
import { Button } from "@/components/ui/button";
import { t } from "./i18n.ts";
import { useT } from "./i18n-react.ts";
import { ContainerNeeds } from "./container-needs.tsx";
import { MessageDetails, splitMessage } from "./sides.tsx";

import { actionOf, fixText, phaseText, rowsOf, verdictText, type PanelState, type RunMode } from "./side-panel-logic.ts";

export { actionOf };
export type { PanelState, RunMode };

function Elapsed() {
  const [s, setS] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setS((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  // Hidden from screen readers: a tick every second would be read out again and again.
  return (
    <span data-testid="side-elapsed" aria-hidden="true">
      {s} s
    </span>
  );
}

export function SidePanel({
  side,
  state,
  onRun,
  onCheck,
  onUpdateRemote,
}: {
  side: SideInfo;
  state: PanelState;
  onRun: (mode: RunMode) => void;
  onCheck: () => void;
  /** `side.updateRemote`: the Hub there is older and cannot work with this one (ADR 0009). */
  onUpdateRemote?: () => void;
}) {
  const t = useT();
  const { label } = side;
  const primaryRef = useRef<HTMLButtonElement>(null);
  const region = useRef<HTMLDivElement>(null);
  // The Hub there cannot work with this one: its row says both versions and the way out; Reinstall here cannot fix it.
  const mismatch = side.state === "error" ? side.mismatch : undefined;
  const error = mismatch ? (side.message ?? state.error) : state.error ?? (side.state === "error" ? (side.message ?? t("app.sidePanel.notRunning", { side: label })) : side.state === "off" ? side.message : undefined);
  // Retry sends the mode that failed. An error the dialog did not cause (a stopped container) only starts what is installed.
  const failed = state.failed;
  const inProgress = !!state.busy || side.state === "starting";
  const mode = state.busy?.mode ?? "needed";
  const phase = side.phase ?? (state.check?.verdict === "starting" ? state.check.phase : undefined) ?? (mode === "never" ? "starting" : "installing");
  const docker = side.id.startsWith("docker:");
  const kindNoun = docker ? "container" : side.id.startsWith("ssh:") ? "host" : "distro";
  const noun = t(`app.sidePanel.noun.${kindNoun}`);
  // Installing from the bundle only unpacks; npm (WSL, or a Docker fallback) can take minutes.
  // An install first looks at the container or distro (which install, which parts): no phase yet.
  // An update of the Hub there: the daemon's own text (it updates when nothing runs there).
  const progressText = side.state === "starting" && side.message ? side.message : !side.phase && mode !== "never" && state.check?.verdict !== "starting" ? t("app.sidePanel.preparing") : phase === "installing" && side.bundle ? t("app.sidePanel.unpacking", { noun }) : phaseText(phase, kindNoun === "host");
  // A failed run puts the focus on the primary button.
  useEffect(() => void (state.error && !state.checking && primaryRef.current?.focus()), [state.error]);
  // While it checks there is no button: the region keeps the focus (unless it is elsewhere in the dialog), and hands it to the primary button after.
  useEffect(() => {
    const a = document.activeElement;
    if (state.checking) {
      if (!a || a === document.body || a.getAttribute("role") === "dialog" || region.current?.contains(a)) region.current?.focus();
    } else if (a === region.current) primaryRef.current?.focus();
  }, [state.checking]);
  // The button that started a run goes away (a disabled button loses the focus): the region keeps it, unless it is elsewhere in the dialog.
  useEffect(() => {
    const a = document.activeElement;
    if (inProgress && (!a || a === document.body || a.getAttribute("role") === "dialog" || region.current?.contains(a))) region.current?.focus();
  }, [inProgress]);
  // An older hub: Check again goes away for the plain Install view, so the focus would fall to the body.
  useEffect(() => {
    const a = document.activeElement;
    if (state.legacy && (!a || a === document.body)) region.current?.focus();
  }, [state.legacy]);
  const btn = "max-md:h-11 max-md:w-full";
  const check = state.check;
  const action = check && !mismatch ? actionOf(check, failed !== undefined) : undefined;
  const updateThere = mismatch?.remoteOlder && onUpdateRemote;
  const fix = check && check.verdict !== "running" ? fixText(check, label) : undefined;
  const { summary, details } = error ? splitMessage(error) : { summary: "" };
  // At most one primary and one secondary button (none while it checks): the failed mode comes first, the other way out second.
  type Btn = { label: string; testId: string; onClick: () => void };
  const run = (label: string, m: RunMode, testId: string): Btn => ({ label, testId, onClick: () => onRun(m) });
  const retry = run(t("app.sidePanel.retry"), mismatch ? "never" : (failed ?? "never"), "side-retry");
  const again: Btn | undefined = state.legacy ? undefined : { label: t("app.sidePanel.checkAgain"), testId: "side-check-again", onClick: onCheck };
  const act = action && run(action.label, action.mode, "side-install");
  const legacyInstall = state.legacy ? run(t("app.sidePanel.install"), "plain", "side-install") : undefined;
  let primary: Btn | undefined;
  let secondary: Btn | undefined;
  if (updateThere) [primary, secondary] = [{ label: t("app.sidePanel.action.updateRemote"), testId: "side-update-remote", onClick: updateThere }, retry];
  else if (!error) [primary, secondary] = [act ?? legacyInstall, again];
  else if (legacyInstall) [primary, secondary] = [retry, legacyInstall];
  else if (action?.mode === "force") [primary, secondary] = [retry, failed === "force" ? undefined : act];
  else if (action) [primary, secondary] = [failed !== undefined ? run(t(check?.verdict === "update" ? "app.sidePanel.action.retryUpdate" : "app.sidePanel.action.retryInstall"), action.mode, "side-retry") : act, again];
  else [primary, secondary] = [retry, again];
  const shown = [primary, secondary].filter((b): b is Btn => !!b);
  return (
    <div
      ref={region}
      tabIndex={-1}
      className="flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto px-6 py-4 text-center text-sm outline-none max-md:px-4 *:first:mt-auto *:last:mb-auto"
      aria-busy={inProgress || !!state.checking}
      data-testid="side-status"
    >
      {error && !inProgress && (
        <>
          <p className="max-h-[min(12rem,40dvh)] w-full max-w-md shrink-0 select-text overflow-y-auto whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]" role="alert" data-testid="side-error">
            {summary}
          </p>
          {details && <MessageDetails details={details} testId="side-error-details" />}
        </>
      )}
      {state.checkError && !inProgress && (
        <p className="max-h-[min(8rem,30dvh)] w-full max-w-md shrink-0 select-text overflow-y-auto whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]" role="alert">
          {t("app.sidePanel.couldNotCheck", { side: label, error: state.checkError })}
        </p>
      )}
      {/* What is happening (checking, progress, an older hub). Errors are alerts of their own, outside this region. */}
      <div role="status" aria-live="polite" className="flex w-full max-w-md shrink-0 flex-col items-center gap-3 empty:hidden" data-testid="side-live">
        {inProgress ? (
          <p className="flex flex-wrap items-center justify-center gap-2 text-muted-foreground" data-testid="side-progress">
            <LoaderCircleIcon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
            {progressText}
            <Elapsed />
          </p>
        ) : null}
        {inProgress && side.nodeNote ? (
          <p className="text-muted-foreground [overflow-wrap:anywhere]" data-testid="side-node-note">
            {t("app.sidePanel.nodeNote", { noun, note: side.nodeNote })}
          </p>
        ) : null}
        {inProgress && side.fallback ? (
          <p className="text-muted-foreground [overflow-wrap:anywhere]" data-testid="side-fallback">
            {t("app.sidePanel.fallback", { noun, reason: side.fallback })}
          </p>
        ) : null}
        {!inProgress && (
          <>
            {state.checking && (
              <p className="flex items-center gap-2 text-muted-foreground">
                <LoaderCircleIcon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
                {t("app.sidePanel.checking", { side: label })}
              </p>
            )}
            {state.legacy && <p className="text-muted-foreground">{t("app.sidePanel.legacy", { side: label })}</p>}
          </>
        )}
      </div>
      {inProgress ? (
        <Button size="sm" disabled aria-busy="true" className={`shrink-0 ${btn}`} data-testid="side-install">
          {mode === "never" ? t("app.sidePanel.starting") : t("app.sidePanel.installing")}
        </Button>
      ) : (
        <>
          {check && !state.checking && (
            <div className="flex w-full max-w-md shrink-0 flex-col gap-2 text-left" data-testid="side-check">
              <ul className="flex flex-col gap-1">
                {rowsOf(check, kindNoun).map((r) => (
                  <li key={r.name} className="flex flex-wrap items-baseline gap-x-2 [overflow-wrap:anywhere]" data-testid="side-check-row" data-status={r.status}>
                    {r.status === "ok" ? <CheckIcon className="size-4 shrink-0 self-center text-success" aria-hidden /> : r.status === "missing" ? <TriangleAlertIcon className="size-4 shrink-0 self-center text-destructive" aria-hidden /> : <MinusIcon className="size-4 shrink-0 self-center text-faint" aria-hidden />}
                    <span className="font-medium">{r.name}</span>
                    <span className="text-muted-foreground">{r.value}</span>
                  </li>
                ))}
              </ul>
              <div role="status" aria-live="polite" className="flex flex-col gap-2">
                <p className="font-medium">{verdictText(check.verdict, label, check.facts.hub)}</p>
                {fix && <p className="select-text text-muted-foreground [overflow-wrap:anywhere]">{fix}</p>}
                {check.facts.install?.method === "npm" && check.verdict !== "installed" && check.verdict !== "running" && !fix?.includes("installs with npm") && (
                  <p className="select-text text-muted-foreground [overflow-wrap:anywhere]" data-testid="side-check-npm">
                    {check.facts.install.reason ? t("app.sidePanel.npmInstallReason", { noun, reason: check.facts.install.reason }) : t("app.sidePanel.npmInstall", { noun })}
                  </p>
                )}
              </div>
            </div>
          )}
          {!state.checking && (
            <div className="flex w-full max-w-md shrink-0 flex-wrap justify-center gap-2 max-md:flex-col">
              {shown.map((b, i) => (
                <Button key={b.testId} size="sm" variant={i === 0 && b === primary ? "default" : "outline"} onClick={b.onClick} className={btn} ref={i === 0 ? primaryRef : undefined} data-testid={b.testId}>
                  {b.label}
                </Button>
              ))}
            </div>
          )}
          {docker && <ContainerNeeds check={state.checking ? undefined : check} />}
        </>
      )}
    </div>
  );
}
