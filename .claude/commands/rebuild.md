---
description: Fetch, rebase, rebuild claude-ui, restart the daemon detached
argument-hint: "[--no-restart] [claude-ui start args]"
allowed-tools: Bash(git fetch:*), Bash(git rebase:*), Bash(git rev-parse:*), Bash(git diff:*), Bash(git status:*), Bash(git branch:*), Bash(npm install:*), Bash(npm run build:*), Bash(ps:*), Bash(cat:*), Bash(nohup:*), Bash(git worktree list:*), Bash(git -C:*), Bash(npm --prefix:*)
---

Run in the main checkout (REPO): the first path of `git worktree list`, also the checkout `exec` in `~/.config/claude-ui/daemon.json` points into. Every git and npm call runs there (`git -C REPO`, `npm --prefix REPO`). Stop at the first failing step and report it; never restart after a failure.

Arguments: `$ARGUMENTS`
- `--no-restart`: skip step 5.
- Any other args: the `claude-ui` start args for step 5 (replace the old ones).

1. Fetch: `git fetch --prune origin`.
2. Rebase: note `git rev-parse HEAD` as BEFORE. `git rebase --autostash @{u}` (no upstream: `origin/main`). Conflict: `git rebase --abort`, report the conflicting files, stop.
3. Install: `git diff --quiet BEFORE HEAD -- package-lock.json` reports a change → `npm install`.
4. Build: `npm run build -w claude-code-ui`.
5. Restart detached:
   - Daemon pid = `pid` in `~/.config/claude-ui/daemon.json`. Launcher pid = its parent (`ps -o ppid= -p <pid>`) when that process's args contain `claude-ui`.
   - Start args (default: the same params as the running daemon): `$ARGUMENTS` minus `--no-restart` when given; else the launcher's args after `.../claude-ui` (`ps -o args= -p <launcher>`); no launcher: the daemon's own args after `.../cli.js` (`ps -o args= -p <daemon>`); no running daemon: none. Add `--no-open`.
   - Use SIGKILL on the daemon, never SIGTERM on it or its launcher: SIGTERM is a quit and ends the Claude CLIs; after SIGKILL the CLI holder keeps them and the next daemon reattaches (docs/spec.md "CLI holder"). OpenCode turns, inline runs, bash mode commands and terminals still end.
   - The restart cuts this session's connection. So before the restart, send the user the summary of steps 1-4 and the start args. Then run ONE Bash command as the last action of the turn, filled with the pids and args:

     ```sh
     nohup perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' /bin/bash -c 'sleep 2; kill -KILL <daemon> 2>/dev/null; for i in $(seq 20); do kill -0 <daemon> 2>/dev/null || kill -0 <launcher> 2>/dev/null || break; sleep 0.5; done; kill -KILL <launcher> 2>/dev/null; sleep 2; echo "--- $(date) start" >>~/.config/claude-ui/daemon.log; cd <REPO> && exec node packages/claude-ui/dist/launcher.js <args> >>~/.config/claude-ui/daemon.log 2>&1 </dev/null' >/dev/null 2>&1 </dev/null &
     ```

   - No running daemon: same command without the kill part.
   - Tell the user: log and Tailscale link in `~/.config/claude-ui/daemon.log`; the session reconnects after the restart.

Output: terse. One line per step (ok / skipped / failed + reason), new HEAD short hash and subject.
