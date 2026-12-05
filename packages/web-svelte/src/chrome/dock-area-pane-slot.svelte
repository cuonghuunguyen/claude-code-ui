<script lang="ts">
  interface Props {
    host: HTMLElement;
  }

  /** Empty element that holds the pane's host while it is rendered (the host is moved into it, never copied). */
  let { host }: Props = $props();
</script>

<div class="contents" {@attach (n) => void (host.parentNode !== n && n.appendChild(host))}></div>
