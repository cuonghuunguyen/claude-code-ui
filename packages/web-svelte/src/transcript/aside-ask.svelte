<script lang="ts">

  interface Props {
    onAside: (question: string) => Promise<unknown>;
    /** Text the app put in the prompt box (palette Ask aside: `/btw `); taken here while no prompt box is mounted. */
    insert?: string;
    onInserted: () => void;
  }

  let { onAside, insert, onInserted }: Props = $props();
  void [onAside, insert, onInserted];
</script>

<div data-stub="aside-ask"></div>
