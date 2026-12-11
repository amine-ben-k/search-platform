"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Snippet } from "@/components/Highlight";
import { FileIcon } from "@/components/FileIcon";
import { supabaseBrowser } from "@/lib/supabase/client";
import { formatTime } from "@/lib/file-kinds";

type Hit = {
  chunk_id: number;
  file_id: string;
  file_name: string;
  kind: "pdf" | "document" | "video" | "audio";
  page: number | null;
  start_sec: number | null;
  end_sec: number | null;
  snippet: string;
  rank: number;
};

const FILTERS = [
  { id: "", label: "All" },
  { id: "pdf", label: "PDFs" },
  { id: "document", label: "Documents" },
  { id: "video", label: "Videos" },
  { id: "audio", label: "Audio" },
];

function hitHref(h: Pick<Hit, "file_id" | "chunk_id" | "page" | "start_sec">, q: string) {
  const p = new URLSearchParams({ q, chunk: String(h.chunk_id) });
  if (h.page) p.set("page", String(h.page));
  if (h.start_sec != null) p.set("t", h.start_sec.toFixed(1));
  return `/files/${h.file_id}?${p.toString()}`;
}

function Location({ h }: { h: Hit }) {
  if (h.start_sec != null)
    return (
      <span className="tnum inline-flex items-center gap-1.5 rounded-md bg-panel px-2 py-0.5 text-xs font-medium text-ink">
        <svg aria-hidden viewBox="0 0 12 12" className="h-2.5 w-2.5 fill-current">
          <path d="M2.5 1.2v9.6L10.5 6z" />
        </svg>
        {formatTime(h.start_sec)}
      </span>
    );
  if (h.page) return <span className="tnum rounded-md bg-panel px-2 py-0.5 text-xs font-medium text-ink">Page {h.page}</span>;
  return <span className="rounded-md bg-panel px-2 py-0.5 text-xs font-medium text-muted">Passage</span>;
}

function SearchInner() {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [kind, setKind] = useState(params.get("kind") ?? "");
  const [results, setHits] = useState<Hit[] | null>(null);
  const [ms, setMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [fileCount, setFileCount] = useState<number | null>(null);
  const seq = useRef(0);
  const hits = q.trim() ? results : null;

  useEffect(() => {
    supabaseBrowser()
      .from("files")
      .select("id", { count: "exact", head: true })
      .eq("status", "ready")
      .then(({ count }) => setFileCount(count ?? 0));
  }, []);

  // Search as you type (debounced), and keep the query in the URL so Back works.
  useEffect(() => {
    const query = q.trim();
    const sp = new URLSearchParams();
    if (query) sp.set("q", query);
    if (kind) sp.set("kind", kind);
    router.replace(sp.size ? `/?${sp}` : "/", { scroll: false });

    if (!query) return;
    const id = ++seq.current;
    const t = setTimeout(async () => {
      setLoading(true);
      const started = performance.now();
      const { data, error } = await supabaseBrowser().rpc("search_chunks", {
        q: query,
        max_results: 50,
        kind_filter: kind || null,
      });
      if (id !== seq.current) return;
      setLoading(false);
      setMs(Math.round(performance.now() - started));
      if (error) {
        setError(error.message);
        setHits([]);
      } else {
        setError(null);
        setHits(data as Hit[]);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [q, kind, router]);

  const status = loading
    ? "Searching…"
    : hits && ms != null
      ? `${hits.length} result${hits.length === 1 ? "" : "s"} in ${ms} ms`
      : "";

  return (
    <div className="mx-auto max-w-3xl">
      <div className={`transition-[padding] duration-300 ${hits === null ? "pt-10 sm:pt-24" : ""}`}>
        {hits === null && (
          <div className="mb-8 text-center">
            <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Search your files</h1>
            <p className="mt-2 text-muted">
              Find any passage in your documents, or any moment in your videos and audio.
              {fileCount != null && (
                <span className="tnum">
                  {" "}
                  {fileCount} file{fileCount === 1 ? "" : "s"} indexed.
                </span>
              )}
            </p>
          </div>
        )}

        <label className="group relative block">
          <span className="sr-only">Search your files</span>
          <svg
            aria-hidden
            className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
            viewBox="0 0 20 20"
            fill="currentColor"
          >
            <path fillRule="evenodd" d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM2 9a7 7 0 1 1 12.45 4.39l3.08 3.08a.75.75 0 1 1-1.06 1.06l-3.08-3.08A7 7 0 0 1 2 9Z" clipRule="evenodd" />
          </svg>
          <input
            autoFocus
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder='Try: budget forecast, "exact phrase", solar -wind'
            className="w-full rounded-xl border border-rule bg-white py-3.5 pl-12 pr-4 text-base text-ink shadow-sm outline-none transition placeholder:text-zinc-400 focus:border-zinc-400 focus:ring-4 focus:ring-zinc-900/5 focus-visible:outline-none"
          />
        </label>

        <div className="mt-4 flex flex-wrap items-center gap-x-1 gap-y-2">
          <div role="group" aria-label="File type" className="flex flex-wrap gap-1">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                onClick={() => setKind(f.id)}
                aria-pressed={kind === f.id}
                className={`rounded-full px-3 py-1 text-sm font-medium transition-colors ${
                  kind === f.id ? "border border-ink bg-ink text-white" : "border border-rule bg-white text-muted hover:text-ink"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <span className="tnum ml-auto text-xs text-muted" aria-live="polite">
            {status}
          </span>
        </div>

      </div>

      {error && (
        <p className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      )}

      {hits && hits.length === 0 && !loading && !error && (
        <div className="mt-16 text-center">
          <p className="font-medium text-ink">Nothing matches &ldquo;{q.trim()}&rdquo;.</p>
          <p className="mt-1 text-sm text-muted">
            Try fewer or different words, or{" "}
            <Link className="font-medium text-ink underline underline-offset-4" href="/library">
              upload more files
            </Link>
            .
          </p>
        </div>
      )}

      {hits && hits.length > 0 && (
        <ul className="mt-6 space-y-3">
          {hits.map((h) => (
            <li key={h.chunk_id}>
              <Link
                href={hitHref(h, q.trim())}
                className="group block rounded-xl border border-rule bg-white p-4 shadow-sm transition hover:border-zinc-300 hover:shadow-md"
              >
                <span className="flex items-center gap-2">
                  <FileIcon kind={h.kind} />
                  <span className="truncate text-sm font-medium text-ink">{h.file_name}</span>
                  <span className="ml-auto shrink-0">
                    <Location h={h} />
                  </span>
                </span>
                <span className="mt-2 block text-[15px] leading-relaxed text-zinc-600">
                  <Snippet text={h.snippet} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense>
      <SearchInner />
    </Suspense>
  );
}
