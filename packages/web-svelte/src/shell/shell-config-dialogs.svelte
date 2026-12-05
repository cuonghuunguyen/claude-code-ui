<script lang="ts">
  // The `overlays` snippet: Open project (S3); the open-path dialogs (S5) and the config dialogs (S9) follow (App.tsx 4926-4960, 4979-5003).
  import type { FsListResult, SideCheck, SideSetup, SshAddResult } from "@claude-ui/protocol";
  import OnFirstOpen from "@/components/app/lazy-dialog.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const act = app.actions;
</script>

<OnFirstOpen
  open={!!act.openingProject}
  load={() => import("@/git/open-project.svelte")}
  props={{
    open: !!act.openingProject,
    mode: act.openingProject || "open",
    onOpenChange: (o: boolean) => o || (act.openingProject = false),
    onCreate: act.createProject,
    onClone: act.cloneRepo,
    onCancelClone: ({ parent, id, side }: { parent: string; id: string; side?: string }) => app.conn.request({ type: "project.cloneCancel", path: parent, id, ...(side && { side }) }),
    list: async (path?: string, side?: string) => (await app.conn.request<FsListResult>({ type: "fs.list", ...(path && { path }), ...(side && { side }) })).entries,
    onPick: act.openProject,
    recent: app.conn.recentProjects,
    sides: app.conn.sides,
    docker: app.conn.docker,
    ssh: !!app.conn.ssh,
    onAddSshHost: async (command: string) => {
      const r = await app.conn.request<SshAddResult>({ type: "ssh.add", command });
      await app.conn.refreshList();
      return r.side;
    },
    onStartSide: (side: string, setup?: SideSetup) => app.conn.request({ type: "side.start", side, ...(setup && { setup }) }),
    onCheckSide: (side: string) => app.conn.request<SideCheck>({ type: "side.check", side }),
    onUpdateRemote: (side: string) => app.conn.request({ type: "side.updateRemote", side }),
    sideOf: app.conn.sideOf.sideOf,
    // Focus goes to the new-session prompt, not back to the button that opened the dialog.
    finalFocus: app.send.newPrompt,
  }}
/>
