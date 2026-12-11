export type Chunk = {
  ord: number;
  content: string;
  page?: number | null;
  start_sec?: number | null;
  end_sec?: number | null;
};

const TARGET = 700; // characters per passage (a short paragraph)
const MAX = 1100;

/** Normalise whitespace from extractors (PDF text is often full of odd spacing). */
export function clean(text: string) {
  return text
    .replace(/\u0000/g, "")
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Split one block of text into passages of roughly TARGET characters, at paragraph/sentence boundaries. */
export function splitText(text: string): string[] {
  const paragraphs = clean(text)
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean);

  // Break over-long paragraphs into sentences, and sentences into words if needed.
  const pieces: string[] = [];
  for (const p of paragraphs) {
    if (p.length <= MAX) {
      pieces.push(p);
      continue;
    }
    const sentences = p.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [p];
    for (const s of sentences) {
      if (s.length <= MAX) pieces.push(s.trim());
      else {
        const words = s.split(/\s+/);
        let buf = "";
        for (const w of words) {
          if ((buf + " " + w).length > TARGET && buf) {
            pieces.push(buf);
            buf = w;
          } else buf = buf ? buf + " " + w : w;
        }
        if (buf) pieces.push(buf);
      }
    }
  }

  // Greedily merge small pieces up to the target size.
  const out: string[] = [];
  let buf = "";
  for (const piece of pieces) {
    if (!buf) buf = piece;
    else if (buf.length + piece.length + 1 <= TARGET) buf += (buf.endsWith(".") ? " " : "\n") + piece;
    else {
      out.push(buf);
      buf = piece;
    }
  }
  if (buf) out.push(buf);
  return out.filter((t) => t.trim().length > 0);
}

/** PDF: chunk each page separately so every passage knows its page number. */
export function chunkPages(pages: string[]): Chunk[] {
  const chunks: Chunk[] = [];
  pages.forEach((pageText, i) => {
    for (const content of splitText(pageText)) {
      chunks.push({ ord: chunks.length, content, page: i + 1 });
    }
  });
  return chunks;
}

export function chunkDocument(text: string): Chunk[] {
  return splitText(text).map((content, ord) => ({ ord, content }));
}

export type Segment = { start: number; end: number; text: string };

/**
 * Video/audio: merge consecutive transcript segments into short passages
 * (about one or two sentences, at most ~20 s) so a hit points to a precise moment.
 */
export function chunkSegments(segments: Segment[], maxChars = 280, maxSec = 20): Chunk[] {
  const chunks: Chunk[] = [];
  let cur: Segment | null = null;
  for (const seg of segments) {
    const text = seg.text.trim();
    if (!text) continue;
    if (
      cur &&
      cur.text.length + text.length + 1 <= maxChars &&
      seg.end - cur.start <= maxSec
    ) {
      cur.text += " " + text;
      cur.end = seg.end;
    } else {
      if (cur) chunks.push({ ord: chunks.length, content: cur.text, start_sec: cur.start, end_sec: cur.end });
      cur = { start: seg.start, end: seg.end, text };
    }
  }
  if (cur) chunks.push({ ord: chunks.length, content: cur.text, start_sec: cur.start, end_sec: cur.end });
  return chunks;
}
