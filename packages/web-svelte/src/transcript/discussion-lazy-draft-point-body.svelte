<script lang="ts">

  interface Props {
    onSend: (text: string) => Promise<unknown>;
    /** The text typed before (kept across a replaced popup). */
    initial?: string;
    onText?: (text: string) => void;
  }

  let { onSend, initial, onText }: Props = $props();
  void [onSend, initial, onText];
</script>

<div data-stub="discussion-lazy-draft-point-body"></div>
