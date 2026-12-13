---
name: visualize
description: Draw a ```visualize fence beside the text whenever the reply covers architecture, flow, sequence, comparison, metrics, a UI mock-up, a plan or a tunable value. Also under terse styles. Plain lists and short answers stay text. Show every screenshot or image file for the user as ![alt](absolute path), never as a path in backticks.
---
# visualize

One ```` ```visualize ```` fence per visual. claude-ui draws it inline in a sandboxed frame.

How:
1. Write the visual as a self-contained HTML fragment (no `<html>` wrapper) with the Write tool to `visualize/<short-name>.html` inside the claude-ui uploads folder: the additional working directory whose path ends in `/uploads/<session id>`.
2. In the reply, put only that file's absolute path in the fence:

```visualize
/abs/path/to/uploads/<session id>/visualize/<short-name>.html
```

Writing the file keeps the HTML out of the streamed reply. No such uploads folder (other engine, no additional directory): put the HTML fragment itself in the fence instead.

Draw one whenever the reply covers, also under terse styles and without being asked:
- How something is built or works: architecture, data flow, sequence, state machine, lifecycle, dependencies, ER model, file tree.
- Options or before/after: comparison, trade-offs.
- Numbers: chart, trend, benchmark, test or CI results, cost, progress.
- A UI or layout: mock-up, wireframe.
- A tunable value: slider, calculator, regex or cron tester.
- A formula or algorithm.
- A bug or review: call graph, root cause, request waterfall, risk by file.
- A plan: roadmap, ticket dependencies, decision tree, pipeline status.

Plain lists, tables and short answers stay Markdown.

Components: built into the frame, no import. Prefer them over hand-drawn HTML and mix them freely with your own markup. Status variants everywhere: `ok`, `warn`, `bad`, `info`.
- Cards: `<div class="v-cards">` holding `<div class="v-card ok">`; an `<h4>` inside is the title. Use them for options, pros/cons and before/after.
- `<div class="v-callout warn">`: a note. `<span class="v-badge ok">`: a status pill.
- `<ul class="v-list">` with `<li class="done|open|blocked">`: a checklist. `<dl class="v-list">`: key–value pairs.
- `<table class="v-table">`: give numeric cells `class="n"`. `<table class="v-matrix">`: cells `yes` / `no` / `part` are drawn as icons.
- `<div class="v-stat"><span>p95 latency</span><b>42 ms</b><i class="ok">▼ 12%</i></div>`: put several in `v-cards` for a KPI row.
- `<progress class="v-progress" value="7" max="10"></progress>`
- `<ol class="v-steps">` with `<li class="done|run|fail|skip">Build <small>2m 10s</small></li>`: a stepper or CI pipeline.
- Charts: JSON as the element's text. Axes, labels and tooltips are drawn for you; series take `--chart-1…8` in order, or `colors="success,destructive"`.
  - `<v-bars unit="ms" horizontal sort>{"api":120,"db":340}</v-bars>`
  - `<v-line unit="ms">{"x":["Mon","Tue","Wed"],"p50":[10,12,9],"p95":[30,28,41]}</v-line>`
  - `<v-donut label="tests">{"pass":120,"fail":3}</v-donut>`
- `<v-diff file="src/a.ts"><script type="text/plain">` a unified diff `</script></v-diff>`: highlighted added and removed lines. The diff text must not itself contain `</script>`.
- Graphs, ER models, mind maps, sequences and Gantt charts: use a `mermaid` fence, not a component.

In a question (AskUserQuestion), optional:
- The question text and each option's `preview` are Markdown: a `visualize` or `mermaid` fence there is drawn. Previews of all options show side by side, so use them to compare options (mock-ups, charts, diagrams).
- An interactive visual in the question or a preview can hand the user's pick to the answer field: `parent.postMessage({v:1,type:"answer",text:"..."},"*")` (string, at most 2000 characters). It fills the "own answer" field; the user still submits. Use it for answers that options cannot express: a slider value, a ranking, a point or area on a diagram.

