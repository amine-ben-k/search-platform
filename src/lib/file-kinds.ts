export type FileKind = "pdf" | "document" | "video" | "audio";

const DOC_EXT = ["docx", "txt", "md", "markdown", "csv", "json", "html", "htm", "rtf"];
const VIDEO_EXT = ["mp4", "webm", "mov", "mkv", "m4v", "avi", "mpeg", "mpg"];
const AUDIO_EXT = ["mp3", "wav", "m4a", "ogg", "flac", "aac", "opus"];

export const MAX_FILE_BYTES = 50 * 1024 * 1024;

export const ACCEPT = [
  ".pdf",
  ...DOC_EXT.map((e) => "." + e),
  ...VIDEO_EXT.map((e) => "." + e),
  ...AUDIO_EXT.map((e) => "." + e),
].join(",");

export function extOf(name: string) {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i + 1).toLowerCase() : "";
}

export function kindOf(name: string, mime = ""): FileKind | null {
  const ext = extOf(name);
  if (ext === "pdf" || mime === "application/pdf") return "pdf";
  if (VIDEO_EXT.includes(ext) || mime.startsWith("video/")) return "video";
  if (AUDIO_EXT.includes(ext) || mime.startsWith("audio/")) return "audio";
  if (DOC_EXT.includes(ext) || mime.startsWith("text/")) return "document";
  return null;
}

export function formatBytes(n: number | null | undefined) {
  if (!n) return "0 B";
  const u = ["B", "KB", "MB", "GB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 && i > 0 ? 1 : 0)} ${u[i]}`;
}

export function formatTime(sec: number | null | undefined) {
  const s = Math.max(0, Math.floor(sec ?? 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? h + ":" : ""}${mm}:${String(r).padStart(2, "0")}`;
}
