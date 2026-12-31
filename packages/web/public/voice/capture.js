// AudioWorklet: hands the microphone samples (mono) to the page.
registerProcessor("voice-capture", class extends AudioWorkletProcessor {
  process([input]) {
    if (input[0]) this.port.postMessage(input[0].slice());
    return true;
  }
});
