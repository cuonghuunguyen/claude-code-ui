<script lang="ts">
  import type { Label } from "@claude-ui/protocol";

  interface Props {
    open: boolean;
    title: string;
    /** Placeholder of the name: the folder name or the machine's own name. */
    fallbackName: string;
    label?: Label;
    /** `undefined` = Reset. Rejects with the daemon's message, shown in the dialog. */
    onSave: (label: Label | undefined) => Promise<void>;
    onClose: () => void;
    /** Side of the saved square image, default LABEL_ICON_PX. */
    iconPx?: number;
    /** Data URL characters the saved image may take, default LABEL_ICON_MAX. */
    iconMax?: number;
    /** Where the focus goes on close (default: the element that opened the dialog). A dialog opened over another one returns it to its button. */
    finalFocus?: () => HTMLElement | null;
  }

  let { open, title, fallbackName, label, onSave, onClose, iconPx, iconMax, finalFocus }: Props = $props();
  void [open, title, fallbackName, label, onSave, onClose, iconPx, iconMax, finalFocus];
</script>

<div data-stub="label-dialog"></div>
