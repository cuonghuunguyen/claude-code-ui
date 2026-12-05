// Changed files for `vitest --changed` (vitest.config.ts experimental.vcsProvider): git's list, as Vitest's own provider builds it, plus the test files
// that read a changed file with fs or start it as a child process. `--changed` follows imports only; without this a change to `tokens.css` or to a
// component's JSX text runs none of the tests that check it.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { relative } from "node:path";

/** Changed file (path from the repo root) → test files that depend on it without importing it. Keep in step with tests that read repo files. */
const COMPANIONS: { when: RegExp; tests: string[] }[] = [
  // Scan the source text of every component.
  { when: /^packages\/web\/src\/.*(?<!\.test)\.tsx$/, tests: ["packages/web/src/i18n-hardcoded.test.ts", "packages/web/src/addon-parts.test.ts"] },
  // Read tokens.css (the theme and palette checks).
  {
    when: /^packages\/web\/src\/.*\.css$/,
    tests: ["code-palette.test.ts", "code-theme.test.ts", "theme.test.ts", "addon-parts.test.ts", "retry-row.test.tsx", "tabs-bar.test.tsx"].map((f) => `packages/web/src/${f}`),
  },
  { when: /^packages\/web\/(index\.html|public\/)/, tests: ["packages/web/src/manifest.test.ts"] },
  // Start the daemon's main.ts (daemon and protocol code) as a child process.
  { when: /^packages\/(daemon|protocol)\/src\//, tests: ["packages/daemon/test/ctl.test.ts", "packages/daemon/test/side-coexist.test.ts"] },
  // Runs exit-log.ts in a child process.
  { when: /^packages\/daemon\/src\/exit-log\.ts$/, tests: ["packages/daemon/test/exit-log.test.ts"] },
  { when: /^packages\/protocol\/src\/wire\.ts$/, tests: ["packages/daemon/src/side-routes.test.ts"] },
  { when: /^docs\/site\/scripts\/gen-shortcuts\.ts$/, tests: ["packages/web/src/shortcuts.test.ts"] },
  { when: /^examples\/addons\//, tests: ["packages/daemon/test/addons.test.ts", "packages/addon-sdk/test/sdk.test.ts"] },
  { when: /^plugins\/orchestration\//, tests: ["packages/daemon/test/plugin-manifest.test.ts"] },
];

/** Test files a change to `files` (paths from the repo root) needs besides what imports them. */
export function companions(files: string[]): string[] {
  return [...new Set(files.flatMap((f) => COMPANIONS.filter((c) => c.when.test(f)).flatMap((c) => c.tests)))];
}

function git(root: string, args: string[]): string[] {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\n")
    .filter(Boolean);
}

export const changedFiles = {
  async findChangedFiles({ root, changedSince }: { root: string; changedSince?: string | boolean }): Promise<string[]> {
    const top = git(root, ["rev-parse", "--show-toplevel"])[0]!;
    // The same three lists as Vitest's git provider: committed since the ref, staged, and modified or untracked (paths from the top).
    const files = [
      ...(typeof changedSince === "string" ? git(top, ["diff", "--name-only", `${changedSince}...HEAD`]) : []),
      ...git(top, ["diff", "--cached", "--name-only"]),
      ...git(top, ["ls-files", "--other", "--modified", "--exclude-standard"]),
    ];
    // Paths from `root` (Vitest resolves them against it).
    const fromRoot = (f: string) => relative(root, `${top}/${f}`);
    return [...new Set([...files, ...companions(files)])].map(fromRoot);
  },
};

// The test file list above names real files; a renamed test must be renamed here too (checked on load).
export function missingCompanions(root: string): string[] {
  return [...new Set(COMPANIONS.flatMap((c) => c.tests))].filter((f) => {
    try {
      readFileSync(`${root}/${f}`);
      return false;
    } catch {
      return true;
    }
  });
}
