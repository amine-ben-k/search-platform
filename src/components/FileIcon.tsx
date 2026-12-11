const LABELS: Record<string, string> = { pdf: "PDF", document: "DOC", video: "VIDEO", audio: "AUDIO" };

/** Small neutral file-type tag. */
export function FileIcon({ kind }: { kind: string }) {
  return (
    <span className="inline-flex h-5 shrink-0 items-center rounded border border-rule bg-white px-1.5 text-[10px] font-semibold tracking-wide text-muted">
      {LABELS[kind] ?? LABELS.document}
    </span>
  );
}
