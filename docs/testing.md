# Testing policy

Risk-based. A test exists to protect a behaviour a user depends on, not to raise coverage.

## Keep rule

A committed test must belong to at least one group:

| Group | Meaning |
|---|---|
| User-visible | If it breaks, a user sees wrong output, loses work, or is blocked. |
| Regression | It reproduces a bug that was fixed: it fails before the fix and passes after. |
| Contract | It pins a boundary between packages (daemon ↔ protocol ↔ web wire shapes, adapter parsing of recorded fixtures). |

Tests written while building to explore branches are allowed. Before commit, delete every test outside these groups.

## Risk

Risk = user impact × usage frequency. Technical areas (protocol, concurrency, remote sides) are not risks by themselves; test them when a failure there causes one of the impacts below.

| Frequency \ Impact | Data loss, security, user blocked | Wrong and visible to the user | Wrong, hard for the user to notice |
|---|---|---|---|
| Frequently used flow | Unit + E2E | Unit + E2E | Unit |
| Rarely used flow | Unit (always required) | Unit | No test |

Raise the impact one level when:

| Factor | Examples |
|---|---|
| Not undoable | Rollback, worktree remove, stash drop, file delete |
| Silent failure (wrong result, no error) | Transcript missing a part, wrong diff, commit missing files |
| External dependency changes format | Claude Agent SDK, OpenCode, git output: contract test on recorded fixtures |
| First run (install, login, setup) | Provider login, side install error, launcher settings |
| Platform-specific | Windows/WSL paths and shells, 390px layout |

Order of pruning only, not keep or delete: high churn, past bug density and complex logic (state machines, async) are pruned last.

## Rules

1. No test only to raise coverage.
2. Before adding a test, search for an existing test of the same behaviour; extend it instead.
3. Test observable behaviour (output, rendered DOM, emitted messages, files on disk), not internals (private functions, call counts, state shape).
4. One layer owns each behaviour. Unit: logic and edge cases. Contract: wire shapes. E2E: the happy path of a critical journey. Do not repeat edge cases in E2E.
5. No tests of trivial getters/setters, type-only code, or framework/library behaviour.
6. Bug fix: exactly one regression test at the lowest layer that reproduces the bug.
7. Parameterize (`it.each`, Scenario Outline) when the same behaviour runs with different input. Do not merge unrelated behaviours into one table.
8. Changed behaviour: update the existing test. A new test file only for a new module.
9. E2E only for the critical journeys below.
10. The PR description states, per new test, the risk it covers. Test names state the behaviour; no risk comments in code.
11. A flaky test is fixed or deleted. No retry to hide it.
12. A behaviour every Engine adapter has or lacks (ADR 0012) is proven in the engine conformance suite (`packages/daemon/test/conformance`): one scenario with one engine-neutral reference sequence, run against every adapter, plus a support-table entry per adapter and a proof entry in `test/conformance/proofs.ts` (a scenario, a check, or "flag only" with its reason). Do not write a separate per-adapter test of the same behaviour; adapter-only edge cases stay in the adapter's own test file.
13. Journey or big-render test (several checks sharing one expensive setup, e.g. a daemon or a full app render): one setup, ordered steps in one test, each check `expect.soft(value, "<step name>")` so a failed step names itself and does not hide the next. Never merge a regression test into a journey; it keeps its own test, so its failure names the bug.

## Tags

Every test carries at least one keep-group tag. `vitest.config.ts` declares the tags (`vitest.tags.ts`); an undeclared tag fails the run, and a test file without a keep-group tag stops every run before a test starts, a single-file or IDE run of another file included.

| Tag | Kind | Meaning |
|---|---|---|
| `user-visible` | Keep group | See Keep rule. |
| `regression` | Keep group | See Keep rule. Counts as regression when the issue it fixes has the `bug` label, or a fix commit added the test. |
| `contract` | Keep group | See Keep rule. |
| `slow` | Speed | A file that takes long in a full run (measured from one JSON-reporter run). |
| `smoke` | Speed | A fast check of the core of a critical journey. |

- File level by default: `// @module-tag user-visible` at the top of the file. A file may carry several.
- `regression` is added next to the file's `user-visible` or `contract`, never instead of it: at file level only when every test of the file is one; otherwise on the regression test itself (`it("…", { tags: ["regression"] }, …)`) or on its `describe`. A regression test is found by the issue it names (test name, the comment above it, its `describe`) having the `bug` label, or by the commit that last wrote its call line being a fix (subject `fix…`, or `GH-<n>` with the `bug` label).
- A `describe` or a single test that differs adds its own: `describe("…", { tags: ["regression"] }, …)`. Tags add up; a test cannot drop a file tag. A file whose tests belong to different groups tags each `describe` instead of the file.
- `smoke` is on a few fast files (1 s or less each in a full run), one per covered critical journey: send (`first-send`), worktree (`create-worktree`), find in files (`find-in-files.test.ts`), terminal (`terminals`), SSH reattach (`ssh-reattach`), OpenCode providers and login (`opencode-providers.test.ts`). The permission, commit and stash journeys had a smoke file each in the React app; they come back with the Svelte component tests of `packages/web-svelte`. `--tags-filter=smoke` runs them in seconds.
- A test with no keep-group tag is a prune candidate. `npm run test:untagged` lists them (expected: none).
- Filter: `--tags-filter="!slow"`, `--tags-filter="regression || contract"`.

## Dev commands

