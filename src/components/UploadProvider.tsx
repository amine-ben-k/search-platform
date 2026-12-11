"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import * as tus from "tus-js-client";
import { supabaseBrowser } from "@/lib/supabase/client";
import { kindOf, MAX_FILE_BYTES } from "@/lib/file-kinds";
import { transcribeInBrowser } from "@/lib/client/transcribe";
import { accessToken, apiFetch } from "./AuthProvider";

export type UploadTask = {
  key: string;
  fileId?: string;
  name: string;
  size: number;
  stage: "uploading" | "starting" | "transcribing" | "done" | "error";
  progress: number; // 0..1 for the current stage
  detail?: string;
  error?: string;
};

type Ctx = {
  tasks: UploadTask[];
  addFiles: (files: FileList | File[]) => void;
  resumeTranscription: (fileId: string, name: string, storagePath: string) => void;
  dismiss: (key: string) => void;
  version: number; // bumps whenever a file changes state, so lists can refresh
};

const UploadContext = createContext<Ctx | null>(null);

export function useUploads() {
  const ctx = useContext(UploadContext);
  if (!ctx) throw new Error("useUploads must be used inside UploadProvider");
  return ctx;
}

function storageEndpoint() {
  // Direct storage hostname is recommended by Supabase for large resumable uploads.
  const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
  if (url.hostname.endsWith(".supabase.co") && !url.hostname.includes(".storage.")) {
    url.hostname = url.hostname.replace(".supabase.co", ".storage.supabase.co");
  }
  return `${url.origin}/storage/v1/upload/resumable`;
}

function safeName(name: string) {
  const cleaned = name.normalize("NFKD").replace(/[^\w.\-]+/g, "_").replace(/_+/g, "_");
  return cleaned.slice(-120) || "file";
}