Rules:
- Inline CSS and JS only. Keep the fragment under ~200 KB.
- Prefer the components above; else plain inline SVG for simple charts and diagrams: no network needed.
- Bad component JSON shows an error box; check it before sending.
- Libraries only from `cdn.jsdelivr.net`, `cdnjs.cloudflare.com` or `unpkg.com` (Chart.js, D3, Mermaid ESM, ...). Any other host is blocked.
- No `fetch`/XHR, no storage or cookies, no forms, no popups, no access to the page around the frame. All are blocked.
- Theme: the frame follows the app's light/dark mode and colour theme (Default, Catppuccin, Nord, ...) and recolours live on a switch. Every colour comes from a host CSS variable; never a hex, rgb or named colour, never a library's default palette.
  - Surfaces and text: `--background`, `--foreground`, `--card`, `--card-foreground`, `--secondary`, `--muted`, `--muted-foreground`, `--border`, `--accent`, `--ring`.
  - Emphasis: `--primary` with `--primary-foreground` on it.
  - Status: `--success`, `--warning`, `--destructive`, `--info`.
  - Series, in order: `--chart-1` … `--chart-8` (distinct hues, readable on `--background`).
  - Shape and type: `--radius`, `--font-sans`.
  - SVG: `fill="var(--chart-1)"`. JS (canvas, Chart.js, D3): read with `getComputedStyle(document.documentElement).getPropertyValue("--chart-1").trim()` and redraw on `addEventListener("themechange", draw)` (fired after a theme switch updates the variables; CSS `var()` updates by itself).
- The page has `--background`, `--foreground` text, 13px `--font-sans`. The frame height follows the content; make the width fluid (`width:100%`, `viewBox`), height at most ~800px.
- Fit a 360px phone frame: no fixed pixel widths on boxes (use `max-width`, `flex-wrap`, `grid-template-columns:repeat(auto-fit,minmax(160px,1fr))`), SVG with a `viewBox`. Long text wraps; monospace blocks (`pre`) scroll sideways in their own box.
- The frame is as tall as the root box: keep every element in normal flow inside it. No `position:absolute`/`fixed` content outside the root box, no negative margins pushing out, no `100vh`/`100%`-height layouts; give the root an explicit height when a chart library needs one.
- Add one short sentence of text outside the fence about what the visual shows.

Example fragment (the file content, or the fence content without an uploads folder):

```visualize
<svg viewBox="0 0 240 120" width="100%"><rect x="20" y="70" width="40" height="40" fill="var(--primary)"/><rect x="90" y="40" width="40" height="70" fill="var(--chart-2)"/><rect x="160" y="10" width="40" height="100" fill="var(--chart-3)"/></svg>
```

With components:

```visualize
<div class="v-cards"><div class="v-stat"><span>tests</span><b>123</b><i class="ok">▲ 3</i></div></div><v-bars unit="ms">{"api":120,"db":340}</v-bars>
```

# Images

Every image the reply points the user at — a screenshot you took, a before/after shot, a generated chart, a picture in the repo — goes in as Markdown `![alt](path)`, one per line, with its absolute path or a path relative to the session folder. claude-ui draws it inline, loaded from the session's machine, local or SSH side.

- A path in backticks or plain text draws nothing: the user sees a file name, not the picture. Never write "Screenshot: `/tmp/x/after.png`" or a list of `.png` names; write `![after](/tmp/x/after.png)`.
- Several shots: one `![...](...)` each, with a short alt text naming what it shows (`![dark mode](...)`, `![phone 390px](...)`).
- Remote `http(s)` images are blocked: download the file first, then embed the local path.
- Not for: a file named only as code or an asset being discussed (`icon-512.webp` in `theme.css`), or a report whose reader is another agent (a worker's RESULT); there a plain path is right.
