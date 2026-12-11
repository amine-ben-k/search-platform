// Runs OpenAI's open-source Whisper model inside the browser (Transformers.js).
// Loaded as a module worker so heavy work never freezes the page.
import { pipeline } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";

const MODEL = "onnx-community/whisper-base";
const SAMPLE_RATE = 16000;
const SLICE_SECONDS = 120; // report progress every 2 minutes of audio

let transcriber = null;
let device = "wasm";

async function hasWebGPU() {
  try {
    if (!self.navigator?.gpu) return false;
    const adapter = await self.navigator.gpu.requestAdapter();
    return !!adapter;
  } catch {
    return false;
  }
}

function onProgress(p) {
  if (p.status === "progress_total") {
    self.postMessage({ type: "loading", progress: p.progress ?? 0 });
  }
}

async function load() {
  if (transcriber) return transcriber;
  if (await hasWebGPU()) {
    try {
      transcriber = await pipeline("automatic-speech-recognition", MODEL, {
        device: "webgpu",
        dtype: { encoder_model: "fp32", decoder_model_merged: "q4" },
        progress_callback: onProgress,
      });
      device = "webgpu";
      return transcriber;
    } catch (e) {
      console.warn("WebGPU unavailable, falling back to CPU", e);
    }
  }
  transcriber = await pipeline("automatic-speech-recognition", MODEL, {
    device: "wasm",
    dtype: "q8",
    progress_callback: onProgress,
  });
  device = "wasm";
  return transcriber;
}

self.onmessage = async (event) => {
  const { type, audio } = event.data;
  if (type !== "run") return;
  try {
    const asr = await load();
    self.postMessage({ type: "ready", device });

    const total = audio.length / SAMPLE_RATE;
    const sliceLen = SLICE_SECONDS * SAMPLE_RATE;
    const segments = [];
    for (let start = 0; start < audio.length; start += sliceLen) {
      const slice = audio.subarray(start, Math.min(start + sliceLen, audio.length));
      const offset = start / SAMPLE_RATE;
      const sliceEnd = offset + slice.length / SAMPLE_RATE;
      if (slice.length < SAMPLE_RATE * 0.5) break; // ignore a tiny tail
      const out = await asr(slice, {
        return_timestamps: true,
        chunk_length_s: 30,
        stride_length_s: 5,
        task: "transcribe",
      });
      for (const c of out.chunks ?? []) {
        const text = (c.text ?? "").trim();
        if (!text) continue;
        const s = offset + (c.timestamp?.[0] ?? 0);
        const e = c.timestamp?.[1] == null ? sliceEnd : offset + c.timestamp[1];
        segments.push({ start: s, end: Math.min(Math.max(e, s), sliceEnd), text });
      }
      self.postMessage({ type: "progress", done: Math.min(sliceEnd, total), total });
    }
    self.postMessage({ type: "done", segments, duration: total });
  } catch (e) {
    self.postMessage({ type: "error", message: e?.message ?? String(e) });
  }
};
