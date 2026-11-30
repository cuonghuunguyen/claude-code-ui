# Addons {#addons}

An addon changes how claude-ui looks and what it offers in the browser: colour themes, panes next to the chat, a band above the prompt box, slash commands and drawings for code blocks or tool results. You install one from a git repository or a local folder. It is not a [plugin](config-dialogs#how-to-open-them): plugins change Claude Code, addons change this web app.

## Install an addon {#install}

1. Type `/addons` in the prompt box, or choose **Manage addons** in the [palette](palette).
2. Choose **Git repository** and enter the URL and, if you want one, a branch, tag or SHA. Or choose **Local folder** and enter an absolute path on the machine that runs claude-ui.
3. **Install.** claude-ui clones the repository (git runs without any prompt: it uses your credential helper, ssh-agent and ssh keys, and stores nothing), pins the commit and shows the **approval card**.

The `addon.json` of a repository may sit in a subfolder, and one repository may hold several addons (like `npx skills add`). claude-ui looks for `addon.json` files up to three folders deep. One addon found: it installs at once. Several found: a list appears, you check the addons to install and choose **Install selected**. A broken `addon.json` is listed but cannot be checked. Each addon gets its own checkout, approval and updates. A local folder is not searched: its path must be the addon folder.

Addons live on the Hub (the machine that runs claude-ui) and are active in every browser that connects to it. An addon in a project folder is never run: only addons you install here are.

## Approve what it can do {#approval}

The card lists what the addon asks for, one plain line each, and the themes, views, commands and renderers it adds. An addon with effects has a line **Draws on** with the parts of the app it draws on (or **the whole window**). **Approve and enable** turns it on. Nothing runs before that. An addon can do only what you approve, and it can never send a prompt by itself.

## Update, turn off, remove {#update}

- **Check for updates** (git addons) shows the new commit and the capabilities that were added or removed. **Update** applies exactly that version.
- A version that asks for a capability you have not approved stays off until you approve it. A local folder is read again whenever you open the dialog: an edit that adds a capability needs approval too.
- The switch turns an addon off without removing it: its themes, panes, band, commands and renderers disappear at once. **Uninstall** removes it, and its checkout for a git addon.
- In the dialog, each row has a labelled **Enabled** switch and a labelled **Dev mode** switch. A long description shows two lines; **Show more** and **Show less** toggle the rest.
- A row in **Error** shows why the addon does not load (a folder that is gone, a broken manifest).
- Repository URLs are shown without a user name or password.

## What an addon can do {#capabilities}

| Capability | What it allows |
| --- | --- |
| `session.read` | Read the messages and tool results of the session it is shown in |
| `prompt.insert` | Put text in the prompt box (it never sends it) |
| `ui.status` | Show a text in the status bar |
| `ui.toast` | Show short messages |
| `ui.pane` | Show panes next to the conversation |
| `ui.band` | Show a band above the prompt box |
| `ui.command` | Add slash commands `/<addon>:<command>` |
| `ui.effect` | Draw animated [canvas effects](#effects) over parts of the app or the window (it sees their size and state, never their content) |
| `render.fence:<lang>` | Draw code blocks of that language |
| `render.tool:<name>` | Draw the results of that tool |
| `net:<origin>` | Connect to that origin (for example `https://api.github.com`) |

## How an addon is kept apart {#security}

- Each view runs in an iframe with `sandbox="allow-scripts"`: no cookies, no storage, no access to the app. It never gets the daemon token.
- The daemon serves its files at `/addon/<nonce>/<name>/…`, only while the addon is enabled. The content security policy allows scripts, styles, images and fonts from the addon's own folder, and `fetch`/XHR only to the `net:` origins you approved. This limit is not complete: browsers do not apply the policy to WebRTC, so treat an addon that can read your session (`session.read`) as trusted code. An API that an addon calls must allow the request origin `null` (CORS).
- Every request from a frame goes through the capability gate. Anything not in the table above (sending a prompt, files, shell, git, permission answers) is refused whatever you approved. A refused call shows a toast once per addon and is listed under the addon's row in the dialog (this browser, in memory).
- An addon's stylesheet cannot load images or other styles from outside: the app's own policy blocks them.

## The manifest {#manifest}

`addon.json` at the root of the repository or folder. No build: files are used as committed.

| Field | Meaning |
| --- | --- |
| `name` | Lowercase letters, digits and `-`, up to 64. The namespace of commands and pane ids. Never changes between versions |
| `version`, `description` | Shown in the dialog |
| `capabilities` | The list above; every entry that needs one must be covered |
| `assets` | `{<id>: {path, label?}}`: image files the addon names by id, see [assets and background](#background). `path` may point to a file that does not exist yet |
| `claudeUi` | Version range of Claude UI the addon works with, see [compatibility](#compat). Absent: any version |
| `themes` | `[{id, name, light?, dark?, vars?, background?, options?, slots?, extends?, css?}]`, see [themes](#themes), [slots](#slots) and [extends](#extends). `css`: a `.css` file that applies only while this theme is picked, in the [`addon` cascade layer](addon-parts#cascade) |
| `css` | Legacy. A `.css` file applied while the addon is enabled, whichever theme is picked, in the [`addon` cascade layer](addon-parts#cascade). Its `:root` and `.dark` rules also reach the built-in themes: use `themes[].css` for a theme |
| `views` | `[{id, title, entry, kind: "pane" \| "band", phone?}]`. `phone: false` hides the view below 640 px |
| `commands` | `[{name, description, argumentHint?}]` |
| `commandsEntry` | The `.html` that handles commands; the first view's entry when absent |
| `renderers` | `[{fence \| tool, entry}]` |

Paths are relative, without `..`, and must exist (an `assets` path is the exception: see [assets and background](#background)). A view needs `ui.pane` or `ui.band`, a command needs `ui.command`, a renderer needs its `render.fence:` or `render.tool:` capability; the install says which is missing.

## Talking to claude-ui from a view {#bridge}

A view is an HTML file that loads its own script (inline scripts are blocked). It sends `{v: 1, id, type, ...}` to `parent` with `postMessage` and gets `{v: 1, id, ok, result}` or `{v: 1, id, ok: false, error: {code, message}}` back.

| Request | Needs | Effect |
| --- | --- | --- |
| `ui.ready {height}` | nothing | Height of a band or a drawing (24-480 px, a band at most 160) |
| `session.read` | `session.read` | `{parts}` of the session; later `session.parts` events carry new or changed parts |
| `prompt.insert {text}` | `prompt.insert` | Text up to 32 KiB into the prompt box (or the draft) |
| `ui.status {text}` | `ui.status` | A status bar entry up to 80 characters; `null` clears it |
| `ui.toast {text}` | `ui.toast` | A toast up to 200 characters |

Events from claude-ui: `init {addon, view, role, session, theme, mode}`, `theme.changed {theme, mode}`, `command.run {name, args}`, `render {fence: {lang, source}}` or `render {tool: {name, input, result}}`, `session.parts`. **Act only on messages whose `event.source` is `parent`:** every other frame of the page (another addon, an Artifact preview) can post to your frame too. The SDK below drops such messages.

## The SDK {#sdk}

`packages/addon-sdk/` in the repository has two files: `claude-ui-addon.js` (plain JavaScript, no build) and `claude-ui-addon.d.ts` (its types). Copy both into your addon folder and import the first from your view's script:

```js
// @ts-check
import { watchSession, setStatus, autoHeight } from "./claude-ui-addon.js";

autoHeight(); // a band or renderer: tell claude-ui the height of the content
watchSession((parts) => setStatus(`${parts.filter((p) => p.type === "turn_result").length} turns`));
```

| Export | Does |
| --- | --- |
| `call(type, payload)`, `on(type, fn)` | Any request; any event (`on` returns a function that removes the handler) |
| `readSession()`, `insertPrompt(text)`, `setStatus(text)`, `toast(text)`, `log(text, level)`, `ready(height)` | One request each |
| `watchSession(fn)` | Reads the session after `init`, then calls `fn` with all parts on every change |
| `autoHeight()` | Sends the content height now and whenever it changes |
| `AddonError` | What a refused request rejects with; `code` is `refused`, `bad_request` or `unknown` |

The SDK also sets the page's `color-scheme` to the app's light or dark mode. With `// @ts-check` at the top of a script, VS Code and `tsc --checkJs` report an unknown request, a wrong payload or a field a part does not have. The types change with claude-ui: copy the files again after an update.

To have Claude write an addon for you, install the `addons` plugin from this repository's marketplace (`/plugin marketplace add cuonghuunguyen/claude-code-ui`, then `/plugin install addons@claude-ui`) and ask for one: its `write-addon` skill scaffolds the folder, copies the SDK and checks the types.

## Themes {#themes}

A theme has a `light` and a `dark` palette; you may leave a mode out (like Dracula, which has no light), but a mode you give must be complete: installing an addon with an incomplete or non-`#rrggbb` palette fails and names the missing key. A palette has all of these keys, each a `#rrggbb` colour: `bg`, `card`, `side`, `fg`, `muted`, `border`, `primary`, `pfg`, `kw`, `str`, `fn`, `type`, `num`, `cmt`, `varc`, `err`, `warn`, `ok`, `info`. The theme appears in **Settings › Appearance** after the built-in ones, only while its addon is enabled. If you turn the addon off while its theme is picked, the default look shows until you pick another. Diffs and the terminal keep the default colours for an addon theme. To style the app beyond colours with `css`, select the stable [parts](addon-parts) (`[data-part="tab"]`), not class names or `data-testid`.

A palette may also have a `graph` key: a list of exactly 8 `#rrggbb` colours for the lanes of the Git graph (`--graph-1` to `--graph-8`). The first 6 also colour the context meter (`--context-1` to `--context-6`) unless `vars` sets them. Without `graph`, the default colours stay. Give each colour at least 3:1 contrast on `card`.

`vars` adds your own CSS custom properties, per mode: `"vars": {"light": {"--glow": "none"}, "dark": {"--glow": "0 0 12px #00e5ff"}}`. Use them in your `css` with `var(--glow)`. A var applies only while the theme is picked, in a mode that has a palette. Rules: at most 64 per mode; a name matches `--[a-z][a-z0-9-]*` (up to 41 characters after the dashes); the name may not be one the palette sets (`--background`, `--primary`, `--syntax-*`, `--graph-*` and so on: use the palette keys for those; `--context-*` are allowed); a value has 1 to 200 characters, no `;` `{` `}` `<` `>` `\` `@` or newline, no `/*`, balanced brackets and quotes, and no function that loads an image (`url()`, `image-set()` ...: images come with a later `background` field). Installing an addon that breaks a rule fails and names the var.

A theme may have its own `css` file. It applies only while that theme is picked, so it cannot change another theme, a built-in one included. Write plain selectors: `:root`, `html` and `.dark` still mean the page root, other selectors match inside it. `@font-face` and `@property` stay global (they belong to no theme and join the addon layer, so give them names with your addon name as prefix: an `@font-face` family the app also uses would be replaced under every theme). The names of your `@keyframes`, `@counter-style` and `@font-palette-values` are renamed for you per theme (`spin` becomes `<addon>-<theme>--spin`, and `animation`, `list-style` and `font-palette` follow), so they cannot replace the app's own. A selector that starts with `*` (`*`, `* > .a`) also matches the page root. `::-webkit-scrollbar` and other selectors that name no element match inside the root only: start them with `:root`. `@import` is dropped. The file is rewritten when the app loads it (CSS nesting; needs Chrome 120, Safari 17.2 or Firefox 117, older browsers show the palette only). A file with a syntax error (unclosed `{` or comment) or over 512 KB is served empty: the theme keeps its palette and loses its rules, and the Addons dialog shows a check.

Moving an old addon: a top-level `css` applies under every theme and overrides the other themes too. Move its rules into `themes[].css` of the theme that should have them (the Addons dialog warns `top-level-css`).

A theme may declare up to 8 `options`: a control each in **Settings › Appearance** while the theme is picked. `id` is lowercase words joined by `-` (up to 24 characters), `label` 1 to 40 characters. `type` is one of:

| `type` | Fields | Control | `--opt-<id>` | `data-opt-<id>` |
| --- | --- | --- | --- | --- |
| `boolean` (or absent) | `default?` (`true` when absent) | switch | `1` or `0` | `on` or `off` |
| `select` | `choices: [{value, label}]` (2 to 12; `value` `[a-z0-9-]+`), `default?` (one of the values, else the first) | select | the value | the value |
| `range` | `min`, `max`, `step`, `default` (numbers, at most 3 decimals, `min` < `max`, `step` > 0, `default` inside) | slider with its value | the number | none |
| `color` | `default` (`#rrggbb`) | colour input | the hex | none |

While the theme is picked, `<html>` has these custom properties (and attributes); those of other themes' options are removed. Use them in your `css`: `:root[data-opt-rain="off"] .rain { display: none }`, `opacity: calc(var(--opt-density) * 0.4)`. The choice is kept in this browser; a stored value that does not fit the option (an old value, a removed choice, a number outside `min` to `max`) is replaced by the default.

## Assets and background {#background}

`assets` names image files by id: `"assets": {"bg-dark": {"path": "art/dark.jpg", "label": "Dark background"}}`. The id is lowercase words joined by `-` (up to 24 characters), at most 16 assets. The path is relative and ends in `.png`, `.jpg`, `.jpeg`, `.webp`, `.avif`, `.gif` or `.svg`. **The file may be missing**: the user adds it later, so an addon repository does not have to ship art it has no right to share. The Addons dialog warns `asset-missing` until the file is there and `asset-large` over 2 MB. A file that exists must be inside the addon folder (a link out of it makes the manifest invalid).

A theme `background` puts one of these images behind the app:

```json
"background": { "light": { "image": "bg-light" }, "dark": { "image": "bg-dark", "mobile": "bg-phone" }, "veil": 0.4, "panelAlpha": 0.8 }
```

- `light`, `dark`: the `image` shown in that mode, and optionally a `mobile` image used below 768 px. Both are ids from `assets`; an unknown id makes the manifest invalid.
- `veil` (0 to 1): how strongly the page background colour covers the image, so text stays readable. Default 0.
- `panelAlpha` (0 to 1): how opaque the main panels (sidebar, title bar, session panel, prompt box, side panel) are over the image. Default 1, fully opaque. Your CSS can change `--panel-alpha`.

The background shows only while the theme is picked and the image file of the current mode exists. Without the file the theme works as if it had no `background`, and the panels stay opaque. The image is part `backdrop` (`<div data-part="backdrop">`, fixed behind the app) and `<html>` has `data-backdrop` while it shows, so your CSS can adapt.

## Slots: your own loader, done icon, send icon and Thinking text {#slots}

A theme may replace four small things of the app. `slots` goes in the theme:

```json
"assets": { "ring": { "path": "art/ring.svg" }, "tick": { "path": "art/tick.svg" } },
"themes": [{ "id": "void", "name": "Void", "dark": { "...": "..." },
  "slots": {
    "loader": "ring",
    "done-icon": "tick",
    "send-icon": "ring",
    "thinking-phrases": { "en": ["Casting", "Expanding"], "vi": ["Đang niệm chú"] }
  } }]
```

| Slot | Value | Shown instead of |
| --- | --- | --- |
| `loader` | An asset id | The spinner of a running tool call, a running session in the sidebar and a running tab. The part is [`loader`](addon-parts) |
| `done-icon` | An asset id | The check of a finished tool call. The part is [`done-icon`](addon-parts) |
| `send-icon` | An asset id | The arrow of the send button. The Stop, Queue and offline icons stay. The button keeps its name for screen readers |
| `thinking-phrases` | `{<language>: [phrases]}` | The "Thinking" text of the working row |

- An image slot names an id of [`assets`](#background); an unknown id makes the manifest invalid. The file may be missing: the app then keeps its own mark and the Addons dialog warns `asset-missing`. Use `.svg`, `.png`, `.webp`, `.avif` or `.gif`.
- The image is decorative (empty `alt`, hidden from screen readers) and sized like the mark it replaces (16 px). It does not spin by itself: animate it in your `css` (`[data-part="loader"] img { animation: ... }`, with `@media (prefers-reduced-motion: reduce)` or `:root[data-motion="off"]`), or use an SVG that animates itself.
- Phrases: 1 to 4 languages, a language is `en`, `vi` or any `xx` / `xx-XX` (the app's languages are `en` and `vi`), 1 to 12 phrases each, each 1 to 60 characters of plain text (no `<`, `>` or line break). The list of the UI language is used (`pt-BR` before `pt`); a language without a list keeps "Thinking". One phrase is picked per turn from the list, the same phrase until the turn ends, so nothing flickers and nothing moves.
- `<html>` has `data-slot-loader`, `data-slot-done-icon`, `data-slot-send-icon` and `data-slot-thinking-phrases` while that slot is in effect (the file exists; for phrases, a list exists for the UI language). Your CSS can adapt, for example hide a ring the image replaces.

## Extend another theme {#extends}

`extends` lets a theme build on another one, so a variant needs only what differs: `"extends": "void"` (a theme of the same addon) or `"extends": "pack:void"` (a theme of the enabled addon `pack`).

The theme starts from the base and adds its own on top; the theme's own wins:

- `css`, `vars`, `background`, `slots` and `options` of the base apply under the theme's own. A base `css` is loaded under the extending theme, so its rules reach it. The renamed `@keyframes`, `@counter-style` and `@font-palette-values` of a base `css` can be used by the theme's own `css` under their plain name (`animation: spin 1s`).
- The palette is not inherited: a mode the theme gives is its own. A mode it does not give uses the palette of the base.
- A base may extend another base, at most 3 links in all.

When the base cannot be used (no such theme, its addon is not installed or not enabled, a loop, more than 3 links) the theme works without it and the Addons dialog warns `extends-missing`. A malformed value, a theme that extends itself and a loop between themes of the same addon make the manifest invalid.

## Compatibility with Claude UI {#compat}

`claudeUi` says which versions of Claude UI the addon works with: `"claudeUi": ">=1.6"`. Forms: `*` (any), `1.6.0` (exactly), `>=1.6` or `>=1.6.2` (this or newer), `^1.6` (same major version, 1.6 or newer), `~1.6` (same minor version). Leave it out and any version is accepted. Outside the range the addon shows the state **Error** with `needs Claude UI >=1.6 (this is 1.5.0)`, it is not enabled and none of its files are served, but it stays in the dialog (a git addon can still check for an update). A source checkout of the app (version `dev`) accepts every range.

## Panes, band and commands {#views}

- A `pane` view is a pane like Files or Plan: it starts in the side panel, moves to the bottom panel or the main area from its tab menu, and has one tab per session in the main area. The narrow pane switcher lists it.
- A `band` view sits above the prompt box of every session.
- A command `/example:cmd` is listed in the `/` picker, runs in the browser and is never sent. A command never hides a built-in command or a skill: its row is left out when the name is taken.

## Drawing code blocks and tool results {#renderers}

A `fence` renderer draws the code blocks of one language in assistant answers and in your own messages, before the built-in renderers (also the Mermaid diagram). A `tool` renderer draws the result of one tool. Each drawing has a **Show raw** button for the built-in view. The frame is created only when the block is near the screen. If two addons draw the same thing, the Addons dialog has a picker; until you pick, the first by name wins.

## Canvas effects on parts of the app {#effects}

Capability `ui.effect`. An effect is an HTML page of the addon that draws on its own canvas. The app places it over a part of the app (`target`: a part name) or over the whole window (`target: "window"`), sends it only the size, state flags and public `data-*` attribute values of that part, short pulses and the theme colours, never text or session data. The frame gets no pointer or keyboard events: clicks, scroll and typing go to the app below it.

```json
"capabilities": ["ui.effect"],
"effects": [{ "id": "aura", "target": "prompt-box", "entry": "effects/aura.html", "bleed": 24, "when": { "focus-within": true } }]
```

- `target`: `window` or a part that does not scroll: `titlebar`, `sidebar`, `work-area`, `session-area`, `session-header`, `side-panel`, `files-panel`, `graph-panel`, `terminal`, `permission-panel`, `question-panel`, `prompt-box`, `prompt-toolbar`, `send`, `context-meter`, `status-bar`, `focus-page`, `scroll-to-bottom`. Any other name never shows (the Checks list says so).
- `layer`: `above` (default) or `below`, only for `window`: drawn behind the app, visible where the panels let it through (the theme sets `--panel-alpha` in its `vars`, as with a background image).
- `bleed`: pixels beyond the part on each side, 0 to 64.
- `when`: shown while every key matches: `focus-within`, `hover` (booleans), `attr:<data-name>` (`true` present, `false` absent, or a value). Only the [public state attributes](./addon-parts.md) of the target are read: `data-state`, `data-phase`, `data-just-finished`, `data-focus-opened`, `data-active`, `data-status`, `data-level` where the part has them; for `window` the `data-phase` of the page.
- `watch`: more of those attributes to receive in `effect.state`. `option`: a boolean theme option of the addon that turns the effect on and off.
- Limits: one frame per part and addon, three per addon; the canvas at most 1.2 megapixels (pixel ratio at most 2); paused while the part is off screen or the tab hidden; one static frame under reduced motion. An effect that takes more than 8 ms per frame for 10 s is stopped with a toast until the page reloads.
- The SDK runs it: `defineEffect({ frame(ctx, fx) { … }, pulse(name, fx) { … } })` sizes the canvas, runs the animation loop, pauses, fades out and reports the frame cost.

## Write and check an addon {#authoring}

Run `claude-ui addon dev <folder>` once: it installs the folder in Dev mode (the daemon watches it) and enables it when it declares no capabilities. It prints the lint warning count and a line `preview: http://127.0.0.1:<port>/#/addon-preview`. Every edit of a file in the folder reloads the manifest, the lint and the CSS without a page reload.

Open the **preview page** (that URL, or **Open preview** on the addon's row in Settings › General › Addons). It shows every [part](addon-parts) in every state with the app's own components and sample data: a session that runs, waits for a permission or a question, just finished, is idle or in error; a tool card in each of its six statuses; the tab, sidebar row and send button states; the three plan usage levels; the Focus page; the toast and the command palette. Pick your theme and **Light**, **Dark** or **System** at the top of the page, edit your CSS and watch the page change. **Replay animations** restarts the 1.2 second `data-just-finished` and `data-focus-opened` states. The graph, changes, commit message and terminal need a daemon: the page shows static stand-ins with the same part names and attributes. Lint warnings of the addon are under **Checks** in Settings › General › Addons.

## The example addon {#example}

`examples/addons/example/` in the repository uses the SDK and shows every feature: a theme, `theme.css`, a pane that counts the parts of the session and has a button for each bridge call, a band with the number of turns and the last tool, `/example:cmd`, and a renderer for ```` ```example ```` blocks. Install it as a local folder.

## Claude Code mods {#claude-code-mods}

A Claude Code *mod* is a plugin with a hooks module that hooks engine events and can draw panes, a band, a status entry and toasts in Claude Code's own windows. It is not an addon. What claude-ui does with one (checked on Claude Code 2.1.285, the version bundled with claude-ui, with a throwaway mod):

- Its hooks module loads only when claude-ui is started with `CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1` in the environment; without it the mod does nothing in a claude-ui session.
- With it, the engine hooks run in claude-ui sessions (tool calls, prompts, session start). A command the mod registers works when you type it, but is not listed in the `/` picker.
- Its panes, status entries and toasts reach claude-ui as small system messages, and claude-ui draws none of them: the timeline shows a gray line such as `system/ui_status`. A mod's pane has no content here.

To change claude-ui itself, write an addon.