| Command | Runs | When |
|---|---|---|
| `npm run test:changed` | Tests affected by uncommitted changes | While building |
| `npm run test:branch` | Tests affected by every change since `origin/main` | Before commit and before push |
| `npm run test:related -- <file>…` | Tests that import the given source files | Hooks, a single module |
| `npm test` / `npm run test:full` | Everything | Release (CI runs it, see below) |
| `npm run check:structure` | Import cycles and large files (Structure check) | Before push |

- Pass extra Vitest flags after `--`, e.g. `npm run test:changed -- --tags-filter="!slow"`.
- "Affected" (`test:changed`, `test:branch`) is the import graph plus the tests that read a changed file with fs or start it as a child process: Svelte component source text, `index.css`, `web-svelte/index.html` and `public/`, the daemon's `main.ts`, `wire.ts`, the example addon, the orchestration plugin (`vitest.changed.ts`). A test that starts reading a repo file adds its row there.
- A change to a file every test depends on without importing it (`package.json`, the lockfile, `tsconfig*.json`, `vitest.*.ts`, `packages/*/test/fixtures/**`) reruns the full suite (`forceRerunTriggers` in `vitest.config.ts`).
- `test:related` follows the import graph only (no `vitest.changed.ts` rows). The full run at release covers what the graph and the rows miss.
- Full run at release: `npm test` before the release commit. A change with no affected test (docs only) runs none and says so.

## CI

`.github/workflows/tests.yml`, on GitHub Actions (Node 22, npm cache, no secrets):

| Trigger | Runs |
|---|---|
| Pull request | `npm run typecheck`, `npm run check:structure`, then `vitest run --changed origin/<base>` (same selection as `test:branch`; a `forceRerunTriggers` file in the diff, the workflow file included, runs the full suite) |
| Push to a `release-*` branch, a `v*` tag, manual run | `npm run typecheck`, `npm run check:structure`, then `npm test` (full suite), then `npm run pack-check` (installs and starts the packed npm package) |
| Tag `desktop-v*`, manual run | `.github/workflows/desktop-release.yml` (`docs/desktop-release.md`): builds the installers on Linux, macOS and Windows; a tag also creates the draft release with `latest.json`. No tests run there: the check is that the three builds pass |
| Pull request touching `packages/desktop/**` (and the daemon files the app bundles), manual run | `.github/workflows/desktop.yml`: builds two test versions of the desktop app and runs its smoke test (`packages/desktop/smoke`, journey 13) on Linux, macOS and Windows |

No nightly full run. E2E (`npm run e2e`) does not run in CI; the desktop smoke test is the one exception.

## Structure check

`npm run check:structure` (`scripts/structure-check.ts`, CI included) reads `packages/*/src` without test files and fails on:

- **A new import cycle.** Runtime imports only, `import()` included; `import type` and type-only specifiers do not count. Only imports inside one package's `src` are followed. The message prints one cycle per group of files that import each other, then every import on a cycle that is not recorded.
- **A large file.** A `.ts`, `.tsx`, `.js`, `.mjs` or `.svelte` file that passes 800 lines, or its recorded limit. Generated files, `*.d.ts` and i18n dictionaries are excluded.

What existed when the check was added is recorded in `scripts/structure-baseline.json`: `files` (path → line limit) and `cycleImports` (every import that lies on a cycle). An entry that is no longer needed is ignored; remove or lower it when you see it.

Fix the change first: move the shared code to a third module, use `import type`, or put the new code in a new file. Change the record by hand only when that is worse than the problem, and give the reason in the PR description. Acceptable:

- A file or an import cycle that is recorded is renamed or moved: rename the entry.
- A large file gains lines that cannot live elsewhere (a new member of a wire union, a new case in a dispatch table): raise its limit to the present count.
- A recursive Svelte component (it imports itself or its parent): add the imports the message lists.

Not acceptable: raising a limit or adding an import only to make the check pass.

## Critical user journeys (E2E scope)

1. Start a session, send a prompt, see the reply, stop a turn.
2. Permission request: allow, always allow, deny.
3. Session restore after daemon restart and client reconnect.
4. Changes: view diff, commit, rollback.
5. Git: checkout branch, stash, resolve a conflict, graph actions.
6. Worktree: create, open, remove.
7. Files: open a file tab, find and replace in files.
8. Terminal: open, run a command, send output to chat.
9. SSH host side: attach, reattach, survive a disconnect.
10. OpenCode engine: provider login, pick a model, prompt, permissions.
11. Orchestration: start a worker, answer its question, read its result.
12. Narrow layout (390×844): the journeys above stay usable.
13. Desktop app: the app starts, connects to the daemon, opens a session, updates itself; Quit stops only the daemon it started. A first-run and platform-specific flow, so it qualifies although it is rarely used. Its E2E is `packages/desktop/smoke` (Playwright on the packaged app, no browser runner), run by `desktop.yml`; what a CI runner cannot do is the manual checklist `docs/desktop-webviews.md`.

A scenario that maps to none of these journeys is moved to a unit test or deleted. A ticket's acceptance criterion outside these journeys is verified by the UI tester's run and screenshots; its scenario is deleted before commit.

## Existing suite

The suite predates this policy. It is pruned one package at a time (`web`, `daemon`, `protocol`, `e2e`): score each test against the keep rule, delete or merge the rest, one PR per package.

- Unsure whether a test is in a keep group: keep it and list it in the PR description for the owner to decide.
- Regression tests have no marker: find the commit that added the test (`git log --follow`, `git blame`). Added by a bug fix (issue labelled bug, or a fix commit): keep.
- UI style tests: keep accessibility and layout checks (contrast, touch target size, no horizontal scroll at 390px). Delete tests that pin a className or a specific token value; screenshots cover those.
- No coverage threshold. Track unit cases per 1k source LOC and suite run time instead.
