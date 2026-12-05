// Sides (docs/spec.md "Sides"): each project and session belongs to this machine, a WSL distro, a Docker container or an SSH host.
import { createContext, use, useState } from "react";
import { ContainerIcon, MonitorIcon, ServerIcon, TerminalSquareIcon } from "lucide-react";
import { LOCAL_SIDE, type DockerState, type SideInfo } from "@claude-ui/protocol";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { t } from "./i18n.ts";
import { useT } from "./i18n-react.ts";
import { LabelIcon } from "./label-icon.tsx";
import type { Label } from "@claude-ui/protocol";
import { sideKind, sideStatus, type SideStatus } from "./side-info.ts";

/**
 * Side label of a cwd (`Windows`, `WSL: Ubuntu`, `Docker: dev`) and its short form for narrow rows (`Win`, `WSL` or the distro
 * name when there are several, `Docker` or the container name when there are several); undefined on a daemon with one side,
 * where no badge shows.
 */
export const SideLabel = createContext<(cwd: string) => { label: string; short: string; icon?: string } | undefined>(() => undefined);

/** `short`: the short form, full label as tooltip, for narrow rows like the sidebar. */
export function SideBadge({ cwd, short = false }: { cwd: string; short?: boolean }) {
  const b = use(SideLabel)(cwd);
  if (!b) return null;
  return (
    <span className={cn("inline-flex h-4 shrink-0 select-none items-center gap-1 whitespace-nowrap rounded-xs border-[0.5px] bg-muted px-1 font-[530] text-[11px] text-muted-foreground leading-none tracking-[0.05px] tabular-nums", short ? "max-w-24" : "max-w-40")} title={b.label} aria-label={b.label} data-testid="side-badge">
      {b.icon && <LabelIcon icon={b.icon} className="inline-grid size-3 shrink-0 text-[10px]" />}
      <span className="min-w-0 truncate">{short ? b.short : b.label}</span>
    </span>
  );
}

const KIND_ICON = { local: MonitorIcon, wsl: TerminalSquareIcon, docker: ContainerIcon, ssh: ServerIcon } as const;

/** The icon of a cwd's Side (merged group rows): its custom Label icon, else the icon of its kind (this machine, WSL, Docker, SSH). Decorative: the Side title is in the row's name. */
export function SideIcon({ cwd, className }: { cwd: string; className?: string }) {
  const icon = use(SideLabel)(cwd)?.icon;
  const id = use(SideState).of(cwd)?.id ?? LOCAL_SIDE;
  if (icon) return <LabelIcon icon={icon} className={cn("inline-grid size-4 text-[11px]", className)} />;
  const kind = sideKind(id);
  const Kind = KIND_ICON[kind];
  return <Kind className={cn("size-4 shrink-0 text-faint", className)} aria-hidden data-testid="side-icon" data-kind={kind} />;
}

/** The side of a cwd (as SideInfo) and the start action of its status line. */
export const SideState = createContext<{ of: (cwd: string) => SideInfo | undefined; act: (side: string, setup?: "needed" | "updateRemote") => void }>({ of: () => undefined, act: () => {} });

/** The details of a side message behind a toggle (`Details`), below the row it belongs to. */
export function MessageDetails({ details, testId, open, onOpenChange }: { details: string; testId?: string; open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const tr = useT();
  return (
    <Collapsible className="min-w-0" open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger className="h-6 rounded-md border px-2 text-foreground text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11">
        {tr("side.details")}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <pre className="mt-1 max-h-48 text-left select-text overflow-y-auto whitespace-pre-wrap font-mono text-xs [overflow-wrap:anywhere]" data-testid={testId}>{details}</pre>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Status line under a project of a side that is not ready (Starting…, the error summary with Retry and Details, Needs an update with Update). */
export function SideStatusLine({ cwd, inset = false }: { cwd: string; inset?: boolean }) {
  const tr = useT();
  const { of, act } = use(SideState);
  // Kept here: Starting… (a Retry) has no details, so MessageDetails unmounts; the error that returns opens as the user left it.
  const [open, setOpen] = useState(false);
  const side = of(cwd);
  const st = sideStatus(side);
  if (!side || !st) return null;
  return (
    <div className={cn("py-1 text-muted-foreground text-xs", inset ? "pl-12" : "pl-7")}>
      <p role="status" className="flex items-center gap-2 max-md:min-h-11" data-testid="sidebar-side-status">
        <span className="min-w-0 truncate" title={st.text}>{st.text}</span>
        {st.action && (
          <button type="button" onClick={() => act(side.id, st.action === "update" ? "needed" : st.action === "updateRemote" ? "updateRemote" : undefined)} className="h-6 shrink-0 rounded-md border px-2 text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid="sidebar-side-action">
            {st.action === "retry" ? tr("side.retry") : tr("side.update")}
          </button>
        )}
      </p>
      {st.details && <MessageDetails details={st.details} testId="sidebar-side-details" open={open} onOpenChange={setOpen} />}
    </div>
  );
}

export { DOCKER_HINT, defaultTarget, kindsOf, loadSide, loadSideFor, localIsWindows, saveSide, saveSideFor, sideKind, sideLookup, sideName, sideNameOf, sideStatus, sideTitle, splitMessage, fromMnt, fromWslUnc } from "./side-info.ts";
export type { SideKind, SideStatus } from "./side-info.ts";
