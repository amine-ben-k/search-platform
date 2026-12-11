"use client";

export type TranscriptSegment = { start: number; end: number; text: string };

export type TranscribeProgress =
  | { stage: "decoding" }
  | { stage: "loading-model"; progress: number }
  | { stage: "transcribing"; done: number; total: number; device: string };

/** Decode the audio track of a video/audio file to 16 kHz mono PCM (what Whisper expects). */
async function decodeAudio(file: Blob): Promise<Float32Array> {
  const buf = await file.arrayBuffer();
  const Ctx: typeof AudioContext =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx({ sampleRate: 16000 });
  try {
    const audio = await ctx.decodeAudioData(buf);
    if (audio.numberOfChannels === 1) return audio.getChannelData(0);
    const mono = new Float32Array(audio.length);
    for (let c = 0; c < audio.numberOfChannels; c++) {
      const data = audio.getChannelData(c);
      for (let i = 0; i < data.length; i++) mono[i] += data[i] / audio.numberOfChannels;
    }
    return mono;
  } catch {
    throw new Error(
      "This browser could not read the audio track. Try an MP4 (H.264/AAC), WebM, MP3 or WAV file.",
    );
  } finally {
    void ctx.close();
  }
}

/** Transcribe a media file in the browser with Whisper, returning timestamped segments. */
export async function transcribeInBrowser(
  file: Blob,
  onProgress: (p: TranscribeProgress) => void,
): Promise<{ segments: TranscriptSegment[]; duration: number }> {
  onProgress({ stage: "decoding" });
  const audio = await decodeAudio(file);

  return new Promise((resolve, reject) => {
    const worker = new Worker("/whisper-worker.js", { type: "module" });
    let device = "cpu";
    worker.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === "loading") onProgress({ stage: "loading-model", progress: m.progress });
      else if (m.type === "ready") {
        device = m.device === "webgpu" ? "GPU" : "CPU";
        onProgress({ stage: "transcribing", done: 0, total: audio.length / 16000, device });
      } else if (m.type === "progress") onProgress({ stage: "transcribing", done: m.done, total: m.total, device });
      else if (m.type === "done") {
        worker.terminate();
        resolve({ segments: m.segments, duration: m.duration });
      } else if (m.type === "error") {
        worker.terminate();
        reject(new Error(m.message));
      }
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || "Transcription worker crashed"));
    };
    worker.postMessage({ type: "run", audio }, [audio.buffer]);
  });
}
