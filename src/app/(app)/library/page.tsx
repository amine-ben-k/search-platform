"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { FileIcon } from "@/components/FileIcon";
import { apiFetch } from "@/components/AuthProvider";
import { useUploads, type UploadTask } from "@/components/UploadProvider";
import { supabaseBrowser } from "@/lib/supabase/client";
import { ACCEPT, formatBytes, formatTime } from "@/lib/file-kinds";

type FileRow = {
  id: string;
  name: string;
  kind: string;
  size_bytes: number | null;
  storage_path: string;
  status: "uploading" | "queued" | "processing" | "transcribing" | "ready" | "failed";
  error: string | null;
  page_count: number | null;
  duration_sec: number | null;
  chunk_count: number;
  created_at: string;
  updated_at: string;
};

const STATUS: Record<FileRow["status"], { label: string; cls: string }> = {
  uploading: { label: "Uploading", cls: "text-blue-700 before:bg-blue-500 before:animate-pulse" },
  queued: { label: "Queued", cls: "text-muted before:bg-zinc-400" },
  processing: { label: "Indexing", cls: "text-amber-700 before:bg-amber-500 before:animate-pulse" },
  transcribing: { label: "Transcribing", cls: "text-violet-700 before:bg-violet-500 before:animate-pulse" },
  ready: { label: "Searchable", cls: "text-emerald-700 before:bg-emerald-500" },
  failed: { label: "Failed", cls: "text-red-700 before:bg-red-500" },
};

const STALE_MS = 6 * 60 * 1000; // longer than the server's 5-minute limit

function TaskRow({ t, onDismiss }: { t: UploadTask; onDismiss: () => void }) {
  const label =
    t.stage === "uploading"
      ? `Uploading ${Math.round(t.progress * 100)}%`
      : t.stage === "starting"
        ? "Starting…"
        : t.stage === "transcribing"
          ? t.detail ?? "Transcribing…"
          : t.stage === "done"
            ? "Uploaded"
            : `Error: ${t.error}`;
  const pct = t.stage === "done" ? 100 : Math.round(t.progress * 100);
  return (
    <li className="rounded-lg border border-rule bg-white px-4 py-3">
      <div className="flex items-center gap-3 text-sm">
        <span className="truncate font-medium text-ink">{t.name}</span>
        {t.size > 0 && <span className="tnum shrink-0 text-muted">{formatBytes(t.size)}</span>}
        <span className={`tnum ml-auto shrink-0 text-xs ${t.stage === "error" ? "text-red-600" : "text-muted"}`}>
          {label}
        </span>
        {(t.stage === "done" || t.stage === "error") && (
          <button onClick={onDismiss} className="-mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded text-lg leading-none text-muted hover:bg-paper hover:text-ink" aria-label="Dismiss">
            ×
          </button>
        )}
      </div>
      {t.stage !== "error" && t.stage !== "done" && (
        <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-paper">
          <div
            className={`h-full rounded-full transition-[width] duration-300 ${t.stage === "transcribing" ? "bg-violet-500" : "bg-ink"}`}
            style={{ width: `${Math.max(2, pct)}%` }}
          />
        </div>
      )}
    </li>
  );
}

