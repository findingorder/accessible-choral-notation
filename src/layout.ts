import { defaultLayout, type LayoutSettings } from './settings.js';
import { lineColor, noteColor, octave, pitchName, tenorRange } from './pitch.js';

export type Shape = (
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; color: string; width: number; /** SVG stroke-dasharray, e.g. a dotted line. */ dash?: string }
  | { kind: 'rect'; x: number; y: number; width: number; height: number; fill: string; opacity?: number; radius?: number; stroke?: string; strokeWidth?: number }
  | { kind: 'ellipse'; x: number; y: number; rx: number; ry: number; fill?: string; stroke?: string }
  | { kind: 'text'; x: number; y: number; text: string; size: number; fontFamily?: string; anchor?: 'start' | 'middle' | 'end'; italic?: boolean; bold?: boolean; fontWeight?: number; fill?: string }
  | { kind: 'path'; d: string; fill: string }
  | { kind: 'image'; x: number; y: number; width: number; height: number; href: string }
) & { role?: string; eventId?: string; hairpinId?: string; measureNumber?: number; lowered?: boolean; dynamicId?: string;
  /** Layout only: where a dynamic's letters go if it meets a cue stave (beside its note). */
  beside?: { id: string; x: number; y: number } };

export interface PageScene {
  width: number;
  height: number;
  shapes: Shape[];
  fontFamily: string;
  pageNumber: number;
  hasPitchIndex: boolean;
  title?: string;
  description?: string;
}

export const blankPageDefaults = defaultLayout;
/** Page numbers sit in the top margin; provisional geometry. */
const pageNumberY = 28, pageNumberSize = 14;

export interface SystemPlan { top?: number; right?: number; /** Vertical scale of this staff (default 1). */ scale?: number; measures: { number: number; label?: string; width: number }[] }

/** Page 1 is printed on a left-hand page, so later even pages fall on the
 * right and odd pages on the left: number each page at its outer corner. */
export function pageNumberShapes(p: LayoutSettings, pageNumber: number): Shape[] {
  if (pageNumber <= 1) return [];
  const even = pageNumber % 2 === 0;
  return [{ kind: 'text', text: String(pageNumber), x: even ? p.width - p.margin : p.margin, y: pageNumberY, size: pageNumberSize,
    fontFamily: p.serifFont, anchor: even ? 'end' : 'start', role: 'page-number' }];
}

