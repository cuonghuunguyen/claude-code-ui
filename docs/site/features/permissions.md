# Permissions & modes

Before Claude runs a tool (a command, a file edit), it may ask you. This works exactly like Claude Code, with the same rules.

<img class="only-light" src="/screenshots/permissions.png" alt="A permission request for a file edit, with its diff and the Allow and Deny buttons">
<img class="only-dark" src="/screenshots/permissions-dark.png" alt="A permission request for a file edit, in dark mode">

## How to answer a permission request

A card appears above the prompt box. It shows the tool and what it wants to do (the command, or a diff for an edit).

| Button | Does |
| --- | --- |
| **Allow once** | Runs it this time. |
| **Allow always** | Runs it and saves a rule so Claude does not ask again for the same thing. The card shows the rule first. |
| **Deny** | Blocks it. Type in **No, and tell Claude what to do differently** to tell Claude why. |

- For a file edit, **Edit content** lets you change the text before you allow it.
- A request waiting for you is also listed on the [Focus page](focus) and can send a [notification](notifications).

## Questions

Claude may ask a multiple-choice question: pick an option (or type your own) and click **Submit**; several questions page with **Back** and **Next**. **Dismiss** skips it and stops the turn, like <kbd>Esc</kbd> in Claude Code.

## Permission modes

The mode decides what happens before a tool runs. Change it with the picker under the prompt box, or press <kbd>Shift</kbd>+<kbd>Tab</kbd> to cycle.

| Mode | What happens |
| --- | --- |
| **Ask before edits** | Asks before edits and commands (the default). |
| **Edit automatically** | File edits run without asking. Commands still ask. |
| **Plan mode** | Claude only reads and plans. It shows the plan and asks before it starts. |
| **Auto mode** | A classifier decides what is safe to run. |
| **Don't ask** | Denies anything not already allowed by a saved rule. |
| **Bypass permissions** | Runs everything without asking. Hidden unless you start with `--allow-bypass`. |

## Plan mode

When Claude finishes a plan, the card shows it with three buttons:

- **Yes, manually approve edits:** start, and ask before edits.
- **Yes, and auto-accept edits:** start, and edit without asking.
- **No, keep planning:** stay in plan mode. Type what to change.

## Tune OpenCode auto mode

In an OpenCode session, auto mode writes each decision to a local log (Settings › Engines › OpenCode auto mode; on by default). When it hands you a card and you answer it, your answer is saved as a label. Two commands use the log. Both wait for an idle session ("Stop the turn first" otherwise), and only run when you type them: a coordinator cannot send them to a worker.

- `/auto-mode-eval [limit] [all] [all-projects] [model=provider/model]` replays logged cases through the classifier with your current rules, 50 by default, and shows the agreement with your answers. `all` compares with the earlier verdicts instead. Each case is one classifier call.
- `/auto-mode-improve [limit] [all-projects]` shows the session model your rules and the asks you decided, and gets suggestions for the Allow, Block and Environment lists. It changes nothing.

Only the asks that became a card get a label. Allowed and blocked calls show no card, so they have none.

## Good to know

- Rules you save with **Allow always** are Claude Code's own rules. The `claude` CLI uses them too.
- The models and modes on offer depend on your Claude account.
- In an OpenCode session the permission card, the Stop label and the working placeholder name OpenCode. An inline task of an OpenCode 1 session also asks in **Ask before edits** (see [Inline tasks](inline-tasks#opencode-sessions)).
