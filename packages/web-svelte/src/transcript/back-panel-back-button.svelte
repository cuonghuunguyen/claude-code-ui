<script lang="ts">

  interface Props {
    partId: string;
    marked: boolean;
    onMark: () => void;
    onGo: () => void;
  }

  let { partId, marked, onMark, onGo }: Props = $props();
  void [partId, marked, onMark, onGo];
</script>

<div data-stub="back-panel-back-button"></div>
