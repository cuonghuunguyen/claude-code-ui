<script lang="ts">

  interface Props {
    open: boolean;
    onClose: () => void;
    /** Opens recording on this command's row (the key promoter's "Assign a shortcut…"). */
    edit?: string;
  }

  let { open, onClose, edit }: Props = $props();
  void [open, onClose, edit];
</script>

<div data-stub="shortcuts-dialog"></div>
