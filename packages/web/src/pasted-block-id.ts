/** Id of block `index` of a user message: its text, not the part id, because the pending bubble and its echo have different part ids and the same text. */
export function pastedBlockId(text: string, index: number): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 33) + text.charCodeAt(i)) | 0;
  return `${text.length}:${h >>> 0}:${index}`;
}
