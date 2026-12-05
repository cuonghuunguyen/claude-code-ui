<script lang="ts">

  interface Props {
    partId: string;
    points: number;
    onStart: () => void;
    onGo: () => void;
  }

  let { partId, points, onStart, onGo }: Props = $props();
  void [partId, points, onStart, onGo];
</script>

<div data-stub="discuss-button"></div>
