# Focus page

One page that shows, per session, what needs you, what is working and what finished while you were away. Requests are answered right there.

![The Focus page with two sessions waiting, one working and two finished](/screenshots/focus.png)

## How to use

1. Open **Focus**: the row at the top of the sidebar, or the pinned **Focus** tab. The number shows how many sessions wait for an answer.
2. **Needs you** lists the requests, then sessions that need a look. Pick a row (click or arrow keys).
3. Answer a request in place, the same way as in the session: **Allow once**, **Allow always**, **Deny**, or answer the question.
4. Press **Next waiting** (or <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>↓</kbd> from anywhere) to jump to the next request.
5. **Working** shows what each running session does now and, with a task list, its progress ("2 of 5"). Click a row to open the session.
6. **Finished while you were away** lists sessions that ended a turn since you last looked, with the last line of the answer and the task summary.
7. Error, quiet, finished and usage-limit rows have a button beside them: **Open session**, or **Cancel continue** on a usage-limit row to stop the scheduled continue.

## Good to know

- Rows come in a fixed order: escalated, permission, question, error, usage limit, quiet. The header says how many need you, how many to review and how many work.
- **Quiet** is information, not an alarm: a running session with no event for 5 minutes and no running tool. Check it, it may be fine.
- Each list shows 5 rows and **+N more**.
- Error and finished rows go away when you open the session. Finished rows also go after 24 hours.
- The number on the tab and the title counts only sessions that wait for you (escalated, permission, question).
- The usage-limit row shows also while auto-continue is off. Then it has no **Cancel continue**.
- A [worker](orchestration) row is nested under its coordinator.
- Error rows and unread finished rows are still there after a page reload or a daemon restart.
- The detail of a request shows the tool and its command once, in the request card.
- Answered requests shrink to one line until you leave the page.
- Each request gets a **tier**. **Low** is a plain read (or, in some repos, an edit) inside the session's folder. Everything else is **high**. A high one shows **High tier · always asks** and has no **Allow always** here. Only you can answer it (see [Orchestration](orchestration)).
- **Escalated** marks a worker's permission request or question. It goes to you directly; its coordinator does not see it.
- **Come back to** lists the replies you marked with [I'll be back](timeline#ill-be-back), with the note and the reminder time. A reminder that is due shows here too.
- You can also open it with the link `#focus`.
- Focus opens also while the bottom panel is maximized. The side and bottom panels stay while Focus shows, so the prompt box does not jump when you switch between Focus and a session.
- With **Next for you** on (see [Settings › Sessions › Features](../reference/settings#features)), a finished row has a chip with the predicted next prompt. Click it to put the text in that session's prompt box.
- While Focus is open, [in-app notifications](notifications) for requests are hidden: you already see them here.
- **Discussions · N** lists open [Discussions](discussion) with the number of Points. **End discussion** sends one that is open and has no outcome being written; **Send update** sends the changes of a sent one; **Open** scrolls to its panel.
- **Recent context · signal only** in the detail of the selected row shows what the session did lately:
  - A summary line for the last turn: "Last turn · 4 tool calls · 1 edit (glossary.md) · 1 question".
  - Each group of tool calls shows the last two call descriptions (the call's description, else the file name) and "+N more". With no description it shows the usual count.
  - An assistant text shows its last paragraph, which is its latest status.
  - The question that waits for you is never part of it: the request card already shows it.
