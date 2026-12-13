// Opening a file by path (GH-1112): the daemon says whether it is inside the roots, already granted or needs the user's confirm.
import type { FsOutsideResult } from "@claude-ui/protocol";
import type { Request, RequestError } from "./client.ts";
import { t } from "./i18n.ts";

export type Readable = { path: string; readOnly: boolean } | { cancelled: true } | { error: string };

/** `fs.outside` check, the confirm when it says "ask", then the grant. `confirm` shows the dialog and resolves true on "Open read-only". */
export async function ensureReadable(path: string, request: (m: Request) => Promise<unknown>, confirm: (path: string) => Promise<boolean>): Promise<Readable> {
  try {
    const o = (await request({ type: "fs.outside", path })) as FsOutsideResult;
    if (o.kind === "dir") return { error: t("files.openPath.isFolder", { path: o.path }) };
    if (o.state === "inside") return { path: o.path, readOnly: false };
    if (o.state === "granted") return { path: o.path, readOnly: true };
    if (!(await confirm(o.path))) return { cancelled: true };
    const g = (await request({ type: "fs.outside", path: o.path, grant: true })) as FsOutsideResult;
    return { path: g.path, readOnly: g.state !== "inside" };
  } catch (e) {
    const err = e as RequestError;
    if (err.code === "not_local") return { error: t("files.openPath.notLocal") };
    if (err.code === "not_found") return { error: t("files.openPath.notFound", { path }) };
    if (err.code === "path_not_allowed") return { error: t("files.openPath.refused", { path }) };
    return { error: err.message };
  }
}