export function UploadProvider({ children }: { children: React.ReactNode }) {
  const [tasks, setTasks] = useState<UploadTask[]>([]);
  const [version, setVersion] = useState(0);
  const running = useRef(new Set<string>());

  const update = useCallback((key: string, patch: Partial<UploadTask>) => {
    setTasks((ts) => ts.map((t) => (t.key === key ? { ...t, ...patch } : t)));
  }, []);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  /** Whisper in the browser, then send the transcript to the server. */
  const runBrowserTranscription = useCallback(
    async (key: string, fileId: string, media: Blob) => {
      update(key, { stage: "transcribing", progress: 0, detail: "Reading audio…" });
      try {
        const { segments, duration } = await transcribeInBrowser(media, (p) => {
          if (p.stage === "decoding") update(key, { detail: "Reading audio…", progress: 0 });
          else if (p.stage === "loading-model")
            update(key, { detail: "Downloading speech model (first time only)…", progress: p.progress / 100 });
          else
            update(key, {
              detail: `Transcribing on ${p.device} — keep this tab open`,
              progress: p.total ? p.done / p.total : 0,
            });
        });
        const res = await apiFetch(`/api/files/${fileId}/transcript`, {
          method: "POST",
          body: JSON.stringify({ segments, durationSec: duration }),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Saving transcript failed");
        update(key, { stage: "done", progress: 1, detail: undefined });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        await apiFetch(`/api/files/${fileId}/transcript`, {
          method: "POST",
          body: JSON.stringify({ error: `Transcription failed: ${message}` }),
        }).catch(() => {});
        update(key, { stage: "error", error: message });
      } finally {
        bump();
      }
    },
    [update, bump],
  );

  const startProcessing = useCallback(
    async (key: string, fileId: string, file: Blob) => {
      update(key, { stage: "starting", progress: 1, detail: "Starting indexing…" });
      const res = await apiFetch(`/api/files/${fileId}/process`, { method: "POST" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Server error ${res.status}`);
      const { mode } = await res.json();
      bump();
      if (mode === "browser") await runBrowserTranscription(key, fileId, file);
      else update(key, { stage: "done", detail: undefined });
    },
    [update, bump, runBrowserTranscription],
  );

  const uploadOne = useCallback(
    async (file: File) => {
      const key = crypto.randomUUID();
      const task: UploadTask = { key, name: file.name, size: file.size, stage: "uploading", progress: 0 };
      setTasks((ts) => [task, ...ts]);

      const kind = kindOf(file.name, file.type);
      if (!kind) return update(key, { stage: "error", error: "Unsupported file type" });
      if (file.size > MAX_FILE_BYTES) return update(key, { stage: "error", error: "File is larger than 50 MB" });
      if (file.size === 0) return update(key, { stage: "error", error: "File is empty" });

      const supabase = supabaseBrowser();
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return update(key, { stage: "error", error: "Not signed in" });

      const fileId = crypto.randomUUID();
      const storagePath = `${auth.user.id}/${fileId}/${safeName(file.name)}`;
      update(key, { fileId });

      const { error: insErr } = await supabase.from("files").insert({
        id: fileId,
        name: file.name,
        mime_type: file.type || null,
        kind,
        size_bytes: file.size,
        storage_path: storagePath,
        status: "uploading",
      });
      if (insErr) return update(key, { stage: "error", error: insErr.message });
      bump();

      try {
        // Resumable (TUS) upload in 6 MB parts: a dropped connection only
        // retries the current part instead of restarting the whole file.
        await new Promise<void>((resolve, reject) => {
          const upload = new tus.Upload(file, {
            endpoint: storageEndpoint(),
            retryDelays: [0, 1000, 3000, 5000, 10000, 20000, 30000],
            chunkSize: 6 * 1024 * 1024,
            uploadDataDuringCreation: true,
            removeFingerprintOnSuccess: true,
            headers: { "x-upsert": "true" },
            metadata: {
              bucketName: "files",
              objectName: storagePath,
              contentType: file.type || "application/octet-stream",
              cacheControl: "3600",
            },
            onBeforeRequest: async (req) => {
              const token = await accessToken();
              req.setHeader("authorization", `Bearer ${token}`);
              req.setHeader("apikey", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
            },
            onProgress: (sent, total) => update(key, { progress: total ? sent / total : 0 }),
            onError: reject,
            onSuccess: () => resolve(),
          });
          upload.findPreviousUploads().then((prev) => {
            if (prev.length) upload.resumeFromPreviousUpload(prev[0]);
            upload.start();
          });
        });

        await startProcessing(key, fileId, file);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        await supabase.from("files").update({ status: "failed", error: message.slice(0, 500) }).eq("id", fileId);
        update(key, { stage: "error", error: message });
        bump();
      }
    },
    [update, bump, startProcessing],
  );

  const addFiles = useCallback(
    (files: FileList | File[]) => {
      // Upload up to 3 files at a time.
      const queue = Array.from(files);
      const next = async () => {
        const f = queue.shift();
        if (!f) return;
        await uploadOne(f);
        await next();
      };
      for (let i = 0; i < Math.min(3, queue.length); i++) void next();
    },
    [uploadOne],
  );

  const resumeTranscription = useCallback(
    async (fileId: string, name: string, storagePath: string) => {
      if (running.current.has(fileId)) return;
      running.current.add(fileId);
      const key = crypto.randomUUID();
      setTasks((ts) => [{ key, fileId, name, size: 0, stage: "transcribing", progress: 0, detail: "Downloading file…" }, ...ts]);
      try {
        const { data, error } = await supabaseBrowser().storage.from("files").download(storagePath);
        if (error || !data) throw new Error(error?.message ?? "Download failed");
        await startProcessing(key, fileId, data);
      } catch (e) {
        update(key, { stage: "error", error: e instanceof Error ? e.message : String(e) });
      } finally {
        running.current.delete(fileId);
      }
    },
    [startProcessing, update],
  );

  const dismiss = useCallback((key: string) => setTasks((ts) => ts.filter((t) => t.key !== key)), []);

  return (
    <UploadContext.Provider value={{ tasks, addFiles, resumeTranscription, dismiss, version }}>
      {children}
    </UploadContext.Provider>
  );
}
