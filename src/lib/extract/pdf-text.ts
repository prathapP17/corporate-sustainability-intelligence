/**
 * Extracts text from a PDF with explicit page markers, so every value
 * recorded later can cite "PDF p.N" (rule 1: every number traces to a page).
 *
 * Lines are rebuilt from pdf.js text items by grouping items that share
 * a baseline (y coordinate), then sorting left-to-right. This keeps table
 * rows together, which matters for ESG data tables.
 */
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

export interface PdfPage {
  /** 1-based physical page index in the PDF file ("PDF p.N"). */
  pageNumber: number;
  text: string;
  /** Page paints at least one image (used to detect scanned pages). */
  hasImages: boolean;
}

/** A page is treated as scanned when it has images but (almost) no text layer. */
export function looksScanned(p: PdfPage): boolean {
  return p.hasImages && p.text.replace(/\s/g, "").length < 40;
}

interface TextItemLike {
  str: string;
  transform: number[];
  width?: number;
}

const PAGE_MARKER = (n: number) => `\n=== PDF p.${n} ===\n`;

export async function extractPdfPages(filePath: string): Promise<PdfPage[]> {
  // The legacy build runs in plain Node without DOM globals.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(await readFile(filePath));
  // Character maps are needed for CID-keyed fonts (Japanese, Korean, Chinese PDFs);
  // without them pdf.js returns empty text for those pages.
  const pkgDir = path.dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
  const task = pdfjs.getDocument({
    data,
    useSystemFonts: false,
    verbosity: 0,
    cMapUrl: path.join(pkgDir, "cmaps") + path.sep,
    cMapPacked: true,
    standardFontDataUrl: path.join(pkgDir, "standard_fonts") + path.sep,
  });
  const doc = await task.promise;

  const pages: PdfPage[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const ops = await page.getOperatorList();
      const imageOps = new Set([pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageMaskXObject]);
      const hasImages = ops.fnArray.some((fn: number) => imageOps.has(fn));
      pages.push({ pageNumber: n, text: itemsToLines(content.items as TextItemLike[]), hasImages });
      page.cleanup();
    }
  } finally {
    // pdf.js v6 moved destroy() from the document proxy to the loading task.
    await task.destroy();
  }
  return pages;
}

/**
 * Groups text items into lines (2pt tolerance) and orders each line in
 * reading direction. Items are handled in their own orientation, so tables
 * printed sideways (rotated 90°, common in BRSR and HKEX filings) come out as
 * rows instead of merged strings. For each orientation, u is the position
 * along the reading direction and v the line coordinate (lines run in
 * descending v).
 */
export function itemsToLines(items: TextItemLike[]): string {
  type Orient = "h" | "ccw" | "cw";
  const rows: { o: Orient; v: number; parts: { u: number; s: string; w: number }[] }[] = [];
  for (const it of items) {
    if (!("str" in it) || it.str === "") continue;
    const [a, b, , , x, y] = it.transform;
    const o: Orient = Math.abs(b) > Math.abs(a) ? (b > 0 ? "ccw" : "cw") : "h";
    const u = o === "h" ? x : o === "ccw" ? y : -y;
    const v = o === "h" ? y : o === "ccw" ? -x : x;
    let row = rows.find((r) => r.o === o && Math.abs(r.v - v) < 2);
    if (!row) {
      row = { o, v, parts: [] };
      rows.push(row);
    }
    row.parts.push({ u, s: it.str, w: it.width ?? 0 });
  }
  const rank: Record<Orient, number> = { h: 0, ccw: 1, cw: 2 };
  rows.sort((a, b) => rank[a.o] - rank[b.o] || b.v - a.v);
  return rows
    .map((r) => {
      r.parts.sort((a, b) => a.u - b.u);
      let line = "";
      let prevEnd: number | null = null;
      for (const p of r.parts) {
        // Insert a column separator for wide gaps along the line (table cells).
        if (prevEnd !== null) {
          const gap = p.u - prevEnd;
          line += gap > 12 ? " | " : gap > 1 ? " " : "";
        }
        line += p.s;
        prevEnd = p.u + p.w;
      }
      return line.replace(/\s+/g, " ").trim();
    })
    .filter(Boolean)
    .join("\n");
}

export function pagesToMarkedText(pages: PdfPage[]): string {
  return pages.map((p) => PAGE_MARKER(p.pageNumber) + p.text).join("\n");
}
