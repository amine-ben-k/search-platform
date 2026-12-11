import { after, NextResponse } from "next/server";
import { supabaseAdmin, userFromRequest } from "@/lib/supabase/admin";
import { processFile } from "@/lib/processing";
import { serverTranscriptionEnabled } from "@/lib/processing/transcribe";

// Enough to transcribe a 50 MB video or parse a big PDF (Vercel's free plan max is 300 s).
export const maxDuration = 300;

/**
 * Start indexing an uploaded file.
 * - PDFs and documents: text is extracted here on the server, in the background.
 * - Videos and audio: transcribed on the server with OpenAI Whisper when
 *   OPENAI_API_KEY is set. Without a key, the server marks the file
 *   "transcribing" and the browser runs Whisper locally, then POSTs the
 *   transcript to /transcript.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/files/[id]/process">) {
  const { id } = await ctx.params;
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const db = supabaseAdmin();
  const { data: file } = await db
    .from("files")
    .select("id, user_id, kind")
    .eq("id", id)
    .maybeSingle();
  if (!file || file.user_id !== user.id) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  const now = new Date().toISOString();
  if ((file.kind === "video" || file.kind === "audio") && !serverTranscriptionEnabled()) {
    await db.from("files").update({ status: "transcribing", error: null, updated_at: now }).eq("id", id);
    return NextResponse.json({ mode: "browser" }, { status: 202 });
  }

  await db.from("files").update({ status: "queued", error: null, updated_at: now }).eq("id", id);
  // Respond right away; extraction continues after the response is sent.
  after(() => processFile(id));
  return NextResponse.json({ mode: "server" }, { status: 202 });
}
