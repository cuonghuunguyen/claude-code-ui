<script lang="ts">
  import MessagesSquare from "@lucide/svelte/icons/messages-square";
  import { QuickCompactSourceContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import UserMarkdown from "./user-markdown.svelte";

  /** A Peer message or Peer link line (docs/spec.md "Peer links"): its own row, not a user prompt, with a link to the other session. */
  interface Props {
    direction: "from" | "to" | "link";
    name?: string;
    /** The other session; without it the name is plain text. */
    sessionId?: string;
    text: string;
    status?: "woke" | "waiting" | "reply" | "timeout";
    reply?: string;
    error?: string;
  }

  let { direction, name, sessionId, text, status, reply, error }: Props = $props();
  const source = QuickCompactSourceContext.get();
  let shown = $state(false);
  const long = $derived(text.length > 500 || text.split("\n").length > 6);
  // The name is a button inside the sentence, whose word order differs by language.
  const title = $derived(direction === "link" ? [t("app.peer.link")] : t(direction === "from" ? "app.peer.from" : "app.peer.to", { name: "\u0000" }).split("\u0000"));
</script>

<div class="my-3 rounded-lg border bg-card text-card-foreground text-sm" data-testid="peer-message" data-direction={direction}>
  <div class="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
    <MessagesSquare class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    <span class="flex min-w-0 items-center gap-1 font-medium">
      <span class="shrink-0">{title[0]!.trim()}</span>
      {#if title.length > 1}
        {#if sessionId}
          <button
            type="button"
            class="min-w-0 cursor-pointer truncate rounded-sm text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 max-md:min-w-11"
            title={source?.title(sessionId)}
            onclick={() => source?.open(sessionId)}
            data-testid="peer-session-link">{name}</button
          >
        {:else}
          <span class="min-w-0 truncate">{name}</span>
        {/if}
        {#if title[1]!.trim()}<span class="shrink-0">{title[1]!.trim()}</span>{/if}
      {/if}
    </span>
    {#if error}
      <span class="w-full text-destructive text-xs [overflow-wrap:anywhere]" data-testid="peer-status">{error}</span>
    {:else if status}
      <span class="ml-auto rounded-full bg-secondary px-2 py-0.5 text-muted-foreground text-xs" data-testid="peer-status">{t(`app.peer.${status}`)}</span>
    {/if}
  </div>
  <div class="border-t px-3 py-2 [overflow-wrap:anywhere]">
    <div class={long && !shown ? "line-clamp-6 max-h-[6lh] overflow-hidden" : ""}>
      <UserMarkdown {text} />
    </div>
    {#if long}
      <button type="button" class="cursor-pointer rounded-md text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11" aria-expanded={shown} onclick={() => (shown = !shown)}>
        {t(shown ? "app.peer.less" : "app.peer.more")}
      </button>
    {/if}
  </div>
  {#if reply}
    <div class="border-t px-3 py-2 [overflow-wrap:anywhere]" data-testid="peer-reply">
      <div class="mb-1 text-muted-foreground text-xs">{t("app.peer.replyLabel")}</div>
      <UserMarkdown text={reply} />
    </div>
  {/if}
</div>
