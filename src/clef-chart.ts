import { readFileSync } from 'node:fs';
import { clefGlyphs } from './clef-glyphs.js';
import { pageNumberShapes, type PageScene, type Shape } from './layout.js';
import { lineColor, noteColor, octave, pitchName } from './pitch.js';
import type { LayoutSettings } from './settings.js';
import type { MeasureText } from './text-metrics.js';

// End-of-score panel after the reference PDF's final page: an ACN stave
// compared with traditional clefs, then the copyright and license notice with
// the ACN logotype and Creative Commons badge. Geometry is provisional.
const low = 36, high = 80;                       // C2 through G+5
const chartStep = 6.25, indexWidth = 128, musicWidth = 250;
const footerSize = 14, footerStep = 17;
const title = 'Accessible Choral Notation™ stave compared to traditional clefs';

// High-resolution logos supplied by the user (assets/cover); the CC badge was
// extracted from the reference PDF (assets/footer).
const asset = (path: string): string =>
  `data:image/png;base64,${readFileSync(new URL(`../assets/${path}`, import.meta.url)).toString('base64')}`;
const logotypeAspect = 3457 / 1660, acornAspect = 590 / 980, badgeAspect = 620 / 220;

/** Copyright lines; the acorn logo is drawn inline where {acorn} appears. */
export const footerLines = (year: number): string[] => [
  `Accessible Choral Notation™ Copyright © ${year} Finding Order Software LLC. All rights reserved.`,
  'Licensed under a Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International License.',
  '“Accessible Choral Notation” and the {acorn} acorn logo are trademarks of Finding Order Software LLC.',
  'Licensed under a Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International License.',
  'Original work(s) from which transcription was made may be protected by other copyright restrictions.',
];

/** Map a glyph outline (font units, y up) onto the page. */
function placeGlyph(d: string, left: number, baseline: number, scale: number): string {
  let i = 0;
  return d.replace(/-?\d+(?:\.\d+)?/g, n => String(i++ % 2 === 0 ? left + Number(n) * scale : baseline - Number(n) * scale));
}

const fixedHeight = 20 + 26 + 40 + 5 * footerStep;  // title, gaps, footer
const chartHeight = (high - low) * chartStep + 8;    // stave plus its lowest label

/** Height of the panel at a given stave scale. */
export const panelHeight = (scale: number): number => fixedHeight + chartHeight * scale;

