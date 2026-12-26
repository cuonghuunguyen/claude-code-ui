<script lang="ts">
  import type { SkillRow } from "@claude-ui/protocol";
  import { lockText, stateHint, stateLabel } from "@web/skills.ts";
  import { locale as localeRune, t } from "@/lib/runes/i18n.svelte";

  type Props = { skill: SkillRow; label: string; saving: boolean; engineStates: boolean; onChange: (s: SkillRow) => void };
  let { skill, label, saving, engineStates, onChange }: Props = $props();
  const loc = localeRune(); // the @web/skills.ts helpers read the language without a rune
  const text = $derived((loc.locale, stateLabel(skill.state)));
  const lock = $derived((loc.locale, skill.lockedBy ? lockText(skill.lockedBy) : ""));
</script>

{#if skill.lockedBy}
  <span
    class="mr-3 shrink-0 text-[13px] text-muted-foreground"
    title={lock}
    aria-label={t("session.skillsDialog.lockedLabel", { label, state: text, reason: lock })}
    data-testid="skills-lock"
  >
    {t("session.skillsDialog.locked", { state: text })}
  </span>
{:else}
  <button
    type="button"
    class="mr-2 h-8 shrink-0 rounded-md bg-secondary px-2.5 text-[13px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:min-w-11 {saving ? 'motion-safe:animate-pulse' : ''}"
    data-state={skill.state}
    title={t("session.skillsDialog.stateTitle", { hint: (loc.locale, stateHint(skill.state, engineStates)) })}
    aria-label={`${label}: ${text}`}
    data-saving={saving || undefined}
    onclick={() => onChange(skill)}
    data-testid="skills-state"
  >
    {text}
  </button>
{/if}
