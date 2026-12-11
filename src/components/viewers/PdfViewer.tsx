"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/TextLayer.css";
import "react-pdf/dist/Page/AnnotationLayer.css";
import { queryTerms, termRegex } from "@/components/Highlight";

// Must be set in the same module that renders <Document>. Copied to /public at build time.
pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Renders the PDF at the matched page with the query words highlighted in the text layer. */
export default function PdfViewer({
  url,
  page,
  query,
  pageCount,
}: {
  url: string;
  page: number;
  query: string;
  pageCount: number | null;
}) {
  const [numPages, setNumPages] = useState<number | null>(pageCount);
  const [current, setCurrent] = useState(page);
  const [width, setWidth] = useState(800);
  const [scale, setScale] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  const re = useMemo(() => termRegex(queryTerms(query)), [query]);

  // Jump when a different match (page) is chosen from outside.
  const [lastPage, setLastPage] = useState(page);
  if (page !== lastPage) {
    setLastPage(page);
    setCurrent(page);
  }

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.min(1000, entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const renderText = useCallback(
    ({ str }: { str: string }) => {
      const safe = escapeHtml(str);
      if (!re) return safe;
      return safe.replace(re, (m) => `<mark>${m}</mark>`);
    },
    [re],
  );

  // Once the text layer is drawn, bring the first highlight into view.
  const onTextLayer = useCallback(() => {
    const mark = box.current?.querySelector(".react-pdf__Page__textContent mark");
    mark?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  const go = (p: number) => setCurrent(Math.min(Math.max(1, p), numPages ?? p));

  return (
    <div className="rounded-xl border border-rule bg-panel">
      <div className="tnum sticky top-14 z-10 flex flex-wrap items-center gap-2 rounded-t-xl border-b border-rule bg-white/95 px-3 py-2 text-sm text-muted backdrop-blur">
        <button onClick={() => go(current - 1)} disabled={current <= 1} className="rounded-md px-2.5 py-1 border border-rule font-medium text-ink transition-colors hover:bg-panel disabled:opacity-40 disabled:hover:bg-transparent">
          ‹ Prev
        </button>
        <span className="flex items-center gap-1">
          Page
          <input
            type="number"
            min={1}
            max={numPages ?? undefined}
            value={current}
            onChange={(e) => go(Number(e.target.value) || 1)}
            aria-label="Page number"
            className="w-14 rounded-md border border-rule px-2 py-1 text-center font-medium text-ink outline-none focus:border-zinc-400"
          />
          {numPages && <>of {numPages}</>}
        </span>
        <button onClick={() => go(current + 1)} disabled={!!numPages && current >= numPages} className="rounded-md px-2.5 py-1 border border-rule font-medium text-ink transition-colors hover:bg-panel disabled:opacity-40 disabled:hover:bg-transparent">
          Next ›
        </button>
        <span className="ml-auto flex items-center gap-1">
          <button onClick={() => setScale((s) => Math.max(0.5, s - 0.25))} aria-label="Zoom out" className="h-7 w-7 rounded-md border border-rule text-base font-medium text-ink transition-colors hover:bg-panel">−</button>
          <span className="w-12 text-center">{Math.round(scale * 100)}%</span>
          <button onClick={() => setScale((s) => Math.min(3, s + 0.25))} aria-label="Zoom in" className="h-7 w-7 rounded-md border border-rule text-base font-medium text-ink transition-colors hover:bg-panel">+</button>
        </span>
      </div>
      <div ref={box} className="flex justify-center overflow-auto p-4 sm:p-6">
        <Document
          file={url}
          suspense={false}
          onLoadError={(e) => console.error("PDF load failed", e)}
          onLoadSuccess={(pdf) => setNumPages(pdf.numPages)}
          loading={<p className="p-6 text-sm text-muted">Loading PDF…</p>}
          error={<p className="p-6 text-sm text-red-600">This PDF couldn’t be loaded. Try “Open original”.</p>}
        >
          <Page
            key={`${current}-${query}`}
            pageNumber={current}
            width={width - 32}
            scale={scale}
            customTextRenderer={renderText}
            onRenderTextLayerSuccess={onTextLayer}
            className="shadow-md"
          />
        </Document>
      </div>
    </div>
  );
}
