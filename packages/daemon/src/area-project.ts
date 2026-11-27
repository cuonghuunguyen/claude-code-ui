// Area: New project and Clone repository (`project.create`, `project.clone`, `project.cloneCancel`). `project.open` and `project.remove` stay in area-sessions.
// A clone belongs to the daemon, not to the connection: closing the browser does not stop it, and the project is added when it ends (docs/spec.md "Projects").
import { lstatSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileNameError, type ProjectOpenResult } from "@claude-ui/protocol";
import type { ProjectTypes } from "./areas.ts";
import type { DaemonContext } from "./daemon-context.ts";
import type { Area, Connection, Msg, Respond } from "./dispatch.ts";
import { createEntry } from "./fs-ops.ts";
import { HARDEN, tidy, writeEnv } from "./git-remote.ts";
import { runGit } from "./git-runner.ts";
import { cloneUrlError, runClone, type CloneRun } from "./project-clone.ts";

export type ProjectAreaContext = Pick<DaemonContext, "allowed" | "refused" | "projects" | "broadcast" | "fsOps">;

/** Clones that run on this daemon, by the client's `id`. */
const clones = new Map<string, AbortController>();

const exists = (p: string) => {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
};

export function createProjectArea(ctx: ProjectAreaContext, conn: Connection, run: CloneRun = runClone): Area<ProjectTypes> {
  const { allowed, refused, projects, broadcast, fsOps } = ctx;

  /** The new folder is a project: added, and every client refreshes its list. */
  const added = (cwd: string, r: Respond) => {
    try {
      projects.open(cwd);
    } catch (err) {
      return r.fail("fs_error", String(err));
    }
    broadcast({ type: "sessions.changed" });
    return r.reply({ cwd } satisfies ProjectOpenResult);
  };

  const create = async (msg: Msg<"project.create">, r: Respond) => {
    if (typeof msg.path !== "string" || typeof msg.name !== "string") return r.fail("bad_request", "path and name must be strings");
    if (msg.gitInit !== undefined && typeof msg.gitInit !== "boolean") return r.fail("bad_request", "gitInit must be a boolean");
    const bad = fileNameError(msg.name, process.platform === "win32");
    if (bad) return r.fail("bad_name", bad);
    const made = createEntry(fsOps, join(msg.path, msg.name), true);
    if ("code" in made) return r.fail(made.code, made.message);
    const cwd = allowed(made.path);
    if (!cwd) return r.fail("path_not_allowed", `outside the allowlisted roots: ${made.path}`);
    if (msg.gitInit !== false) {
      try {
        await runGit({ cwd, args: [...HARDEN, "init"], env: await writeEnv(cwd), timeout: 30_000 });
      } catch (e) {
        const err = e as { stderr?: string; message: string };
        return r.fail("git_failed", tidy(err.stderr || err.message, 4000));
      }
    }
    return added(cwd, r);
  };

  const clone = async (msg: Msg<"project.clone">, r: Respond) => {
    if (typeof msg.path !== "string" || typeof msg.name !== "string" || typeof msg.id !== "string" || !msg.id || msg.id.length > 64) return r.fail("bad_request", "path, name and id must be strings");
    if (clones.has(msg.id)) return r.fail("bad_request", "this clone is already running");
    const bad = fileNameError(msg.name, process.platform === "win32");
    if (bad) return r.fail("bad_name", bad);
    const parent = refused(msg.path) ? undefined : allowed(msg.path);
    if (!parent) return r.fail("path_not_allowed", `outside the allowlisted roots: ${msg.path}`);
    if (!statSync(parent).isDirectory()) return r.fail("not_a_dir", `not a folder: ${parent}`);
    const urlBad = cloneUrlError(msg.url, parent, (p) => !!allowed(p));
    if (urlBad) return r.fail("bad_url", urlBad);
    if (exists(join(parent, msg.name))) return r.fail("exists", `already exists: ${join(parent, msg.name)}`);
    const ctl = new AbortController();
    clones.set(msg.id, ctl);
    try {
      const failed = await run({
        parent,
        url: msg.url,
        name: msg.name,
        signal: ctl.signal,
        // The browser may be gone: a send that fails must not stop the clone.
        onProgress: (p) => {
          try {
            conn.send({ type: "project.clone.progress", reqId: msg.reqId, ...p });
          } catch {
            // Closed connection.
          }
        },
      });
      if (failed) return r.fail(failed.code, failed.message);
      const cwd = allowed(join(parent, msg.name));
      if (!cwd) return r.fail("path_not_allowed", `outside the allowlisted roots: ${join(parent, msg.name)}`);
      return added(cwd, r);
    } finally {
      clones.delete(msg.id);
    }
  };

  const cancel = async (msg: Msg<"project.cloneCancel">, r: Respond) => {
    if (typeof msg.id !== "string") return r.fail("bad_request", "id must be a string");
    clones.get(msg.id)?.abort();
    return r.reply({});
  };

  return { handlers: { "project.create": create, "project.clone": clone, "project.cloneCancel": cancel } };
}
