import { bundledFace, weightedFamily } from './font-families.js';
import PDFDocument from 'pdfkit';
import { fontResolver } from './pdf.js';

export type MeasureText = (text: string, size: number, family: string, weight?: number) => number;
/** Same installed font matching as PDF export, without coupling layout to Node. */
export function createTextMeasurer(): MeasureText {
  const doc = new PDFDocument({ autoFirstPage: false });
  const resolveFont = fontResolver();
  const cache = new Map<string, number>();
  return (text, size, family, weight = 400) => {
    // Bundled faces select weights by family alias; installed fonts by bold.
    const bold = !bundledFace(family) && weight >= 600;
    family = weightedFamily(family, weight);
    const key = JSON.stringify([text, size, family, bold]);
    if (!cache.has(key)) {
      doc.font(resolveFont(family, bold, false)).fontSize(size);
      cache.set(key, doc.widthOfString(text));
    }
    return cache.get(key)!;
  };
}
