<script lang="ts">

  interface Props {
    retry: { attempt: number; message: string; next?: number; action?: { label: string; link: string; title?: string } };
    class?: string;
  }

  let { retry, class: className }: Props = $props();
  void [retry, className];
</script>

<div data-stub="retry-row"></div>
