# Claude CLI kept by a holder process

Main Claude CLIs run under a CLI holder: a detached process per config dir, build and holder schema that the daemon starts and that owns each CLI's stdio. A daemon that crashes, is killed or restarts for an update leaves its CLIs running there; the next daemon reattaches to them (docs/spec.md "CLI holder").

## Why

A daemon exit closed the CLI pipes, so every running turn ended with it. The SDK takes a custom spawner (`spawnClaudeCodeProcess`), and a running CLI accepts a new `initialize`: it re-registers hooks and returns the permission requests and questions it still waits on. A spawner that connects to a process outside the daemon is enough to keep the turn.

## Considered

- The launcher as holder: rejected. The in-app update never updates the launcher, so a holder bug could not be fixed by an update; attach-started Hubs, Sides and dev runs have none; it ends with its terminal.
- One holder process per CLI: rejected as default (about 45 MB per live session instead of once).
- A per-line ack and a journal of our own, so nothing is replayed twice: rejected. ADR 0001 keeps the SDK transcript as the only store; the transcript holds every complete message, so the holder replays only the lines since the last turn end and the daemon leaves their transcript copy out.
- Re-running a daemon tool call that was in flight at the cut: rejected; the daemon answers it with a tool error (no second worker or inline run).

## Consequences

- The normal update restart does not wait for turns of held CLIs: it exits at once and the held turns continue under the holder, the next daemon reattaches. It still waits for what the holder does not keep: OpenCode turns, Claude sessions without the holder (`CLAUDE_UI_HOLDER=0`, start fallback), daemon-run work (bash mode, inline runs) and terminal CLI turns.
- After a crash a turn runs on headless until it ends; an unattached CLI ends after the Idle close minutes. A quit (Ctrl+C, terminal closed, SIGTERM) still ends the CLIs.
- The holder protocol is a contract between builds: a daemon drives a holder whose schema range overlaps its own, `hello` and `closeAll` never change, so any daemon can end an old holder's CLIs.
- An update keeps the version folder a live holder runs from.
- OpenCode servers are not kept yet.
