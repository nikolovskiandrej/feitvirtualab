// Data extracted from a lab handout PDF. Everything here is plain data so it can be stored with a draft,
// reproduced in tests (Node reads the same PDFs through the pdf.js legacy build) and shown in the review.

/** one positioned text run as pdf.js reports it (PDF points, origin top-left of the page) */
export interface PdfItem {
  str: string;
  x: number;
  /** baseline, from the top of the page */
  base: number;
  w: number;
  h: number;
  font: string;
}

/** a rectangle on a page as fractions of the page size (0…1, origin top-left) */
export type PageRect = [x: number, y: number, w: number, h: number];

/** one assembled text line (one column segment of one baseline) */
export interface Line {
  page: number;
  /** row index within the page (segments that share a baseline share a row) */
  row: number;
  text: string;
  /** PDF points, origin top-left */
  x: number;
  top: number;
  w: number;
  h: number;
}

export interface PageText {
  /** 1-based */
  n: number;
  width: number;
  height: number;
  lines: Line[];
  /** text came from optical character recognition (page had no text layer) */
  ocr?: { confidence: number; lang: string };
  /** characters on the page (0 = image only) */
  chars: number;
}

/** a repair applied while reading the text layer (shown in the review so nothing changes silently) */
export interface TextNote {
  page: number;
  from: string;
  to: string;
  why: 'symbol-font' | 'ocr' | 'decimal-comma' | 'unicode';
}

export interface Extracted {
  name: string;
  size: number;
  pageCount: number;
  /** pages that were read (a page range may be chosen for long files) */
  pages: PageText[];
  info: { title?: string; producer?: string; creator?: string };
  notes: TextNote[];
}

/** where a value came from in the handout */
export interface SourceSpot {
  page: number;
  text: string;
  rect?: PageRect;
}
