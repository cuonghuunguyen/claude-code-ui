<script lang="ts">

  interface Props {
    connected: boolean;
    onSearch: (query: string) => Promise<string[]>;
    /** A file link with a bare name that matches several files: the list opens already filtered. */
    initialQuery?: string;
    onOpen: (path: string) => void;
    onMention: (path: string) => void;
    /** Alt+Enter or a middle click on a row (GH-399): the file as a main-area tab. */
    onOpenTab?: (path: string) => void;
    onClose: () => void;
  }

  let { connected, onSearch, initialQuery, onOpen, onMention, onOpenTab, onClose }: Props = $props();
  void [connected, onSearch, initialQuery, onOpen, onMention, onOpenTab, onClose];
</script>

<div data-stub="quick-open"></div>
