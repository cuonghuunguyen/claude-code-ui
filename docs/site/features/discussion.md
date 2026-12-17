# Discussion mode

Talk about parts of one reply in side chats, then send the decisions back to the session as one turn. The session keeps working meanwhile.

![A reply with two Points: one with its outcome, one still open](/screenshots/discussion.png)

## How to use

1. Click **Discuss** on a reply (the chip in the reply action row), or select text in a reply and click **Discuss**. The chip opens a **Point** on the whole reply. The selection opens a Point on the selected text.
2. A Point is an [aside](aside) forked at the latest message of the session. Type your question in its popup. The first message creates the Point.
3. Add more Points on other parts of the same reply. A Discussion panel under the reply lists them, one row per Point, with status and outcome.
4. Press **Done** in a Point popup. The Point writes its **outcome**: at most 3 short lines. Click **Edit outcome** to change the text, then **Save**.
5. Press **End discussion** in the banner above the prompt box. The outcomes of all Points go to the session as one folded turn. The agent answers it.

## Good to know

- After the outcome is written, **Done** only closes the popup. After more chat in the Point it reads **Regenerate** and writes a new outcome. A panel row of a Point you have not opened since the page loaded also offers **Regenerate**.
- A selection Point is highlighted in the reply. Hover or tap the highlight to see its outcome. A whole-reply Point is a chip at the top of its panel.
- **End discussion** first writes the outcomes of open Points, then sends. While the agent runs a turn, the send waits in the queue ("Discussion: N points"). **Cancel send** in the banner takes it back.
- A normal message in the session also ends the discussion. The outcomes and your message go in the same turn.
- **Cancel discussion** deletes all Points and their chats. Nothing is sent.
- **Skip** leaves a Point out of the send. **Include** puts it back. **Delete point** removes it and its chat. Deleting the last Point removes the Discussion.
- A failed outcome shows **Retry**. **End discussion** also tries failed outcomes again.
- A Point is read-only like an aside, and it is told to discuss only that part, run no state-changing command and answer short.
- A session has one open Discussion. Starting one on another reply asks "End the discussion on the other reply first?". **End and start** ends the first one and starts the new one.
- After the send the panel folds to its header. **Show points** unfolds it.
- Change an outcome after the send: the Point shows **Edited since sent**. **Send update** sends one more turn with the changed Points.
- [Focus](focus) lists open Discussions as "Discussions · N", with **End discussion** (while no outcome is being written) and, for edited sent ones, **Send update**. **Open** scrolls to its panel.
- Discussions are stored by the daemon. They survive a page reload and a restart. A restart during the send turns the Discussion back to open: press **End discussion** again. A message you typed is kept.
- Works on the sessions of a Side too. The Side keeps the Discussion and runs its turns. Not available for an Engine that cannot fork (same limit as an aside).
- Points are not listed as sessions and have no **Keep as session**.
