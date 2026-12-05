// Plan usage meter (Claude Code /usage): the headline window (the worst one when warning) as ring + percent in the titlebar; click shows every window with its reset time.
import { useEffect, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { CheckIcon, FolderCogIcon, TriangleAlertIcon } from "lucide-react";
import type { PlanUsage, PlanWindow } from "@claude-ui/protocol";
import { Ring } from "./context-meter.tsx";
import { GLOBAL_ROW, NAME, FILL, STROKE, TEXT, clockText, headline, limitText, linkClass, lower, planLevel, resetText, rowClass, windowLevel, type PlanLevel } from "./plan-meter-logic.ts";
export { GLOBAL_ROW, clockText, planLevel, resetText, type PlanLevel };
import { useT } from "./i18n-react.ts";
import { ringWindow } from "./usage-ring.ts";
import { useUsageRing } from "./usage-ring-react.ts";

/** Date.now(), updated every `ms` while `on`: relative reset times count down. */
export function useNow(ms: number, on: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms, on]);
  return now;
}

/** The Claude accounts the ring's popover can switch to (GH-615). `active`: the setting (`""` Default, `"cli"`, a token account's id). `envToken`: Default is a token of the daemon's environment (else Default and CLI login are the same login). */
export type PlanAccounts = { accounts: { id: string; name: string }[]; active: string; envToken: boolean; onSwitch: (id: string) => void; onManage?: () => void };

/** The shown Session's Project sets its own Claude account (GH-900): the meter then reads that account's usage and the switcher changes the Project's account. `account`: its name; `globalName`: the account the Project falls back to (the Global row); `onGlobal` removes the override. */
export type PlanProject = { name: string; account: string; globalName: string; onGlobal: () => void; onSettings?: () => void };

/** One window of the plan popup: label, percent, bar and reset time. Exported for the addon preview page (the popup itself is a portal that needs a trigger). */
export function PlanWindowRow({ w, now }: { w: PlanWindow; now: number }) {
  const t = useT();
  const l = windowLevel(w);
  return (
    <li data-testid="plan-window" data-part="plan-window" data-level={l} className="flex flex-col gap-1 text-xs">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate">{w.label}</span>
        {/* The server can grade a low percent as warning: not color only. */}
        {l !== "ok" && <TriangleAlertIcon role="img" aria-label={l === "limit" ? t("app.plan.limitIcon") : t("app.plan.warningIcon")} className={`size-3 shrink-0 ${TEXT[l]}`} />}
        <span className={`tabular-nums ${TEXT[l]}`}>{`${w.percent}%`}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-secondary" aria-hidden>
        <div className={`h-full rounded-full ${FILL[l]}`} style={{ width: `${Math.min(w.percent, 100)}%` }} />
      </div>
      {w.resetsAt && <span className="text-muted-foreground tabular-nums">{resetText(w.resetsAt, now)}</span>}
    </li>
  );
}