export function layoutBlankPage(p: LayoutSettings = defaultLayout, pageNumber = 1, plans?: SystemPlan[]): PageScene {
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > p.pages) throw new Error('Page number is outside the configured page range.');
  const hasPitchIndex = p.pitchIndexPages === 'every' ||
    (p.pitchIndexPages === 'odd' ? pageNumber % 2 === 1 : pageNumber % 2 === 0);
  const shapes: Shape[] = [];
  const showTitles = pageNumber === 1 && [p.leftTitle, p.centerTitle, p.rightTitle, p.centerSubtitle].some(Boolean);
  const pageTop = showTitles ? p.firstPageTop : p.top;
  if (showTitles) {
    // Header sizes and offsets are provisional; empty fields produce no text.
    const titleY = pageTop - p.measureNumberGap - p.measureNumberSize - 22;
    for (const [text, x, anchor] of [
      [p.leftTitle, p.margin, 'start'],
      [p.centerTitle, p.width / 2, 'middle'],
      [p.rightTitle, p.width - p.margin, 'end'],
    ] as const) {
      // A second line (corner titles) takes the subtitle's line.
      text.split('\n').forEach((line, i) => { if (line) shapes.push({ kind: 'text', text: line, x, y: titleY + i * 18, size: 16, fontFamily: p.serifFont, anchor }); });
    }
    if (p.centerSubtitle) shapes.push({ kind: 'text', text: p.centerSubtitle, x: p.width / 2, y: titleY + 18, size: 16, fontFamily: p.serifFont });
  }
  shapes.push(...pageNumberShapes(p, pageNumber));
  const staffHeight = (tenorRange.high - tenorRange.low) * p.semitoneStep;
  for (let system = 0; system < (plans?.length ?? p.systems); system++) {
    const top = plans?.[system].top ?? pageTop + system * p.systemStep;
    const scale = plans?.[system].scale ?? 1;
    if (system === 0 && hasPitchIndex) {
      shapes.push({ kind: 'rect', x: p.margin, y: top, width: p.guideWidth, height: staffHeight, fill: '#bfbfbf' });
    }
    for (let pitch = tenorRange.low; pitch <= tenorRange.high; pitch++) {
      const y = top + (tenorRange.high - pitch) * p.semitoneStep * scale;
      const color = lineColor(pitch, p.lineColorMode, p.noteColorMode);
      if (color) shapes.push({ kind: 'line', x1: p.margin, y1: y, x2: plans?.[system].right ?? p.width - p.margin, y2: y, color, width: p.staffLineWidth });
    }
    const musicLeft = p.margin + (system === 0 && hasPitchIndex ? p.guideWidth : 0);
    const measureWidth = (p.width - p.margin - musicLeft) / p.measuresPerSystem;
    const measures: SystemPlan["measures"] = plans?.[system].measures ?? Array.from({ length: p.measuresPerSystem }, (_, i) => ({ number: ((pageNumber - 1) * p.systems + system) * p.measuresPerSystem + i + 1, width: measureWidth }));
    let boundaryX = musicLeft;
    for (let boundary = 0; boundary <= measures.length; boundary++) {
      shapes.push({ kind: 'line', x1: boundaryX, y1: top, x2: boundaryX, y2: top + staffHeight * scale, color: '#000000', width: p.barLineWidth, role: 'barline' });
      if (boundary < measures.length) boundaryX += measures[boundary].width;
    }
    // An empty label (a pickup measure) leaves the system unnumbered.
    if (measures[0].label !== '') shapes.push({ kind: 'text', x: musicLeft + p.measureNumberInset, y: top - p.measureNumberGap, text: measures[0].label ?? String(measures[0].number), size: p.measureNumberSize, fontFamily: p.serifFont, role: 'measure-number' });
    if (system !== 0 || !hasPitchIndex) continue;
    shapes.push({ kind: 'line', x1: p.margin, y1: top, x2: p.margin, y2: top + staffHeight, color: '#000000', width: p.barLineWidth });
    // Two staggered columns keep neighboring semitone labels distinct.
    for (let pitch = tenorRange.low; pitch <= tenorRange.high; pitch++) {
      const y = top + (tenorRange.high - pitch) * p.semitoneStep;
      const x = p.margin + (pitch % 2 === 0 ? 82 : 108);
      const colored = p.noteColorMode === 'pitch-based';
      const background = colored ? noteColor(pitch, p.noteColorMode) : '#ffffff';
      const foreground = colored ? '#ffffff' : '#202020';
      shapes.push({ kind: 'ellipse', x, y, rx: 10, ry: 6.3, fill: background, role: 'pitch-index-background' });
      shapes.push({ kind: 'text', x, y, text: pitchName(pitch), size: p.pitchLabelSize, fill: foreground, role: 'pitch-index-label' });
      if (pitch % 12 === 0) {
        const isMiddleC = pitch === 60;
        const labelWidth = isMiddleC ? 44 : 24;
        const labelLeft = p.margin + 6;
        shapes.push({ kind: 'rect', x: labelLeft, y: y - 6, width: labelWidth, height: 12, fill: background,
          radius: 3, stroke: '#000000', strokeWidth: 0.6, role: 'pitch-index-background' });
        shapes.push({ kind: 'text', x: labelLeft + labelWidth / 2, y, text: isMiddleC ? 'Middle C' : `C${octave(pitch)}`, size: p.pitchLabelSize, fill: foreground, role: 'pitch-index-label' });
      }
    }
  }
  return { width: p.width, height: p.height, shapes, fontFamily: p.sansSerifFont, pageNumber, hasPitchIndex };
}
