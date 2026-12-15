# Porting the React app to Svelte 5

> Historical (GH-1153): the React app and `packages/web-parity` are removed; Svelte is the only web app (docs/adr/0016). Read the React source at the commit before that change (`git show <commit>:packages/web/src/<file>.tsx`). The rules below describe how the port was done.

Svelte target: `packages/web-svelte`. React source of truth: `packages/web`. Goal: same pixels, same behaviour, faster streaming. Alias `@web` = `packages/web/src`, `@` = `packages/web-svelte/src`.

## Rules
1. Reuse, never copy: pure logic is imported from `@web/<name>.ts`. React-only code lives in `<name>-react.ts` / `.tsx` and is never imported by Svelte. Never import a `.tsx` (not even a type): copy a minimal type into `<name>.types.ts` beside the component.
2. A port changes a React file only to extract pure logic into a new sibling `.ts` (React behaviour unchanged, React tests green).
3. Component props keep React names. `className` → `class`; `children`/ReactNode/render props → `Snippet`; `render` → `child` snippet; `ref` → `$bindable`.
4. File names keep the React kebab name: `tool-card.tsx` → `src/transcript/tool-card.svelte`. Extra components of one React file: `<name>-<extra>.svelte`.
5. A stub in `src/<area>/` (index: `src/stubs.md`) has final typed props. Replace the body; add props, never remove or rename.

## React → Svelte
| React | Svelte 5 |
|---|---|
| `useState` | `$state` (`$state.raw` for big immutable values) |
| `useMemo` | `$derived` / `$derived.by` |
| `useEffect` | `$effect`, only for DOM, IO, timers; return the cleanup |
| `useLayoutEffect` | `$effect.pre` |
| `useRef` (DOM) | `bind:this` or `{@attach fn}` |
| `useRef` (value) | plain `let` |
| `useCallback`, `memo`, React Compiler | nothing |
| `useSyncExternalStore(sub, get)` | `external(sub, get)` (`src/lib/external.svelte.ts`) → `{ current }` |
| `useFooBar` hook of a `*-react.ts` | rune `fooBar` in `src/lib/runes/<module>.svelte.ts`; reactive arguments are getters (`refsStamp(() => cwd)`) |
| `useT()` | `t(key, vars)` from `@/lib/runes/i18n.svelte` (reactive on language change) |
| React context | key in `src/lib/context.ts` (`X.get()` / `X.set(v)`); a changing value is a `Ref<T>` (`{ current }`) read as `X.get().current` |
| `lazy` + `Suspense` | `{#await import()}` (`components/app/lazy-dialog.svelte` takes `load`) |
| `createPortal`, Base UI Portal | bits-ui Portal (inside the `components/ui` wrappers) |
| `children` | `{@render children?.()}` |
| `lucide-react` | `import X from "@lucide/svelte/icons/<kebab>"` |
| `@tanstack/react-virtual` | `@tanstack/svelte-virtual` |
| `use-stick-to-bottom` | `src/lib/stick-to-bottom.svelte.ts` (`createStickToBottom`) |

Session views: `src/lib/session.svelte.ts` (`SessionViews`, `timelineOf`, `itemKey`) over the pure reducer `@web/store.ts`. Render the timeline with a keyed `{#each items.current as item (itemKey(item))}`; pass the `part` object as a prop so only changed parts re-render.

## DOM parity
- Same element tree, same classes, same `data-testid`, `aria-*`, `role` and `data-*` hooks that CSS and the e2e steps use, same text.
- Tailwind classes are copied verbatim. `components/ui/*` wrappers emit the Base UI data attributes (`data-open`, `data-closed`, `data-starting-style`, `data-ending-style`, `data-side`, `data-highlighted`, `data-popup-open`, `data-checked`, `data-panel-open`), so class strings copy unchanged. Helpers: `components/ui/_attrs.ts`.
- Tokens: `@web/tokens.css` is shared (`src/index.css` imports it). Class strings in shared `.ts` files are scanned through `@source` in `src/index.css`.