/** Every window with its reset time; a Popover.Root child (titlebar meter, status bar). */
export function PlanPopup({ usage, side, switcher, project }: { usage: PlanUsage; side: "top" | "bottom"; switcher?: PlanAccounts; project?: PlanProject }) {
  const t = useT();
  const choices = switcher ? [...(project ? [{ id: GLOBAL_ROW, name: t("app.plan.accountGlobal", { name: project.globalName }) }] : []), ...(switcher.envToken ? [{ id: "", name: t("app.plan.accountDefault") }] : []), { id: "cli", name: t("app.plan.accountCli") }, ...switcher.accounts] : [];
  const canSwitch = choices.length > 1;
  const limited = usage.status === "rejected";
  // Mounted only while open: "in 2h 5m" stays current while it shows.
  const now = useNow(15_000, true);
  return (
  <Popover.Portal>
    <Popover.Positioner side={side} align="end" sideOffset={6} className="z-50">
      <Popover.Popup
        data-testid="plan-usage"
        className="w-72 max-w-[calc(100vw-32px)] origin-(--transform-origin) rounded-2xl border bg-popover p-3 text-popover-foreground text-sm shadow-floating outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 motion-reduce:animate-none"
      >
        <div className="flex items-baseline justify-between gap-2">
          <Popover.Title className="font-medium">{t("app.plan.name")}</Popover.Title>
          {usage.plan && <span className="text-muted-foreground text-xs">{t("app.plan.planName", { plan: `${usage.plan[0]!.toUpperCase()}${usage.plan.slice(1)}` })}</span>}
        </div>
        {(project?.account ?? usage.account) && (
          <p data-testid="plan-account" className="mt-1 text-muted-foreground text-xs">
            {t("app.plan.account", { name: (project?.account ?? usage.account)! })}
          </p>
        )}
        {project && (
          <p data-testid="plan-project" className="mt-0.5 flex items-center gap-1 text-muted-foreground text-xs">
            <FolderCogIcon className="size-3.5 shrink-0" aria-hidden />
            {t("app.plan.setByProject", { project: project.name })}
          </p>
        )}
        {usage.auth === "oauth_token" && (
          <p data-testid="plan-auth-note" className="mt-2 text-muted-foreground text-xs">
            {usage.windows.length ? t("app.plan.oauthPartial") : `${t("app.plan.oauthUnavailable")}. ${usage.account ? t("app.plan.oauthAccountNote") : t("app.plan.oauthNote")}`}
          </p>
        )}
        {limited && (
          <p data-testid="plan-limit" className="mt-2 flex items-start gap-1.5 text-destructive text-xs">
            <TriangleAlertIcon className="mt-px size-3.5 shrink-0" aria-hidden />
            {`${limitText(usage)}.${usage.statusResetsAt ? ` ${resetText(usage.statusResetsAt, now)}` : ""}${canSwitch ? ` ${t("app.plan.switchHint")}` : ""}`}
          </p>
        )}
        {usage.windows.length > 0 && <ul className="mt-3 flex flex-col gap-3">
          {usage.windows.map((w) => (
            <PlanWindowRow key={`${w.kind}:${w.label}`} w={w} now={now} />
          ))}
        </ul>}
        {canSwitch && (
          <div data-testid="plan-accounts" className="mt-3 border-t pt-2">
            <p className="mb-1 text-muted-foreground text-xs">{project ? t("app.plan.switchProjectAccount") : t("app.plan.switchAccount")}</p>
            <div role="radiogroup" aria-label={t("app.plan.accountsLabel")} className="flex flex-col">
              {choices.map((c) => {
                const on = c.id === switcher!.active || (!switcher!.envToken && switcher!.active === "" && c.id === "cli");
                return (
                  <button key={c.id || "default"} type="button" role="radio" aria-checked={on} data-testid="plan-account-option" onClick={() => !on && (c.id === GLOBAL_ROW ? project!.onGlobal() : switcher!.onSwitch(c.id))} className={rowClass}>
                    <span className="min-w-0 flex-1 truncate">{c.name}</span>
                    {on && <CheckIcon className="size-3.5 shrink-0" aria-hidden />}
                  </button>
                );
              })}
            </div>
            {(project?.onSettings || switcher!.onManage) && (
              <div className="mt-1 flex flex-wrap items-center gap-x-1">
                {/* The dialog takes the focus: the popover closes with the click. */}
                {project?.onSettings && (
                  <Popover.Close data-testid="plan-project-settings" onClick={project.onSettings} className={linkClass}>
                    {t("app.plan.projectSettings")}
                  </Popover.Close>
                )}
                {switcher!.onManage && (
                  <button type="button" data-testid="plan-manage-accounts" onClick={switcher!.onManage} className={linkClass}>
                    {t("app.plan.manageAccounts")}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </Popover.Popup>
    </Popover.Positioner>
  </Popover.Portal>
  );
}

export function PlanMeter({ usage, switcher, project }: { usage: PlanUsage; switcher?: PlanAccounts; project?: PlanProject }) {
  const t = useT();
  const level = planLevel(usage);
  // Settings > Usage limits > Usage ring shows: the number and ring follow the chosen window; level, color and icon stay with the worst one.
  const head = ringWindow(usage.windows, useUsageRing()) ?? headline(usage.windows, level);
  const limited = usage.status === "rejected";
  const unavailable = usage.windows.length === 0 && usage.auth === "oauth_token";
  const summary = limited
    ? t("app.plan.summaryLimited", { limit: `${lower(limitText(usage))}${usage.statusResetsAt ? `, ${lower(resetText(usage.statusResetsAt))}` : ""}` })
    : unavailable
      ? t("app.plan.oauthUnavailable")
      : t("app.plan.summaryWindow", { name: NAME[level](), window: head ? `${head.label} ${head.percent}%${head.resetsAt ? `, ${lower(resetText(head.resetsAt))}` : ""}` : t("app.plan.noWindows") });
  const named = project ? t("app.plan.namedProject", { account: project.account, project: project.name, summary }) : usage.account ? `${usage.account}: ${summary}` : summary;
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={t("app.plan.showDetails", { summary: named })}
        title={named}
        data-testid="plan-meter"
        data-level={level}
        data-unavailable={unavailable || undefined}
        className={`flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs tabular-nums outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent max-md:h-11 pointer-coarse:h-11 ${unavailable ? "max-md:min-w-11 max-md:justify-center pointer-coarse:min-w-11 pointer-coarse:justify-center " : ""}${level === "ok" ? "text-muted-foreground hover:text-foreground data-popup-open:text-foreground" : TEXT[level]}`}
      >
        {/* Color is not the only signal: the warning and limit states add an icon. */}
        {level === "ok" ? (
          <Ring percent={head?.percent ?? 0} progress={STROKE[level]} />
        ) : (
          <TriangleAlertIcon className="size-3.5 shrink-0" data-testid="plan-warning-icon" aria-hidden />
        )}
        {head ? `${head.percent}%` : "–"}
        {/* Not color only: icon and name. Below md the name only fits in the popover (the titlebar is taken by the tab switcher). */}
        {project && (
          <span data-testid="plan-account-chip" className="flex min-w-0 items-center gap-1 text-muted-foreground">
            <FolderCogIcon className="size-3.5 shrink-0" aria-hidden />
            <span data-testid="plan-account-name" className="max-w-32 truncate max-md:hidden">{project.account}</span>
          </span>
        )}
      </Popover.Trigger>
      <PlanPopup usage={usage} side="bottom" switcher={switcher} project={project} />
    </Popover.Root>
  );
}