export function clefChartShapes(p: LayoutSettings, measureText: MeasureText, top: number, scale: number, year: number, footerGap = 40): Shape[] {
  const shapes: Shape[] = [];
  const step = chartStep * scale, index = indexWidth * scale, music = musicWidth * scale;
  const left = (p.width - index - music) / 2, right = left + index + music;
  shapes.push({ kind: 'text', text: title, x: p.width / 2, y: top + 10, size: 16, fontFamily: p.serifFont, anchor: 'middle', fill: '#000000', role: 'clef-chart-title' });
  const staffTop = top + 36, y = (pitch: number): number => staffTop + (high - pitch) * step;
  shapes.push({ kind: 'rect', x: left, y: staffTop, width: index, height: (high - low) * step, fill: '#bfbfbf', role: 'clef-chart-index' });
  for (let pitch = low; pitch <= high; pitch++) {
    const color = lineColor(pitch, p.lineColorMode, p.noteColorMode);
    if (color) shapes.push({ kind: 'line', x1: left, y1: y(pitch), x2: right, y2: y(pitch), color, width: p.staffLineWidth, role: 'clef-chart-line' });
  }
  for (const x of [left, left + index, right]) shapes.push({ kind: 'line', x1: x, y1: staffTop, x2: x, y2: y(low), color: '#000000', width: p.barLineWidth, role: 'clef-chart-bar' });
  // Pitch index, as on the score's first staff.
  const colored = p.noteColorMode === 'pitch-based';
  for (let pitch = low; pitch <= high; pitch++) {
    const background = colored ? noteColor(pitch, p.noteColorMode) : '#ffffff', foreground = colored ? '#ffffff' : '#202020';
    const x = left + (pitch % 2 === 0 ? 82 : 108) * scale, size = p.pitchLabelSize * scale;
    shapes.push({ kind: 'ellipse', x, y: y(pitch), rx: 10 * scale, ry: Math.min(6.3, step), fill: background, role: 'clef-chart-index-label' });
    shapes.push({ kind: 'text', x, y: y(pitch), text: pitchName(pitch), size, fill: foreground, role: 'clef-chart-index-label' });
    if (pitch % 12 === 0) {
      const middle = pitch === 60, width = (middle ? 44 : 24) * scale;
      shapes.push({ kind: 'rect', x: left + 6 * scale, y: y(pitch) - 6 * scale, width, height: 12 * scale, fill: background, radius: 3, stroke: '#000000', strokeWidth: 0.6, role: 'clef-chart-index-label' });
      shapes.push({ kind: 'text', x: left + 6 * scale + width / 2, y: y(pitch), text: middle ? 'Middle C' : `C${octave(pitch)}`, size, fill: foreground, role: 'clef-chart-index-label' });
    }
  }
  // Traditional staves at their true pitches: treble and bass (with the middle-C
  // ledger line), and the octave-transposing treble clef used for tenors.
  const staff = (lines: number[], from: number, to: number, glyph: keyof typeof clefGlyphs): void => {
    const x1 = left + index + from * music, x2 = left + index + to * music;
    for (const pitch of lines) shapes.push({ kind: 'line', x1, y1: y(pitch), x2, y2: y(pitch), color: '#000000', width: 1.8 * scale, role: 'clef-chart-staff' });
    const g = clefGlyphs[glyph], space = (lines[4] - lines[0]) / 4 * step;
    shapes.push({ kind: 'path', d: placeGlyph(g.d, x1 + 0.1 * (x2 - x1), y(lines[0]), space / 250), fill: '#808080', role: 'clef-chart-clef' });
  };
  staff([64, 67, 71, 74, 77], 0.1, 0.45, 'treble');
  staff([43, 47, 50, 53, 57], 0.1, 0.45, 'bass');
  shapes.push({ kind: 'line', x1: left + index + 0.17 * music, y1: y(60), x2: left + index + 0.32 * music, y2: y(60), color: '#000000', width: 1.8 * scale, role: 'clef-chart-staff' });
  staff([52, 55, 59, 62, 65], 0.55, 0.9, 'trebleOttavaBassa');

  // Notice, with the logotype above the Creative Commons badge on the right.
  const footerTop = staffTop + chartHeight * scale + footerGap, textLeft = p.margin + 24;
  const badgeWidth = 128, badgeHeight = badgeWidth / badgeAspect, logoWidth = badgeWidth * 1.05, logoHeight = logoWidth / logotypeAspect;
  const badgeLeft = p.width - p.margin - 24 - badgeWidth;
  const footerBottom = footerTop + 5 * footerStep;
  shapes.push({ kind: 'image', x: badgeLeft, y: footerBottom - badgeHeight - 4, width: badgeWidth, height: badgeHeight, href: asset('footer/cc-by-nc-sa.png'), role: 'cc-badge' });
  shapes.push({ kind: 'image', x: badgeLeft + badgeWidth - logoWidth, y: footerBottom - badgeHeight - 6 - logoHeight, width: logoWidth, height: logoHeight, href: asset('cover/ACN Logo.png'), role: 'acn-logotype' });
  const maxText = badgeLeft - 12 - textLeft;
  for (const [i, line] of footerLines(year).entries()) {
    const baselineY = footerTop + i * footerStep;
    // Text elements drop edge spaces, so the acorn's surrounding spaces are added as gaps.
    const parts = line.split('{acorn}').map(part => part.trim());
    const width = (text: string): number => measureText(text, footerSize, p.serifFont);
    const acornHeight = footerSize * 1.0, acornWidth = acornHeight * acornAspect + 2 * width(' ');
    const natural = parts.reduce((sum, part) => sum + width(part), 0) + (parts.length - 1) * acornWidth;
    const size = natural > maxText ? footerSize * maxText / natural : footerSize, k = size / footerSize;
    let x = textLeft;
    for (const [j, part] of parts.entries()) {
      shapes.push({ kind: 'text', text: part, x, y: baselineY, size, fontFamily: p.serifFont, anchor: 'start', fill: '#000000', role: 'copyright' });
      x += width(part) * k;
      if (j < parts.length - 1) {
        shapes.push({ kind: 'image', x: x + width(' ') * k, y: baselineY - acornHeight * k * 0.62, width: (acornWidth - 2 * width(' ')) * k, height: acornHeight * k, href: asset('cover/Acorn.png'), role: 'acorn-logo' });
        x += acornWidth * k;
      }
    }
  }
  return shapes;
}

