// Pure side helpers (no React, no JSX); sides.tsx re-exports them.
import { LOCAL_SIDE, type DockerState, type SideInfo } from "@claude-ui/protocol";
import type { Label } from "@claude-ui/protocol";
import { t } from "./i18n.ts";

/** The side lookups of a session list: `sides` absent or only local = one side. */
/** `names`: the custom name and icon per side id (GH-515); a custom name replaces both `label` and `short`. */
export function sideLookup(sides: SideInfo[] | undefined, cwdSides: Record<string, string> = {}, names: Record<string, Label> = {}) {
  const many = !!sides && sides.length > 1;
  const sideOf = (cwd: string) => cwdSides[cwd] ?? LOCAL_SIDE;
  const custom = (cwd: string) => (Object.hasOwn(names, sideOf(cwd)) ? names[sideOf(cwd)] : undefined);
  const label = (cwd: string) => (many ? (custom(cwd)?.name ?? sides!.find((s) => s.id === sideOf(cwd))?.label) : undefined);
  const count = (prefix: string) => (sides ?? []).filter((s) => s.id.startsWith(prefix)).length;
  const badge = (cwd: string) => {
    const l = label(cwd);
    if (!l) return undefined;
    const side = sideOf(cwd);
    const short =
      side === LOCAL_SIDE ? (l === "Windows" ? "Win" : l) : side.startsWith("docker:") ? (count("docker:") > 1 ? side.slice("docker:".length) : "Docker") : side.startsWith("ssh:") ? (count("ssh:") > 1 ? side.slice("ssh:".length) : "SSH") : count("wsl:") > 1 ? side.slice("wsl:".length) : "WSL";
    const c = custom(cwd);
    return { label: l, short: c?.name ?? short, ...(c?.icon && { icon: c.icon }) };
  };
  return { many, sideOf, label, badge };
}

/** What the sidebar says under a project of a side that is not ready; `action`: Retry (side.start) or Update (side.start with setup needed). */
export type SideStatus = { text: string; details?: string; action?: "retry" | "update" | "updateRemote" };
/** A side message is a summary line, then the details (the tool output) after the first newline. */
export const splitMessage = (m: string): { summary: string; details?: string } => {
  const i = m.indexOf("\n");
  return i < 0 ? { summary: m } : { summary: m.slice(0, i), details: m.slice(i + 1).trim() || undefined };
};
const sideMessage = (m: string): Pick<SideStatus, "text" | "details"> => {
  const { summary, details } = splitMessage(m);
  return { text: summary, ...(details && { details }) };
};
export function sideStatus(side: SideInfo | undefined): SideStatus | undefined {
  if (!side || side.id === LOCAL_SIDE) return undefined;
  if (side.state === "ready") return side.updatePending ? { text: t(side.phase === "downloading" ? "side.updateDownloading" : side.phase ? "side.updating" : "side.updatePending") } : undefined;
  if (side.state === "starting") return { text: t("side.starting") };
  if (side.state === "reconnecting") return { text: t("side.reconnecting") };
  // The Hub there cannot work with this one (ADR 0009): both versions; Update only when the one there is older.
  if (side.state === "error" && side.mismatch) return { text: t(side.mismatch.remoteOlder ? "side.mismatch" : "side.mismatchNewer", { remote: side.mismatch.remote, local: side.mismatch.local }), ...(side.mismatch.remoteOlder && { action: "updateRemote" as const }) };
  if (side.state === "error") return { ...sideMessage(side.message ?? t("side.couldNotStart")), action: "retry" };
  // The Hub there ended (Grace period) (Grace period): off with the way back, until the next start.
  if (side.state === "off" && side.message) return { ...sideMessage(side.message), action: "retry" };
  return side.update ? { text: t("side.needsUpdate"), action: "update" } : { text: t("side.notRunning") };
}

/** The side's name in lists: the custom name (GH-515), else its own label (`Windows`, `WSL: Ubuntu`). */
export const sideTitle = (s: SideInfo, names: Record<string, Label>) => (Object.hasOwn(names, s.id) ? names[s.id]?.name : undefined) ?? s.label;

/** The daemon's own side is Windows: drive-letter paths are local, POSIX paths belong to another side. */
export const localIsWindows = (sides: SideInfo[]) => sides.find((s) => s.id === LOCAL_SIDE)?.label === "Windows";

export { fromMnt, fromWslUnc } from "@claude-ui/protocol";

const SIDE_KEY = "claude-ui.side";
export const loadSide = () => {
  try {
    return localStorage.getItem(SIDE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
};
export const saveSide = (id: string) => {
  try {
    localStorage.setItem(SIDE_KEY, id);
  } catch {
    // Storage blocked: the picker starts on Windows next time.
  }
};

/** The kinds of side Open project offers: the machine itself, WSL distros, Docker containers. */
export type SideKind = "local" | "wsl" | "docker" | "ssh";
export const sideKind = (id: string): SideKind => (id.startsWith("wsl:") ? "wsl" : id.startsWith("docker:") ? "docker" : id.startsWith("ssh:") ? "ssh" : "local");
/** Distro or container name: the label without its `WSL: ` / `Docker: ` prefix. */
export const sideName = (s: Pick<SideInfo, "label">) => s.label.replace(/^(?:WSL|Docker|SSH): /, "");
/** `sideName` with the custom name (GH-515) in front. */
export const sideNameOf = (s: Pick<SideInfo, "id" | "label">, names: Record<string, Label>) => (Object.hasOwn(names, s.id) ? names[s.id]?.name : undefined) ?? sideName(s);
/** The kinds that have members, in chooser order: local first. */
export const kindsOf = (sides: SideInfo[], docker?: DockerState, ssh?: boolean): SideKind[] =>
  (["local", "wsl", "docker", "ssh"] as const).filter((k) => k === "local" || sides.some((s) => sideKind(s.id) === k) || (k === "docker" && !!docker) || (k === "ssh" && !!ssh));
/** What the Docker tab says when there is no container to list (the engine is not running, or runs nothing). */
export const DOCKER_HINT: Record<"down" | "empty", string> = {
  get down() {
    return t("side.dockerDown");
  },
  get empty() {
    return t("side.dockerEmpty");
  },
};
/**
 * The side a kind opens on: the remembered one when still listed; for WSL else the first ready distro, else the first; for
 * Docker and SSH none (the user picks the container or host: nothing is set up for an unpicked one).
 */
export function defaultTarget(kind: SideKind, sides: SideInfo[], remembered?: string): SideInfo | undefined {
  const members = sides.filter((s) => sideKind(s.id) === kind);
  const mine = members.find((s) => s.id === remembered);
  if (kind === "local") return members[0];
  return mine ?? (kind === "wsl" ? (members.find((s) => s.state === "ready") ?? members[0]) : undefined);
}

const kindKey = (kind: SideKind) => `${SIDE_KEY}.${kind}`;
/** The last distro or container chosen of a kind. */
export const loadSideFor = (kind: SideKind) => {
  try {
    // First read: the side used before per-kind memory existed.
    const last = localStorage.getItem(SIDE_KEY);
    return localStorage.getItem(kindKey(kind)) ?? (last && sideKind(last) === kind ? last : undefined);
  } catch {
    return undefined;
  }
};
export const saveSideFor = (kind: SideKind, id: string) => {
  try {
    localStorage.setItem(kindKey(kind), id);
  } catch {
    // Storage blocked: the kind opens on its default next time.
  }
};
