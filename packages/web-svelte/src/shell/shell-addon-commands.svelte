<script lang="ts">
  // The `overlays` addon command frames (App.tsx 4996-5003): one hidden frame per enabled addon with commands, for the shown session (a new frame on a session switch).
  import { enabledAddons } from "@web/addons.ts";
  import AddonFrame from "@/markdown/addon-frame.svelte";
  import { useApp } from "./app-context.ts";
  import CommandFrameKey from "./shell-command-frame-key.svelte";

  const app = useApp();
  const sid = $derived(app.addons.commandSession);
  const frames = $derived(
    sid
      ? enabledAddons(app.addons.addons.addons)
          .filter((a) => a.manifest!.commands.length > 0)
          .flatMap((a) => {
            const entry = a.manifest!.commandsEntry ?? a.manifest!.views[0]?.entry;
            return entry ? [{ key: `${a.name}:${sid}`, addon: a, entry }] : [];
          })
      : [],
  );
</script>

{#each frames as f (f.key)}
  <AddonFrame handle={(h) => app.addons.registerCommandFrame(f.key, h)} addon={f.addon} entry={f.entry} role="command" view="" sessionId={sid!} hidden />
  <CommandFrameKey frameKey={f.key} />
{/each}
