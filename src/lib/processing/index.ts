import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { extractDocument, extractPdf } from "./extract";
import { transcribeMedia } from "./transcribe";
import type { Chunk } from "./chunk";

type FileRow = {
  id: string;
  user_id: string;
  name: string;
  kind: "pdf" | "document" | "video" | "audio";
  storage_path: string;
};

/** Download a file from storage, extract passages, and store them for search. */
export async function processFile(fileId: string) {
  const db = supabaseAdmin();
  const { data: file, error } = await db
    .from("files")
    .select("id, user_id, name, kind, storage_path")
    .eq("id", fileId)
    .single<FileRow>();
  if (error || !file) throw new Error(`File ${fileId} not found`);

  await db
    .from("files")
    .update({ status: "processing", error: null, updated_at: new Date().toISOString() })
    .eq("id", fileId);

  try {
    const { data: blob, error: dlErr } = await db.storage.from("files").download(file.storage_path);
    if (dlErr || !blob) throw new Error(`Download failed: ${dlErr?.message ?? "no data"}`);
    const buf = Buffer.from(await blob.arrayBuffer());

    let chunks: Chunk[] = [];
    const meta: { page_count?: number; duration_sec?: number | null } = {};
    if (file.kind === "pdf") {
      const r = await extractPdf(buf);
      chunks = r.chunks;
      meta.page_count = r.pageCount;
    } else if (file.kind === "document") {
      chunks = (await extractDocument(buf, file.name)).chunks;
    } else {
      const r = await transcribeMedia(buf, file.name);
      chunks = r.chunks;
      meta.duration_sec = r.durationSec;
    }

    await saveChunks(file.id, file.user_id, chunks, meta);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`[process] ${file.id} failed:`, message);
    await markFailed(file.id, message);
  }
}

/** Replace a file's passages and mark it ready. */
export async function saveChunks(
  fileId: string,
  userId: string,
  chunks: Chunk[],
  meta: { page_count?: number; duration_sec?: number | null } = {},
) {
  const db = supabaseAdmin();
  await db.from("chunks").delete().eq("file_id", fileId);
  for (let i = 0; i < chunks.length; i += 500) {
    const rows = chunks.slice(i, i + 500).map((c) => ({
      file_id: fileId,
      user_id: userId,
      ord: c.ord,
      content: c.content,
      page: c.page ?? null,
      start_sec: c.start_sec ?? null,
      end_sec: c.end_sec ?? null,
    }));
    const { error } = await db.from("chunks").insert(rows);
    if (error) throw new Error(`Saving passages failed: ${error.message}`);
  }
  const now = new Date().toISOString();
  const { error } = await db
    .from("files")
    .update({
      ...meta,
      status: "ready",
      chunk_count: chunks.length,
      error: chunks.length
        ? null
        : "No searchable text was found in this file (it may be a scanned image or have no speech).",
      processed_at: now,
      updated_at: now,
    })
    .eq("id", fileId);
  if (error) throw new Error(error.message);
}

export async function markFailed(fileId: string, message: string) {
  await supabaseAdmin()
    .from("files")
    .update({ status: "failed", error: message.slice(0, 1000), updated_at: new Date().toISOString() })
    .eq("id", fileId);
}
