"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { FileIcon } from "@/components/FileIcon";
import { Highlighted, queryTerms, termRegex } from "@/components/Highlight";
import { DocViewer } from "@/components/viewers/DocViewer";
import { MediaViewer } from "@/components/viewers/MediaViewer";
import { supabaseBrowser } from "@/lib/supabase/client";
import { formatBytes, formatTime } from "@/lib/file-kinds";
import type { ChunkRow, FileInfo } from "@/lib/types";

const PdfViewer = dynamic(() => import("@/components/viewers/PdfViewer"), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-muted">Loading PDF viewer…</p>,
});

function ViewerInner() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const q = params.get("q") ?? "";
  const chunkId = params.get("chunk") ? Number(params.get("chunk")) : null;
  const page = params.get("page") ? Number(params.get("page")) : null;
  const t = params.get("t") ? Number(params.get("t")) : null;

  const [file, setFile] = useState<FileInfo | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [matches, setMatches] = useState<ChunkRow[]>([]);
  const re = useMemo(() => termRegex(queryTerms(q)), [q]);

  useEffect(() => {
    (async () => {
      const supabase = supabaseBrowser();
      const { data, error } = await supabase
        .from("files")
        .select("id, name, kind, mime_type, size_bytes, storage_path, page_count, duration_sec, chunk_count, status")
        .eq("id", id)
        .maybeSingle<FileInfo>();
      if (error || !data) return setError("File not found.");
      setFile(data);
      const signed = await supabase.storage.from("files").createSignedUrl(data.storage_path, 60 * 60 * 4);
      if (signed.error) return setError(signed.error.message);
      setUrl(signed.data.signedUrl);
    })();
  }, [id]);

  // Other passages in this file that match the same query.
  useEffect(() => {
    if (!q.trim()) return;
    supabaseBrowser()
      .from("chunks")
      .select("id, ord, content, page, start_sec, end_sec")
      .eq("file_id", id)
      .textSearch("tsv", q, { type: "websearch", config: "english" })
      .order("ord")
      .limit(200)
      .then(({ data }) => setMatches((data as ChunkRow[]) ?? []));
  }, [id, q]);

  function jump(c: ChunkRow) {
    const sp = new URLSearchParams({ q, chunk: String(c.id) });
    if (c.page) sp.set("page", String(c.page));
    if (c.start_sec != null) sp.set("t", c.start_sec.toFixed(1));
    router.replace(`/files/${id}?${sp}`, { scroll: false });
  }

  if (error) return <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;
  if (!file) return <p className="text-sm text-muted">Loading…</p>;

  return (
    <div>
      <div className="mb-6">
        <Link
          href={q ? `/?q=${encodeURIComponent(q)}` : "/library"}
          className="-ml-2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-muted transition-colors hover:bg-panel hover:text-ink"
        >
          <svg aria-hidden viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
            <path fillRule="evenodd" d="M12.8 4.2a.75.75 0 0 1 0 1.06L8.06 10l4.74 4.74a.75.75 0 1 1-1.06 1.06l-5.27-5.27a.75.75 0 0 1 0-1.06l5.27-5.27a.75.75 0 0 1 1.06 0Z" clipRule="evenodd" />
          </svg>
          {q ? `Results for “${q}”` : "Library"}
        </Link>
        <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-semibold tracking-tight text-ink sm:text-2xl">{file.name}</h1>
            <p className="tnum mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              <FileIcon kind={file.kind} />
              <span>{formatBytes(file.size_bytes)}</span>
              {file.page_count ? <span>{file.page_count} pages</span> : null}
              {file.duration_sec ? <span>{formatTime(file.duration_sec)} long</span> : null}
            </p>
          </div>
          {url && (
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-rule bg-white px-3 py-1.5 text-sm font-medium text-ink shadow-sm transition-colors hover:bg-panel"
            >
              Open original
            </a>
          )}
        </div>
      </div>

      <div className={`grid gap-8 ${q ? "lg:grid-cols-[1fr_300px]" : ""}`}>
        <div className="min-w-0">
          {!url ? (
            <p className="text-sm text-muted">Loading file…</p>
          ) : file.kind === "pdf" ? (
            <PdfViewer url={url} page={page ?? 1} query={q} pageCount={file.page_count} />
          ) : file.kind === "document" ? (
            <DocViewer fileId={file.id} chunkId={chunkId} re={re} />
          ) : (
            <MediaViewer fileId={file.id} url={url} kind={file.kind} t={t} chunkId={chunkId} re={re} />
          )}
        </div>

        {q && (
          <aside className="lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-auto">
            <h2 className="mb-3 text-sm font-semibold text-ink">
              <span className="tnum">{matches.length}</span> match{matches.length === 1 ? "" : "es"} in this file
            </h2>
            <ul className="space-y-1.5">
              {matches.map((m) => (
                <li key={m.id}>
                  <button
                    onClick={() => jump(m)}
                    aria-current={m.id === chunkId ? "true" : undefined}
                    className={`block w-full rounded-lg border p-3 text-left text-sm transition ${
                      m.id === chunkId ? "border-zinc-400 bg-white shadow-sm" : "border-rule bg-white hover:border-zinc-300"
                    }`}
                  >
                    <span className={`tnum mb-1 block text-xs font-semibold ${m.id === chunkId ? "text-ink" : "text-muted"}`}>
                      {m.start_sec != null ? `▶ ${formatTime(m.start_sec)}` : m.page ? `Page ${m.page}` : `Passage ${m.ord + 1}`}
                    </span>
                    <span className="line-clamp-3 text-zinc-600">
                      <Highlighted text={m.content} re={re} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </div>
  );
}

export default function FileViewerPage() {
  return (
    <Suspense>
      <ViewerInner />
    </Suspense>
  );
}
