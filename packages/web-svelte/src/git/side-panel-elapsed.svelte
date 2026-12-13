<script lang="ts">
  let s = $state(0);
  $effect(() => {
    const timer = setInterval(() => (s += 1), 1000);
    return () => clearInterval(timer);
  });
</script>

<!-- Hidden from screen readers: a tick every second would be read out again and again. -->
<span data-testid="side-elapsed" aria-hidden="true">{s} s</span>
