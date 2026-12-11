import "server-only";
import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chunkSegments, type Chunk, type Segment } from "./chunk";

/**
 * Server-side transcription through an OpenAI-compatible Whisper API.
 * OPENAI_API_KEY -> OpenAI (whisper-1). GROQ_API_KEY also works (whisper-large-v3-turbo).
 */
function provider() {
  if (process.env.OPENAI_API_KEY) {
    return {
      url: "https://api.openai.com/v1/audio/transcriptions",
      key: process.env.OPENAI_API_KEY,
      model: process.env.WHISPER_MODEL || "whisper-1",
    };
  }
  if (process.env.GROQ_API_KEY) {
    return {
      url: "https://api.groq.com/openai/v1/audio/transcriptions",
      key: process.env.GROQ_API_KEY,
      model: process.env.WHISPER_MODEL || "whisper-large-v3-turbo",
    };
  }
  return null;
}

export function serverTranscriptionEnabled() {
  return provider() !== null;
}

const SEGMENT_SECONDS = 600; // 10-minute audio pieces, ~2.4 MB each (API limit is 25 MB)

async function ffmpegPath(): Promise<string> {
  const mod = (await import("ffmpeg-static")) as unknown as { default: string | null };
  const p = mod.default;
  if (!p) throw new Error("ffmpeg binary not available on this platform");
  return p;
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += d.toString();
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve(stderr) : reject(new Error(`ffmpeg failed (${code}): ${stderr.slice(-600)}`)),
    );
  });
}

function parseDuration(ffmpegLog: string): number | null {
  const m = ffmpegLog.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

async function transcribePiece(file: Buffer, filename: string, attempt = 0): Promise<Segment[]> {
  const p = provider();
  if (!p) throw new Error("No transcription API key configured on the server.");

  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(file)], { type: "audio/mpeg" }), filename);
  form.append("model", p.model);
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "segment");
  form.append("temperature", "0");

  const res = await fetch(p.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${p.key}` },
    body: form,
  });

  if ((res.status === 429 || res.status >= 500) && attempt < 4) {
    const retryAfter = Number(res.headers.get("retry-after")) || 2 ** attempt * 3;
    await new Promise((r) => setTimeout(r, Math.min(retryAfter, 30) * 1000));
    return transcribePiece(file, filename, attempt + 1);
  }
  if (!res.ok) {
    throw new Error(`Transcription API error (${res.status}): ${(await res.text()).slice(0, 300)}`);
  }
  const json = (await res.json()) as {
    text?: string;
    segments?: { start: number; end: number; text: string; no_speech_prob?: number }[];
  };
  const segments = (json.segments ?? [])
    .filter((s) => (s.no_speech_prob ?? 0) < 0.8)
    .map((s) => ({ start: s.start, end: s.end, text: s.text }));
  if (!segments.length && json.text?.trim()) return [{ start: 0, end: 0, text: json.text }];
  return segments;
}

/**
 * Video/audio -> timestamped passages.
 * 1. ffmpeg drops the video track and writes small mono 16 kHz MP3 pieces
 *    (Whisper's native sample rate; each piece stays far below the 25 MB API limit).
 * 2. Pieces are transcribed two at a time and their timestamps shifted by each piece's offset.
 */
export async function transcribeMedia(
  buf: Buffer,
  name: string,
): Promise<{ chunks: Chunk[]; durationSec: number | null }> {
  const dir = await mkdtemp(path.join(tmpdir(), "media-"));
  try {
    const input = path.join(dir, "input" + (path.extname(name) || ".bin"));
    await writeFile(input, buf);
    const log = await run(await ffmpegPath(), [
      "-hide_banner", "-nostdin", "-y",
      "-i", input,
      "-vn", "-ac", "1", "-ar", "16000",
      "-c:a", "libmp3lame", "-b:a", "32k",
      "-f", "segment", "-segment_time", String(SEGMENT_SECONDS), "-reset_timestamps", "1",
      path.join(dir, "piece%03d.mp3"),
    ]);
    const durationSec = parseDuration(log);
    const pieces = (await readdir(dir)).filter((f) => f.startsWith("piece")).sort();
    if (!pieces.length) throw new Error("No audio track found in this file.");

    const results: Segment[][] = new Array(pieces.length);
    let next = 0;
    async function worker() {
      while (next < pieces.length) {
        const i = next++;
        const data = await readFile(path.join(dir, pieces[i]));
        const segs = await transcribePiece(data, pieces[i]);
        const offset = i * SEGMENT_SECONDS;
        results[i] = segs.map((s) => ({ ...s, start: s.start + offset, end: s.end + offset }));
      }
    }
    await Promise.all([worker(), worker()]);

    return { chunks: chunkSegments(results.flat()), durationSec };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
