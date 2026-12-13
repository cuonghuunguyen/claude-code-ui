<script lang="ts">
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import type { ProjectRef, SettingsResult } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import { isImeKey } from "@web/ime.ts";
  import { jiraOriginOf } from "@web/project-settings.ts";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  type Props = {
    project: ProjectRef;
    /** The Jira URL in effect for the Project. */
    url: string;
    /** The Project sets this URL itself. */
    own: boolean;
    cloud: boolean;
    /** A token is saved for the origin of `url`. */
    tokenSet: boolean;
    /** Who else uses this origin's token, as text ("" = nobody). */
    sharedWith: string;
    request: <T>(m: Request) => Promise<T>;
    /** After a token change: the dialog takes the reply. */
    onResult: (r: SettingsResult) => void;
  };
  let { project, url, own, cloud, tokenSet, sharedWith, request, onResult }: Props = $props();

  const INPUT = "h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11";
  const BUTTON = "cursor-pointer max-md:h-11";

  let replacing = $state(false);
  let token = $state("");
  let busy = $state(false);
  let testing = $state(false);
  let confirmClear = $state(false);
  let error = $state<string>();
  let test = $state<{ ok: boolean; text: string }>();
  const origin = $derived(jiraOriginOf(url));
  const label = $derived(cloud ? t("jira.apiToken") : t("jira.pat"));

  const save = async (value: string | null) => {
    busy = true;
    test = undefined;
    try {
      onResult(await request<SettingsResult>({ type: "jira.token", token: value, project }));
      replacing = false;
      token = "";
      error = undefined;
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = false;
    }
  };
  const testConnection = async () => {
    busy = true;
    testing = true;
    test = undefined;
    try {
      const r = await request<{ user: string }>({ type: "jira.test", project });
      test = { ok: true, text: t("jira.connectedAs", { user: r.user }) };
    } catch (e) {
      test = { ok: false, text: (e as Error).message };
    } finally {
      busy = false;
      testing = false;
    }
  };
</script>

{#if !own}
  <p class="border-t py-2 text-muted-foreground text-xs" data-testid="project-jira-token-global">{t("projectSettings.jira.tokenGlobal")}</p>
{:else}
  <div class="flex flex-col gap-1 border-t py-2" data-testid="project-jira-token-row">
    <span id="project-jira-token-label" class="text-sm">{label}</span>
    <span role="status" class="text-muted-foreground text-xs" data-testid="project-jira-token-status">{t(tokenSet ? "projectSettings.jira.tokenFor" : "projectSettings.jira.noTokenFor", { origin })}</span>
    {#if tokenSet && !replacing}
      <div class="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" class={BUTTON} disabled={busy} onclick={() => (replacing = true)} data-testid="project-jira-token-replace">{t("jira.replace")}</Button>
        <Button variant="destructive" size="sm" class={BUTTON} disabled={busy} onclick={() => (sharedWith ? (confirmClear = true) : void save(null))} data-testid="project-jira-token-clear">{t("jira.clear")}</Button>
      </div>
    {:else}
      <div class="flex items-center gap-2">
        <input
          type="password"
          autocomplete="off"
          bind:value={token}
          onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && token.trim() && void save(token.trim())}
          aria-labelledby="project-jira-token-label"
          aria-describedby={`project-jira-token-hint${error ? " project-jira-token-error" : ""}`}
          class={INPUT}
          data-testid="project-jira-token"
        />
        <Button size="sm" class={BUTTON} disabled={busy || !token.trim()} onclick={() => void save(token.trim())} data-testid="project-jira-token-save">{t("jira.save")}</Button>
        {#if replacing}
          <Button variant="ghost" size="sm" class={BUTTON} onclick={() => ((replacing = false), (token = ""))} data-testid="project-jira-token-cancel">{t("jira.cancel")}</Button>
        {/if}
      </div>
    {/if}
    {#if error}
      <p role="alert" id="project-jira-token-error" class="text-destructive text-xs" data-testid="project-jira-token-error">{error}</p>
    {/if}
    <span id="project-jira-token-hint" class="text-muted-foreground text-xs">{t("jira.tokenHint", { create: cloud ? t("jira.createCloud") : t("jira.createServer") })}</span>
    {#if sharedWith}
      <span class="text-muted-foreground text-xs" data-testid="project-jira-token-shared">{t("projectSettings.jira.shared", { with: sharedWith })}</span>
    {/if}
    <div class="flex flex-wrap items-center gap-2 pt-1">
      <Button variant="outline" size="sm" class={BUTTON} disabled={busy || !tokenSet} onclick={() => void testConnection()} data-testid="project-jira-test">
        {#if testing}<LoaderCircleIcon class="animate-spin motion-reduce:animate-none" aria-hidden="true" />{/if}
        {t("jira.test")}
      </Button>
      {#if test}
        <span role={test.ok ? "status" : "alert"} class={`min-w-0 flex-1 text-sm ${test.ok ? "" : "text-destructive"}`} data-testid="project-jira-test-result">{test.text}</span>
      {/if}
    </div>
    <ConfirmDialog
      open={confirmClear}
      title={t("projectSettings.jira.clearTitle", { origin })}
      description={t("projectSettings.jira.clearBody", { with: sharedWith })}
      confirm={t("jira.clear")}
      destructive
      testId="project-jira-clear"
      onCancel={() => (confirmClear = false)}
      onConfirm={() => ((confirmClear = false), void save(null))}
    />
  </div>
{/if}