/** Lowest drawn point on a page, for finding room below the music. */
function contentBottom(shapes: Shape[]): number {
  let bottom = 0;
  for (const s of shapes) {
    if (s.role === 'page-number') continue;
    if (s.kind === 'text') bottom = Math.max(bottom, s.y + s.size / 2);
    else if (s.kind === 'line') bottom = Math.max(bottom, s.y1, s.y2);
    else if (s.kind === 'rect' || s.kind === 'image') bottom = Math.max(bottom, s.y + s.height);
    else if (s.kind === 'ellipse') bottom = Math.max(bottom, s.y + s.ry);
    else if (s.kind === 'path') bottom = Math.max(bottom, ...s.d.match(/-?\d+(?:\.\d+)?/g)!.map(Number).filter((_, i) => i % 2 === 1));
  }
  return bottom;
}

/**
 * With a front cover, the panel fills the back cover: an unnumbered final page,
 * preceded by a blank page if the music ends on an odd page so that the back
 * cover follows an even page. Without a cover, add the panel at the foot of the
 * last music page when it fits (the stave may shrink to 70%), otherwise on a
 * new page when the music ends on an odd page, so that the final even page
 * would otherwise be blank. Returns the pages.
 */
export function appendClefChart(pages: PageScene[], p: LayoutSettings, measureText: MeasureText, year = new Date().getFullYear(), backCover = false): PageScene[] {
  const last = pages.at(-1)!;
  const emptyPage = (pageNumber: number, shapes: Shape[]): PageScene =>
    ({ width: p.width, height: p.height, fontFamily: last.fontFamily, pageNumber, hasPitchIndex: false, title: last.title, shapes });
  if (backCover) {
    let pageNumber = last.pageNumber + 1;
    if (last.pageNumber % 2 === 1) pages.push({ ...emptyPage(pageNumber++, []), description: 'Blank page.' });
    // The notice sits at the foot of the page; the chart is centered a little
    // above the middle, leaving generous space between them.
    const chartBlock = panelHeight(1) - (fixedHeight - 46);  // title + stave
    const chartTop = p.height * 0.4 - chartBlock / 2;
    const footerGap = (p.height - p.margin - 24 - 5 * footerStep) - (chartTop + chartBlock);
    const cover = emptyPage(pageNumber, clefChartShapes(p, measureText, chartTop, 1, year, footerGap));
    cover.description = 'Back cover: a chart comparing the ACN stave with treble, bass, and tenor clefs, and the copyright and license notice.';
    pages.push(cover);
    return pages;
  }
  const floor = p.height - p.margin, gap = 36;
  const room = floor - contentBottom(last.shapes) - gap;
  const scale = Math.min(1, (room - fixedHeight) / chartHeight);
  const describe = (page: PageScene): void => {
    page.description = `${page.description ?? ''} Followed by a chart comparing the ACN stave with treble, bass, and tenor clefs, and the copyright and license notice.`.trim();
  };
  if (scale >= 0.7) {
    last.shapes.push(...clefChartShapes(p, measureText, floor - panelHeight(scale), scale, year));
    describe(last);
  } else if (last.pageNumber % 2 === 1) {
    const page: PageScene = { width: p.width, height: p.height, fontFamily: last.fontFamily, pageNumber: last.pageNumber + 1, hasPitchIndex: false,
      title: last.title, shapes: [...pageNumberShapes(p, last.pageNumber + 1), ...clefChartShapes(p, measureText, floor - panelHeight(1), 1, year)] };
    describe(page);
    pages.push(page);
  }
  return pages;
}
