# Engine interface with capability flags, not per-engine UI

Sessions run on an Engine (Claude or OpenCode) behind one daemon interface that emits the shared Part/Event stream. The web app shows one UI and reads capability flags from the session info (permission modes, effort, rewind, fork, steering, slash commands, plan meter, account, shell) to hide or disable controls; it never branches on the engine name.

Considered: a second Session class and OpenCode-specific Part types (duplicates every feature, UI forks); emulating missing features in the daemon (fake checkpoints and plan meter, diverges from the Engine's truth). Capability flags make "full parity" mean "every feature the Engine supports", and a new Engine only fills the flags.

## Consequences

- The protocol owns its model info type; the web app has no engine SDK import.
- A feature OpenCode cannot support is hidden with a stated reason and tracked as a follow-up issue, not emulated.

## Amendment: support tables and the conformance suite

A capability flag is no longer written by hand per adapter. Each adapter (Claude, OpenCode 1, OpenCode 2) has a support table (`Engine.support`, type `SupportTable` in `packages/protocol/src/support.ts`): per feature, `"supported"` or `{ gap: reason }`. The flags of `EngineCapabilities` derive from it (`capabilitiesFromSupport`); the wire shape does not change, and the gap reason stays in the daemon. A flag not yet covered by a table stays hand-written until its feature joins the table.

The engine conformance suite (`packages/daemon/test/conformance`) runs every scenario against every adapter, replaying recorded fixtures through a whole `Session`, and compares the Parts it emits with one hand-written, engine-neutral reference sequence per scenario (structure only: part kinds, tool status, error flags; no text, ids or timestamps). A scenario whose feature is a gap for the adapter is skipped, the reason in the test name.

- A new feature that an adapter can lack gets a table entry for every adapter and a scenario in the suite, not an adapter-specific test.
- A gap is an entry in the table, never an optional method or a silent no-op. The method of a gap throws the table's reason (`deniedRetry`: `allowDenied` and `alwaysAllowDenied` of OpenCode throw `DeniedRetryError("unsupported", reason)`).
- A feature no recording can show (Allow and retry needs a call auto mode denied) has no scenario; the suite checks that the engine's behaviour follows its table entry.
- Scenarios replay real recordings; a fixture is recorded only where none exists.
- A step of a subagent run or inline task is compared as a child of its card or call (`child`), listed directly after its parent, so the order an adapter reports the parent's own result in does not matter. The parent turn of an inline task is a hand-written shell (`hand-inline-call`: the call of the daemon's `inline_task` tool, which a recorder cannot issue); the run it starts is a recording.
- Fork run, rewind and steering are table features (`forkRun`, `rewind`, `steering`). `rewind` and `steering` set their flags (`FLAG_OF`); `forkRun` has no flag (the daemon offers its `fork` tool by Engine). The parent turn of a fork run on OpenCode is hand-written like the inline task's (`hand-fork-call`); Claude's fork run is a recording.
- A method an Engine reaches another way is not a gap: Claude runs a fork run with its own Agent tool, so `forkRun` is `supported` (the scenario replays its recording) and its `EngineSession.forkRun`, the daemon tool's path, throws. No `EngineSession` method is optional.
- A rewind is compared as the web app's part index applies it: the steps from its prompt on are dropped and a `rewind` step stays.