export default function LibraryPage() {
  const { tasks, addFiles, resumeTranscription, dismiss, version } = useUploads();
  const [files, setFiles] = useState<FileRow[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const [filter, setFilter] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    const { data } = await supabaseBrowser()
      .from("files")
      .select("id, name, kind, size_bytes, storage_path, status, error, page_count, duration_sec, chunk_count, created_at, updated_at")
      .order("created_at", { ascending: false })
      .limit(2000);
    setFiles((data as FileRow[]) ?? []);
    setNow(Date.now());
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load, version]);

  // Poll while anything is still being processed.
  const busy = files?.some((f) => !["ready", "failed"].includes(f.status));
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [busy, load]);

  const activeIds = new Set(tasks.filter((t) => t.stage !== "done" && t.stage !== "error").map((t) => t.fileId));

  async function remove(f: FileRow) {
    if (!confirm(`Delete “${f.name}”? This cannot be undone.`)) return;
    const supabase = supabaseBrowser();
    await supabase.storage.from("files").remove([f.storage_path]);
    await supabase.from("files").delete().eq("id", f.id);
    void load();
  }

  async function retry(f: FileRow) {
    if (f.kind === "video" || f.kind === "audio") {
      // The server decides: transcribe there (API key set) or hand back to the browser.
      resumeTranscription(f.id, f.name, f.storage_path);
    } else {
      await apiFetch(`/api/files/${f.id}/process`, { method: "POST" });
    }
    void load();
  }

  const shown = (files ?? []).filter((f) => f.name.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Library</h1>
        <p className="mt-1 text-sm text-muted">PDFs, Word documents, text files, videos and audio, up to 50 MB each.</p>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        role="button"
        tabIndex={0}
        className={`group flex cursor-pointer flex-col gap-4 rounded-xl border border-dashed px-6 py-8 transition-colors sm:flex-row sm:items-center sm:gap-6 sm:px-8 ${
          dragging ? "border-ink bg-panel" : "border-zinc-300 bg-white hover:border-zinc-400"
        }`}
      >
        <span
          aria-hidden
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg transition-colors ${
            dragging ? "bg-ink text-white" : "border border-rule bg-panel text-muted group-hover:text-ink"
          }`}
        >
          <svg viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5">
            <path d="M10 2.5a.75.75 0 0 1 .53.22l4 4a.75.75 0 1 1-1.06 1.06l-2.72-2.72v8.19a.75.75 0 0 1-1.5 0V5.06L6.53 7.78a.75.75 0 0 1-1.06-1.06l4-4A.75.75 0 0 1 10 2.5ZM3.75 14a.75.75 0 0 1 .75.75v1.5c0 .14.11.25.25.25h10.5c.14 0 .25-.11.25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 15.25 18H4.75A1.75 1.75 0 0 1 3 16.25v-1.5a.75.75 0 0 1 .75-.75Z" />
          </svg>
        </span>
        <div>
        <p className="font-medium text-ink">{dragging ? "Release to upload" : "Drop files here, or click to choose"}</p>
        <p className="mt-1 text-sm text-muted">
          Uploads resume automatically if the connection drops. Files become searchable once indexed.
        </p>
        </div>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {tasks.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-semibold text-ink">Uploading now</h2>
          <ul className="space-y-2">
            {tasks.map((t) => (
              <TaskRow key={t.key} t={t} onDismiss={() => dismiss(t.key)} />
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold text-ink">
            All files {files && <span className="tnum font-normal text-muted">{files.length}</span>}
          </h2>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter by name"
            aria-label="Filter files by name"
            className="ml-auto w-full rounded-lg border border-rule bg-white px-3 py-1.5 text-sm text-ink outline-none transition-colors placeholder:text-zinc-400 focus:border-zinc-400 focus:ring-4 focus:ring-zinc-900/5 sm:w-56"
          />
        </div>
        {files === null ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : shown.length === 0 ? (
          <p className="rounded-xl border border-rule bg-white px-4 py-10 text-center text-sm text-muted">
            {files.length ? "No files match that name." : "No files yet. Upload something above to get started."}
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-rule bg-white shadow-sm">
            <ul className="divide-y divide-rule">
              {shown.map((f) => {
                const stale =
                  !["ready", "failed"].includes(f.status) &&
                  !activeIds.has(f.id) &&
                  (f.status === "transcribing" || now - new Date(f.updated_at).getTime() > STALE_MS);
                const s = STATUS[f.status];
                return (
                  <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3.5 text-sm transition-colors hover:bg-panel sm:flex-nowrap">
                    <FileIcon kind={f.kind} />
                    <div className="min-w-0 flex-1 basis-48">
                      {f.status === "ready" ? (
                        <Link href={`/files/${f.id}`} className="block truncate font-medium text-ink hover:underline">
                          {f.name}
                        </Link>
                      ) : (
                        <span className="block truncate font-medium text-ink">{f.name}</span>
                      )}
                      <span className="tnum text-xs text-muted">
                        {formatBytes(f.size_bytes)}
                        {f.page_count ? ` · ${f.page_count} pages` : ""}
                        {f.duration_sec ? ` · ${formatTime(f.duration_sec)}` : ""}
                        {f.status === "ready" ? ` · ${f.chunk_count} passages` : ""}
                        {" · "}
                        {new Date(f.created_at).toLocaleDateString()}
                      </span>
                      {f.error && <span className="mt-0.5 block text-xs text-red-600">{f.error}</span>}
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-medium before:h-1.5 before:w-1.5 before:rounded-full ${s.cls}`}
                    >
                      {s.label}
                    </span>
                    {(f.status === "failed" || stale) && f.status !== "uploading" && (
                      <button
                        onClick={() => retry(f)}
                        className="shrink-0 rounded-md border border-rule bg-white px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:bg-panel"
                      >
                        {f.status === "transcribing" ? "Resume" : "Retry"}
                      </button>
                    )}
                    <button
                      onClick={() => remove(f)}
                      className="shrink-0 rounded-md px-2 py-1 text-xs text-muted transition-colors hover:bg-red-50 hover:text-red-600"
                    >
                      Delete
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
