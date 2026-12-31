<script lang="ts">
  import { focusOnMount } from "@/lib/focus-on-mount";
  // The prompt box: text with / commands and @ mentions, images, attach and the toolbar. Session view and new-session tab.
  import { untrack, type Snippet } from "svelte";
  import { isPromptImage, MAX_UPLOAD_BYTES, type SlashCommand, type ModelInfo, type Effort, type PermissionMode, type EngineCapabilities, type AgentInfo, type ContextUsage, type TodoItem, type PromptResult } from "@claude-ui/protocol";
  import { activeCommand, asideOf, choose, isQuickCompact, dialogArg, insertSlash, matchCommands, matchValue, rowOf, unsupportedOf, unsupportedText, withDialogCommands, type CommandRow, type DialogName } from "@web/commands.ts";
  import { effortOptions } from "@web/toolbar-options.ts";
  import { activeMention, insertAtCaret, matchAgents, insertCommand, insertMention, mentionPath } from "@web/mentions.ts";
  import { addonCommandOf, commandRows, enabledAddons } from "@web/addons.ts";
  import { backspaceToken, collapsePasted, dedupePasteTokens, deleteToken, expandPastes, healDeletion, isLargePaste, nextPasteId, normalizePaste, type Pastes, pasteRefs, pasteTagId, pasteToken, prunePastes } from "@web/pasted-text.ts";
  import { loadDraft, loadDraftImages, NEW_TAB_DRAFT, saveDraftImages } from "@web/drafts.ts";
  import { onDraftWritten, onLateText } from "@web/use-draft.ts";
  import { cancelFlight, launchFlight } from "@web/flight.ts";
  import { count, offer } from "@web/recommendations.ts";
  import { appendQuote, isBlockInsert } from "@web/quote.ts";
  import { entryMention } from "@web/files.ts";
  import { isEntriesDrag, readEntriesDrag } from "@web/tree-drag.ts";
  import { rawItems } from "@web/transfer.ts";
  import { isImeKey } from "@web/ime.ts";
  import { readImages } from "@web/read-images.ts";
  import type { InstallVoice } from "@web/voice.ts";
  import { fitHeight, replaceRange, sendHows } from "@web/prompt-dom.ts";
  import { nextAgent, nextMode } from "@web/toolbar-logic.ts";
  import type { Totals } from "@web/status-totals.ts";
  import { AddonCommandContext, AddonsContext } from "@/lib/context";
  import { draft as draftRune } from "@/lib/runes/draft.svelte";
  import { sendMode as sendModeRune } from "@/lib/runes/send-mode.svelte";
  import { phone as phoneRune } from "@/lib/runes/narrow.svelte";
  import { t as tr } from "@/lib/runes/i18n.svelte";
  import BrainIcon from "@lucide/svelte/icons/brain";
  import SquareTerminalIcon from "@lucide/svelte/icons/square-terminal";
  import ImageStrip from "../transcript/images.svelte";
  import TodoDock from "../transcript/todo-dock.svelte";
  import MarkdownToolbar from "./markdown-toolbar.svelte";
  import ColdCacheDock from "./cold-cache-dock.svelte";
  import PasteChips from "./pasted-text-paste-chips.svelte";
  import PromptToolbar from "./toolbar.svelte";
  import { formatShortcut } from "./prompt-box-format.ts";
  import type { ModelFooterProps, PickerRequest, SendState } from "./toolbar.types.ts";

  interface Props {
    /** Changing it clears the send error. */
    cwd?: string;
    commands: SlashCommand[];
    /** Given: the dialog commands (`/mcp`, `/skills`, `/plugins`, `/resume`) are in the picker and open their dialog instead of being sent. */
    onDialog?: (dialog: DialogName, arg?: string) => void;
    /** OpenCode session commands (GH-1310; `/models`, `/rename`...): rows after the dialog commands; only with `onDialog`. */
    extraCommands?: CommandRow[];
    /** /btw typed in the prompt box (docs/spec.md "Aside"): opens the Aside; rejects with the reason it did not. */
    onAside?: (question: string) => Promise<unknown>;
    onQuickCompact?: () => Promise<unknown>;
    models: ModelInfo[];
    model: string;
    onModel: (model: string) => void;
    effort: Effort;
    onEffort: (effort: Effort) => void;
    mode: PermissionMode;
    modes: PermissionMode[];
    /** The session's Engine flags; none (new-session draft) = all. */
    caps?: EngineCapabilities;
    /** The model picker's footer (OpenCode). */
    modelFooter?: ModelFooterProps;
    /** May return a promise of false: the change failed. */
    onMode: (mode: PermissionMode) => unknown;
    /** Engines with agents (OpenCode): the agent, the primary agents, the choice; Shift+Tab cycles them instead of the permission mode. */
    agent?: string;
    agentList?: AgentInfo[];
    /** OpenCode subagents the `@` picker lists above files. */
    subagents?: AgentInfo[];
    onAgent?: (agent: string) => void;
    /** Model, effort, mode and agent cannot be changed now (Shift+Tab too). */
    settingsDisabled?: boolean;
    agentsFailed?: boolean;
    onRetryAgents?: () => void;
    /** Stores a non-image attachment in the daemon; resolves to its absolute path. */
    onUpload: (file: File) => Promise<string>;
    /** Dictation: gets the speech engine ready on the daemon; none = no microphone button. */
    onVoice?: InstallVoice;
    /** Rejects when the prompt was not taken; the prompt box then gets the text back. */
    onPrompt: (text: string, images: string[], cold?: "compact" | "send") => Promise<unknown>;
    /** "Don't ask again" of the cold-cache dock: the pick becomes the setting (`always` = Compact and send, `never` = Send). */
    onColdSetting?: (mode: "always" | "never") => void;
    /** Given (session view): Alt+Enter and the send menu queue the message instead of steering; rejects when it was not queued. */
    onQueue?: (text: string, images: string[]) => Promise<unknown>;
    /** A queued message taken back: its text goes before the typed text, its images in front; `error` only shows. Handled once per `key`. */
    takeBack?: { key: string; text: string; images: string[]; bash?: boolean; error?: string };
    /** `takeBack` or `draft` was applied: the owner drops it, so a hidden tab shown again (its effects re-run) or a remount does not apply it again. */
    onTaken?: () => void;
    /** Given: `!` at the start of the box enters bash mode, Enter runs the command; rejects when it was not run. Not on the new-session tab. */
    onBash?: (command: string) => Promise<unknown>;
    onSearch: (query: string) => Promise<string[]>;
    insert?: string;
    onInserted?: () => void;
    /** GH-707: rows of the Files tab are being dragged over the pane around this box. */
    treeRing?: boolean;
    /** Replaces the text and images (rewind puts the original prompt back). */
    draft?: { text: string; images: string[] };
    /** Keeps the unsent text across a reload (drafts.ts); a `draft` above wins. */
    draftKey?: string;
    /** Id of the pasted_content blocks sent from this box (4 hex of sha256(session id), like the CLI); none = random per send. */
    pasteTag?: string;
    /** What the send button shows; default idle. */
    state?: SendState;
    onInterrupt?: () => void;
    /** Context window meter; none = hidden. */
    usage?: ContextUsage;
    stats?: Totals;
    /** Todo dock above the box; none = hidden. */
    todos?: TodoItem[];
    /** Agents button in the toolbar (session view). */
    agents?: Snippet;
    label: string;
    placeholder: string;
    autoFocus?: boolean;
    disabled?: boolean;
    /** Why nothing is sent now (a terminal CLI turn runs): shown above the box; the text stays and Send is off. */
    blocked?: string;
    /** Icon of the blocked dock; default the terminal icon. */
    blockedIcon?: Snippet;
    /** The block is a wait the app queues sends through (a /clear running): Enter sends the prompt, the app holds it. */
    queueing?: boolean;
    inputRef?: HTMLTextAreaElement | null /* bindable: ref -> $bindable element */;
  }

  let { cwd, commands, models, modelFooter, model, onModel, effort, onEffort, mode, modes, caps, onMode, agent, agentList, subagents, onAgent, settingsDisabled, agentsFailed, onRetryAgents, onUpload, onVoice, onPrompt, onColdSetting, onQueue, takeBack, onTaken, onBash, onSearch, insert, onInserted, treeRing, draft, draftKey, pasteTag, state: sendState = "idle", onInterrupt, usage, stats, todos, agents, label, placeholder, autoFocus, disabled, blocked, blockedIcon, queueing, inputRef = $bindable(null), onDialog, extraCommands = [], onAside, onQuickCompact }: Props = $props();

  /** An error whose message the screen already shows elsewhere (the prompt box adds no line for it). */
  type ShownError = Error & { shown?: boolean };

  const phone = phoneRune();
  // The stored draft holds each pasted text as a pasted_content block (GH-441); the box shows it as a token with a chip.
  const initialText = untrack(() => (draftKey ? loadDraft(draftKey) : ""));
  const initialPaste = collapsePasted(initialText);
  let text = $state(initialPaste.text);
  let pastes = $state.raw<Pastes>(initialPaste.pastes);
  let images = $state.raw<string[]>(untrack(() => (draftKey ? loadDraftImages(draftKey) : [])));
  // GH-503: kept in memory per draft key, so docking (a remount) keeps the attachments.
  // A new key (the /clear handover) moves the images: the old key is dropped, like the draft rune does for the text.
  let imagesKey = untrack(() => draftKey);
  let savedImages: string[] | undefined;
  $effect(() => {
    const key = draftKey;
    const list = images;
    if (imagesKey && imagesKey !== key) saveDraftImages(imagesKey, []);
    imagesKey = key;
    if (key) saveDraftImages(key, list);
    savedImages = list;
  });
  let selected = $state(0);
  let dismissed = $state(false);
  let caret = $state(0);
  let found = $state<{ query: string; paths: string[] }>();
  let sendError = $state<string>();
  // The text of the last attach error: only that one is stale when the next attach starts.
  let attachError: string | undefined;
  // Bash mode: the text is a shell command, the box looks like OpenCode's shell mode.
  let bash = $state(false);
  const stored = $derived(expandPastes(text, prunePastes(text, pastes), "0000"));
  const dropDraft = draftRune(() => draftKey, () => stored, () => bash, initialText);
  // GH-505: the Focus chip saves a draft for a box that exists already; the chip flushed the typed text first, so the stored draft contains it.
  let seenDraft: string | undefined;
  let syncedKey: string | undefined; // set by the first effect run: a mounting box already has its text (initialText), and sending cleared the stored draft
  $effect(() => {
    const key = draftKey;
    if (!key) return;
    const sync = () => {
      // Only images that another writer stored: a change of this box can be not saved yet.
      const kept = loadDraftImages(key);
      if (kept.length && kept !== savedImages) images = kept;
      const d = loadDraft(key);
      if (d === untrack(() => stored)) return;
      const p = collapsePasted(d);
      text = p.text;
      pastes = p.pastes;
    };
    // A key change is the /clear handover (the box text moves with the key): never reload then. Same key as the last run = the pane shown again.
    if (syncedKey === key && loadDraft(key) !== seenDraft) sync();
    syncedKey = key;
    const off = onDraftWritten(key, sync);
    return () => {
      off();
      seenDraft = loadDraft(key);
    };
  });
  // Pastes stay while the box lives: a token that is cut, pasted back or undone must still find its text. Only a draft save and a send leave out the ones without a token; a send clears all.
  // The prompt box covers the dock's bottom 36px (OpenCode prompt lift), only when it directly follows the dock.
  const lift = $derived(!!todos && !blocked && !sendError && !images.length);
  let input = $state<HTMLTextAreaElement | null>(null);
  $effect(() => {
    inputRef = input;
  });
  // An input method is composing (Telex, Gboard...): its keys and its text are not ours to act on until compositionend.
  let composing = false;
  const token = $derived(dismissed || bash ? undefined : activeCommand(text, caret));
  // Addon commands (GH-516): rows `<addon>:<cmd>` after the session's commands; run by the web app, never sent. Not in the new-session box (no session to run them in).
  const addons = AddonsContext.get();
  const runAddon = AddonCommandContext.get();
  const sessionKey = $derived(draftKey && draftKey !== NEW_TAB_DRAFT ? draftKey : undefined);
  const addonRows = $derived(sessionKey ? commandRows(enabledAddons(addons.current.addons), commands) : []);
  const listed = $derived(addonRows.length ? [...commands, ...addonRows] : commands);
  // Dialog commands are actions, not text: only when the slash is the whole prompt.
  const matches = $derived(token && matchCommands((onDialog || onAside || onQuickCompact) && token.lead ? withDialogCommands(listed, onDialog ? extraCommands : [], caps?.quickCompact) : listed, text, caret));
  const mention = $derived(dismissed || bash || matches ? undefined : activeMention(text, caret));
  const mentionQuery = $derived(mention?.query);
  // Only results for the query being typed, so Enter never picks a stale path.
  const paths = $derived(mention && found?.query === mention.query ? found.paths : []);
  const agentRows = $derived(mention && subagents?.length ? matchAgents(subagents, mention.query) : []);
  const pickerOpen = $derived(!!matches?.length || agentRows.length > 0 || paths.length > 0);
  const rows = $derived(matches?.length ? matches.length : agentRows.length + paths.length);
  $effect(() => {
    const query = mentionQuery;
    void (sendState === "disconnected"); // Again on reconnect: a search while offline rejects at once.
    if (query === undefined) return;
    let current = true;
    untrack(() => onSearch(query))
      .then((p) => current && (found = { query, paths: p }))
      .catch(() => current && (found = { query, paths: [] }));
    return () => void (current = false);
  });
  // Where the caret goes after the app itself replaced the text (an inserted mention, a restored prompt): a controlled textarea
  // moves it to the end. Only then: after the user's own typing or selecting the browser's selection is right, and collapsing
  // it breaks Ctrl+A and input methods that select a letter to replace it (EVKey, Unikey).
  let placeCaret: number | undefined;
  // Never while an IME composes: moving the selection then makes it commit or restart (Gboard); it is placed after compositionend.
  $effect(() => {
    void text;
    void caret;
    const el = input;
    const c = placeCaret;
    if (!el || c === undefined || composing) return;
    placeCaret = undefined;
    if (el.selectionStart !== c || el.selectionEnd !== c) el.setSelectionRange(c, c);
  });
  // Fallback where CSS field-sizing is missing: measure with the parent's height held, so the timeline above is not
  // resized (and its scroll position clamped) by the temporary collapse; again when the width changes (re-wrap).
  const native = globalThis.CSS?.supports?.("field-sizing", "content");
  $effect(() => {
    void text;
    void bash;
    if (!native && input) fitHeight(input);
  });
  $effect(() => {
    const el = input;
    if (!el || native) return;
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => el.clientWidth !== width && ((width = el.clientWidth), fitHeight(el)));
    ro.observe(el);
    return () => ro.disconnect();
  });
  // The caret follows the selection (React's onSelect also fires for a caret move by key or pointer): the native `select` event only fires for a selected range.
  const syncCaret = () => input && (caret = input.selectionStart);
  $effect(() => {
    const on = () => document.activeElement === input && syncCaret();
    document.addEventListener("selectionchange", on);
    return () => document.removeEventListener("selectionchange", on);
  });
  /** The user's own edit: the browser already put the caret where it belongs. */
  const typed = (v: string, c: number) => {
    text = v;
    caret = c;
    selected = 0;
    dismissed = false;
  };
  /** The app's edit: the caret is moved to `c` once the text renders. */
  const edit = (v: string, c = v.length) => {
    placeCaret = c;
    typed(v, c);
  };
  /** A prompt that was not sent goes back in front of anything typed since, the caret after it. */
  const restore = (given: string) => {
    // A prompt with pasted_content blocks comes back as tokens and chips, numbered after those already in the box.
    const back = collapsePasted(given, nextPasteId(text, pastes));
    const v = back.text;
    if (Object.keys(back.pastes).length) pastes = { ...pastes, ...back.pastes };
    text = text ? `${v}\n${text}` : v;
    placeCaret = v.length;
    caret = v.length;
  };
  /** Text from outside the box (Add to prompt, a tree drag): at the caret; a command first, a block as a paragraph. */
  let treeOver = $state(false);
  const applyInsert = (s: string) => {
    // A quote (GH-56) is prompt text, never part of a shell command.
    // A diff block from the Changes tab (GH-611) or terminal output (GH-710) is a paragraph too.
    const block = isBlockInsert(s);
    if (block) bash = false;
    const r = block ? appendQuote(text, s) : s.startsWith("/") ? insertCommand(text, s) : insertAtCaret(text, caret, s);
    edit(r.text, r.caret);
    input?.focus();
  };
  /** Dictated text: always plain text, also when it starts with "/". */
  const applyVoice = (s: string) => {
    // The box's own caret: `caret` is 0 until the user touches a box that opened with a draft.
    const r = insertAtCaret(text, Math.min(input?.selectionStart ?? caret, text.length), s);
    edit(r.text, r.caret);
    // It comes later than the click: the user can type somewhere else by now.
    if (!document.activeElement?.matches("input, textarea, [contenteditable]")) input?.focus();
  };
  $effect(() => (draftKey ? onLateText(draftKey, applyVoice) : undefined));
  $effect(() => {
    if (!insert) return;
    untrack(() => {
      applyInsert(insert);
      onInserted?.();
    });
  });
  $effect(() => {
    const tb = takeBack;
    void tb?.key;
    if (!tb) return;
    untrack(() => {
      if (tb.error) return void (sendError = tb.error);
      // Only an item that was really returned (text or images) goes back into the box.
      if (!tb.text && !tb.images.length) return;
      if (tb.bash) {
        // A bash item: an empty box becomes bash mode; typed prose never runs as a shell command.
        if (!text && !images.length) {
          bash = true;
          restore(tb.text);
        } else restore(bash ? tb.text : `!${tb.text}`);
        input?.focus();
        return;
      }
      restore(tb.text);
      images = [...tb.images, ...images];
      input?.focus();
    });
  });
  $effect(() => {
    const k = takeBack?.key;
    if (k !== undefined) untrack(() => onTaken?.());
  });
  $effect(() => {
    const d = draft;
    if (!d) return;
    untrack(() => {
      const back = collapsePasted(d.text);
      pastes = back.pastes;
      edit(back.text);
      images = d.images;
      onTaken?.();
    });
  });
  // Another project: an error about the last one does not apply.
  let errorCwd = untrack(() => cwd);
  $effect(() => {
    const c = cwd;
    if (errorCwd === c) return;
    errorCwd = c;
    sendError = undefined;
  });
  // While a turn runs and queueing is available, Enter and the send button follow the Sending setting and Alt+Enter does the other one.
  // An Engine without steering: a message sent while a turn runs can only queue.
  const noSteer = $derived(caps?.steering === false);
  const sendSetting = sendModeRune();
  const sendMode = $derived(noSteer ? "queue" : sendSetting.current);
  const running = $derived(sendState === "running" || sendState === "needs_input");
  const hows = $derived(sendHows(running, !!onQueue, sendMode, noSteer));
  const send = (given = text, how: "send" | "queue" = hows.enter) => {
    // Each pasted text goes as the CLI's pasted_content block at its token (GH-441); the bash and dialog paths never hold one.
    const body = bash ? given : expandPastes(given, pastes, pasteTag ?? pasteTagId());
    if (bash) {
      const command = body.trim();
      if (!command || (blocked && !onQueue)) return;
      sendError = undefined;
      onBash!(command).catch((e: Error) => {
        restore(body);
        bash = true;
        if (!(e as ShownError).shown) sendError = tr("app.prompt.commandNotRun", { message: e.message });
      });
      edit("");
      bash = false;
      return;
    }
    if (!body.trim() && !images.length) return;
    // /btw works while the turn runs: before `blocked` and the queue. Images stay in the box (the Aside takes text only).
    const aside = onAside && asideOf(body);
    if (aside !== undefined && onAside) {
      if (!aside) return void (sendError = tr("app.prompt.asideNeedsQuestion"));
      sendError = undefined;
      onAside(aside).catch((e: Error) => (sendError = tr("app.prompt.asideNotOpened", { message: e.message })));
      return void ((pastes = {}), edit(""));
    }
    if (onQuickCompact && isQuickCompact(body)) {
      sendError = undefined;
      onQuickCompact().catch((e: Error) => (sendError = tr("app.prompt.quickCompactFailed", { message: e.message })));
      return void ((pastes = {}), edit(""));
    }
    const refused = unsupportedOf(body, commands, caps?.appCommands);
    if (refused) return void (sendError = unsupportedText(/^\/(\S+)/.exec(body.trim())![1]!, refused));
    const row = onDialog && rowOf(body, commands, extraCommands);
    if (row?.unavailable && !images.length) return void (sendError = row.unavailable);
    const dialog = row?.dialog;
    const arg = dialog === "resume" || row?.args ? dialogArg(body) : undefined;
    // `/plan <text>` sends the text, so it goes on with attached images too.
    if (onDialog && dialog && (!images.length || dialog === "resume" || (dialog === "plan" && arg && !row?.unavailable))) return runDialog(dialog, arg, body, how);
    const addonCmd = sessionKey && addonCommandOf(body, addonRows);
    if (addonCmd && sessionKey) return void (runAddon(sessionKey, addonCmd), (pastes = {}), edit(""));
    deliver(body, images, how, () => {
      dropDraft();
      edit("");
      pastes = {};
      images = [];
    });
  };
  const clearText = () => ((pastes = {}), edit(""));
  /** A command the web app runs itself. A refusal keeps the text in the box. */
  const runDialog = (dialog: DialogName, arg: string | undefined, body: string, how: "send" | "queue") => {
    sendError = undefined;
    const setting = dialog === "model" || dialog === "effort" || dialog === "permissions" || dialog === "plan" || dialog === "agents";
    if (setting && settingsDisabled) return void (sendError = blocked ?? tr("engine.unsupported"));
    if (dialog === "plan") return plan(arg, body, how);
    if (dialog === "agents") return void (openPicker("agents"), clearText());
    if (dialog === "model" || dialog === "effort" || dialog === "permissions") {
      const value = arg && matchValue(dialog, arg, { models, efforts: effortOptions(models, model, caps), modes });
      if (!value) openPicker(dialog === "model" ? "models" : dialog === "effort" ? "variants" : "permissions");
      else if (dialog === "model") onModel(value);
      else if (dialog === "effort") onEffort(value as Effort);
      else onMode(value as PermissionMode);
      return void clearText();
    }
    // An Engine without plan limits (OpenCode): `/usage` is its context meter.
    if (dialog === "context" || (dialog === "usage" && caps && !caps.planMeter)) {
      if (!usage) return void (sendError = tr("app.slash.noContext"));
      return void (openPicker("context"), clearText());
    }
    arg ? onDialog!(dialog, arg) : onDialog!(dialog);
    clearText();
  };
  /** `/plan [text]`: plan mode first, then the text, so the prompt does not overtake the mode. */
  const plan = (rest: string | undefined, body: string, how: "send" | "queue") => {
    if (rest && blocked && !queueing && !(how === "queue" && onQueue)) return;
    const changed = mode === "plan" ? undefined : onMode("plan");
    if (!rest) return void clearText();
    const sent = images;
    dropDraft();
    clearText();
    images = [];
    const back = () => {
      restore(body);
      images = [...sent, ...images];
    };
    // The box may be blocked by now (a terminal turn, a compact): then nothing was sent and the prompt goes back.
    void Promise.resolve(changed).then((ok) => {
      if (ok === false || !deliver(rest, sent, how, () => {})) back();
    }, back);
  };
  /** Sends or queues a prompt; `clear` empties the box of it. False: nothing was sent, the box is blocked. */
  const deliver = (body: string, sent: string[], how: "send" | "queue", clear: () => void) => {
    if (how === "queue" && onQueue) {
      // The queue waits for the idle session, also behind a terminal CLI turn or a running /clear.
      sendError = undefined;
      onQueue(body, sent).catch((e: Error) => {
        restore(body);
        images = [...sent, ...images];
        sendError = tr("app.prompt.notQueued", { message: e.message });
      });
      clear();
      return true;
    }
    if (blocked && !queueing) return false;
    sendError = undefined;
    launchFlight(body, input?.getBoundingClientRect());
    const cold = coldPick;
    coldPick = undefined;
    coldOffer = undefined;
    (cold ? onPrompt(body, sent, cold) : onPrompt(body, sent))
      .then((r) => {
        // The daemon held the prompt back (cache expired, context large): it goes back into the box and the dock asks.
        const offer = (r as PromptResult | undefined)?.cold;
        if (!offer) return;
        cancelFlight(body);
        restore(body);
        images = [...sent, ...images];
        coldOffer = offer;
      })
      .catch((e: Error) => {
        cancelFlight(body);
        // Back into the prompt box, before anything typed since.
        restore(body);
        images = [...sent, ...images];
        if (!(e as ShownError).shown) sendError = tr("app.main.promptNotSent", { message: e.message });
      });
    clear();
    return true;
  };
  /** The daemon asked whether to compact first (`PromptResult.cold`); the prompt is back in the box. */
  let coldOffer = $state<{ tokens: number; cap: number }>();
  let coldPick: "compact" | "send" | undefined;
  const answerCold = (choice: "compact" | "send", always: boolean) => {
    if (always) onColdSetting?.(choice === "compact" ? "always" : "never");
    coldPick = choice;
    send();
    // A send that returned early (a command, a queue) leaves no pick behind for the next one.
    coldPick = undefined;
  };
  // The session left idle (a turn runs, a compact started): the offer is void; the next send checks again.
  $effect(() => {
    if (sendState !== "idle") coldOffer = undefined;
  });
  // A slash command asks a toolbar chooser to open (GH-1310): a new `seq` each time, so the same chooser opens again.
  let pickerRequest = $state<PickerRequest>();
  const openPicker = (which: PickerRequest["which"]) => (pickerRequest = { which, seq: (pickerRequest?.seq ?? 0) + 1 });
  const pick = (i: number) => {
    if (!matches?.length) {
      const r = insertMention(text, mention!, i < agentRows.length ? agentRows[i]!.name : paths[i - agentRows.length]!);
      return edit(r.text, r.caret);
    }
    if (!token!.lead) {
      const r = insertSlash(text, token!, matches[i]!.name);
      return edit(r.text, r.caret);
    }
    const r = choose(matches[i]!, text);
    "send" in r ? send(r.send) : edit(r.text);
  };
  /** Images go with the prompt; other files are uploaded and become `@path` mentions. */
  const attach = async (files: Iterable<File>) => {
    const all = [...files];
    // Checked before reading: a big file would be held in memory as base64 and could exceed the daemon's frame limit.
    const big = all.find((f) => f.size > MAX_UPLOAD_BYTES);
    if (big) return void (sendError = attachError = tr("app.prompt.attachTooBig", { name: big.name, mb: MAX_UPLOAD_BYTES / 1024 / 1024 }));
    // Only an earlier attach error is stale now; a send error stays until the next send.
    if (sendError !== undefined && sendError === attachError) sendError = undefined;
    const others = all.filter((f) => !isPromptImage(f.type));
    const added = await readImages(all);
    images = [...images, ...added];
    try {
      const uploaded = await Promise.all(others.map(onUpload));
      if (!uploaded.length) return;
      const r = insertAtCaret(text, Math.min(caret, text.length), uploaded.map(mentionPath).join(" "));
      placeCaret = r.caret;
      caret = r.caret;
      text = r.text;
    } catch (e) {
      sendError = attachError = tr("app.prompt.attachFailed", { message: (e as Error).message });
    }
  };
  /** Attaches the files of a paste or drop; a folder cannot be uploaded, so it is skipped with an error. */
  const attachFrom = (dt: DataTransfer) => {
    const raw = rawItems(dt);
    const files = raw.flatMap((r) => (r.entry?.isDirectory || !r.file ? [] : [r.file]));
    void attach(files);
    if (files.length < raw.length) sendError = attachError = tr("app.prompt.attachFolder");
  };
  const onpaste = (e: ClipboardEvent & { currentTarget: HTMLTextAreaElement }) => {
    const cd = e.clipboardData!;
    if (!cd.files.length) {
      // Claude Code: a large text paste is one numbered chip, not text in the box. A shell command stays literal.
      const content = bash ? "" : normalizePaste(cd.getData("text/plain") ?? "");
      if (!isLargePaste(content)) return;
      e.preventDefault();
      const id = nextPasteId(text, pastes);
      pastes = { ...pastes, [id]: content };
      offer("expandChip", { n: count("pasteChip") });
      // One native edit keeps the textarea's undo stack.
      replaceRange(e.currentTarget, pasteToken(id, content));
      return;
    }
    e.preventDefault();
    attachFrom(cd);
  };
  const ondrop = (e: DragEvent) => {
    treeOver = false;
    const dt = e.dataTransfer!;
    // GH-707: rows dragged from the Files tab become @mentions; the pane around the box sees the drop as handled (defaultPrevented) and only clears its ring.
    if (isEntriesDrag(dt)) {
      e.preventDefault();
      const entries = readEntriesDrag(dt);
      if (entries) applyInsert(entryMention(entries, cwd ?? ""));
      return;
    }
    e.preventDefault();
    attachFrom(dt);
  };
  const ondragover = (e: DragEvent) => {
    e.preventDefault();
    if (!e.dataTransfer || !isEntriesDrag(e.dataTransfer)) return;
    e.dataTransfer.dropEffect = "copy";
    treeOver = true;
  };
  const ondragleave = (e: DragEvent & { currentTarget: HTMLElement }) => {
    if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) treeOver = false;
  };
  const onkeydown = (e: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) => {
    // Enter commits the composition, Esc cancels it, arrows pick IME candidates: never send, pick, dismiss or switch modes then.
    if (composing || isImeKey(e)) return;
    // Ctrl/Cmd+B, I, E format the selection; defaultPrevented keeps Ctrl+B from toggling the sidebar here. Not in bash mode.
    if (!bash && formatShortcut(e, e.currentTarget)) return;
    // OpenCode shell mode: `!` typed at the start of an empty caret switches modes and is not inserted.
    if (onBash && !bash && !pasteRefs(text).length && e.key === "!" && !e.ctrlKey && !e.metaKey && e.currentTarget.selectionStart === 0 && e.currentTarget.selectionEnd === 0) {
      e.preventDefault();
      return void (bash = true);
    }
    // Esc answers the cold-cache dock like its Send, unless the slash or mention menu is open: the menu takes it first.
    if (coldOffer && e.key === "Escape" && !pickerOpen) {
      e.preventDefault();
      return void answerCold("send", false);
    }
    if (bash && ((e.key === "Escape" && sendState === "idle") || (e.key === "Backspace" && !text && caret === 0))) {
      e.preventDefault();
      return void (bash = false);
    }
    // Claude Code: Shift+Tab cycles the permission mode; an Engine with agents (OpenCode) cycles its agents.
    if (e.key === "Tab" && e.shiftKey) {
      e.preventDefault();
      if (settingsDisabled) return;
      // Never the permission cycle here, also while the list is unknown or failed: then the agents known so far (the current one, build and plan).
      if (caps?.agents && onAgent) {
        const names = agentList?.length ? agentList.map((a) => a.name) : [...new Set([agent ?? "build", "build", "plan"])];
        const nextA = nextAgent(names, agent ?? "build");
        if (nextA !== agent) onAgent(nextA);
        return;
      }
      const next = nextMode(modes, mode);
      if (next !== mode) onMode(next);
      return;
    }
    // Alt+Enter queues the message (while a turn runs: the mode Enter does not do), also with the picker open (the picker keeps plain Enter). Without a queue (new-session tab) it is Enter.
    if (e.key === "Enter" && e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      return send(text, hows.alt);
    }
    // Backspace right after a pasted-text token, Delete right before it: the whole token goes.
    if (!bash && (e.key === "Backspace" || e.key === "Delete") && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
      const { selectionStart: a, selectionEnd: b } = e.currentTarget;
      const gone = (e.key === "Backspace" ? backspaceToken : deleteToken)(text, a, b);
      if (gone) {
        e.preventDefault();
        return edit(gone.text, gone.caret);
      }
    }
    if (pickerOpen) {
      const n = rows;
      const keys: Record<string, () => void> = {
        ArrowDown: () => (selected = (selected + 1) % n),
        ArrowUp: () => (selected = (selected - 1 + n) % n),
        Enter: () => pick(selected),
        Tab: () => {
          if (!matches?.length) return pick(selected);
          const r = insertSlash(text, token!, matches[selected]!.name);
          edit(r.text, r.caret);
        },
        Escape: () => (dismissed = true),
      };
      // Shift+Enter still inserts a newline.
      if (keys[e.key] && !(e.key === "Enter" && e.shiftKey)) {
        e.preventDefault();
        return keys[e.key]!();
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };
  const oninput = (e: Event & { currentTarget: HTMLTextAreaElement }) => {
    const el = e.currentTarget;
    const v = el.value;
    handleInput(v, el.selectionStart);
    // A controlled box: the DOM follows the state also when the handler kept the text as it was.
    if (el.value !== text) el.value = text;
  };
  const handleInput = (v: string, start: number) => {
    // Soft keyboards send no key for "!": the box was empty-caret-at-0 before, and now starts with it.
    if (!composing && onBash && !bash && !pasteRefs(text).length && v.startsWith("!") && v.length === text.length + 1 && start === 1 && !text.startsWith("!")) {
      bash = true;
      return edit(v.slice(1), 0);
    }
    // A soft keyboard deletes one character (no usable Backspace key): a token it cut into goes whole.
    const healed = bash || composing ? undefined : healDeletion(text, v, start);
    if (healed) return edit(healed.text, healed.caret);
    // A copied token pasted back: the copy is plain text, the first one stays the token.
    const deduped = bash || composing ? undefined : dedupePasteTokens(v, pastes, start);
    if (deduped) return edit(deduped.text, deduped.caret);
    typed(v, start);
  };
  const scrollTo = (shown: boolean) => (el: HTMLElement) => void (shown && el.scrollIntoView({ block: "nearest" }));
  const removeChip = (id: number) => {
    const r = pasteRefs(text).find((x) => x.id === id);
    if (r) edit(text.slice(0, r.index) + text.slice(r.index + r.match.length), r.index);
    input?.focus();
  };
  const expandChip = (id: number) => {
    const r = pasteRefs(text).find((x) => x.id === id);
    const el = input;
    if (!r || !el) return;
    // The entry stays in pastes: Undo brings the token back and the chip with it. One native edit = one undo step.
    el.focus();
    el.setSelectionRange(r.index, r.index + r.match.length);
    replaceRange(el, pastes[id]!, r.index, r.index + r.match.length);
  };
</script>

<div class="relative flex flex-col gap-2" role="presentation" {ondragover} {ondragleave} {ondrop}>
  {#if todos}<TodoDock items={todos} class={lift ? "pb-9" : undefined} />{/if}
  {#if blocked}
    <!-- OpenCode composer dock anatomy (followup dock): rounded-xl, hairline border, layer-01 background. -->
    <p role="status" data-testid="external-turn" class="flex min-h-[42px] w-full items-center gap-2 rounded-xl border-[0.5px] bg-muted py-2 pr-3 pl-4 text-sm">
      {#if blockedIcon}{@render blockedIcon()}{:else}<SquareTerminalIcon aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />{/if}
      {blocked}
    </p>
  {/if}
  {#if coldOffer}<ColdCacheDock tokens={coldOffer.tokens} cap={coldOffer.cap} onPick={answerCold} />{/if}
  {#if sendError}
    <p class="text-destructive text-sm" role="alert" data-testid="prompt-error">{sendError}</p>
  {/if}
  <ImageStrip {images} onRemove={(i: number) => (images = images.filter((_: string, j: number) => j !== i))} />
  <PasteChips {text} {pastes} onRemove={removeChip} onExpand={expandChip} />
  <!-- React renders "@" and the name as two text nodes; one node shapes the glyphs at other sub-pixel offsets (parity). -->
  {#snippet at()}@{/snippet}
  {#snippet slash()}/{/snippet}
  {#if pickerOpen && !matches?.length}
    <ul id="command-picker" role="listbox" aria-label={tr(agentRows.length ? "app.prompt.agentsAndFiles" : "app.palette.groupFiles")} data-testid="mention-picker" class="absolute inset-x-0 bottom-full max-h-72 overflow-y-auto rounded-lg border bg-popover p-1 font-mono text-sm shadow-md">
      {#each agentRows as a, i (`agent:${a.name}`)}
        <li
          id="command-{i}"
          role="option"
          aria-selected={i === selected}
          aria-label="@{a.name}, {tr('app.prompt.subagent')}{a.description ? `: ${a.description}` : ''}"
          data-testid="mention-agent"
          {@attach scrollTo(i === selected)}
          class="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 max-md:min-h-11 pointer-coarse:min-h-11 {i === selected ? 'bg-muted' : ''}"
          onmousedown={(e) => e.preventDefault()}
          onmouseenter={() => (selected = i)}
          onclick={() => pick(i)}
        >
          <BrainIcon aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
          <span class="shrink-0">{@render at()}{a.name}</span>
          {#if a.description}<span class="truncate font-sans text-muted-foreground">{a.description}</span>{/if}
        </li>
      {/each}
      {#each paths as p, k (p)}
        {@const i = agentRows.length + k}
        <li
          id="command-{i}"
          role="option"
          aria-selected={i === selected}
          {@attach scrollTo(i === selected)}
          class="cursor-pointer truncate rounded-md px-2 py-1.5 max-md:flex max-md:min-h-11 max-md:items-center pointer-coarse:flex pointer-coarse:min-h-11 pointer-coarse:items-center {i === selected ? 'bg-muted' : ''}"
          onmousedown={(e) => e.preventDefault()}
          onmouseenter={() => (selected = i)}
          onclick={() => pick(i)}
        >
          <span class="truncate">{@render at()}{p}</span>
        </li>
      {/each}
    </ul>
  {/if}
  {#if matches?.length}
    <ul id="command-picker" role="listbox" aria-label={tr("app.prompt.commandsAndSkills")} class="absolute inset-x-0 bottom-full max-h-72 overflow-y-auto rounded-lg border bg-popover p-1 text-sm shadow-md">
      {#each matches as c, i (c.name)}
        <li
          id="command-{i}"
          role="option"
          aria-selected={i === selected}
          {@attach scrollTo(i === selected)}
          aria-disabled={(c as CommandRow).unavailable ? "true" : undefined}
          class="flex gap-2 rounded-md px-2 py-1.5 {(c as CommandRow).unavailable ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'} {i === selected ? 'bg-muted' : ''}"
          onmousedown={(e) => e.preventDefault()}
          onmouseenter={() => (selected = i)}
          onclick={() => pick(i)}
        >
          <span class="shrink-0 font-mono">
            {@render slash()}{c.name}{#if c.argumentHint}<span class="ml-1 text-muted-foreground">{c.argumentHint}</span>{/if}
          </span>
          <span class="truncate text-muted-foreground">{(c as CommandRow).unavailable ?? c.description}</span>
        </li>
      {/each}
    </ul>
  {/if}
  <!-- React moves focus into an open select menu (no ring); bits-ui keeps it on the trigger inside the box, so an open trigger drops the ring. -->
  <div class="relative flex flex-col rounded-xl border bg-card shadow-sm focus-within:ring-2 focus-within:ring-ring/50 has-[button[aria-expanded=true]]:focus-within:ring-0 {treeOver || treeRing ? 'ring-2 ring-ring' : ''} {lift ? '-mt-11' : ''}" data-testid="prompt-box" data-part="prompt-box">
    {#if !bash}<MarkdownToolbar bind:input {disabled} />{/if}
    {#if bash}
      <span data-testid="bash-mode" aria-hidden="true" class="pointer-events-none absolute top-4 left-4 font-mono text-sm text-muted-foreground pointer-coarse:text-base">!</span>
    {/if}
    <textarea
      role="combobox"
      aria-expanded={pickerOpen}
      aria-controls="command-picker"
      aria-activedescendant={pickerOpen ? `command-${selected}` : undefined}
      aria-label={bash ? tr("app.prompt.shellCommand") : label}
      data-prompt
      class="field-sizing-content max-h-[min(240px,40dvh)] min-h-[calc(2lh+1.5rem)] max-sm:min-h-[calc(1lh+1.5rem)] w-full resize-none bg-transparent pt-4 pb-2 text-sm outline-none pointer-coarse:text-base {bash ? 'pr-4 pl-8 font-mono' : 'px-4'}"
      rows={phone.current ? 1 : 2}
      placeholder={bash ? (running || blocked ? tr("app.prompt.bashQueue") : tr("app.prompt.bashRun")) : placeholder}
      {@attach autoFocus ? focusOnMount : undefined}
      {disabled}
      value={text}
      bind:this={input}
      {oninput}
      onselect={syncCaret}
      onkeyup={syncCaret}
      onmouseup={syncCaret}
      oncompositionstart={() => (composing = true)}
      oncompositionend={() => (composing = false)}
      onfocusout={() => (composing = false)}
      {onkeydown}
      {onpaste}
    ></textarea>
    {#snippet voiceButton()}
      {#await import("./voice-button.svelte") then { default: VoiceButton }}<VoiceButton install={onVoice!} {draftKey} onText={applyVoice} onError={(m) => (sendError = m)} />{/await}
    {/snippet}
    <PromptToolbar
      voice={onVoice && !disabled ? voiceButton : undefined}
      {settingsDisabled}
      openPicker={pickerRequest}
      returnFocus={() => input}
      {models}
      {modelFooter}
      {caps}
      {model}
      {onModel}
      {effort}
      {onEffort}
      {mode}
      {modes}
      {onMode}
      {agent}
      {agentList}
      {onAgent}
      {agentsFailed}
      {onRetryAgents}
      onAttach={(f) => void attach(f)}
      {agents}
      {usage}
      {stats}
      state={sendState}
      hasInput={!disabled && !blocked && (!!text.trim() || images.length > 0)}
      onSend={() => send()}
      onQueue={onQueue && (() => send(text, "queue"))}
      sendMode={bash && running ? "queue" : sendMode}
      shell={bash}
      onStop={() => onInterrupt?.()}
      onFocusLost={() => !window.matchMedia?.("(pointer: coarse)").matches && input?.focus()}
    />
  </div>
</div>
