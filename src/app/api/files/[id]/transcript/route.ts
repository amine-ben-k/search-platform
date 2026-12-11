import { NextResponse } from "next/server";
import { supabaseAdmin, userFromRequest } from "@/lib/supabase/admin";
import { chunkSegments, type Segment } from "@/lib/processing/chunk";
import { markFailed, saveChunks } from "@/lib/processing";

export const maxDuration = 60;

type Body =
  | { segments: Segment[]; durationSec?: number | null }
  | { error: string };

/** Receives the timestamped transcript produced in the browser and indexes it. */
export async function POST(req: Request, ctx: RouteContext<"/api/files/[id]/transcript">) {
  const { id } = await ctx.params;
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const db = supabaseAdmin();
  const { data: file } = await db.from("files").select("id, user_id, kind").eq("id", id).maybeSingle();
  if (!file || file.user_id !== user.id) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }
  if (file.kind !== "video" && file.kind !== "audio") {
    return NextResponse.json({ error: "Not a video or audio file" }, { status: 400 });
  }

  const body = (await req.json()) as Body;
  if ("error" in body) {
    await markFailed(id, String(body.error));
    return NextResponse.json({ status: "failed" });
  }

  const segments = (Array.isArray(body.segments) ? body.segments : [])
    .filter(
      (s) =>
        s &&
        typeof s.text === "string" &&
        Number.isFinite(s.start) &&
        Number.isFinite(s.end) &&
        s.start >= 0,
    )
    .slice(0, 50_000)
    .map((s) => ({ start: s.start, end: Math.max(s.end, s.start), text: s.text.slice(0, 2000) }))
    .sort((a, b) => a.start - b.start);

  const duration = Number(body.durationSec);
  await saveChunks(id, user.id, chunkSegments(segments), {
    duration_sec: Number.isFinite(duration) && duration > 0 ? duration : null,
  });
  return NextResponse.json({ status: "ready" });
}
