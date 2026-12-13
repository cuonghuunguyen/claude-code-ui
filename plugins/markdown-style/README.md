# markdown-style

Rule `response-format.md` for claude-ui: replies open with the shortest complete answer and fold the depth in `<details>` sections, which claude-ui renders as collapsible cards. claude-ui loads this plugin itself, always (no setting); it needs no install. Its `SessionStart` hook adds the rule to a Claude session at `startup`, `clear` and `compact`; OpenCode sessions get the same text with every prompt.
