// "What this container needs": the items per install path (pure; shared by the React and Svelte components).
import { NODE_MIN, type SideCheck } from "@claude-ui/protocol";
import { t } from "./i18n.ts";

/** One item; `ok`: found (true), not found (false), not known (undefined: no check yet or not checkable). `optional`: a missing one is no problem. */
export type NeedItem = { name: string; ok?: boolean; optional?: boolean };
export type Needs = { method: "bundle" | "npm"; reason?: string; needed: NeedItem[] };

/** The items for the path the check says the container will use (no check: the bundle path). */
export function needsOf(check?: SideCheck): Needs {
  const f = check?.facts;
  const tools0 = f?.tools;
  const method = f?.install?.method ?? "bundle";
  const writable = { name: t("sidebar.needs.writable"), ok: f?.writable ? f.writable.length > 0 : undefined };
  const git = { name: t("sidebar.needs.git"), ok: tools0?.git, optional: true };
  if (method === "bundle")
    return {
      method,
      needed: [
        { name: t("sidebar.needs.shell"), ok: tools0 ? tools0.tar && tools0.gzip : undefined },
        { name: t("sidebar.needs.linux"), ok: f?.install ? true : undefined },
        { name: t("sidebar.needs.nodeOptional", { min: NODE_MIN }), ok: f ? !!f.nodeOk : undefined, optional: true },
        writable,
        git,
      ],
    };
  const tools = f?.buildTools ? f.buildTools.make && f.buildTools.python3 && f.buildTools.cxx : undefined;
  return {
    method,
    reason: f?.install?.reason,
    needed: [
      { name: t("sidebar.needs.node", { min: NODE_MIN }), ok: f ? (f.node ? f.nodeOk : false) : undefined },
      { name: t("sidebar.needs.npm"), ok: tools0?.npm },
      { name: t("sidebar.needs.network"), ok: f?.network },
      { name: t("sidebar.needs.build"), ok: tools },
      writable,
      git,
    ],
  };
}
