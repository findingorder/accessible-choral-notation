import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import type { PageScene, Shape } from './layout.js';
import type { LayoutSettings } from './settings.js';
import type { MeasureText } from './text-metrics.js';
import { expandDateTokens } from './liturgical.js';

// Front cover in the style of an 18th-century engraved title page. The fonts are
// the ones used by the user's PowerPoint covers; Fontconfig resolves them (or the
// listed fallbacks) for measurement and PDF embedding. Geometry follows those
// covers on a US Letter page and is provisional.
const roman = 'Baskerville Old Face, Baskerville, serif';
const script = 'Palace Script MT, cursive';
const blackletter = 'Old English Text MT, UnifrakturMaguntia, serif';
const pt = 96 / 72, inch = 96;

interface Run { text: string; font: string; size: number; smallCaps?: boolean; spacing?: number; sup?: boolean }
interface Glyph { text: string; x: number; size: number; font: string; raise: number }

/** `*emphasis*` switches to the alternate font; `^letters` are superscript (e.g. M^r). */
export function parseMarkup(text: string, base: Omit<Run, 'text'>, alt: Omit<Run, 'text'>): Run[] {
  const runs: Run[] = [];
  let emphasis = false;
  for (const part of text.split(/(\*|\^[A-Za-z]+)/)) {
    if (part === '*') { emphasis = !emphasis; continue; }
    if (!part) continue;
    const style = emphasis ? alt : base;
    if (part.startsWith('^')) runs.push({ ...style, text: part.slice(1), sup: true, smallCaps: false, spacing: 0 });
    else runs.push({ ...style, text: part });
  }
  return runs;
}

/** Lay out runs left to right from x = 0, one glyph per character. */
function shapeLine(runs: Run[], measureText: MeasureText): { glyphs: Glyph[]; width: number } {
  const glyphs: Glyph[] = [];
  let x = 0, supStart = 0;
  for (const [i, run] of runs.entries()) {
    const size = run.sup ? run.size * 0.55 : run.size, raise = run.sup ? run.size * 0.42 : 0;
    const start = x;
    if (run.sup) supStart = x;
    for (const [j, ch] of [...run.text].entries()) {
      // Small caps: lowercase letters become smaller capitals.
      const lower = run.smallCaps && ch !== ch.toUpperCase();
      const text = run.smallCaps ? ch.toUpperCase() : ch, charSize = lower ? size * 0.78 : size;
      // A period after a superscript sits beneath it, as in an engraved "Mr."
      if (j === 0 && ch === '.' && runs[i - 1]?.sup) {
        const supWidth = start - supStart, dotWidth = measureText('.', charSize, run.font);
        glyphs.push({ text, x: supStart + (supWidth - dotWidth) / 2, size: charSize, font: run.font, raise: 0 });
        continue;
      }
      glyphs.push({ text, x, size: charSize, font: run.font, raise });
      x += measureText(text, charSize, run.font) + (run.spacing ?? 0);
    }
    if (run.spacing && run.text.length) x -= run.spacing;
  }
  return { glyphs, width: x };
}

/** Recolor the bundled indexed-PNG flourish by rewriting its palette. */
export function flourishHref(color: string): string {
  const png = readFileSync(new URL('../assets/cover/flourish.png', import.meta.url));
  const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  const out = Buffer.from(png);
  for (let offset = 8; offset < out.length;) {
    const length = out.readUInt32BE(offset), type = out.toString('latin1', offset + 4, offset + 8);
    if (type === 'PLTE') {
      for (let i = 0; i < length; i += 3) out.set(rgb, offset + 8 + i);
      out.writeUInt32BE(crc32(out.subarray(offset + 4, offset + 8 + length)), offset + 8 + length);
    }
    offset += 12 + length;
  }
  return `data:image/png;base64,${out.toString('base64')}`;
}

/** `includesOtherParts`: whether the score carries portions of other parts,
 * which adds the cover's `otherParts` line to the edition paragraph. */
