# Orchestration (workers)

One session (the **coordinator**) can start and steer other sessions (the **workers**). Off by default.

## How to use

1. Open **Settings › Orchestration** and turn on **Enable orchestration**.
2. Start a new session (or send the next prompt in an existing one; the setting applies at a session's next start).
3. Ask it to use workers, for example: "Split this into two tasks and start a worker for each in its own worktree."
4. Workers show in the sidebar under their coordinator, as normal sessions you can open. A worker's own workers show under the same coordinator, named `parent › child`.
5. A worker's permission requests and questions come to you directly, never through the coordinator. They show up like any other request, and on the [Focus page](focus). The coordinator can see that a worker waits for you with `worker_list`, but cannot answer.
6. A question of the coordinator itself does not block its turn. The tool call is answered at once with "Not answered yet". The coordinator continues work that does not depend on it, or ends its turn. The session does not turn to needs-input, and the question card stays open. When you answer, the coordinator gets your answer as a new prompt (`[claude-ui question answer] …`). A dismissed question sends the prompt too. Stop does not close the card. An open question survives a restart.

## Settings

| Setting | Does |
| --- | --- |
| **Enable orchestration** | Every session, workers too, gets the worker tools. |
| **Maximum workers per tree** | How many workers one coordinator you start may run at once, counting its workers' workers (1 to 20, default 4). Each coordinator has its own count. |
| **Close finished workers** | A worker that ends its turn with nothing pending closes its Claude process and stops counting toward the limit (default on). Not while you have it open in a tab. The coordinator can keep a worker open. |
| **Worker mode** | The [permission mode](permissions) of a new worker when the coordinator does not pick one. Default: the coordinator's own mode (bypass becomes auto). |
| **Notifications from workers** | Turn it off and a worker that finishes or fails sends no push, desktop or in-app notification. Its coordinator still hears. A worker's permission request or question always notifies you. |

Fixed limits (no setting):

- A coordinator (you or a worker) runs at most 4 workers at once.
- Workers nest two levels deep: you start workers, a worker may start its own (for example a tester and a reviewer).
- A running worker that sends nothing for 55 minutes raises a stall alert to its coordinator.
- While a coordinator (a session that has started workers; never a plain session) waits on running workers, subagents or background commands, it gets a one-line keep-warm message 55 minutes after its last turn, so its prompt cache stays warm instead of being rewritten at full price when the next worker event arrives. The message shows as a small notice row.
- The daemon has no limit on the total number of workers across coordinators.

## Worker trees and the orchestration plugin

A worker can start workers of its own (two levels deep at most). Its `worker_start` card for a higher mode names the chain, for example `started by worker implementer`. Each coordinator hears only its own workers.

The `orchestration` plugin of this repository adds four agent types a worker can run as (`worker_start` with `agent`): `orchestration:planner`, `orchestration:implementer`, `orchestration:ui-tester` and `orchestration:reviewer`, and the `orchestrate-tickets` skill that runs a ticket through them. Install it once:

```
claude plugin marketplace add cuonghuunguyen/claude-code-ui
claude plugin install orchestration@claude-ui
```

Or use the Plugins dialog. The reviewer needs the `pr-review` skill; acceptance uses `playwright-cli`.

## Workers that message each other

Workers whose tasks depend on each other can talk directly. Ask the coordinator for it, for example "link the server and the web worker so they agree on the protocol". It makes a **Peer link** with a topic, and says for each worker what its task is and when to write to it.

- A message goes straight into the other worker's turn. A finished worker is woken and may change code, at most 3 times per link; then the coordinator decides whether to renew the link.
- A link also covers the workers below the linked ones.
- A worker you stopped is not woken.
- At the worker cap a wake waits until a worker ends.
- The coordinator is not woken by these messages. It can read them, and the turn end of a woken worker names who woke it.
- In both sessions a message shows as its own row with a link to the other session.
- A message is from a worker, not from you: it gives the receiver no permission.
- Workers on a side take part when that side runs the same or a newer Claude UI.

## The worker tools

<details>
<summary>The 14 tools the coordinator gets (an MCP server inside the daemon)</summary>

| Tool | Does |
| --- | --- |
| `worker_start` | Start a worker in a folder or in a new git worktree, with a first prompt, optionally as an agent type |
| `worker_send` | Send a message to a worker (steers a running turn) |
| `worker_wait` | Wait for a worker event: denied, turn end, error, stalled |
| `worker_read` | Read a worker's recent timeline (a path such as `implementer/reviewer` reads a worker below you). `part` and `offset` read one long reply whole, page by page |
| `worker_list` | List workers and their state, with what a worker waits for you to answer (`tree` lists every worker below you) |
| `worker_stop` | Interrupt a worker's running turn |
| `worker_close` | Close a worker's Claude process (the session stays) |
| `worker_keep_open` | Keep a worker's Claude process after its turns |
| `worker_remove` | Delete a finished worker's session for good |
| `worker_targets` | List the folders where workers can start |
| `peer_link` | Link workers so that they can message each other, or renew a link |
| `peer_unlink` | End a link |
| `peer_list` | Show links, wakes left and the messages |
| `peer_send` | Used by a linked worker: send a message to another |

</details>

## Codex {#codex}

With [Codex](codex) on (experimental), a Codex session can be a coordinator, and every coordinator can start a Codex worker (`worker_start` with `engine: "codex"`).

- A Codex worker has no agent type and cannot run in **Don't ask**.
- A Codex session gets the worker tools only when it is created with orchestration on.
- Codex workers on a side are not possible yet.

## Good to know

- A worker is a normal session. You can open it, type in it and answer its requests yourself. The first answer wins.
- A worker in a more permissive mode than its coordinator needs your OK on the `worker_start` card.
- A turn end event holds the first 4000 characters of the worker's reply. For a longer reply the coordinator reads the rest with `worker_read` (`part`, `offset`).
- A **stalled** event tells the coordinator that a worker needs a look. Reasons: the Claude process ended in the middle of a turn, a new turn never started, or the worker sent nothing for 55 minutes. The worker is not stopped, and the coordinator decides. The worker's `stalled` field in `worker_list` clears with its next message.
- A finished worker resumes on its next message (about 4 s plus MCP start).
- `worker_close` refuses a worker that has running workers of its own; `worker_remove` refuses a worker that has any worker below it (remove those first).
- A `worker_start` over a limit asks you nothing: the worker gets the error at once.
- High-tier requests are always yours. The coordinator can still stop or close the worker.
- A coordinator on your main window can start workers in a project of a running side (WSL, Docker, SSH). The card names the side (`on WSL: Ubuntu`). The worker runs on that side; answer its requests in the main window. A side on an older Claude UI is refused: update it in Settings > Sides. A coordinator that runs on a side starts workers on that side only.
- Workers count toward your plan usage like any session.
