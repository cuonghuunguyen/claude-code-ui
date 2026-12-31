// Dictation: records the microphone and turns the speech into text in this browser (public/voice/worker.js). No audio leaves the device (ADR 0003).
import type { VoiceInstall, VoiceLang } from "@claude-ui/protocol";

/** What the engine listens to. */
const RATE = 16000;
/** The worker holds the model (about 100 MB): dropped when unused this long. */
const IDLE_MS = 2 * 60_000;
// Words the models get wrong most; a hint only: a higher weight makes the engine invent them.
const HINTS = "deploy branch staging fix bug component composer test refactor pull request review log Docker container API commit merge server";

export type InstallVoice = (lang: VoiceLang) => Promise<VoiceInstall>;
type Engine = { lang: VoiceLang; worker: Worker; ready: Promise<unknown> };
let engine: Engine | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;
/** The transcriptions run one after another; an engine is only replaced between them. */
let last: Promise<unknown> = Promise.resolve();

const drop = () => (clearTimeout(idle), engine?.worker.terminate(), (engine = undefined));
/** Recordings that still need the engine: it is never idle while one is open. */
let open = 0;
const rest = () => (clearTimeout(idle), (idle = open ? undefined : setTimeout(drop, IDLE_MS)));

const ask = (worker: Worker, msg: object, transfer: Transferable[] = []) =>
  new Promise<{ text: string }>((ok, fail) => {
    worker.onmessage = ({ data }) => (data.error ? fail(new Error(data.error)) : ok(data));
    worker.onerror = (e) => fail(new Error(e.message || "the speech engine did not start"));
    worker.postMessage(msg, transfer);
  });

function engineOf(lang: VoiceLang, install: InstallVoice): Engine {
  if (engine?.lang === lang) return engine;
  drop();
  const worker = new Worker("/voice/worker.js");
  const e: Engine = { lang, worker, ready: install(lang).then(({ base }) => ask(worker, { type: "load", base, lang })) };
  engine = e;
  // A failed engine is not kept: the next recording tries again.
  e.ready.then(rest, () => engine === e && drop());
  return e;
}

/** The recording at the engine's rate, with half a second of silence at both ends: a word that touches the edge gets lost. */
async function resample(chunks: Float32Array<ArrayBuffer>[], rate: number): Promise<Float32Array<ArrayBuffer>> {
  const length = chunks.reduce((n, c) => n + c.length, 0);
  const ctx = new OfflineAudioContext(1, Math.ceil((length / rate) * RATE) + RATE, RATE);
  const buffer = ctx.createBuffer(1, Math.max(1, length), rate);
  let at = 0;
  for (const c of chunks) (buffer.copyToChannel(c, 0, at), (at += c.length));
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start(0.5);
  return (await ctx.startRendering()).getChannelData(0);
}

export type Recording = {
  /** Ends the recording; the text, "" when no speech was heard. */
  stop: () => Promise<string>;
  cancel: () => void;
  /** Rejects when the engine cannot be used (download, start), possibly while the user still speaks. */
  ready: Promise<unknown>;
};

/** Asks for the microphone and records. The engine gets ready meanwhile. */
export async function startRecording(lang: VoiceLang, install: InstallVoice): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  let ctx: AudioContext | undefined;
  let rate = RATE;
  const chunks: Float32Array<ArrayBuffer>[] = [];
  const mute = () => {
    for (const t of stream.getTracks()) t.stop();
    if (ctx && ctx.state !== "closed") void ctx.close();
  };
  let done = false;
  const release = () => {
    if (done) return;
    done = true;
    open--;
    rest();
  };
  const cancel = () => (mute(), release());
  open++;
  clearTimeout(idle);
  try {
    ctx = new AudioContext();
    rate = ctx.sampleRate;
    await ctx.audioWorklet.addModule("/voice/capture.js");
    const node = new AudioWorkletNode(ctx, "voice-capture", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
    node.port.onmessage = (e) => void chunks.push(e.data);
    ctx.createMediaStreamSource(stream).connect(node);
    await ctx.resume();
  } catch (e) {
    cancel();
    throw e;
  }
  const ready = last.then(() => engineOf(lang, install).ready);
  ready.catch(() => {}); // The button also listens.
  return {
    ready,
    cancel,
    stop: () => {
      mute();
      const run = last.then(async () => {
        const e = engineOf(lang, install);
        await e.ready;
        const pcm = await resample(chunks, rate);
        try {
          return (await ask(e.worker, { type: "transcribe", pcm, hints: HINTS }, [pcm.buffer])).text;
        } catch (err) {
          drop();
          throw err;
        }
      });
      last = run.catch(() => {}).then(release);
      return run;
    },
  };
}