export function layoutCover(p: LayoutSettings, measureText: MeasureText, includesOtherParts = false): PageScene {
  const c = p.cover;
  if (!c.title.trim()) throw new Error('Cover requires cover.title in the score layout.');
  const shapes: Shape[] = [];
  const center = p.width / 2;
  // Fit a line to a maximum width by scaling every run uniformly.
  const fit = (runs: Run[], maxWidth: number): { glyphs: Glyph[]; width: number } => {
    let line = shapeLine(runs, measureText);
    if (line.width > maxWidth) line = shapeLine(runs.map(r => ({ ...r, size: r.size * maxWidth / line.width, spacing: (r.spacing ?? 0) * maxWidth / line.width })), measureText);
    return line;
  };
  const draw = (line: { glyphs: Glyph[]; width: number }, left: number, baseline: number, role: string): void => {
    for (const g of line.glyphs) shapes.push({ kind: 'text', text: g.text, x: left + g.x, y: baseline - g.raise - g.size * 0.35,
      size: g.size, fontFamily: g.font, anchor: 'start', fill: c.color, role });
  };
  const centered = (line: { glyphs: Glyph[]; width: number }, x: number, baseline: number, role: string): void => draw(line, x - line.width / 2, baseline, role);

  // Title: one line if it fits, otherwise two balanced lines, then shrink.
  const titleStyle = { font: roman, size: 54 * pt, smallCaps: true, spacing: 4 * pt };
  const maxTitle = 7.3 * inch;
  const words = c.title.trim().split(/\s+/);
  let titleLines = [c.title.trim()];
  if (shapeLine([{ ...titleStyle, text: c.title.trim() }], measureText).width > maxTitle && words.length > 1) {
    let best = Infinity;
    for (let i = 1; i < words.length; i++) {
      const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
      const widest = Math.max(...lines.map(text => shapeLine([{ ...titleStyle, text }], measureText).width));
      if (widest < best) { best = widest; titleLines = lines; }
    }
  }
  const titleShaped = titleLines.map(text => fit([{ ...titleStyle, text }], maxTitle));
  const subtitle = c.subtitle.trim() ? fit([{ font: roman, size: 24 * pt, smallCaps: true, spacing: 2 * pt, text: c.subtitle.trim() }], maxTitle) : undefined;

  // Lower block: imprint, edition, dedication. Anchor its last line near the
  // foot of the page; if it is long, raise everything above it to make room.
  const edition = [c.edition.trim(), includesOtherParts ? c.otherParts.trim() : ''].filter(Boolean).join('\n');
  const paragraphs = [c.imprint, edition, c.dedication].filter(text => text.trim()).map(text => expandDateTokens(text.trim(), c.date).split('\n'));
  const lineStep = 0.31 * inch, groupGap = 0.15 * inch;
  const lowerHeight = paragraphs.reduce((sum, lines) => sum + (lines.length - 1) * lineStep, 0) + Math.max(0, paragraphs.length - 1) * (lineStep + groupGap);
  const lowerStart = Math.min(7.85 * inch, 10.15 * inch - lowerHeight);
  const creditsBaseline = 6.8 * inch;
  const lift = Math.max(0, creditsBaseline + 0.75 * inch - lowerStart);

  // Title block is centered in the space above the flourish.
  const titleStep = 50 * pt, capHeight = titleStyle.size * 0.7;
  const subtitleStep = subtitle ? 0.5 * inch : 0;
  const blockHeight = (titleShaped.length - 1) * titleStep + capHeight + subtitleStep;
  let baseline = 1.5 * inch - blockHeight / 2 + capHeight - lift;
  for (const line of titleShaped) { centered(line, center, baseline, 'cover-title'); baseline += titleStep; }
  if (subtitle) centered(subtitle, center, baseline - titleStep + subtitleStep, 'cover-subtitle');

  // Flourish image (source page geometry), with the article and genre drawn
  // where the engraving's "AN" and "Oratorio" were removed.
  const imageTop = 2.46 * inch - lift, imageLeft = 0.217 * inch, imageWidth = 8.5 * inch, imageHeight = imageWidth * 602 / 1946;
  shapes.push({ kind: 'image', x: imageLeft, y: imageTop, width: imageWidth, height: imageHeight, href: flourishHref(c.color), role: 'cover-flourish' });
  const imageX = (px: number): number => imageLeft + px * imageWidth / 1946, imageY = (px: number): number => imageTop + px * imageHeight / 602;
  // The engraving spaces "A N" widely; longer articles ("From the") tighten.
  const article = c.article.trim().toUpperCase(), letters = article.replace(/\s/g, '').length;
  if (article) centered(fit([{ font: roman, size: 23 * pt, spacing: Math.max(0.08 * inch, 0.26 * inch / Math.max(1, letters - 1)), text: article }], 3.6 * inch), imageX(920), imageY(100), 'cover-article');
  centered(fit([{ font: blackletter, size: 54 * pt, spacing: 6 * pt, text: c.genre.trim() || 'Anthem' }], imageX(1270) - imageX(550)), imageX(910), imageY(320), 'cover-genre');

  // Credits: one centered, or several side by side, each a role over a name.
  if (c.credits.length) {
    const nameSize = (c.credits.length === 1 ? 54 : 40) * pt;
    const lines = c.credits.map(credit => ({
      role: shapeLine(credit.role ? [{ font: roman, size: 28 * pt, text: credit.role[0] }, { font: roman, size: 24 * pt, text: credit.role.slice(1) }] : [], measureText),
      name: parseMarkup(credit.name.trim(), { font: roman, size: nameSize, smallCaps: true, spacing: (c.credits.length === 1 ? 6 : 3) * pt }, { font: roman, size: nameSize }),
    }));
    // Each column is as wide as its role or name, whichever is wider.
    const gap = 0.45 * inch, maxWidth = 7.7 * inch, gaps = gap * (lines.length - 1);
    let names = lines.map(l => shapeLine(l.name, measureText));
    const columns = (): number[] => names.map((n, i) => Math.max(n.width, lines[i].role.width));
    const total = columns().reduce((sum, w) => sum + w, 0) + gaps;
    if (total > maxWidth) names = lines.map(l => shapeLine(l.name.map(r => ({ ...r, size: r.size * (maxWidth - gaps) / (total - gaps), spacing: (r.spacing ?? 0) * (maxWidth - gaps) / (total - gaps) })), measureText));
    const widths = columns();
    let x = center - (widths.reduce((sum, w) => sum + w, 0) + gaps) / 2;
    for (const [i, name] of names.entries()) {
      const mid = x + widths[i] / 2;
      centered(lines[i].role, mid, 5.85 * inch - lift, 'cover-credit-role');
      centered(name, mid, creditsBaseline - lift, 'cover-credit-name');
      x += widths[i] + gap;
    }
  }

  let y = lowerStart;
  for (const lines of paragraphs) {
    for (const text of lines) {
      const runs = parseMarkup(text, { font: script, size: 32 * pt }, { font: roman, size: 16 * pt });
      centered(fit(runs, 7.9 * inch), center, y, 'cover-text');
      y += lineStep;
    }
    y += groupGap;
  }

  const credits = c.credits.map(credit => `${credit.role} ${credit.name.replace(/[*^]/g, '')}`.trim()).join('; ');
  return {
    width: p.width, height: p.height, shapes, fontFamily: roman, pageNumber: 0, hasPitchIndex: false,
    title: `${c.title} — cover`,
    description: `Cover: ${c.title}${c.subtitle ? `, ${c.subtitle}` : ''}. ${c.article ? `${c.article} ` : ''}${c.genre} in score.${credits ? ` ${credits}.` : ''} ${paragraphs.map(lines => lines.join(' ').replace(/[*^]/g, '')).join(' ')}`.trim(),
  };
}
