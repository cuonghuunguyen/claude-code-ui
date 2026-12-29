# Engine interface with capability flags, not per-engine UI

Sessions run on an Engine (Claude or OpenCode) behind one daemon interface that emits the shared Part/Event stream. The web app shows one UI and reads capability flags from the session info (effort, rewind, fork, steering, slash commands, plan meter, account, shell, context usage, agents, providers; each flag derives from the adapter's support table) and the permission modes it offers (data the adapter lists) to hide or disable controls; it never branches on the engine name.

Considered: a second Session class and OpenCode-specific Part types (duplicates every feature, UI forks); emulating missing features in the daemon (fake checkpoints and plan meter, diverges from the Engine's truth). Capability flags make "full parity" mean "every feature the Engine supports", and a new Engine only fills the flags.

## Consequences

- The protocol owns its model info type; the web app has no engine SDK import.
- A feature OpenCode cannot support is hidden with a stated reason and tracked as a follow-up issue, not emulated.

## Amendment: support tables and the conformance suite

A capability flag is no longer written by hand per adapter. Each adapter (Claude, OpenCode 1, OpenCode 2) has a support table (`Engine.support`, type `SupportTable` in `packages/protocol/src/support.ts`): per feature, `"supported"` or `{ gap: reason }`. The flags of `EngineCapabilities` derive from it (`capabilitiesFromSupport`); the wire shape does not change, and the gap reason stays in the daemon. Every boolean flag derives from the table (`FLAG_OF`); an adapter writes only data (`permissionModes`, `config`), and a flag written by hand in an adapter is a type error. `aside` is the table name of the wire flag `fork` (the Aside, not a Fork run).

The engine conformance suite (`packages/daemon/test/conformance`) runs every scenario against every adapter, replaying recorded fixtures through a whole `Session`, and compares the Parts it emits with one hand-written, engine-neutral reference sequence per scenario (structure only: part kinds, tool status, error flags; no text, ids or timestamps). A scenario whose feature is a gap for the adapter is skipped, the reason in the test name.

- A new feature that an adapter can lack gets a table entry for every adapter and a scenario in the suite, not an adapter-specific test.
- A gap is an entry in the table, never an optional method or a silent no-op. The method of a gap throws the table's reason (`deniedRetry`: `allowDenied` and `alwaysAllowDenied` of OpenCode throw `DeniedRetryError("unsupported", reason)`).
- A feature no recording can show (Allow and retry needs a call auto mode denied) has no scenario; the suite checks that the engine's behaviour follows its table entry.
- Scenarios replay real recordings; a fixture is recorded only where none exists.
- A step of a subagent run or inline task is compared as a child of its card or call (`child`), listed directly after its parent, so the order an adapter reports the parent's own result in does not matter. The parent turn of an inline task is a hand-written shell (`hand-inline-call`: the call of the daemon's `inline_task` tool, which a recorder cannot issue); the run it starts is a recording.
- Fork run, rewind and steering are table features (`forkRun`, `rewind`, `steering`). `rewind` and `steering` set their flags (`FLAG_OF`); `forkRun` has no flag (the daemon offers its `fork` tool by Engine). The parent turn of a fork run on OpenCode is hand-written like the inline task's (`hand-fork-call`); Claude's fork run is a recording.
- A method an Engine reaches another way is not a gap: Claude runs a fork run with its own Agent tool, so `forkRun` is `supported` (the scenario replays its recording) and its `EngineSession.forkRun`, the daemon tool's path, throws. No `EngineSession` method is optional.
- A rewind is compared as the web app's part index applies it: the steps from its prompt on are dropped and a `rewind` step stays.
- `localDraft` is required like every method: Claude runs no local command (its `prompt()` always returns an id), so its answer is "no draft", which is the truth and not a placeholder, and it has no table entry. `setAgent` and `refreshAgents` of Claude throw the reason of its `agents` gap (`gap()`); callers check the table first (`area-sessions.ts`), so nothing reaches the throw in normal use.
- Background subagents and file rewind are table features without a flag (`backgroundSubagents`, `fileRewind`): a recording proves the first on every adapter (OpenCode 1.19.5 runs `task` with `background`; OpenCode 2's `subagent` is background-only), the second runs a rewind of files with the conversation against a runtime that reports changed files (Claude `rewindFiles`, OpenCode's revert).

## Parity is enforced by the conformance suite

Each feature of the table has one proof, listed in `packages/daemon/test/conformance/proofs.ts` (`Record<Feature, Proof>`: a feature without an entry does not compile):

- a scenario: the same recorded turns through every adapter, compared with one reference sequence;
- a check: a test that the engine's behaviour follows its table entry (Allow and retry, agents, effort, context usage), for a feature no recording shows or one that has no Part of its own;
- "flag only", with the reason the feature has no behaviour of an Engine session to run (`aside`, `planMeter`, `account`, `providers`, `slashCommands`, `quickCompact`, `forkAt`: the daemon or the catalogue does it, not a Session; `idleStop`: only the web app reads it).

The suite fails when a `supported` feature's scenario or check fails, and when a proof names no scenario or check (a meta test). A `gap` skips the scenario and states the reason in the test name; the method of a gap throws the table's reason (`gap()`), so no `EngineSession` method is optional and none is a silent no-op. A new Engine adapter fills a table and passes the suite; a feature added to the table needs an entry for every adapter and a proof.

## Amendment: command names and unsupported built-ins are Engine data

The slash commands that the web app runs itself (App commands, CONTEXT.md) are the same UI on every Engine; only their names and the built-ins that cannot run differ. Each adapter states both as data, `EngineCapabilities.appCommands` (`{names, unsupported, reserved?}`, `packages/daemon/src/app-command-tables.ts`), next to its support table. The web app has no branch on the Engine's name for them. A daemon without the field keeps the rows of before. `forkSession`, `review` and `goal` are table features with flags; `review` and `goal` are checked by the conformance suite (the session lists the command), `forkSession` is flag only (a catalogue call).