## Primitives (`src/components/ui`, `src/components/ai-elements`, `src/components/app`)
Every part takes `class`; `child` = render replacement snippet.
- Button `variant size type disabled ref child` (`buttonVariants`), Badge `variant child` (`badgeVariants`), ButtonGroup(+Text, Separator), Separator, Skeleton, TitleSkeleton.
- Collapsible `bind:open defaultOpen disabled onOpenChange` + Trigger + Content (closed panel not in DOM).
- Tooltip `bind:open` + TooltipProvider `delay` + Trigger + Content `side sideOffset align`.
- Select `bind:value onValueChange bind:open items disabled` + Trigger `size` + Value + Content `side sideOffset footer` + Item `value label` + Group/Label/Separator. No item-aligned popup, no scroll arrows.
- Dialog / AlertDialog `bind:open onOpenChange`: Trigger, Portal, Backdrop, Popup(`initialFocus finalFocus`), Title, Description, Close (alert: Cancel, Action); `DialogContent` = Portal + Backdrop + Popup.
- Menu / ContextMenu `bind:open onOpenChange`: Trigger, Content (`positionerClass side align sideOffset alignOffset collisionPadding anchor finalFocus`), Item (`closeOnClick onclick|onSelect disabled`), LinkItem, CheckboxItem (`bind:checked`), RadioGroup/RadioItem, Group, GroupLabel, Separator, Sub/SubTrigger/SubContent. `openOnHover`/`delay` are accepted but do nothing (bits-ui has none): the one user is the `tabs-bar` group chip menu (`tabs-bar.tsx`: `openOnHover delay={CHIP_HOVER_DELAY_MS}`). Chrome solves it in its own `tabs-bar` file with `bind:open` + pointer enter/leave handlers and a timer (`CHIP_HOVER_DELAY_MS` from `@web/tab-status.ts`); no change to the Menu primitive.
- Popover `bind:open` + Trigger + Content + Close/Title/Description.
- Combobox `bind:value onValueChange bind:open inputValue disabled`: bits-ui does not filter; render only the matching items.
- ai-elements: Conversation, Message(+Branch), Reasoning, Shimmer (`text`), Task, Tool (`ToolHeader` …), CodeBlock. `MessageResponse` lives in `src/markdown/message-response.svelte`.
- app: switch, config-dialog, lazy-dialog, toast, backdrop, engine-tag, label-icon, file-icon, key-tip, sides, slots, session-actions (see each file's props).
Not verified pixel-by-pixel against Base UI: open every popup type once in the parity specs.

## i18n
UI text only through `t()`. No literal UI strings (`i18n-hardcoded.test.ts` scans `.tsx` only; a Svelte equivalent is a follow-up). Catalogs stay in `packages/web/src/i18n`; new keys go through the coordinator.

## Tests
- Port only React tests that are `user-visible` or `regression` for that component; a package contract only where it is one. First line `// @module-tag user-visible|regression|contract`.
- jsdom project `web-svelte` (root `vitest.config.ts`): `mount` / `flushSync` / `unmount` from `svelte`; runes in tests need the `*.svelte.test.ts` name. Component hosts that need snippets are `*-host.svelte`. No snapshot tests.
- `npx vitest run --project web-svelte <path>`; React project is `web`. Typecheck: `npm run typecheck -w @claude-ui/web-svelte` (needs `packages/web-svelte/node_modules/.bin/svelte-check` if `npx` cannot find it).

## Ownership
| Area | Folder | React files |
|---|---|---|
| Foundation | `src/lib`, `src/components`, `src/markdown`, `src/shell`, `src/main.ts`, `src/App.svelte`, `src/index.css` | shared |
| transcript | `src/transcript` | `addon-effects addon-preview addons-dialog agents artifact-preview artifact-tab artifacts-pane aside-ask aside-overlay back-panel discuss-button discussion-lazy discussion-panel images media-notice outcome-popover plan-pane point-anchor quick-compact-card quote-button raw-part retry-row run-card selection-menu session-skeleton signal-fold todo-dock tool-card user-markdown virtual-timeline` + App.tsx 5705-6493, 7216-7552 |
| composer | `src/composer` | `context-meter continue-dock keep-awake-button markdown-toolbar mcp-dialog palette pasted-text permission plan-meter plugins-dialog project-picker question queue-chips quick-open shells-dialog shortcuts-dialog skills-dialog status-bar toolbar` + App.tsx 5382-5704, 6494-7215 |
| files | `src/files` | `diffs file-dialog file-links file-tree files-panel find-in-files image-diff media-view open-path-dialogs paste-clash-dialog terminal-panel timeline-panel viewer-dialog` |
| git | `src/git` | `add-ssh-host changes-panel cleanup-dialog commit-box conflict-banner container-needs create-worktree-dialog git-branch-menu git-branch-popup git-commit-menu git-graph-panel git-op-result git-reword git-stash git-tag graph-tab local-history-hint open-project repo-selector rollback-dialog side-panel` |
| chrome | `src/chrome` | `about-settings browser-logs-settings claude-account-settings dock-area focus-page guide-settings guide-tour instruction-setting jira-settings label-dialog list-setting notifications open-app-settings opencode-providers opencode-settings pairing-form perf-settings project-jira-token project-settings-dialog session-search settings-advanced settings-dialog sidebar-menus sidebar stale-toast tabs-bar update` |
| Done in Foundation, import it, do not port again | `src/shell`, `src/components` | `overflow-tabs` → `src/shell/overflow-tabs.svelte`; resizers, connection badge, pane tabs, toast region (`components/app/toast-region.svelte`) → `src/shell/*` |
| Shell integration (after stage 2) | `src/shell`, `src/App.svelte` | App.tsx 332-5381 |

An area edits only its folder, its React files (to extract pure logic into a new `.ts` sibling) and new `packages/web/src/*.ts`. Foundation-only files: root `package.json`, lockfile, `vitest.config.ts`, `.gitignore`, `packages/web/vite*.ts`, `packages/web/src/tokens.css`, existing non-test `.ts` in `packages/web/src`, `packages/web-parity/{harness,playwright.config.ts,fixtures/common.ts}`, `packages/web-svelte/{package.json,vite.config.ts,src/lib,src/components}`. Need a change there: ask the coordinator. A new i18n key: ask the coordinator.

## Parity harness
`packages/web-parity` renders the same scene in the React app and in this app and compares screenshots (React writes baselines, Svelte compares). See its README. Run: `npm run parity -- --grep <area>` (or `-- specs/<file>.spec.ts`). Each threshold or mask needs a `reason` in `harness/thresholds.ts`; default is zero diff.

## Markdown
See `MARKDOWN-SPIKE.md` (go/no-go and chosen path).

## Commands
`npm run dev:svelte`, `npm run build:svelte`, `CLAUDE_UI_WEB_ROOT=packages/web-svelte/dist npm start` serves the Svelte build from the daemon.
