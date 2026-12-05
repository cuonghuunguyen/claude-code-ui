// The text and decisions of the side panel (pure; shared by the React and Svelte components).
import { NODE_MIN, NODE_MIN_MAJOR, type SideCheck, type SidePhase, type SideSetup } from "@claude-ui/protocol";
import { t } from "./i18n.ts";

/** What a button asks `side.start` for: a setup mode, or "plain" (a hub without side.check: no setup field). */
export type RunMode = SideSetup | "plain";

/** What the dialog knows about one side's panel. */
export type PanelState = {
  checking?: boolean;
  check?: SideCheck;
  /** The hub is older than this page: it cannot check (unknown_type, or side_not_ready from its old router). */
  legacy?: boolean;
  /** The check itself failed (timeout, disconnect). */
  checkError?: string;
  /** A `side.start` from this dialog is running. */
  busy?: { mode: RunMode };
  /** The last start from this dialog failed: its message and the mode that failed (Retry sends the same one). */
  error?: string;
  failed?: RunMode;
};

export const phaseText = (p: SidePhase, host = false) => t(host && p === "copying" ? "app.sidePanel.phase.copyingHost" : `app.sidePanel.phase.${p}`);

export const verdictText = (v: SideCheck["verdict"], label: string, hub?: { version: string }): string => (hub ? t("app.sidePanel.verdict.hub", { version: hub.version }) : t(`app.sidePanel.verdict.${v}`, { side: label }));

/** The fix per reason, used when the daemon sent no message. */
export function fixText(check: SideCheck, label: string): string | undefined {
  if (check.message) return check.message;
  const f = check.facts;
  const v = { side: label, min: NODE_MIN, major: NODE_MIN_MAJOR };
  switch (check.reason) {
    case "gone":
      return t("app.sidePanel.fix.gone", v);
    case "not_running":
      return t("app.sidePanel.fix.notRunning", v);
    case "unreachable":
      return t("app.sidePanel.fix.unreachable", v);
    case "no_build":
      return t("app.sidePanel.fix.noBuild");
    case "package_unreadable":
      return t("app.sidePanel.fix.packageUnreadable");
    case "node_missing":
      return t("app.sidePanel.fix.nodeMissing", v);
    case "node_old":
      return t("app.sidePanel.fix.nodeOld", { ...v, node: f.node ?? "" });
    case "build_tools_missing":
      return t("app.sidePanel.fix.buildToolsMissing", { ...v, tools: missingTools(f.buildTools).join(", ") });
    case "unpack_tools_missing":
      return t("app.sidePanel.fix.unpackToolsMissing", v);
    case "no_writable_path":
      return t("app.sidePanel.fix.noWritablePath", v);
    case "check_failed":
      return t("app.sidePanel.fix.checkFailed");
    default:
      return undefined;
  }
}

const missingTools = (tools?: { make: boolean; python3: boolean; cxx: boolean }) => (tools ? ([!tools.make && "make", !tools.python3 && "python3", !tools.cxx && "g++"].filter(Boolean) as string[]) : []);

export type Row = { name: string; value: string; status: "ok" | "missing" | "na" };
export function rowsOf(c: SideCheck, noun: "container" | "distro" | "host" = "container"): Row[] {
  const f = c.facts;
  const na = (name: string): Row => ({ name, value: t("app.sidePanel.row.notChecked"), status: "na" });
  const reachable = t("app.sidePanel.row.reachable");
  const node = t("app.sidePanel.row.nodeName", { major: NODE_MIN_MAJOR });
  const buildTools = t("app.sidePanel.row.buildToolsName");
  const forBuild = t("app.sidePanel.row.forBuild");
  if (!f.reachable) return [{ name: reachable, value: t("app.sidePanel.row.no"), status: "missing" }, na(node), na(buildTools), na(forBuild)];
  const tools = missingTools(f.buildTools);
  const build: Row = f.installed === "current" ? { name: forBuild, value: t("app.sidePanel.row.installed"), status: "ok" } : f.installed === "other" ? { name: forBuild, value: t("app.sidePanel.row.olderInstalled"), status: "missing" } : { name: forBuild, value: t("app.sidePanel.row.notInstalled"), status: "missing" };
  const up: Row = { name: reachable, value: t(f.running ? "app.sidePanel.row.yesRunning" : "app.sidePanel.row.yes"), status: "ok" };
  // A Hub runs there: it is used as it is, so Node.js, build tools and the install of this build do not matter.
  if (f.hub) return [up, { name: forBuild, value: t("app.sidePanel.row.hubRunning", { version: f.hub.version }), status: "ok" }];
  // Docker with the bundle (or a build that runs on its own Node.js): the container's Node.js and build tools do not matter.
  if ((f.install?.method === "bundle" && f.installed !== "current") || (f.installed === "current" && f.bundled)) {
    const tg = f.target;
    const target = !tg ? "Linux" : tg.os === "Darwin" ? `macOS, ${tg.arch}` : `${tg.arch}, ${tg.libc}${tg.glibc ? ` ${tg.glibc}` : ""}`;
    return [up, { name: t(`app.sidePanel.row.${noun}`), value: f.install?.method === "bundle" ? t(f.install.parts === "download" ? "app.sidePanel.row.bundleDownload" : "app.sidePanel.row.bundle", { target }) : target, status: "ok" }, build];
  }
  return [
    up,
    f.node === undefined && f.nodeOk === undefined ? na(node) : f.node && f.nodeOk ? { name: node, value: f.node, status: "ok" } : { name: node, value: f.node ? t("app.sidePanel.row.tooOld", { node: f.node }) : t("app.sidePanel.row.notInstalled"), status: "missing" },
    !f.buildTools ? na(buildTools) : tools.length ? { name: buildTools, value: t("app.sidePanel.row.missing", { tools: tools.join(", ") }), status: "missing" } : { name: buildTools, value: t("app.sidePanel.row.found"), status: "ok" },
    build,
  ];
}

/**
 * The one main button for a check result, or none (blocked, running, or installed: that one starts by itself). `failed`: a start
 * from this dialog failed. Reinstall only for a side the check finds installed after such a failure (the install may be broken);
 * a side error alone never makes it the main button.
 */
export function actionOf(check: SideCheck, failed: boolean): { label: string; mode: SideSetup } | undefined {
  const v = check.verdict;
  if (v === "install") return { label: t("app.sidePanel.action.install"), mode: "needed" };
  if (v === "update") return { label: t("app.sidePanel.action.update"), mode: "needed" };
  if (v === "installed" && failed) return { label: t("app.sidePanel.action.reinstall"), mode: "force" };
  return undefined;
}
