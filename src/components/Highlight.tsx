import { Fragment } from "react";

/** Renders a server snippet where matches are wrapped in [[[ ]]] (safe: no HTML is injected). */
export function Snippet({ text }: { text: string }) {
  const parts = text.split(/(\[\[\[[\s\S]*?\]\]\])/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("[[[") && p.endsWith("]]]") ? (
          <mark key={i}>{p.slice(3, -3)}</mark>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

const STOP = new Set(["the", "and", "or", "of", "a", "an", "to", "in", "is", "it", "for", "on", "with", "at", "by"]);

/** Query words reduced to rough stems, for highlighting in the viewers. */
export function queryTerms(q: string): string[] {
  const words = q
    .toLowerCase()
    .replace(/(^|\s)-\S+/g, " ") // drop excluded words (-word)
    .replace(/\bor\b/g, " ")
    .match(/[\p{L}\p{N}]+/gu);
  if (!words) return [];
  const stems = words
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => (w.length > 4 ? w.replace(/(ing|ed|es|s|ly|er|ers|ion|ions)$/, "") : w))
    .filter((w) => w.length > 1);
  return Array.from(new Set(stems)).sort((a, b) => b.length - a.length);
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function termRegex(terms: string[]): RegExp | null {
  if (!terms.length) return null;
  return new RegExp(`(${terms.map((t) => `\\b${escapeRe(t)}[\\p{L}\\p{N}]*`).join("|")})`, "giu");
}

/** Highlights query terms inside plain text. */
export function Highlighted({ text, re }: { text: string; re: RegExp | null }) {
  if (!re) return <>{text}</>;
  const parts = text.split(re);
  return (
    <>
      {parts.map((p, i) => (i % 2 === 1 ? <mark key={i}>{p}</mark> : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}
