import "server-only";
import { chunkDocument, chunkPages, type Chunk } from "./chunk";
import { extOf } from "@/lib/file-kinds";

export async function extractPdf(buf: Buffer): Promise<{ chunks: Chunk[]; pageCount: number }> {
  const { getDocumentProxy, extractText } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  return { chunks: chunkPages(text as string[]), pageCount: totalPages };
}

function stripHtml(html: string) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|li|tr|br)\s*>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

export async function extractDocument(buf: Buffer, name: string): Promise<{ chunks: Chunk[] }> {
  const ext = extOf(name);
  let text: string;
  if (ext === "docx") {
    const mammoth = await import("mammoth");
    const res = await mammoth.extractRawText({ buffer: buf });
    text = res.value;
  } else if (ext === "html" || ext === "htm") {
    text = stripHtml(buf.toString("utf8"));
  } else if (ext === "rtf") {
    text = buf
      .toString("utf8")
      .replace(/\\par[d]?/g, "\n\n")
      .replace(/\{\\\*[^}]*\}|\\[a-z]+-?\d* ?|[{}]/gi, "");
  } else {
    text = buf.toString("utf8");
  }
  return { chunks: chunkDocument(text) };
}
