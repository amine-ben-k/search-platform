"use client";

import { useEffect, useRef, useState } from "react";
import { Highlighted } from "@/components/Highlight";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { ChunkRow } from "@/lib/types";

/** Shows the extracted text of a document, scrolled to and highlighting the matched passage. */
export function DocViewer({ fileId, chunkId, re }: { fileId: string; chunkId: number | null; re: RegExp | null }) {
  const [chunks, setChunks] = useState<ChunkRow[] | null>(null);
  const target = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    (async () => {
      const all: ChunkRow[] = [];
      // Page through in blocks of 1000 rows (API limit per request).
      for (let from = 0; ; from += 1000) {
        const { data } = await supabaseBrowser()
          .from("chunks")
          .select("id, ord, content, page, start_sec, end_sec")
          .eq("file_id", fileId)
          .order("ord")
          .range(from, from + 999);
        all.push(...((data as ChunkRow[]) ?? []));
        if (!data || data.length < 1000) break;
      }
      setChunks(all);
    })();
  }, [fileId]);

  useEffect(() => {
    target.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [chunks, chunkId]);

  if (!chunks) return <p className="text-sm text-muted">Loading text…</p>;
  if (!chunks.length) return <p className="text-sm text-muted">No text was extracted from this file.</p>;

  return (
    <article className="rounded-xl border border-rule bg-white px-6 py-8 shadow-sm sm:px-10">
      <div className="mx-auto max-w-2xl space-y-4 text-[15px] leading-7 text-zinc-700">
        {chunks.map((c) => {
          const active = c.id === chunkId;
          return (
            <div
              key={c.id}
              ref={active ? target : undefined}
              id={`passage-${c.id}`}
              className={`whitespace-pre-wrap rounded-md transition ${
                active ? "-mx-3 rounded-lg bg-yellow-50 px-3 py-2 ring-1 ring-yellow-300" : ""
              }`}
            >
              <Highlighted text={c.content} re={re} />
            </div>
          );
        })}
      </div>
    </article>
  );
}
