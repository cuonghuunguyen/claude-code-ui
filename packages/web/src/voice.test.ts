// @module-tag user-visible
import { afterEach, expect, it, vi } from "vitest";
import { startRecording } from "./voice.ts";

// The browser's audio and the worker are fakes: this covers when the engine is kept and dropped.
afterEach(() => (vi.useRealTimers(), vi.unstubAllGlobals()));

it("an engine close to its idle limit is kept for a recording, and dropped after it", async () => {
  vi.useFakeTimers();
  const workers: { dead: boolean }[] = [];
  vi.stubGlobal("Worker", class {
    dead = false;
    onmessage?: (e: { data: object }) => void;
    constructor() {
      workers.push(this);
    }
    postMessage(m: { type: string }) {
      if (!this.dead) setTimeout(() => this.onmessage?.({ data: m.type === "load" ? {} : { text: "hello" } }), 1);
    }
    terminate() {
      this.dead = true;
    }
  });
  const node = { connect() {} };
  vi.stubGlobal("AudioWorkletNode", class { port = {}; });
  vi.stubGlobal("AudioContext", class {
    sampleRate = 48000;
    state = "running";
    audioWorklet = { addModule: async () => {} };
    destination = node;
    createMediaStreamSource = () => node;
    resume = async () => {};
    close = async () => {};
  });
  vi.stubGlobal("OfflineAudioContext", class {
    createBuffer = () => ({ copyToChannel() {} });
    createBufferSource = () => ({ connect() {}, start() {} });
    startRendering = () => new Promise((ok) => setTimeout(() => ok({ getChannelData: () => new Float32Array(1) }), 200));
  });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } });
  const install = async () => ({ base: "/" });

  const first = await startRecording("vi", install);
  const text = vi.fn();
  await vi.advanceTimersByTimeAsync(119_900);
  void first.stop().then(text);
  await vi.advanceTimersByTimeAsync(1000);
  expect(text).toHaveBeenCalledWith("hello");

  // Longer than the idle limit, started just before it.
  await vi.advanceTimersByTimeAsync(118_000);
  const second = await startRecording("vi", install);
  await vi.advanceTimersByTimeAsync(180_000);
  void second.stop().then(text);
  await vi.advanceTimersByTimeAsync(1000);
  expect(text).toHaveBeenCalledTimes(2);
  expect(workers).toMatchObject([{ dead: false }]);

  await vi.advanceTimersByTimeAsync(120_000);
  expect(workers).toMatchObject([{ dead: true }]);
});
