// Prompt images: read pasted/dropped files as data URLs. Pure (no React); images.tsx and the Svelte prompt box import it.
import { imageBlock, isPromptImage } from "@claude-ui/protocol";

/** Data URLs of the files the API accepts as images (png, jpeg, gif, webp); other files are skipped. */
export async function readImages(files: Iterable<File>): Promise<string[]> {
  const urls = await Promise.all([...files].filter((f) => isPromptImage(f.type)).map(readDataUrl));
  return urls.filter((u) => imageBlock(u));
}

export const readDataUrl = (f: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });
