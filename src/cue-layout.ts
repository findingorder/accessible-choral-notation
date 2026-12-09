import { clefGlyphs } from './clef-glyphs.js';
import { cueGlyphs } from './cue-glyphs.js';
import type { Shape } from './layout.js';
import type { Cue, CueClef, CueEvent, CueMeasure, CuePitch, Rational } from './score.js';
import type { MeasureText } from './text-metrics.js';

/**
 * Small traditional-notation cue staves (for example a soloist's line) drawn
 * above the ACN staff to help with entrances. Geometry is provisional.
 */

/** Distance between cue staff lines, in SVG units. */
export const cueSpace = 4.5;
const s = cueSpace, g = s / 250;
/** Accidentals in the Unicode music font are drawn larger than SMuFL proportions. */
const accidentalScale = 0.75 * g;
export const cueLyricSize = 9, cueLabelSize = 9;
/** Cue staves are gray at the user's request; the shade is provisional. */
export const cueColor = '#808080';
/** Clearance between the cue lyrics and the ACN staff below them. */
const cueGapBelow = 5;
const headWidth = (cueGlyphs.blackHead.bounds[2] - cueGlyphs.blackHead.bounds[0]) * g;
const wholeWidth = (cueGlyphs.wholeHead.bounds[2] - cueGlyphs.wholeHead.bounds[0]) * g;
const stemWidth = 0.12 * s, lineWidth = 0.5, barWidth = 0.6;
const value = (r: Rational): number => r.numerator / r.denominator;

type Accidental = 'sharp' | 'flat' | 'natural';
type NoteValue = 'whole' | 'half' | 'quarter' | 'eighth' | 'sixteenth' | 'measure';
/** One notehead of a note or chord: half staff spaces above the bottom line. */
interface Head { pos: number; accidental?: Accidental; accidentalColumn: number; side: -1 | 0 | 1 }
interface Item {
  event: CueEvent; beat: number; value: NoteValue; dotted: boolean;
  /** Heads from lowest to highest (none for a rest). */
  heads: Head[];
  /** Half staff spaces above the bottom line of the head at the stem's tip (4 for a rest). */
  pos: number; stemUp: boolean; beamed: boolean;
  left: number; right: number; lyricWidth: number; x: number;
  /** Far end of the stem, including any beam, once drawn. */
  stemTip?: number;
}

/** Map a glyph outline (font units, y up) onto the page, optionally flipped vertically. */
function placeGlyph(d: string, left: number, baseline: number, scale: number, flip = false): string {
  let i = 0;
  return d.replace(/-?\d+(?:\.\d+)?/g, n => {
    const v = Number(n), x = i++ % 2 === 0;
    return String(Math.round((x ? left + v * scale : baseline + (flip ? v : -v) * scale) * 100) / 100);
  });
}
const glyphBounds = (d: string): number[] => {
  const c = d.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
  const xs = c.filter((_, i) => i % 2 === 0), ys = c.filter((_, i) => i % 2 === 1);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const trebleBounds = glyphBounds(clefGlyphs.treble.d);
const clefBounds: Record<CueClef, number[]> = { treble: trebleBounds, bass: glyphBounds(clefGlyphs.bass.d) };
const accidentalWidth = (a: Accidental): number => (cueGlyphs[a].bounds[2] - cueGlyphs[a].bounds[0]) * accidentalScale;
/** Font y of each accidental's notional pitch position (bowl of the flat, center of the others). */
const accidentalAnchor: Record<Accidental, number> = { sharp: 178, natural: 95, flat: 110 };

const diatonic = (step: string, octave: number): number => octave * 7 + 'CDEFGAB'.indexOf(step);
/** Pitch of each clef's bottom staff line. */
const bottomLine: Record<CueClef, number> = { treble: diatonic('E', 4), bass: diatonic('G', 2) };
const headPos = (p: CuePitch, clef: CueClef): number => diatonic(p.step, p.octave) - bottomLine[clef];
/** Room before a cue measure for its clef, if shown. Cue staves have no key signature. */
export const cuePrefixWidth = (show: boolean, clef: CueClef = 'treble'): number =>
  show ? (clefBounds[clef][2] - clefBounds[clef][0]) * g + 0.9 * s : 0;
const pitchesOf = (e: CueEvent): CuePitch[] => e.kind === 'note' ? [e.pitch!, ...(e.chord ?? [])] : [];

/** Traditional time-signature digits, two staff spaces tall each. */
const meterSize = 3 * s;
const meterWidth = (m: { numerator: number; denominator: number }, measureText: MeasureText, serif: string): number =>
  Math.max(...[m.numerator, m.denominator].map(n => measureText(String(n), meterSize, serif, 700)));
/** Room a printed time signature takes at the start of a cue measure. */
const meterRoom = (m: { numerator: number; denominator: number }, measureText: MeasureText, serif: string): number =>
  0.6 * s + meterWidth(m, measureText, serif);

function noteValue(e: CueEvent, measureDuration: Rational): { value: NoteValue; dotted: boolean } {
  const d = value(e.duration);
  if (e.kind === 'rest' && e.onset.numerator === 0 && Math.abs(d - value(measureDuration)) < 1e-9) return { value: 'measure', dotted: false };
  const dotted = e.duration.numerator === 3, base = dotted ? d * 2 / 3 : d;
  const names: [number, NoteValue][] = [[1, 'whole'], [1 / 2, 'half'], [1 / 4, 'quarter'], [1 / 8, 'eighth'], [1 / 16, 'sixteenth']];
  const found = names.find(([v]) => Math.abs(v - base) < 1e-9);
  if (!found) throw new Error(`Cue event ${e.id}: unsupported note value.`);
  return { value: found[1], dotted };
}
const restWidth = (v: NoteValue): number => v === 'quarter' ? (cueGlyphs.quarterRest.bounds[2] - cueGlyphs.quarterRest.bounds[0]) * g
  : v === 'eighth' ? (cueGlyphs.eighthRest.bounds[2] - cueGlyphs.eighthRest.bounds[0]) * g
  : v === 'sixteenth' ? (cueGlyphs.sixteenthRest.bounds[2] - cueGlyphs.sixteenthRest.bounds[0]) * g : 1.2 * s;

/**
 * Engraving facts for one cue measure that do not depend on horizontal
 * placement: note values, staff positions, accidentals, stems, beams, extents.
 */
function measureItems(cm: CueMeasure, measureDuration: Rational, meter: { numerator: number; denominator: number }, beatUnit: number,
  measureText: MeasureText, serif: string, clef: CueClef = 'treble'): Item[] {
  const shown = new Map<string, number>();
  const items: Item[] = cm.events.map(event => {
    const { value: v, dotted } = noteValue(event, measureDuration);
    const heads: Head[] = pitchesOf(event).map(p => {
      // Cue staves show no key signature: each altered note carries its accidental,
      // once per measure, with a natural if it is later cancelled there.
      const key = `${p.step}${p.octave}`, current = shown.get(key) ?? 0;
      const accidental: Accidental | undefined = p.alter === current ? undefined : p.alter === 1 ? 'sharp' : p.alter === -1 ? 'flat' : 'natural';
      shown.set(key, p.alter);
      return { pos: headPos(p, clef), accidental, accidentalColumn: 0, side: 0 as const };
    }).sort((a, b) => a.pos - b.pos);
    // A chord's stem goes away from the head farthest from the middle line.
    const stemUp = heads.length ? heads[0].pos + heads.at(-1)!.pos < 8 : true;
    const lyric = event.lyrics[0];
    return { event, beat: value(event.onset) / beatUnit, value: v, dotted, heads, pos: 4, stemUp, beamed: false,
      left: 0, right: 0, lyricWidth: lyric ? measureText(lyric.text, cueLyricSize, serif) : 0, x: 0 };
  });
  // Beam eighths and sixteenths within each beat (a dotted quarter in compound
  // meters); two eighth-note beats in the same half of a 4/4 bar beam together.
  const compound = meter.denominator === 8 && meter.numerator % 3 === 0;
  const unit = compound ? 3 / 8 : 1 / meter.denominator;
  const beamable = (it: Item): boolean => it.event.kind === 'note' && (it.value === 'eighth' || it.value === 'sixteenth');
  const groups = new Map<number, Item[][]>();
  let run: Item[] = [], runGroup = -1;
  const flush = (): void => { if (run.length > 1) { if (!groups.has(runGroup)) groups.set(runGroup, []); groups.get(runGroup)!.push(run); } run = []; };
  for (const it of items) {
    const group = Math.floor(value(it.event.onset) / unit + 1e-9);
    if (!beamable(it) || group !== runGroup) flush();
    if (beamable(it)) { runGroup = group; run.push(it); }
  }
  flush();
  const beams: Item[][] = [];
  const quarterGroups = !compound && meter.denominator === 4 ? meter.numerator / 2 : 0;
  for (const [group, list] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
    for (const beam of list) {
      const previous = beams.at(-1);
      const pairable = (b: Item[]): boolean => b.length === 2 && b.every(it => it.value === 'eighth' && !it.dotted);
      const prevGroup = previous ? Math.floor(value(previous[0].event.onset) / unit + 1e-9) : -9;
      if (previous && quarterGroups && pairable(previous) && pairable(beam) && prevGroup === group - 1 && group % 2 === 1 &&
          Math.floor(group / 2) === Math.floor(prevGroup / 2) && items.indexOf(beam[0]) === items.indexOf(previous.at(-1)!) + 1) previous.push(...beam);
      else beams.push(beam);
    }
  }
  for (const beam of beams) {
    // The note farthest from the middle line chooses the side.
    const extremes = beam.flatMap(it => [it.heads[0].pos, it.heads.at(-1)!.pos]);
    const far = extremes.reduce((a, b) => Math.abs(b - 4) > Math.abs(a - 4) ? b : a);
    for (const it of beam) { it.beamed = true; it.stemUp = far < 4; }
  }
  for (const it of items) arrangeHeads(it);
  (items as Item[] & { beams?: Item[][] }).beams = beams;
  for (const it of items) {
    if (it.event.kind === 'rest') {
      const w = restWidth(it.value);
      it.left = w / 2; it.right = w / 2 + (it.dotted ? 0.9 * s : 0);
      continue;
    }
    const hw = it.value === 'whole' ? wholeWidth : headWidth;
    const shifted = (side: number): number => it.heads.some(h => h.side === side) ? hw - stemWidth : 0;
    it.left = hw / 2 + shifted(-1) + accidentalRoom(it.heads);
    it.right = hw / 2 + shifted(1) + (it.dotted ? 0.9 * s : 0) + (!it.beamed && it.stemUp && (it.value === 'eighth' || it.value === 'sixteenth') ? 0.9 * s : 0);
  }
  return items;
}
/**
 * Settle a note's heads once its stem direction is known: the tip head, heads
 * a second apart moved to the other side of the stem, and accidental columns.
 */
function arrangeHeads(it: Item): void {
  if (!it.heads.length) return;
  it.pos = it.stemUp ? it.heads.at(-1)!.pos : it.heads[0].pos;
  // Walk from the stem's base: a head a second from an unmoved neighbour moves
  // across the stem (right when the stem is up, left when it is down).
  const order = it.stemUp ? it.heads : [...it.heads].reverse();
  let previous: Head | undefined;
  for (const h of order) {
    h.side = previous && previous.side === 0 && Math.abs(h.pos - previous.pos) === 1 ? (it.stemUp ? 1 : -1) : 0;
    previous = h;
  }
  // Accidentals from the top down, each in the nearest column where it clears
  // the others by more than a sixth.
  const columns: number[][] = [];
  for (const h of [...it.heads].reverse()) {
    if (!h.accidental) continue;
    let c = 0;
    while (columns[c]?.some(p => Math.abs(p - h.pos) < 6)) c++;
    (columns[c] ??= []).push(h.pos);
    h.accidentalColumn = c;
  }
}
/** Width of the accidental columns left of a note's heads. */
function accidentalRoom(heads: Head[]): number {
  const widths: number[] = [];
  for (const h of heads) if (h.accidental) widths[h.accidentalColumn] = Math.max(widths[h.accidentalColumn] ?? 0, accidentalWidth(h.accidental) + 0.25 * s);
  return widths.reduce((sum, w) => sum + (w ?? 0), 0);
}
const beamsOf = (items: Item[]): Item[][] => (items as Item[] & { beams?: Item[][] }).beams ?? [];

const hyphenGap = 3;
function separation(a: Item, b: Item): number {
  return a.right + b.left + 0.6 * s;
}
function lyricSeparation(a: Item, b: Item, measureText: MeasureText, serif: string): number {
  const hyphen = ['begin', 'middle'].includes(a.event.lyrics[0]?.syllabic ?? '');
  return a.lyricWidth / 2 + b.lyricWidth / 2 + (hyphen ? measureText('-', cueLyricSize, serif) + 2 * hyphenGap : 4);
}
const edgeLeft = (it: Item): number => Math.max(it.left + 0.8 * s, it.lyricWidth / 2 + 1);
const edgeRight = (it: Item): number => Math.max(it.right + 0.8 * s, it.lyricWidth / 2 + 1);

export interface CueMeasureInput {
  cue: CueMeasure; duration: Rational; meter: { numerator: number; denominator: number }; clef?: CueClef;
}
/** Minimum horizontal room one cue measure needs between its barlines. */
export function cueMeasureWidth(input: CueMeasureInput, beatUnit: number, measureText: MeasureText, serif: string): number {
  // Pack the events as tightly as their noteheads and lyrics allow.
  const items = measureItems(input.cue, input.duration, input.meter, beatUnit, measureText, serif, input.clef);
  const at: number[] = [];
  let lastLyric = -1;
  for (let i = 0; i < items.length; i++) {
    at[i] = i === 0 ? edgeLeft(items[0]) : at[i - 1] + separation(items[i - 1], items[i]);
    if (items[i].event.lyrics.length) {
      if (lastLyric >= 0) at[i] = Math.max(at[i], at[lastLyric] + lyricSeparation(items[lastLyric], items[i], measureText, serif));
      lastLyric = i;
    }
  }
  return at.at(-1)! + edgeRight(items.at(-1)!);
}

/** Vertical room a set of cues needs above the ACN staff, and where their parts sit. */
export function cueVerticalMetrics(cues: Cue[]): { lift: number; below: number; above: number } {
  let low = 0, high = 8;
  for (const cue of cues) for (const cm of cue.measures) for (const e of cm.events) {
    if (e.kind !== 'note') continue;
    const positions = pitchesOf(e).map(p => headPos(p, cue.clef));
    const lo = Math.min(...positions), hi = Math.max(...positions), up = lo + hi < 8;
    low = Math.min(low, lo - 1.2, up ? 0 : lo - 7);
    high = Math.max(high, hi + 1.2, up ? hi + 7 : 0);
  }
  const below = Math.max(-low * s / 2, 1.5 * s) + 2;
  const above = Math.max((high - 8) * s / 2, (trebleBounds[3] - 1000) * g) + 3 + cueLabelSize;
  return { lift: cueGapBelow + cueLyricSize + below + 4 * s + above, below, above };
}

export interface CueRunMeasure {
  cue: CueMeasure; duration: Rational; meter: { numerator: number; denominator: number };
  left: number; right: number; endBarline: string;
  /** Print the traditional time signature (staves without an ACN staff below). */
  showMeter?: boolean;
  /** x of an ACN beat (measured from the start of the measure) in this measure. */
  beatX: (beat: number) => number;
}
export interface CueRun {
  cue: Cue; measures: CueRunMeasure[];
  /** Whether this stave shows its clef: the score's first cue stave, and any whose clef differs from the cue stave before it. */
  clef: boolean;
  /** y of the ACN staff's top line; the cue sits above it. */
  staffTop: number;
  /** The first word starts at or right of this x, clear of the ACN measure number below the cue. */
  clearLeft?: number;
}

/** Draw one cue run (consecutive cue measures on one system). */
export function cueRunShapes(run: CueRun, beatUnit: number, measureText: MeasureText, serif: string, below: number, label: boolean): Shape[] {
  const shapes: Shape[] = [];
  const bottom = run.staffTop - cueGapBelow - cueLyricSize - below;
  const yPos = (pos: number): number => bottom - pos * s / 2;
  const x1 = run.measures.at(-1)!.right, start = run.measures[0].left, x0 = start - cuePrefixWidth(run.clef, run.cue.clef);
  for (let k = 0; k < 5; k++) shapes.push({ kind: 'line', x1: x0, y1: yPos(2 * k), x2: x1, y2: yPos(2 * k), color: cueColor, width: lineWidth, role: 'cue-staff' });
  shapes.push({ kind: 'line', x1: x0, y1: yPos(0), x2: x0, y2: yPos(8), color: cueColor, width: barWidth, role: 'cue-barline' });
  for (const m of run.measures) {
    const bar = (x: number, w = barWidth): void => { shapes.push({ kind: 'line', x1: x, y1: yPos(0), x2: x, y2: yPos(8), color: cueColor, width: w, role: 'cue-barline' }); };
    if (m.endBarline === 'double') { bar(m.right - 1.6); bar(m.right); }
    else if (m.endBarline === 'end') { bar(m.right - 2.4); bar(m.right - 0.8, 1.6); }
    else bar(m.right);
  }
  if (run.clef) shapes.push({ kind: 'path', d: placeGlyph(clefGlyphs[run.cue.clef].d, x0 + 0.3 * s - clefBounds[run.cue.clef][0] * g, bottom, g), fill: cueColor, role: 'cue-clef' });
  if (label) shapes.push({ kind: 'text', text: run.cue.name, x: x0, y: yPos(8) - (trebleBounds[3] - 1000) * g - 3 - cueLabelSize / 2,
    size: cueLabelSize, italic: true, fontFamily: serif, anchor: 'start', fill: cueColor, role: 'cue-label' });

  // Horizontal placement: each event starts at its ACN beat position, then is
  // pushed apart just enough to keep noteheads, accidentals, and lyrics clear.
  const all: Item[] = [];
  const measureOf = new Map<Item, CueRunMeasure>();
  for (const m of run.measures) {
    const items = measureItems(m.cue, m.duration, m.meter, beatUnit, measureText, serif, run.cue.clef);
    const content = m.left + (m.showMeter ? meterRoom(m.meter, measureText, serif) : 0);
    if (m.showMeter) for (const [n, pos] of [[m.meter.numerator, 6], [m.meter.denominator, 2]]) {
      shapes.push({ kind: 'text', text: String(n), x: m.left + 0.6 * s + meterWidth(m.meter, measureText, serif) / 2, y: yPos(pos), size: meterSize, bold: true,
        fontFamily: serif, anchor: 'middle', fill: cueColor, role: 'cue-meter' });
    }
    for (const it of items) {
      it.x = it.value === 'measure' ? (content + m.right) / 2 : m.beatX(it.beat);
      measureOf.set(it, m);
    }
    const lo = content + edgeLeft(items[0]), hi = m.right - edgeRight(items.at(-1)!);
    const lyricItems = items.filter(it => it.event.lyrics.length);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (i === 0) it.x = Math.max(it.x, lo);
      else it.x = Math.max(it.x, items[i - 1].x + separation(items[i - 1], it));
      // The run's first word, and its note, step right of the measure number.
      if (run.clearLeft !== undefined && m === run.measures[0] && it === lyricItems[0])
        it.x = Math.max(it.x, run.clearLeft + it.lyricWidth / 2);
      const li = lyricItems.indexOf(it);
      if (li > 0) it.x = Math.max(it.x, lyricItems[li - 1].x + lyricSeparation(lyricItems[li - 1], it, measureText, serif));
    }
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (i === items.length - 1) it.x = Math.min(it.x, hi);
      else it.x = Math.min(it.x, items[i + 1].x - separation(it, items[i + 1]));
      const li = lyricItems.indexOf(it);
      if (li >= 0 && li < lyricItems.length - 1) it.x = Math.min(it.x, lyricItems[li + 1].x - lyricSeparation(it, lyricItems[li + 1], measureText, serif));
    }
    if (items[0].value === 'measure') items[0].x = (content + m.right) / 2;
    drawMeasure(items, shapes, yPos);
    all.push(...items);
  }
  drawSpans(run, all, shapes, yPos, start - 2, x1);
  const here = new Set(all.map(it => it.event.id));
  const leaving = new Set(run.cue.spans.filter(span => here.has(span.from) && !here.has(span.to)).map(span => span.from));
  drawLyrics(all, shapes, bottom + below + cueLyricSize / 2 + 1, measureText, serif, x1, leaving);
  return shapes;
}

function drawMeasure(items: Item[], shapes: Shape[], yPos: (pos: number) => number): void {
  const stemTips = new Map<Item, number>();
  // Beams first, so their stems can reach them.
  for (const beam of beamsOf(items)) {
    const up = beam[0].stemUp, dir = up ? -1 : 1;
    const stemX = (it: Item): number => up ? it.x + headWidth / 2 - stemWidth / 2 : it.x - headWidth / 2 + stemWidth / 2;
    const first = beam[0], last = beam.at(-1)!;
    const fx = stemX(first), lx = stemX(last);
    let fy = yPos(first.pos) + dir * 3.5 * s, ly = yPos(last.pos) + dir * 3.5 * s;
    const slope = Math.max(-0.2, Math.min(0.2, (ly - fy) / Math.max(lx - fx, 1)));
    ly = fy + slope * (lx - fx);
    const at = (x: number): number => fy + slope * (x - fx);
    let shift = 0;
    for (const it of beam) {
      const need = yPos(it.pos) + dir * 3 * s;
      shift = up ? Math.min(shift, need - at(stemX(it))) : Math.max(shift, need - at(stemX(it)));
    }
    fy += shift; ly += shift;
    const thickness = 0.5 * s, gap = 0.75 * s;
    const beamPath = (xa: number, xb: number, level: number): string => {
      const ya = at(xa) + shift - dir * level * gap, yb = at(xb) + shift - dir * level * gap;
      const t = -dir * thickness;
      return `M ${xa} ${ya} L ${xb} ${yb} L ${xb} ${yb - t} L ${xa} ${ya - t} Z`;
    };
    shapes.push({ kind: 'path', d: beamPath(fx - stemWidth / 2, lx + stemWidth / 2, 0), fill: cueColor, role: 'cue-beam' });
    for (let i = 0; i < beam.length; i++) {
      const it = beam[i];
      if (it.value !== 'sixteenth') continue;
      const next = beam[i + 1], previous = beam[i - 1];
      if (next?.value === 'sixteenth') shapes.push({ kind: 'path', d: beamPath(stemX(it) - stemWidth / 2, stemX(next) + stemWidth / 2, 1), fill: cueColor, role: 'cue-beam' });
      else if (previous?.value !== 'sixteenth') {
        const toward = previous ? -1 : 1, x = stemX(it);
        const [a, b] = toward < 0 ? [x - s, x + stemWidth / 2] : [x - stemWidth / 2, x + s];
        shapes.push({ kind: 'path', d: beamPath(a, b, 1), fill: cueColor, role: 'cue-beam' });
      }
    }
    for (const it of beam) stemTips.set(it, at(stemX(it)) + shift);
  }
  for (const it of items) {
    if (it.event.kind === 'rest') { drawRest(it, shapes, yPos); continue; }
    const hw = it.value === 'whole' ? wholeWidth : headWidth, across = hw - stemWidth;
    const lo = it.heads[0].pos, hi = it.heads.at(-1)!.pos;
    const leftShift = it.heads.some(h => h.side < 0) ? across : 0, rightShift = it.heads.some(h => h.side > 0) ? across : 0;
    // Ledger lines below and above the staff, under every head.
    const lx0 = it.x - hw / 2 - leftShift - 0.35 * s, lx1 = it.x + hw / 2 + rightShift + 0.35 * s;
    for (let k = -2; k >= lo; k -= 2) shapes.push({ kind: 'line', x1: lx0, y1: yPos(k), x2: lx1, y2: yPos(k), color: cueColor, width: lineWidth, role: 'cue-ledger' });
    for (let k = 10; k <= hi; k += 2) shapes.push({ kind: 'line', x1: lx0, y1: yPos(k), x2: lx1, y2: yPos(k), color: cueColor, width: lineWidth, role: 'cue-ledger' });
    const head = it.value === 'whole' ? cueGlyphs.wholeHead : it.value === 'half' ? cueGlyphs.voidHead : cueGlyphs.blackHead;
    const centerY = (head.bounds[1] + head.bounds[3]) / 2;
    const columnWidths: number[] = [];
    for (const h of it.heads) if (h.accidental) columnWidths[h.accidentalColumn] = Math.max(columnWidths[h.accidentalColumn] ?? 0, accidentalWidth(h.accidental) + 0.25 * s);
    for (const h of it.heads) {
      const y = yPos(h.pos), hx = it.x + h.side * across;
      shapes.push({ kind: 'path', d: placeGlyph(head.d, hx - hw / 2 - head.bounds[0] * g, y + centerY * g, g), fill: cueColor, role: 'cue-note', eventId: it.event.id });
      if (h.accidental) {
        const a = h.accidental, w = accidentalWidth(a);
        const right = it.x - hw / 2 - leftShift - 0.25 * s - columnWidths.slice(0, h.accidentalColumn).reduce((sum, c) => sum + (c ?? 0), 0);
        shapes.push({ kind: 'path', d: placeGlyph(cueGlyphs[a].d, right - w - cueGlyphs[a].bounds[0] * accidentalScale, y + accidentalAnchor[a] * accidentalScale, accidentalScale), fill: cueColor, role: 'cue-accidental' });
      }
      if (it.dotted) shapes.push({ kind: 'ellipse', x: it.x + hw / 2 + rightShift + 0.55 * s, y: h.pos % 2 === 0 ? y - s / 2 : y, rx: 0.22 * s, ry: 0.22 * s, fill: cueColor, stroke: 'none', role: 'cue-dot' });
    }
    const y = yPos(it.stemUp ? lo : hi);
    if (it.value === 'whole') continue;
    const up = it.stemUp, stemX = up ? it.x + headWidth / 2 - stemWidth / 2 : it.x - headWidth / 2 + stemWidth / 2;
    // Stems reach at least the middle line from notes far outside the staff.
    const tipY = yPos(it.pos);
    const tip = stemTips.get(it) ?? (up ? Math.min(tipY - 3.5 * s, yPos(4)) : Math.max(tipY + 3.5 * s, yPos(4)));
    it.stemTip = stemTips.has(it) ? tip - (up ? 1 : -1) * 0.5 * s : tip;
    shapes.push({ kind: 'line', x1: stemX, y1: y + (up ? -0.15 : 0.15) * s, x2: stemX, y2: tip, color: cueColor, width: stemWidth, role: 'cue-stem' });
    if (!it.beamed && (it.value === 'eighth' || it.value === 'sixteenth')) {
      const flag = it.value === 'eighth' ? cueGlyphs.flag8 : cueGlyphs.flag16;
      const left = stemX - stemWidth / 2;
      shapes.push({ kind: 'path', d: up ? placeGlyph(flag.d, left, tip + flag.bounds[3] * g, g) : placeGlyph(flag.d, left, tip - flag.bounds[3] * g, g, true), fill: cueColor, role: 'cue-flag' });
    }
  }
}

function drawRest(it: Item, shapes: Shape[], yPos: (pos: number) => number): void {
  const mid = yPos(4);
  if (it.value === 'measure' || it.value === 'whole') {
    shapes.push({ kind: 'rect', x: it.x - 0.6 * s, y: yPos(6), width: 1.2 * s, height: 0.5 * s, fill: cueColor, role: 'cue-rest' });
  } else if (it.value === 'half') {
    shapes.push({ kind: 'rect', x: it.x - 0.6 * s, y: mid - 0.5 * s, width: 1.2 * s, height: 0.5 * s, fill: cueColor, role: 'cue-rest' });
  } else {
    const glyph = it.value === 'quarter' ? cueGlyphs.quarterRest : it.value === 'eighth' ? cueGlyphs.eighthRest : cueGlyphs.sixteenthRest;
    const w = (glyph.bounds[2] - glyph.bounds[0]) * g, cy = (glyph.bounds[1] + glyph.bounds[3]) / 2;
    shapes.push({ kind: 'path', d: placeGlyph(glyph.d, it.x - w / 2 - glyph.bounds[0] * g, mid + cy * g, g), fill: cueColor, role: 'cue-rest' });
  }
  if (it.dotted) shapes.push({ kind: 'ellipse', x: it.x + it.left + 0.5 * s, y: yPos(5), rx: 0.22 * s, ry: 0.22 * s, fill: cueColor, stroke: 'none', role: 'cue-dot' });
}

/** Ties and slurs as thin crescents; a span leaving this run runs to its edge. */
function drawSpans(run: CueRun, items: Item[], shapes: Shape[], yPos: (pos: number) => number, left: number, right: number): void {
  const byId = new Map(items.map(it => [it.event.id, it]));
  for (const span of run.cue.spans) {
    const a = byId.get(span.from), b = byId.get(span.to);
    if (!a && !b) continue;
    const events = run.cue.measures.flatMap(m => m.events.map(e => e.id));
    const ia = events.indexOf(span.from), ib = events.indexOf(span.to);
    // Skip spans that pass entirely through this run without an endpoint in it.
    const anchor = a ?? b!, ends = [a, b].filter((it): it is Item => !!it);
    const top = (it: Item): number => it.heads.at(-1)!.pos, bottom = (it: Item): number => it.heads[0].pos;
    // A tie joins each pitch held from one chord into the next; a slur joins the outer notes.
    const strands: { pos: number; above: boolean }[] = [];
    if (span.kind === 'tie') {
      const held = anchor.heads.map(h => h.pos).filter(pos => ends.every(it => it.heads.some(h => h.pos === pos)));
      // Ties curve away from the stem; in a chord, the upper half curve up and the lower half down.
      held.forEach((pos, i) => strands.push({ pos, above: held.length === 1 && anchor.heads.length === 1 ? !anchor.stemUp : i >= held.length / 2 }));
    } else {
      // Slurs go above unless every end has its stem up.
      const above = !ends.every(it => it.stemUp);
      strands.push({ pos: NaN, above });
    }
    for (const { pos, above } of strands) {
      const dir = above ? -1 : 1;
      const at = (it: Item): number => span.kind === 'tie' ? pos : above ? top(it) : bottom(it);
      const xa = a ? a.x + (span.kind === 'tie' ? headWidth / 2 + 0.15 * s : 0) : left;
      const xb = b ? b.x - (span.kind === 'tie' ? headWidth / 2 + 0.15 * s : 0) : right;
      const offset = span.kind === 'tie' ? 0.7 * s : 1.3 * s;
      let ya = yPos(at(a ?? b!)) + dir * offset, yb = yPos(at(b ?? a!)) + dir * offset;
      if (span.kind === 'slur' && a && b && a.stemUp === above) ya += dir * 2.5 * s;
      if (span.kind === 'slur' && a && b && b.stemUp === above) yb += dir * 2.5 * s;
      let height = Math.min(0.5 * s + 0.06 * (xb - xa), 2 * s);
      // Clear the notes in between.
      for (const it of items) {
        const ii = events.indexOf(it.event.id);
        if (ii <= ia || ii >= ib || it.event.kind !== 'note') continue;
        const t = (it.x - xa) / Math.max(xb - xa, 1);
        const chord = ya + (yb - ya) * t;
        // A stem on the arc's side reaches its tip (or beam); otherwise clear the head.
        const head = yPos(above ? top(it) : bottom(it));
        const extreme = it.stemUp === above ? (it.stemTip ?? head + dir * 3.5 * s) + dir * 0.3 * s : head + dir * 1.0 * s;
        // A quadratic arc rises 4·h·t(1−t) above its chord at fraction t.
        const needed = dir < 0 ? chord - extreme : extreme - chord;
        if (needed > 0) height = Math.max(height, needed / (4 * t * (1 - t)) + 0.3 * s);
      }
      const cx = (xa + xb) / 2, cy = (ya + yb) / 2 + dir * 2 * height, thick = 0.22 * s;
      shapes.push({ kind: 'path', d: `M ${xa} ${ya} Q ${cx} ${cy} ${xb} ${yb} Q ${cx} ${cy - dir * thick * 2} ${xa} ${ya} Z`, fill: cueColor, role: span.kind === 'tie' ? 'cue-tie' : 'cue-slur' });
    }
  }
}

/** Lyrics centered under their notes, with hyphens and extender lines. */
function drawLyrics(items: Item[], shapes: Shape[], y: number, measureText: MeasureText, serif: string, right: number, leaving: Set<string>): void {
  const hyphen = measureText('-', cueLyricSize, serif);
  for (let i = 0; i < items.length; i++) {
    const it = items[i], lyric = it.event.lyrics[0];
    if (!lyric) continue;
    shapes.push({ kind: 'text', text: lyric.text, x: it.x, y, size: cueLyricSize, italic: true, fontFamily: serif, anchor: 'middle', fill: cueColor, role: 'cue-lyric', eventId: it.event.id });
    const textRight = it.x + it.lyricWidth / 2;
    let j = i + 1;
    while (j < items.length && items[j].event.kind === 'note' && !items[j].event.lyrics.length) j++;
    const next = items[j]?.event.lyrics.length ? items[j] : undefined;
    if (['begin', 'middle'].includes(lyric.syllabic)) {
      const nextLeft = next ? next.x - next.lyricWidth / 2 : Math.min(right, textRight + hyphen + 2 * hyphenGap);
      const hx = (textRight + nextLeft) / 2;
      shapes.push({ kind: 'text', text: '-', x: hx, y, size: cueLyricSize, italic: true, fontFamily: serif, anchor: 'middle', fill: cueColor, role: 'cue-lyric-hyphen' });
    } else if (j > i + 1 || (j === items.length && leaving.has(items[j - 1].event.id))) {
      // A held or melismatic syllable: underline to the end of its last note,
      // or to the end of the staff when a tie or slur continues on the next system.
      const end = j === items.length && leaving.has(items[j - 1].event.id) ? right : items[j - 1].x + headWidth / 2;
      if (end - textRight > 3) shapes.push({ kind: 'line', x1: textRight + 1, y1: y + cueLyricSize * 0.4, x2: end, y2: y + cueLyricSize * 0.4, color: cueColor, width: 0.5, role: 'cue-lyric-extension' });
    }
  }
}

/** Usual room per quarter note, and for a whole-measure rest, in a stave standing alone. */
const aloneQuarter = 14, aloneRest = 60;
export interface AloneMeasure { number: number; cue: Cue; measure: CueMeasure; duration: Rational; meter: { numerator: number; denominator: number }; endBarline: string }
/**
 * Break measures of another part, shown without an ACN staff, into balanced
 * full-width lines. Returns runs placed from `left` to `right`; the caller sets
 * each run's staffTop. Time signatures are printed wherever the meter changes.
 */
export function aloneRuns(list: AloneMeasure[], left: number, right: number, beatUnit: number, measureText: MeasureText, serif: string): { number: number; run: CueRun }[] {
  const same = (a: AloneMeasure, b: AloneMeasure): boolean => a.meter.numerator === b.meter.numerator && a.meter.denominator === b.meter.denominator;
  const shown = list.map((m, i) => i === 0 || !same(m, list[i - 1]));
  const natural = list.map((m, i) => {
    const room = shown[i] ? meterRoom(m.meter, measureText, serif) : 0;
    const rest = m.measure.events.length === 1 && m.measure.events[0].kind === 'rest';
    return room + Math.max(cueMeasureWidth({ cue: m.measure, duration: m.duration, meter: m.meter, clef: m.cue.clef }, beatUnit, measureText, serif),
      rest ? aloneRest : value(m.duration) * 4 * aloneQuarter);
  });
  // A line shows its clef when it is the first or its clef differs from the line before.
  const clefAt = (from: number): boolean => from === 0 || list[from].cue.clef !== list[from - 1].cue.clef;
  const prefix = (from: number): number => cuePrefixWidth(clefAt(from), list[from].cue.clef);
  const space = (from: number): number => right - left - prefix(from);
  // Fewest lines first, then the most even fill: best[i] covers measures i onward.
  const best: { lines: number; cost: number; end: number }[] = [];
  best[list.length] = { lines: 0, cost: 0, end: list.length };
  for (let i = list.length - 1; i >= 0; i--) {
    let total = 0;
    for (let j = i; j < list.length; j++) {
      // A line shows one part only.
      if (list[j].cue !== list[i].cue) break;
      total += natural[j];
      if (j > i && total > space(i)) break;
      const rest = best[j + 1], slack = 1 - total / space(i);
      const option = { lines: rest.lines + 1, cost: rest.cost + slack * slack, end: j + 1 };
      if (!best[i] || option.lines < best[i].lines || (option.lines === best[i].lines && option.cost < best[i].cost)) best[i] = option;
    }
  }
  const runs: { number: number; run: CueRun }[] = [];
  for (let i = 0; i < list.length; i = best[i].end) {
    const total = natural.slice(i, best[i].end).reduce((sum, w) => sum + w, 0);
    if (total > space(i) + 0.01) throw new Error(`Measure ${list[i].number}: the other part does not fit across the page.`);
    let x = left + prefix(i);
    const measures = list.slice(i, best[i].end).map((m, k): CueRunMeasure => {
      const width = natural[i + k] * space(i) / total, from = x + (shown[i + k] ? meterRoom(m.meter, measureText, serif) : 0) + 1.6 * s, to = x + width;
      const beats = value(m.duration) / beatUnit;
      x = to;
      return { cue: m.measure, duration: m.duration, meter: m.meter, left: to - width, right: to, endBarline: m.endBarline, showMeter: shown[i + k],
        beatX: beat => from + (to - from) * beat / beats };
    });
    runs.push({ number: list[i].number, run: { cue: list[i].cue, measures, clef: clefAt(i), staffTop: 0 } });
  }
  return runs;
}
