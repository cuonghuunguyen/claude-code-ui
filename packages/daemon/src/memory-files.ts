// The instruction files in effect for a folder (`memory.list`, docs/spec.md "Config dialogs"): what each Engine tells, and the files on disk it reads.
import { realpathSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import type { MemoryFile } from "@claude-ui/protocol";
import { instructionFiles, projectRoot } from "./auto-mode-instructions.ts";
import { globalDir } from "./opencode-config-file.ts";

const isFile = (path: string) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};
const canonical = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/** Each file once, the first entry of it: what an Engine tells comes first, it knows the size. */
export function once(files: MemoryFile[]): MemoryFile[] {
  const seen = new Set<string>();
  return files.filter((f) => !seen.has(canonical(f.path)) && seen.add(canonical(f.path)));
}

/** From the repository root down to `cwd`; `cwd` alone outside a repository. */
function folders(cwd: string): string[] {
  const root = projectRoot(cwd);
  const dirs = [cwd];
  for (let dir = cwd; dir !== root && dirname(dir) !== dir; dir = dirname(dir)) dirs.unshift(dirname(dir));
  return dirs;
}

/** Claude Code lists none for a folder it does not trust yet, or without a login. */
export function claudeMemoryOnDisk(claudeDir: string, cwd: string): MemoryFile[] {
  const files: MemoryFile[] = [
    { path: join(claudeDir, "CLAUDE.md"), scope: "user" },
    ...folders(cwd).flatMap((dir): MemoryFile[] => [
      { path: join(dir, "CLAUDE.md"), scope: "project" },
      { path: join(dir, ".claude", "CLAUDE.md"), scope: "project" },
      { path: join(dir, "CLAUDE.local.md"), scope: "local" },
    ]),
  ];
  return files.filter((f) => isFile(f.path));
}

/** Codex's rule: in its home and in each folder, `AGENTS.override.md`, else `AGENTS.md`. */
export function codexMemoryOnDisk(codexHome: string, cwd: string): MemoryFile[] {
  return [codexHome, ...folders(cwd)].flatMap((dir, n): MemoryFile[] => {
    const path = ["AGENTS.override.md", "AGENTS.md"].map((name) => join(dir, name)).find(isFile);
    return path ? [{ path, scope: n ? "project" : "user" }] : [];
  });
}

export function openCodeMemory(cwd: string): MemoryFile[] {
  const own = join(globalDir(), "AGENTS.md");
  return once([...(isFile(own) ? [{ path: own, scope: "user" as const }] : []), ...instructionFiles(cwd).map((path) => ({ path, scope: "project" as const }))]);
}
