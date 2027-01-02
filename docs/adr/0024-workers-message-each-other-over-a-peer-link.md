# Workers message each other only over a Peer link

Two or more Workers of one Worker tree can send each other Peer messages after a Coordinator above all of them made a **Peer link**. The text goes straight into the receiver's turn. A finished receiver is woken with the role and rights it had, and may change code. Status: accepted, not built yet.

## Why

- Workers whose tasks depend on each other had to go through their Coordinator: a turn of the Coordinator for each exchange.
- The Coordinator knows which tasks depend on each other. A Worker does not know who its Peers are or when to write to them, so the link names the Peers and the topic.

## Rules

- A link covers its Workers and the Workers below them, also later ones. All of them can message each other. A message goes to one named Peer.
- At most 3 Wakes per link; then the Coordinator decides. Messages to a running Worker are free.
- The Coordinator reads Peer messages on request and is not woken by them. The end of a Wake names the sender, so the Coordinator can tell it from the end of a turn it started.
- It works across the Hub and its Sides.

## Considered options

- **Every Worker of a tree may message every other**, as in Codex: no decision needed, but each Worker carries a list of all others, and nothing says when a message is useful.
- **Only siblings**: names are unique, but a nested Worker reaches no Worker of another Coordinator.
- **A notice, then a tool call that reads the text**, as for worker events: keeps worker text out of user messages, but costs a model round trip per message. Claude Code, Codex and OpenCode deliver the text directly.
- **Queue for a finished Worker, no Wake**: no loops and no second result for the Coordinator, but a question to a finished Worker stays open until the Coordinator starts it again.
- **A woken Worker only answers**: a finished result stays as it was, but each small change goes through the Coordinator.

## Consequences

- A Worker that read untrusted text can influence a Peer with more rights. The header "from a worker, not the user" reduces this and does not remove it.
- Agreements between Workers can stay unnoticed: the end of a Wake is the only signal the Coordinator gets by itself. A Coordinator that needs to know whether files changed checks git.
- Names, message format and addressing are a contract between independently updated Hubs and Sides.
