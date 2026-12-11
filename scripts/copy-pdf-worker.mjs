// Copies pdf.js's worker into /public so the PDF viewer can load it
// (it must match the pdfjs-dist version that react-pdf uses).
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const reactPdfDir = path.dirname(require.resolve("react-pdf/package.json"));
const pdfjsPkg = require.resolve("pdfjs-dist/package.json", { paths: [reactPdfDir] });
const src = path.join(path.dirname(pdfjsPkg), "build", "pdf.worker.min.mjs");
mkdirSync("public", { recursive: true });
copyFileSync(src, path.join("public", "pdf.worker.min.mjs"));
console.log("Copied pdf.worker.min.mjs");
