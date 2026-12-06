import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { configDefaults, defineConfig } from "vitest/config";
import { changedFiles, missingCompanions } from "./vitest.changed.ts";
import { reactCompiler } from "./packages/web/react-compiler.ts";
import { lucideIcon } from "./packages/web-svelte/lucide-icon-plugin.ts";
import { KEEP_TAGS, TAGS, untaggedFiles } from "./vitest.tags.ts";
const win = process.platform === "win32";
// Windows starts a process several times slower: tests that spawn many git processes need more under a full suite (files that need more than this say so themselves).
const testTimeout = win ? 60_000 : 15_000;
const ROOT = fileURLToPath(new URL(".", import.meta.url));
// The root as a glob prefix: forward slashes, glob characters escaped.
const ROOT_GLOB = ROOT.replaceAll("\\", "/").replace(/[()[\]{}*?!+@]/g, "\\$&");
const NODE_TESTS = ["packages/*/test/**/*.test.ts"];
const WEB_TESTS = ["packages/*/src/**/*.test.{ts,tsx}"];
// The Svelte port (packages/web-svelte) has its own project: the React one must not pick its tests up.
const SVELTE_TESTS = ["packages/web-svelte/src/**/*.test.ts"];
// docs/testing.md: every test belongs to a keep group. A file without one stops every run, `--changed` ones included, before any test starts.
const untagged = untaggedFiles([...NODE_TESTS, ...WEB_TESTS, ...SVELTE_TESTS], ROOT);
if (untagged.length > 0)
  throw new Error(`Test files without a keep-group tag (${KEEP_TAGS.join(", ")}); add \`// @module-tag <tag>\` at the top (docs/testing.md › Tags):\n${untagged.join("\n")}`);
const missing = missingCompanions(ROOT);
if (missing.length > 0) throw new Error(`vitest.changed.ts names test files that do not exist:\n${missing.join("\n")}`);
const shared = {
  setupFiles: ["vitest.env.ts", "packages/web/src/vitest.setup.ts"],
  testTimeout,
};
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./packages/web/src", import.meta.url)) } },
  test: {
    // Default workers = all cores; with a second suite or other agents running, jsdom files starve and hit the 5 s default.
    // VITEST_MAX_WORKERS (a count or a percentage) overrides it, e.g. on a machine that fails to start processes under load.
    maxWorkers: process.env.VITEST_MAX_WORKERS ?? "50%",
    // One run-scoped temp root for everything the tests create, removed at the end.
    globalSetup: ["vitest.global.ts"],
    // `--changed`: the import graph, plus the tests that read a changed file with fs or start it as a child process (vitest.changed.ts).
    experimental: { vcsProvider: changedFiles },
    // A change to a file every test depends on without importing it (setup, lockfile, tsconfig, fixtures) reruns the whole suite. Anchored at the repo root:
    // a bare `**/x` never matches below a dot folder (picomatch), and the worktrees of agents live in `.claude/worktrees/`, where even Vitest's default
    // `**/package.json` would not fire.
    forceRerunTriggers: ["**/package.json", "**/package-lock.json", "**/{vitest,vite}.config.*", "**/tsconfig*.json", "**/vitest.*.ts", "packages/*/test/fixtures/**", ".github/workflows/tests.yml"].map(
      (p) => ROOT_GLOB + p,
    ),
    // An undeclared tag fails the run (strictTags, the default). A test file without a keep-group tag fails it too (check below).
    tags: TAGS,
    projects: [
      {
        extends: true,
        test: { ...shared, name: "node", include: NODE_TESTS },
      },
      {
        extends: true,
        plugins: [reactCompiler()],
        // The 223 web files (jsdom) run in worker threads, not one forked process each: on Windows a forked worker has to start within vitest's fixed 60 s, which a busy machine
        // missed for one web file in most full runs ("Failed to start forks worker ... Timeout waiting for worker to respond"; never a daemon file). Nothing in them needs a process of its own.
        test: { ...shared, name: "web", include: WEB_TESTS, exclude: [...configDefaults.exclude, ...SVELTE_TESTS], pool: "threads" },
      },
      {
        extends: true,
        // Svelte components are compiled by the plugin; `resolve.conditions: ["browser"]` makes `svelte` load its client build, not the server one.
        plugins: [lucideIcon(), svelte({ configFile: fileURLToPath(new URL("./packages/web-svelte/svelte.config.js", import.meta.url)) })],
        resolve: { alias: { "@": fileURLToPath(new URL("./packages/web-svelte/src", import.meta.url)), "@web": fileURLToPath(new URL("./packages/web/src", import.meta.url)) }, conditions: ["browser"] },
        // bits-ui and its helpers ship .svelte files: Vitest must run them through the Svelte plugin, not load them as Node externals.
        test: { testTimeout, server: { deps: { inline: [/bits-ui/, /svelte-toolbelt/, /runed/, /@lucide\/svelte/] } }, setupFiles: ["vitest.env.ts", "packages/web-svelte/src/vitest.setup.ts"], name: "web-svelte", include: SVELTE_TESTS, environment: "jsdom", pool: "threads" },
      },
    ],
  },
});
