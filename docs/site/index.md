---
layout: home
title: claude-code-ui · A local workbench for Claude Code and OpenCode
titleTemplate: false
description: Open-source web UI, GUI and web IDE for Claude Code and OpenCode. A local-first workbench to run both side by side, orchestrate workers, review every change, from your browser or phone. No cloud, no telemetry.

hero:
  name: claude-code-ui
  text: One workbench for your coding agents
  tagline: Claude Code and OpenCode in one UI, with the same prompts, permissions, Rewind and orchestration. Everything runs on your machine, and you reach it from your browser or phone.
  actions:
    - theme: brand
      text: Install in 30 seconds
      link: /guide/install
    - theme: alt
      text: A quick tour
      link: /guide/tour
    - theme: alt
      text: GitHub
      link: https://github.com/cuonghuunguyen/claude-code-ui

features:
  - title: Two engines, one UI
    details: Pick Claude Code or OpenCode per session. Same timeline, permissions and Rewind.
    link: /features/opencode
  - title: A team, not a chat
    details: A coordinator runs workers in parallel; either engine can coordinate or work. It also has inline tasks and forks.
    link: /features/orchestration
  - title: Answer from anywhere
    details: The Focus page, push notifications and the phone app show what waits for you.
    link: /features/focus
  - title: Review every change
    details: Diffs, local history, a git graph, files and a terminal next to the chat.
    link: /features/changes
  - title: Agents that show
    details: Charts, diagrams and widgets render inside replies.
    link: /features/visualize
  - title: Yours, and private
    details: Addons from git. No cloud, no relay, no telemetry.
    link: /features/addons
---

## 30-second install

You need Node.js 22+ and Claude Code logged in (`claude login`).

1. Install it and start it:
   ```sh
   npm install -g claude-code-ui
   claude-ui
   ```
2. It prints a link and a QR code. Open the link.
3. Add the launcher: **Settings › Launcher › Launcher shortcut** puts Claude UI in the Start menu (Windows), Applications (macOS) or the app menu (Linux). Next time, start it from there, no terminal needed.

Just trying it? `npx claude-code-ui` runs it without installing. [More details](/guide/install).

Or let your AI assistant install it. Paste this into Claude Code:

```text
Install claude-code-ui by following https://claudecodeui.cuonghuunguyen.app/install.md
```

<img class="only-light" src="/screenshots/workspace-light.png" alt="claude-code-ui: projects and sessions on the left, a session in the middle, the changes panel on the right">
<img class="only-dark" src="/screenshots/workspace-dark.png" alt="claude-code-ui in dark mode">

::: info Unofficial
claude-code-ui is a community project. It is not made by or affiliated with Anthropic.
:::
