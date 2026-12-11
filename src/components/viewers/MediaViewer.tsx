"use client";

import { useEffect, useRef, useState } from "react";
import { Highlighted } from "@/components/Highlight";
import { supabaseBrowser } from "@/lib/supabase/client";
import { formatTime } from "@/lib/file-kinds";
import type { ChunkRow } from "@/lib/types";

/** Video/audio player that starts at the matched moment, with a clickable, synced transcript. */
export function MediaViewer({
  fileId,
  url,
  kind,
  t,
  chunkId,
  re,
}: {
  fileId: string;
  url: string;
  kind: "video" | "audio";
  t: number | null;
  chunkId: number | null;
  re: RegExp | null;
}) {
  const media = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [chunks, setChunks] = useState<ChunkRow[]>([]);
  const [now, setNow] = useState(0);
  const [follow, setFollow] = useState(true);
  const [lastT, setLastT] = useState(t);
  if (t !== lastT) {
    setLastT(t);
    setFollow(true);
  }

  useEffect(() => {
    supabaseBrowser()
      .from("chunks")
      .select("id, ord, content, page, start_sec, end_sec")
      .eq("file_id", fileId)
      .order("ord")
      .limit(5000)
      .then(({ data }) => setChunks((data as ChunkRow[]) ?? []));
  }, [fileId]);

  // Seek to the requested moment (also when a different match is picked).
  useEffect(() => {
    const el = media.current;
    if (!el || t == null) return;
    const target = Math.max(0, t - 0.5);
    const seek = () => {
      el.currentTime = target;
      el.play().catch(() => {}); // autoplay may be blocked; the user can press play
    };
    // Some browsers ignore a seek issued before enough data is buffered: re-apply once.
    const fix = () => {
      if (Math.abs(el.currentTime - target) > 3) el.currentTime = target;
    };
    if (el.readyState >= 1) seek();
    else el.addEventListener("loadedmetadata", seek, { once: true });
    el.addEventListener("canplay", fix, { once: true });
    return () => {
      el.removeEventListener("loadedmetadata", seek);
      el.removeEventListener("canplay", fix);
    };
  }, [t, url]);

  const activeIdx = chunks.findIndex(
    (c, i) => c.start_sec != null && now >= c.start_sec && (i === chunks.length - 1 || now < (chunks[i + 1].start_sec ?? Infinity)),
  );

  useEffect(() => {
    if (!follow || activeIdx < 0) return;
    const el = list.current?.querySelector<HTMLElement>(`[data-idx="${activeIdx}"]`);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeIdx, follow]);

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl bg-black">
        {kind === "video" ? (
          <video
            ref={media}
            src={url}
            controls
            playsInline
            preload="metadata"
            onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
            className="aspect-video w-full"
          />
        ) : (
          <div className="px-6 py-8">
            <audio ref={media} src={url} controls preload="metadata" onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)} className="w-full" />
          </div>
        )}
      </div>
      <div
        ref={list}
        onWheel={() => setFollow(false)}
        className="max-h-[45vh] overflow-auto rounded-xl border border-rule bg-white shadow-sm"
      >
        <div className="sticky top-0 z-[1] flex items-center justify-between border-b border-rule bg-white/95 px-4 py-2.5 text-xs font-semibold text-ink backdrop-blur">
          Transcript
          {!follow && (
            <button onClick={() => setFollow(true)} className="text-xs font-medium text-ink underline underline-offset-4">
              Follow playback
            </button>
          )}
        </div>
        {chunks.length === 0 && <p className="p-4 text-sm text-muted">No transcript yet.</p>}
        <ul>
          {chunks.map((c, i) => (
            <li key={c.id} data-idx={i}>
              <button
                onClick={() => {
                  if (media.current && c.start_sec != null) {
                    media.current.currentTime = c.start_sec;
                    media.current.play().catch(() => {});
                  }
                }}
                className={`flex w-full gap-4 py-2.5 pl-3 pr-4 text-left transition-colors hover:bg-panel ${
                  i === activeIdx ? "bg-panel" : ""
                } ${c.id === chunkId ? "border-l-2 border-ink" : "border-l-2 border-transparent"}`}
              >
                <span className={`tnum w-12 shrink-0 pt-0.5 text-xs font-semibold leading-6 ${i === activeIdx ? "text-ink" : "text-muted"}`}>
                  {formatTime(c.start_sec)}
                </span>
                <span className="text-sm leading-6 text-zinc-700">
                  <Highlighted text={c.content} re={re} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
