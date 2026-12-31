# Channels speak a protocol of our own, above the Engines

A **Channel** connects a chat platform or a webhook to sessions of any Engine. The Daemon runs each **Channel server** as a child process and talks to it in JSON lines over stdio. It sends events with a meaning (a final answer, a permission request, a question, a status), each with a ready text. The Channel server draws them with what its platform can show.

## Why

- The Session API (`sendPrompt`, `respond`, `answer`, the part stream) is the same for Claude, OpenCode and Codex. A host above it needs no code per Engine.
- Platforms differ in API and display: buttons, message edits, files, text length. The Daemon must not know them. With an event and a text fallback, a simple server prints the text and a rich one draws buttons.
- Sender checks, routing, chat commands and text answers are the same for all platforms, so they are in the Daemon once.

## Rules

- One process per Channel for all daemons of one config dir: a platform such as Telegram allows one consumer per bot token.
- A message reaches a session only from an allowed user in a chat with a **Chat link**. The user allows both in claude-ui.
- Never sent: partial text, thinking, tool calls, tool output, diffs, prompts typed in claude-ui. A permission request carries a short form of its input.

## Session content leaves the machine: exception to ADR 0003

A chat platform is a third-party server that receives session content. This is allowed for a Channel the user turned on, and only for sessions linked to one of its chats. Off by default; the dialog that turns a Channel on names what is sent. Answering permission requests and questions from chat is a second switch, off by default.

## Own store: exception to ADR 0001

`channels.json` in the config dir holds the Channels, allowed users and Chat links: they exist outside any transcript. Tokens are in `secrets.json`. The fourth exception, after `sessions.json`, Local history (ADR 0010) and Scheduled tasks (ADR 0022).

## Considered options

- **Claude Code's channel protocol** (`claude/channel`, MCP): existing Telegram and Discord servers would work. It carries text and permission requests only: no questions, no turn result, no status. Its permission messages name no chat and no sender, and the official Telegram server sends each request to every allowed direct chat. It is a research preview. Rejected, also as a compatibility level: two levels to test for few servers.
- **Our messages over MCP**: MCP brings tools with schemas, which a Channel does not need. The agent gets one Daemon tool, `channel_send`.
- **The Daemon renders per platform**: every platform change would be a Daemon release.
- **Channels as Addons**: an Addon runs in a browser frame (ADR 0006); a Channel must work with no browser open.

## Consequences

- Channel servers written for Claude Code do not work without a rewrite.
- A Channel server runs with the rights of the user. Turning it on means trusting its code, also for the user IDs it reports.
- The protocol is a public contract: it has a version, and a change that breaks servers needs a new one.
