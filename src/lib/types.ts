export type FileInfo = {
  id: string;
  name: string;
  kind: "pdf" | "document" | "video" | "audio";
  mime_type: string | null;
  size_bytes: number | null;
  storage_path: string;
  page_count: number | null;
  duration_sec: number | null;
  chunk_count: number;
  status: string;
};

export type ChunkRow = {
  id: number;
  ord: number;
  content: string;
  page: number | null;
  start_sec: number | null;
  end_sec: number | null;
};
