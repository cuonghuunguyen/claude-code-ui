// The calls into the engine are adapted, changed, from web/index.html of https://github.com/dkaraush/tinyasr @ c2e03f26442ab2e4b9e14c3919a85eede2f86d84 (Apache License 2.0, see THIRD_PARTY_NOTICES.md).
// Runs the speech engine (tinyasr, WebAssembly, one thread) off the main thread, for one language; web/src/voice.ts sends one message at a time.
// {type:"load", base, lang} -> {}; {type:"transcribe", pcm, hints} -> {text}; a failure -> {error}. The files come from the daemon (voice-engine.ts).
let x, model, lang;
const mem = () => new Uint8Array(x.memory.buffer);
const put = (b) => {
  const p = x.tinyasr_alloc(b.length);
  mem().set(b, p);
  return [p, b.length];
};
const free = ([p, n]) => x.tinyasr_dealloc(p, n);
const cstr = (s) => put(new TextEncoder().encode(s + "\0"));
const str = (p) => {
  if (!p) return "";
  const m = mem();
  return new TextDecoder().decode(m.slice(p, m.indexOf(0, p)));
};
/** `make(err, len)` returns a pointer, or 0 with the reason in `err`. */
const made = (make) => {
  const e = put(new Uint8Array(512));
  const r = make(e[0], e[1]);
  const text = str(e[0]);
  free(e);
  if (!r) throw new Error(text || "the speech engine failed");
  return r;
};
const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r;
};
const unzip = async (url) => new Uint8Array(await new Response((await get(url)).body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());

async function load(m) {
  lang = m.lang;
  const [wasm, asr, vad] = await Promise.all([get(`${m.base}tinyasr.wasm`).then((r) => r.arrayBuffer()), unzip(`${m.base}${lang}.tzf.gz`), unzip(`${m.base}vad.onnx.gz`)]);
  x = (await WebAssembly.instantiate(wasm, { env: { now: () => performance.now() / 1000 } })).instance.exports;
  const a = put(asr);
  const v = put(vad);
  model = made((e, n) => x.tinyasr_load(...a, ...v, e, n));
  free(a);
  free(v);
  return {};
}

function transcribe({ pcm, hints }) {
  const l = cstr(lang);
  const h = cstr(hints);
  const file = made((e, n) => x.tinyasr_file_new(model, l[0], 4, e, n)); // 4: the library's default beam width
  const words = [];
  const drain = () => {
    for (let r; (r = x.tinyasr_file_next(file)); ) words.push(...JSON.parse(str(r)).map((w) => w.text));
  };
  x.tinyasr_file_set_context(file, h[0], 0, 0, 1.5);
  for (let i = 0; i < pcm.length; i += 80000) {
    const c = pcm.subarray(i, i + 80000);
    const p = x.tinyasr_alloc(c.length * 4);
    new Float32Array(x.memory.buffer, p, c.length).set(c);
    x.tinyasr_file_push(file, p, c.length);
    x.tinyasr_dealloc(p, c.length * 4);
    drain();
  }
  x.tinyasr_file_finish(file);
  drain();
  x.tinyasr_file_free(file);
  free(l);
  free(h);
  return { text: words.join(" ").trim() };
}

onmessage = async ({ data }) => {
  try {
    postMessage(data.type === "load" ? await load(data) : transcribe(data));
  } catch (e) {
    postMessage({ error: e?.message ?? String(e) });
  }
};
