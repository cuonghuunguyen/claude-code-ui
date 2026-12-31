// Dictation (docs/spec.md "Dictation"): the speech engine and its models. Not shipped in the package: downloaded on the user's machine after they
// turned the setting on, from one pinned commit, each file checked against its SHA-256 (side-bundle.ts), then served to the browser that runs it.
import { createReadStream, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { VOICE_LANGS, type VoiceInstall, type VoiceLang } from "@claude-ui/protocol";
import { ensureParts, sideCacheDir, type Part } from "./side-bundle.ts";

/** Changing the commit changes the folder and the URL, so a browser never mixes files of two versions. */
const COMMIT = "c2e03f26442ab2e4b9e14c3919a85eede2f86d84";
const RAW = `https://raw.githubusercontent.com/dkaraush/tinyasr/${COMMIT}`;
const SHARED: Part[] = [
  { file: "tinyasr.wasm", label: "the speech engine", url: `${RAW}/web/tinyasr.wasm`, sha256: "feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7" },
  { file: "vad.onnx.gz", label: "the speech detection model", url: `${RAW}/models/silero_vad.onnx.gz`, sha256: "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13" },
];
const MODELS: Record<VoiceLang, Part> = {
  vi: { file: "vi.tzf.gz", label: "the Vietnamese speech model", url: `${RAW}/models/vi.tzf.gz`, sha256: "3181dd5e2382c447fb09e204b90dd43f5cf93d44dab32ee20bb2b162cee139bb" },
  en: { file: "en.tzf.gz", label: "the English speech model", url: `${RAW}/models/en-ru-uk.tzf.gz`, sha256: "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53" },
};

export const VOICE_PATH = "/voice-engine/";
export type VoiceEngine = ReturnType<typeof createVoiceEngine>;

/** `parts` and `fetch`: test seams. */
export function createVoiceEngine(o: { root?: string; fetch?: typeof fetch; parts?: (lang: VoiceLang) => Part[] } = {}) {
  const partsOf = o.parts ?? ((lang: VoiceLang) => [...SHARED, MODELS[lang]]);
  const version = COMMIT.slice(0, 12);
  const dir = join(o.root ?? join(dirname(sideCacheDir()), "voice"), version);
  const names = new Set(VOICE_LANGS.flatMap((l) => partsOf(l).map((p) => p.file)));
  return {
    /** Makes the files of `lang` present; every call checks them again. Rejects with a full sentence. */
    async install(lang: VoiceLang): Promise<VoiceInstall> {
      await ensureParts({ dir, parts: partsOf(lang), fetch: o.fetch });
      return { base: `${VOICE_PATH}${version}/` };
    },
    /** `rest`: the request path after VOICE_PATH. Only the known names; a file is under its name only after its check passed. */
    serve(req: IncomingMessage, res: ServerResponse, rest: string) {
      if (req.method !== "GET" && req.method !== "HEAD") return void res.writeHead(405, { allow: "GET, HEAD" }).end();
      const name = rest.startsWith(`${version}/`) ? rest.slice(version.length + 1) : "";
      const file = join(dir, name);
      const size = names.has(name) ? statSync(file, { throwIfNoEntry: false })?.size : undefined;
      if (size === undefined) return void res.writeHead(404, { "cache-control": "no-store" }).end();
      res.writeHead(200, {
        "content-type": name.endsWith(".wasm") ? "application/wasm" : "application/octet-stream",
        "content-length": size,
        "cache-control": "private, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
      });
      if (req.method === "HEAD") return void res.end();
      const stream = createReadStream(file);
      res.on("close", () => stream.destroy());
      stream.on("error", () => res.destroy());
      stream.pipe(res);
    },
  };
}
