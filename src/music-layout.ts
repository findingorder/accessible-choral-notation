import { noteColor } from './pitch.js';
import { weightedFamily } from './font-families.js';
import { layoutBlankPage, type PageScene, type Shape, type SystemPlan } from './layout.js';
import type { LayoutSettings } from './settings.js';
import type { AcnScore, Cue, CueMeasure, Direction, Rational, ScoreEvent, ScoreMeasure, ScorePosition, ScoreSpan } from './score.js';
import { parseScore } from './score-reader.js';
import { aloneRuns, cueMeasureWidth, cuePrefixWidth, cueRunShapes, cueVerticalMetrics, type CueRun } from './cue-layout.js';
import type { MeasureText } from './text-metrics.js';

type Edge = 'left' | 'right' | 'up';
interface Dot { beat: number; half: boolean; edge?: Edge; x: number }
interface EventLayout {
  event: ScoreEvent; measure: MeasureLayout; pitch: number; group: number;
  gap: number; width: number; trailingSpace: number; x: number; dots: Dot[];
  /** Beats of an opening whole-measure rest drawn as one dot with a "× n" count. */
  condensed?: number;
  /** Number of measures drawn as one traditional multi-measure rest. */
  multiRest?: number;
}
interface MeasureLayout {
  source: ScoreMeasure; events: EventLayout[]; minWidth: number; x: number; width: number;
  system: SystemLayout; lyricOffset: number; startPadding: number; endPadding: number; contentWidth: number;
}
interface SystemLayout { page: number; row: number; top: number; left: number; right: number; measures: MeasureLayout[];
  /** Vertical scale of the ACN staff: 1, or compactRestStaffScale for an all-rest staff under a cue. */
  scale: number;
  /** Extra room between the ACN staff and its cue stave for the singer's own text directions. */
  cueTextRoom: number }
interface LyricSpan { first: EventLayout; events: EventLayout[]; lyricOffset: number; /** Height required by its own notes, before word alignment. */ natural?: number }

const value = (r: Rational): number => r.numerator / r.denominator;
const line = (x1: number, y1: number, x2: number, y2: number, color = '#000000', width = 1, role?: string): Shape =>
  ({ kind: 'line', x1, y1, x2, y2, color, width, role });
const circle = (x: number, y: number, radius: number, fill: string, role: string, eventId?: string): Shape =>
  ({ kind: 'ellipse', x, y, rx: radius, ry: radius, fill, stroke: 'none', role, eventId });

/** Round true ends; square ends indicate a capsule continuing on another system. */
function capsule(left: number, right: number, y: number, height: number, openLeft: boolean, openRight: boolean): string {
  const r = height / 2, top = y - r, bottom = y + r;
  return `M ${left + (openLeft ? 0 : r)} ${top} H ${right - (openRight ? 0 : r)} ` +
    (openRight ? `V ${bottom} ` : `A ${r} ${r} 0 0 1 ${right - r} ${bottom} `) +
    `H ${left + (openLeft ? 0 : r)} ` + (openLeft ? `V ${top} ` : `A ${r} ${r} 0 0 1 ${left + r} ${top} `) + 'Z';
}
function halfDot(x: number, y: number, r: number, edge: Edge): string {
  if (edge === 'up') return `M ${x - r} ${y} A ${r} ${r} 0 0 0 ${x + r} ${y} Z`;
  return `M ${x} ${y - r} A ${r} ${r} 0 0 ${edge === 'left' ? 1 : 0} ${x} ${y + r} Z`;
}

interface VoicePlan { measures: MeasureLayout[]; lyrics: LyricSpan[] }
interface SharedMeasure { positions: Map<number, number>; start: number; end: number; content: number; minimum: number; lyricOffset: number; pitches: { start: number; end: number; pitch: number }[]; /** Every voice rests throughout. */ resting: boolean }
interface LayoutPass { prepare?: (plan: VoicePlan) => void; shared?: SharedMeasure[];
  /** Divisi: measures in which every voice rests, the only ones a multi-measure rest may merge. */
  restingAll?: Set<number>;
  /** Divisi: rests of a lower voice during which the first voice also rests, with that rest's row. They are drawn only by the first voice. */
  sharedRests?: Map<string, number>;
  /** Divisi: rests of the first voice that a lower voice's connector leads into; each continues the first voice's preceding capsule. */
  joinedRests?: Set<string>; lyricOffsets?: Map<string, number>; lowerSpans?: Set<string>; lowerClearance?: Map<string, number> }
/** Room between the last other-part stave standing alone and the first ACN staff. */
const aloneStaffGap = 28;
/** Fewer measures of rest than this stay as individual condensed measures (O Holy Night mm. 48-49). */
const multiRestMinimum = 3;
/** An ACN staff of only rests beneath a cue stave is drawn at this fraction of its height (user, Rutter Gloria mm. 185-192). */
const compactRestStaffScale = 0.5;
/** Accent (>) size and its gap above the capsule; provisional (Rutter Gloria m. 219). */
const accentWidth = 9, accentHeight = 6, accentGap = 3;
/** Staccato dot radius and the room it takes above a capsule (provisional). */
const staccatoRadius = 2.5, staccatoGap = 4.5, staccatoRoom = staccatoGap + 2 * staccatoRadius;
/** Tenuto line length and thickness (provisional, a little larger than print). */
const tenutoLength = 12, tenutoThickness = 1.8;
/** A tenuto's center sits as high above the capsule as a staccato dot's center (user, Go Where I Send Thee m. 48). */
const tenutoCenter = staccatoGap + staccatoRadius, tenutoRoom = tenutoCenter + tenutoThickness / 2;
/** A fall's wavy line: gap below the capsule, total descent, wave amplitude, stroke (provisional). */
const fallGap = 2, fallDrop = 14, fallAmplitude = 1.8, fallStroke = 1.3;
/** Room a fall takes below its capsule, which its lyric clears by 3 units. */
const fallRoom = fallGap + fallDrop + fallAmplitude + fallStroke + 3;
/** A filled wavy ribbon from (x0, y0) to (x1, y1): the traditional fall squiggle. */
function wavyLine(x0: number, y0: number, x1: number, y1: number, amplitude: number, stroke: number): string {
  const length = Math.hypot(x1 - x0, y1 - y0), waves = Math.max(2, Math.round(length / 9));
  const ux = (x1 - x0) / length, uy = (y1 - y0) / length, nx = -uy, ny = ux, steps = waves * 12;
  const edge = (offset: number): string[] => Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, w = amplitude * Math.sin(t * waves * 2 * Math.PI) + offset;
    return `${(x0 + ux * length * t + nx * w).toFixed(2)} ${(y0 + uy * length * t + ny * w).toFixed(2)}`;
  });
  const upper = edge(-stroke / 2), lower = edge(stroke / 2).reverse();
  return `M ${upper[0]} L ${[...upper.slice(1), ...lower].join(' L ')} Z`;
}
/** Space between a measure number and a dynamic moved beside it; widened from 2 so the dynamic stands apart (user, Star Carol m. 11'; provisional). */
const numberDynamicGap = 8;
/** Clearance between tempo/expression text and an arc or articulation beneath it (provisional). */
const textArcGap = 2;
/** Connector line stroke width, and its arrowhead's length and half-width (provisional). */
const connectorWidth = 1.2, connectorArrowLength = 6, connectorArrowHalf = 2.5;
/** Unstress cup (˘): width, depth, stroke, and gap above the capsule or the mark below it (provisional, about a tenuto's width). */
const unstressWidth = 12, unstressDepth = 5, unstressStroke = 1.6, unstressGap = 3.5, unstressRoom = unstressGap + unstressDepth + unstressStroke / 2;
/** Height that a note's articulations (staccato, tenuto, unstress, then accent, upward) add above its capsule. */
const articulationHeight = (e: ScoreEvent): number => (e.staccato ? staccatoRoom : 0) + (e.tenuto ? tenutoRoom : 0) + (e.unstress ? unstressRoom : 0) + (e.accent ? accentGap + accentHeight : 0);
/** Clear horizontal space between adjoining paired hairpins. */
const hairpinPairGap = 10;
/** The 12-unit hairpin backing may overlap an arc this much; the wedge (at most ±4) still clears it. */
/** Clearance between a hairpin's wedge lines and an arc below it. */
const hairpinArcGap = 2;
/** Steepest average descent from a slur apex to an end, so the bend stays gentle. */
const apexArcMaxSlope = 0.12;
/** A syllable more than this many semitones above its word's lowest one
 * leaves the shared word baseline and sits at its own height (No Small
 * Wonder m22 "won-der" E3-C4, mm36/38 B3-G3). Exactly this far above also
 * splits when reached by a leap of at least this much between neighboring
 * syllables (Star Carol m6 "Beth-lee-hem" G3 G3 E3), but not stepwise
 * (Tallis 18-19 "for-ev-er" A3 B3 C4). Provisional: a minor third. */
const lyricWordSplitSemitones = 3;
/** Shared baselines for a word's syllables, given each one's required offset.
 * Syllables far above the lowest share their own (higher) baseline instead. */
function wordBaselines(offsets: number[], semitoneStep: number): number[] {
  const low = Math.max(...offsets), limit = lyricWordSplitSemitones * semitoneStep, eps = 1e-6;
  // Runs of neighboring syllables joined by steps smaller than the limit.
  const run: number[] = [];
  offsets.forEach((o, i) => run.push(i && Math.abs(o - offsets[i - 1]) < limit - eps ? run[i - 1] : i));
  const lowRuns = new Set(offsets.flatMap((o, i) => o === low ? [run[i]] : []));
  const rises = offsets.map((o, i) => low - o > limit + eps || (low - o > limit - eps && !lowRuns.has(run[i])));
  // Raised syllables enclosed by lower ones on both sides, touching neither
  // end of the word, stay on the shared baseline (user, Bogoroditse Devo
  // m. 20 "RAH-du-i-sya": "i" on E4 between C4 and D4 stays level with "du").
  for (let a = 0; a < rises.length; a++) {
    if (!rises[a]) continue;
    let b = a;
    while (b + 1 < rises.length && rises[b + 1]) b++;
    if (a > 0 && b < rises.length - 1) rises.fill(false, a, b + 1);
    a = b;
  }
  const high = offsets.filter((_, i) => rises[i]);
  const highBaseline = high.length ? Math.max(...high) : low;
  return offsets.map((_, i) => rises[i] ? highBaseline : low);
}
const rehearsalBoxSize = 24, rehearsalBoxLift = 4, hyphenClearance = 5;
/** A measure that must begin a system: an explicit break or a new section. */
const startsSystem = (m: { newSystem?: boolean; section?: string }): boolean => !!m.newSystem || m.section !== undefined;
/** Room above a system for a section title, and the title's size. */
const sectionRoom = 34, sectionTitleSize = 18;
/** Half the gap between two arcs meeting over a shared note. */
const chainGap = 3;
/** Room for one row of the singer's text directions beneath a cue stave. */
const cueTextRow = 20;
/** Dot spacing inside metronome capsules, a little tighter than beat spacing. */
const metronomeDotStep = 14;
/** Opening rest capsules are a little taller to hold their "× n" count. */
const condensedLift = 4, condensedLabelGap = 4;
/** Extra room inside each end of a condensed rest capsule, and around it in its measure. */
const condensedCapsulePad = 4, condensedMeasurePad = 4;
/** Multi-measure rest: bar length and thickness, end-stroke height, count size. */
const multiRestLength = 60, multiRestCountSize = 20;
/** How far below their minimum widths a staff's measures may be squeezed to avoid a lone measure before a forced break. */
const maxSqueeze = 0.1;
/** How far below its minimum width a whole-measure rest is squeezed first when a staff must be squeezed. */
const restSqueeze = 0.2;
/** A+3: the middle row of the C3-G+4 pitch map. */
const multiRestPitch = 58;
/** A page before the last with at most this many staves spreads them down the
 * page, keeping this much extra room above the bottom margin. */
const sparsePageBottom = 48;
/** Extra room between a rehearsal box and the cue stave beneath it (user, Rutter Gloria [5], [9], [10]). */
const cueRehearsalLift = 6;
/** How far a hairpin rises to stay level with a higher dynamic at its end. */
const hairpinLiftLimit = 12;
const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : Math.abs(a);
const addRational = (a: Rational, b: Rational): Rational => {
  const numerator = a.numerator * b.denominator + b.numerator * a.denominator, denominator = a.denominator * b.denominator;
  const d = gcd(numerator, denominator);
  return { numerator: numerator / d, denominator: denominator / d };
};
/** Directions drawn as text on the shared direction row, rehearsal letters first.
 * Tempo words ("Brightly") are drawn even when the mark also has a metronome;
 * text that only restates the metronome ("Quarter note = 83") is not. */
const tempoWord = (d: Direction): boolean => d.kind === 'tempo' && !!d.text.trim() && !(d.metronome && d.text.includes('='));
const directionTextRow = (directions: Direction[]): Direction[] => [
  ...directions.filter(d => d.kind === 'rehearsal'),
  ...directions.filter(d => tempoWord(d) || d.kind === 'expression'),
];
/** An opening tempo word with a metronome is printed above it, over the page-1 pitch index. */
const aboveIndex = (d: Direction, first: boolean, indexed: boolean): boolean =>
  first && indexed && !!d.metronome && tempoWord(d) && d.onset.numerator === 0;
const lyricKey = (e: EventLayout): string => `${e.measure.source.number}:${value(e.event.onset)}:${JSON.stringify(e.event.lyrics)}`;

/**
 * A rehearsal letter keeps its measure-start position but rises above any
 * dynamic, hairpin, or fermata backing raised into its row (Bogoroditse
 * Devo m. 9: the pp ending a diminuendo sits where box B would be).
 * A box lowered under a pitch index steps right past it instead (user,
 * Rutter Gloria m. 227: [11] beside ff).
 */
function clearRehearsalBoxes(shapes: Shape[]): void {
  type Rect = Extract<Shape, { kind: 'rect' }>;
  const obstacles = shapes.filter((shape): shape is Rect => shape.kind === 'rect' &&
    ['dynamic-background', 'dynamic-modifier-background', 'hairpin-background', 'fermata-background'].includes(shape.role ?? ''));
  for (const frame of shapes.filter((shape): shape is Rect => shape.kind === 'rect' && shape.role === 'rehearsal-box')) {
    const letter = shapes.find((shape): shape is Extract<Shape, { kind: 'text' }> => shape.kind === 'text' && shape.role === 'rehearsal' &&
      Math.abs(shape.x - (frame.x + frame.width / 2)) < 1e-6 && Math.abs(shape.y - (frame.y + frame.height / 2)) < 1e-6);
    for (let moved = true; moved;) {
      moved = false;
      for (const o of obstacles) {
        if (o.x < frame.x + frame.width + 2 && o.x + o.width > frame.x - 2 && o.y < frame.y + frame.height + 2 && o.y + o.height > frame.y - 2) {
          if (frame.lowered) {
            const shift = o.x + o.width + 4 - frame.x;
            frame.x += shift;
            if (letter) letter.x += shift;
          } else {
            const shift = o.y - 4 - (frame.y + frame.height);
            frame.y += shift;
            if (letter) letter.y += shift;
          }
          moved = true;
        }
      }
    }
  }
}

/** Splits "più f" or "sub. p" into a modifier word and the dynamic letters. */
function splitDynamic(text: string): { modifier?: string; letters: string } {
  const match = /^(.*\p{L}.*?)\s+([pmfrsz]+)$/u.exec(text.trim());
  return match ? { modifier: match[1], letters: match[2] } : { letters: text };
}

/**
 * Sets each dynamic modifier word just before its letters, in the same bold
 * italic on the same row, with a white backing. Run again after anything
 * moves the letters.
 */
function attachDynamicModifiers(shapes: Shape[], measureText: MeasureText, font: string): void {
  type Text = Extract<Shape, { kind: 'text' }>; type Rect = Extract<Shape, { kind: 'rect' }>;
  for (const word of shapes.filter((shape): shape is Text => shape.kind === 'text' && shape.role === 'dynamic-modifier')) {
    const letters = shapes.find((shape): shape is Text => shape.kind === 'text' && shape.role === 'dynamic' && shape.dynamicId === word.dynamicId);
    const backing = shapes.find((shape): shape is Rect => shape.kind === 'rect' && shape.role === 'dynamic-modifier-background' && shape.dynamicId === word.dynamicId);
    if (!letters) continue;
    const lettersWidth = measureText(letters.text, letters.size, font, 700), width = measureText(word.text, word.size, font, 700);
    word.x = letters.x - lettersWidth / 2 - 5;
    word.y = letters.y;
    if (backing) Object.assign(backing, { x: word.x - width - 2, y: word.y - word.size / 2 - 2, width: width + 4, height: word.size + 4 });
  }
}

/** Highest point (least y) of a sampled arc edge between x0 and x1. */
function curveTop(curve: { x: number; y: number }[], x0: number, x1: number): number {
  const at = (x: number): number => {
    if (x <= curve[0].x) return curve[0].y;
    if (x >= curve.at(-1)!.x) return curve.at(-1)!.y;
    const i = curve.findIndex(point => point.x >= x), a = curve[i - 1], b = curve[i];
    return b.x === a.x ? Math.min(a.y, b.y) : a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x);
  };
  return Math.min(at(x0), at(x1), ...curve.filter(point => point.x > x0 && point.x < x1).map(point => point.y));
}

/**
 * Smallest vertical room between a hairpin's wedge lines (moved down by
 * shift) and an arc's upper edge, over the x-range they share, with the
 * wedge's lower edge extended by half its opening at each x.
 */
function wedgeArcGap(lines: { x1: number; y1: number; x2: number; y2: number }[], curve: { x: number; y: number }[], shift = 0): number {
  const x0 = Math.max(Math.min(...lines.map(l => l.x1)), curve[0].x), x1 = Math.min(Math.max(...lines.map(l => l.x2)), curve.at(-1)!.x);
  if (x1 < x0) return Infinity;
  let gap = Infinity;
  for (let i = 0; i <= 24; i++) {
    const x = x0 + (x1 - x0) * i / 24;
    const ys = lines.map(l => l.x2 === l.x1 ? Math.max(l.y1, l.y2) : l.y1 + (l.y2 - l.y1) * Math.min(1, Math.max(0, (x - l.x1) / (l.x2 - l.x1))));
    // Clearance grows with the opening: a closed tip may come close, an
    // open end keeps half its opening again (Bogoroditse Devo mm. 12, 16).
    const bottom = Math.max(...ys) + (Math.max(...ys) - Math.min(...ys)) / 2;
    gap = Math.min(gap, curveTop(curve, x, x) - bottom - shift);
  }
  return gap;
}

/** Independent voices use one spacing ruler, then contribute to one scene. */
export function layoutMusic(input: AcnScore, p: LayoutSettings, measureText: MeasureText): PageScene[] {
  const score = parseScore(input);
  if (!score.part.additionalVoices?.length) return layoutVoice(score, p, measureText);
  const voices = [score.part, ...score.part.additionalVoices].map(v => ({
    ...score, part: { ...score.part, ...v, additionalVoices: undefined }
  }));
  const restingAll = new Set(score.part.measures.map(m => m.number).filter(n => voices.every(v => {
    const m = v.part.measures.find(candidate => candidate.number === n)!;
    return m.events.length === 1 && m.events[0].kind === 'rest' && !m.events[0].fermata;
  })));
  // A lower voice's arrow into a rest the first voice shares lands in the
  // continuation of the first voice's capsule: that rest joins the capsule
  // before it (user, Rutter Gloria Finale mm. 168, 176).
  const joinedRests = new Set<string>();
  for (const voice of voices.slice(1)) for (const span of voice.part.spans.filter(s => s.kind === 'connector')) {
    const index = voice.part.measures.findIndex(m => m.events.some(e => e.id === span.to));
    const rest = voice.part.measures[index]?.events.find(e => e.id === span.to);
    if (!rest || rest.kind !== 'rest') continue;
    const upper = voices[0].part.measures[index].events.find(e => value(e.onset) <= value(rest.onset) && value(e.onset) + value(e.duration) > value(rest.onset));
    if (upper?.kind === 'rest') joinedRests.add(upper.id);
  }
  const plans: VoicePlan[] = [];
  for (const voice of voices) layoutVoice(voice, p, measureText, { prepare: plan => plans.push(plan), restingAll, joinedRests });
  // A lower voice resting while the first voice rests shows only the first
  // voice's rest capsule (user, Rutter Gloria Finale mm. 168-169).
  const sharedRests = new Map<string, number>();
  for (const plan of plans.slice(1)) plan.measures.forEach((m, i) => {
    const upper = plans[0].measures[i].events;
    for (const e of m.events) {
      if (e.event.kind !== 'rest') continue;
      const start = value(e.event.onset), end = start + value(e.event.duration);
      const overlapping = upper.filter(u => value(u.event.onset) < end && value(u.event.onset) + value(u.event.duration) > start);
      const covered = overlapping.length && overlapping.every(u => u.event.kind === 'rest') &&
        value(overlapping[0].event.onset) <= start && value(overlapping.at(-1)!.event.onset) + value(overlapping.at(-1)!.event.duration) >= end;
      if (covered) sharedRests.set(e.event.id, overlapping[0].pitch);
    }
  });
  // Each voice contributes minimum distances between consecutive beat anchors.
  // The longest-path solution satisfies every voice without shifting simultaneous notes.
  const shared: SharedMeasure[] = plans[0].measures.map((_, i) => {
    const ms = plans.map(plan => plan.measures[i]);
    const constraints: { from: number; to: number; distance: number }[] = [];
    const times = new Set<number>();
    for (const m of ms) {
      let x = 0;
      const dots: { beat: number; x: number }[] = [];
      for (const e of m.events) {
        x += e.gap;
        const step = (e.width - e.trailingSpace) / Math.max(value(e.event.duration) / value(score.transcription.beatUnit!), 1);
        e.dots.forEach((dot, j) => dots.push({ beat: dot.beat, x: x + j * (e.dots.length === 2 ? Math.min(step, p.beatSpacing) : step) }));
        x += e.width;
      }
      dots.forEach(dot => times.add(dot.beat));
      for (let j = 1; j < dots.length; j++) constraints.push({ from: dots[j - 1].beat, to: dots[j].beat, distance: dots[j].x - dots[j - 1].x });
    }
    const ordered = [...times].sort((a, b) => a - b), positions = new Map<number, number>();
    for (const [j, time] of ordered.entries()) {
      let x = j ? positions.get(ordered[j - 1])! + Math.max(2 * p.dotRadius + 4, (time - ordered[j - 1]) * p.beatSpacing) : 0;
      for (const c of constraints) if (c.to === time) x = Math.max(x, positions.get(c.from)! + c.distance);
      positions.set(time, x);
    }
    const start = Math.max(...ms.map(m => m.startPadding)), end = Math.max(...ms.map(m => m.endPadding));
    const content = positions.get(ordered.at(-1)!)!;
    return { positions, start, end, content, minimum: Math.max(start + content + end, ...ms.map(m => m.minWidth)), lyricOffset: 0, pitches: ms.flatMap(m => m.events.map(e => ({ start: value(e.event.onset), end: value(e.event.onset) + value(e.event.duration), pitch: e.pitch }))), resting: ms.every(m => m.events.every(e => e.event.kind === 'rest')) };
  });
  // Classify by simultaneous sounding pitch, not by voice number or score name.
  const lowerSpans = plans.map((plan, voice) => {
    const flat = plan.measures.flatMap(m => m.events);
    return new Set(voices[voice].part.spans.filter(span => span.kind !== 'connector').filter(span => {
      const from = flat.findIndex(e => e.event.id === span.from), to = flat.findIndex(e => e.event.id === span.to);
      return flat.slice(from, to + 1).some(e => e.event.kind === 'note' && plans.some((other, index) => index !== voice &&
        other.measures[plan.measures.indexOf(e.measure)].events.some(candidate => candidate.event.kind === 'note' && candidate.pitch > e.pitch &&
          value(candidate.event.onset) < value(e.event.onset) + value(e.event.duration) &&
          value(candidate.event.onset) + value(candidate.event.duration) > value(e.event.onset))));
    }).map(span => `${span.kind}:${span.from}:${span.to}`));
  });
  // Align matching syllables below both voices; propagate each word's baseline.
  const lyricOffsets = new Map<string, number>();
  for (const plan of plans) for (const span of plan.lyrics) lyricOffsets.set(lyricKey(span.first), Math.max(lyricOffsets.get(lyricKey(span.first)) ?? 0, span.lyricOffset));
  const alignLyrics = (): void => {
  for (let pass = 0; pass < plans.length + 1; pass++) for (const plan of plans) {
    let word: LyricSpan[] = [];
    const flush = (): void => {
      const baselines = wordBaselines(word.map(span => lyricOffsets.get(lyricKey(span.first))!), p.semitoneStep);
      word.forEach((span, i) => lyricOffsets.set(lyricKey(span.first), baselines[i]));
      word = [];
    };
    for (const span of plan.lyrics) {
      if (['single', 'begin'].includes(span.first.event.lyrics[0].syllabic)) flush();
      word.push(span);
      if (['single', 'end'].includes(span.first.event.lyrics[0].syllabic)) flush();
    }
    flush();
  }
  for (const plan of plans) for (const span of plan.lyrics) for (const e of span.events) {
    const m = shared[plan.measures.indexOf(e.measure)];
    m.lyricOffset = Math.max(m.lyricOffset, lyricOffsets.get(lyricKey(span.first))!);
  }
  };
  alignLyrics();
  // Shared dynamics/hairpins belong above the highest simultaneous voice.
  // Their engraving uses all pitches; coincident marks merge with the scene.
  let rendered: PageScene[][] = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    const lowerClearance = new Map<string, number>();
    rendered = voices.map((voice, index) => layoutVoice(voice, p, measureText, { shared, lyricOffsets, lowerSpans: lowerSpans[index], lowerClearance, restingAll, sharedRests: index ? sharedRests : undefined, joinedRests: index ? undefined : joinedRests }));
    let changed = false;
    for (const [key, offset] of lowerClearance) if (offset > (lyricOffsets.get(key) ?? 0) + 0.01) {
      lyricOffsets.set(key, offset); changed = true;
    }
    if (!changed) break;
    if (attempt === 5) throw new Error('Divisi arc/lyric spacing did not converge.');
    alignLyrics();
  }
  const primary = rendered[0];
  const lyricOwners = new Map<string, number>();
  plans.forEach((plan, i) => plan.lyrics.forEach(span => { if (!lyricOwners.has(lyricKey(span.first))) lyricOwners.set(lyricKey(span.first), i); }));
  const ownedLyrics = plans.map((plan, i) => new Set(plan.lyrics.filter(span => lyricOwners.get(lyricKey(span.first)) === i).map(span => span.first.event.id)));
  const musical = (shape: Shape): boolean => !!shape.role && /^(capsule|sung-|rest-|word-divider|syllable-divider|sustain-divider|breath-(mark|paren)|fermata-|accent|staccato|tenuto|unstress|fall$|slur$|tie$|connector(-arrow)?$|lyric|dynamic|hairpin|crescendo$|diminuendo$|tempo$|expression$|rehearsal(-box)?$)/.test(shape.role);
  for (const [pageIndex, page] of primary.entries()) {
    let all = rendered.flatMap((pages, voice) => pages[pageIndex].shapes.filter(shape =>
      (voice === 0 || musical(shape)) && !(voice > 0 && shape.eventId && sharedRests.has(shape.eventId) && /^(capsule|rest-|multi-rest)/.test(shape.role ?? '')) && (!shape.role?.startsWith('lyric') || !shape.eventId || ownedLyrics[voice].has(shape.eventId))));
    // Merge a shared hairpin as a complete symbol, not as independent lines.
    // Voice-specific arc clearance can place copies at different heights.
    const sharedHairpins = new Map<string, Shape[]>();
    for (const pages of rendered) {
      const groups = new Map<string, Shape[]>();
      for (const shape of pages[pageIndex].shapes) if (shape.hairpinId) {
        if (!groups.has(shape.hairpinId)) groups.set(shape.hairpinId, []);
        groups.get(shape.hairpinId)!.push(shape);
      }
      for (const [id, group] of groups) {
        const top = (items: Shape[]): number => Math.min(...items.filter((shape): shape is Extract<Shape, {kind: 'rect'}> => shape.kind === 'rect').map(shape => shape.y));
        const previous = sharedHairpins.get(id);
        if (!previous || top(group) < top(previous)) sharedHairpins.set(id, group);
      }
    }
    const retainedHairpins = new Set([...sharedHairpins.values()].flat());
    all = all.filter(shape => !shape.hairpinId || retainedHairpins.has(shape));
    // A shared dynamic must clear the arcs of every voice. Reconcile its
    // vertical position before merging identical drawing primitives.
    for (const mark of all) {
      if (mark.kind !== 'text' || mark.role !== 'dynamic') continue;
      const peers = all.filter((shape): shape is Extract<Shape, {kind: 'text'}> =>
        shape.kind === 'text' && shape.role === 'dynamic' && shape.x === mark.x && shape.text === mark.text);
      const highest = Math.min(...peers.map(shape => shape.y));
      for (const peer of peers) {
        const oldY = peer.y;
        for (const box of all) if (box.kind === 'rect' && box.role === 'dynamic-background' &&
            Math.abs(box.x + box.width / 2 - peer.x) < 1e-6 && Math.abs(box.y + box.height / 2 - oldY) < 1e-6) box.y += highest - oldY;
        peer.y = highest;
      }
    }
    // Tempo or expression text that one voice moved beside a shared dynamic
    // and onto its baseline may stay in the text row in another voice. Put
    // every copy on the reconciled dynamic's baseline so they merge into one
    // (user, Rutter Gloria Finale m. 163: f sonore).
    type Text = Extract<Shape, {kind: 'text'}>;
    const directionTexts = all.filter((shape): shape is Text => shape.kind === 'text' && (shape.role === 'tempo' || shape.role === 'expression'));
    for (const text of directionTexts) {
      const copies = directionTexts.filter(other => other.text === text.text && other.role === text.role && Math.abs(other.x - text.x) < 1e-6);
      if (copies.length < 2) continue;
      const dynamic = all.find((shape): shape is Text => shape.kind === 'text' && shape.role === 'dynamic' &&
        all.some(b => b.kind === 'rect' && b.role === 'dynamic-background' && Math.abs(b.x + b.width / 2 - shape.x) < 1e-6 &&
          Math.abs(b.y + b.height / 2 - shape.y) < 1e-6 && Math.abs(b.x + b.width + 4 - text.x) < 1e-6));
      if (!dynamic) continue;
      const aligned = dynamic.y + (dynamic.size - text.size) * 0.35;
      // Only where a voice already placed it on that dynamic's baseline.
      if (!copies.some(copy => Math.abs(copy.y - aligned) < 1e-6)) continue;
      for (const copy of copies) {
        const shift = aligned - copy.y;
        if (Math.abs(shift) < 1e-6) continue;
        for (const b of all) if (b.kind === 'rect' && b.role === `${copy.role}-background` && Math.abs(b.y + b.height / 2 - copy.y) < 1e-6 &&
            b.x <= copy.x && b.x + b.width >= copy.x) b.y += shift;
        copy.y = aligned;
      }
    }
    attachDynamicModifiers(all, measureText, p.serifFont);
    clearRehearsalBoxes(all);
    const seen = new Set<string>();
    const unique = all.filter(shape => {
      const { eventId, ...visual } = shape;
      const key = JSON.stringify(visual);
      if (seen.has(key)) return false;
      seen.add(key); return true;
    });
    // Paint all capsules before any voice's dots and markings.
    const capsules = unique.filter(shape => shape.role?.startsWith('capsule'));
    const others = unique.filter(shape => !shape.role?.startsWith('capsule'));
    const firstMusic = others.findIndex(shape => musical(shape));
    others.splice(firstMusic < 0 ? others.length : firstMusic, 0, ...capsules);
    page.shapes = others;
  }
  return primary;
}

function layoutVoice(input: AcnScore, p: LayoutSettings, measureText: MeasureText, pass: LayoutPass = {}): PageScene[] {
  let score = parseScore(input);
  const beatUnit = value(score.transcription.beatUnit!);
  const beats = (time: Rational): number => value(time) / beatUnit;
  const meterBeats = (m: ScoreMeasure): number => m.meter.numerator / m.meter.denominator / beatUnit;
  // Portions of other parts shown as small traditional cue staves above the
  // ACN staff. A measure with a cue keeps its full rest dots so the cue can
  // align with the beats; it is never condensed or merged into a multi-rest.
  const cueAt = new Map<number, { cue: Cue; measure: CueMeasure }>();
  for (const cue of score.part.cues ?? []) for (const measure of cue.measures) cueAt.set(measure.measure, { cue, measure });
  const cueMetrics = cueVerticalMetrics(score.part.cues ?? []);
  // openingCuesAlone: the whole-measure rests that open the score and cue
  // another part print only that part, as full-width traditional staves. The
  // ACN staff, with its pitch index, starts at the first measure after them.
  // Of their directions, only the opening tempo is shown.
  const full = score.part.measures;
  let aloneCount = 0;
  if (p.openingCuesAlone && !pass.prepare && !pass.shared) {
    while (aloneCount < full.length && cueAt.has(full[aloneCount].number) && full[aloneCount].events.every(e => e.kind === 'rest') &&
      !full[aloneCount].startRepeat && !full[aloneCount].repeatCount && !score.repeatEndings.some(v => v.from.measure === full[aloneCount].number)) aloneCount++;
  }
  const alone = full.slice(0, aloneCount).map(m => ({ number: m.number, cue: cueAt.get(m.number)!.cue, measure: cueAt.get(m.number)!.measure,
    duration: m.duration, meter: m.meter, endBarline: m.endBarline }));
  const aloneNumbers = new Set(alone.map(m => m.number));
  if (aloneCount) {
    for (const n of aloneNumbers) cueAt.delete(n);
    score = { ...score, part: { ...score.part, measures: full.slice(aloneCount),
      hairpins: score.part.hairpins?.filter(h => !aloneNumbers.has(h.from.measure) && !aloneNumbers.has(h.to.measure)) } };
  }
  // multiMeasureRests: a run of three or more whole-measure rests that would be
  // condensed becomes one measure drawn as a traditional multi-measure rest
  // with its measure count. It shows the first measure's number, meter, and
  // directions; meter changes and other directions inside it are not shown.
  // A rehearsal mark, repeat, or special barline starts a new run, except that
  // a rehearsal mark does not split the opening tacet before the first sung
  // note (user, Rutter Gloria mm. 1-40 with rehearsal 1 at m. 21).
  // cueLeadInRests: the whole-measure rests just before a cue stay in full, so
  // the singer counts every beat into the other part's entrance.
  const leadIn = new Set<number>();
  {
    const all = score.part.measures;
    const wholeRest = (m: ScoreMeasure): boolean => m.events.length === 1 && m.events[0].kind === 'rest' && beats(m.events[0].duration) === meterBeats(m);
    for (let i = 1; i < all.length; i++) {
      if (!cueAt.has(all[i].number) || cueAt.has(all[i - 1].number)) continue;
      for (let j = i - 1, n = 0; j >= 0 && n < p.cueLeadInRests && !cueAt.has(all[j].number) && wholeRest(all[j]); j--, n++) leadIn.add(all[j].number);
    }
  }
  const multiRests = new Map<ScoreMeasure, number>();
  // In divisi, only measures where every voice rests may merge, so all voices
  // merge the same runs and keep a common measure list.
  if (p.multiMeasureRests) {
    const all = score.part.measures;
    const sungAt = all.findIndex(m => m.events.some(e => e.kind === 'note'));
    const resting = (m: ScoreMeasure, i: number): boolean => (sungAt < 0 || i < sungAt || p.condenseRests !== 'opening') && !cueAt.has(m.number) && !leadIn.has(m.number) &&
      (!pass.restingAll || pass.restingAll.has(m.number)) &&
      m.events.length === 1 && m.events[0].kind === 'rest' && !m.events[0].fermata && beats(m.events[0].duration) === meterBeats(m) && beats(m.duration) === meterBeats(m);
    const joins = (previous: ScoreMeasure, m: ScoreMeasure, i: number): boolean => previous.endBarline === 'normal' && !previous.repeatCount &&
      !m.startRepeat && !startsSystem(m) && m.repeatOf === undefined && m.sourceNumber === undefined &&
      ((sungAt >= 0 && i < sungAt) || !m.directions.some(d => d.kind === 'rehearsal'));
    const merged: ScoreMeasure[] = [];
    for (let i = 0; i < all.length;) {
      let j = i;
      if (resting(all[i], i)) while (j + 1 < all.length && resting(all[j + 1], j + 1) && joins(all[j], all[j + 1], j + 1)) j++;
      const run = all.slice(i, j + 1);
      if (run.length >= multiRestMinimum) {
        const duration = run.slice(1).reduce((sum, m) => addRational(sum, m.duration), run[0].duration);
        const synthetic: ScoreMeasure = { ...run[0], duration, endBarline: run.at(-1)!.endBarline, events: [{ ...run[0].events[0], duration }] };
        multiRests.set(synthetic, run.length);
        merged.push(synthetic);
      } else merged.push(...run);
      i = j + 1;
    }
    if (multiRests.size) {
      const shown = new Set(merged.map(m => m.number));
      score = { ...score, part: { ...score.part, measures: merged,
        hairpins: score.part.hairpins?.filter(h => shown.has(h.from.measure) && shown.has(h.to.measure)) } };
    }
  }
  for (const m of score.part.measures) if (!Number.isInteger(meterBeats(m)) || meterBeats(m) < 1 || meterBeats(m) > 16) throw new Error('The beat example currently requires 1–16 whole ACN beats per measure.');
  const changes = new Set(score.part.measures.filter((m, i, all) => i > 0 && (m.meter.numerator !== all[i - 1].meter.numerator || m.meter.denominator !== all[i - 1].meter.denominator)));
  const staffHeight = 20 * p.semitoneStep;
  const capsuleInset = Math.max(p.capsuleHeight / 2, p.dotRadius + p.capsuleEndPadding);
  const capsuleFill = p.noteColorMode === 'pitch-based' ? '#d9d9d9' : '#bfbfbf';
  const wordDividerColor = p.noteColorMode === 'pitch-based' ? '#999999' : '#666666';
  // A breath is drawn as a short caesura: one slanted stroke rising to the
  // right (user, replacing the comma). Height, slant, and stroke are provisional.
  const breathGap = 4, caesuraHeight = 1.4 * p.capsuleHeight, caesuraStroke = 2;
  const breathWidth = 0.45 * caesuraHeight + caesuraStroke;
  // A parenthesized breath encloses the same stroke in parentheses as tall as it.
  const parenSize = 1.1 * caesuraHeight, parenWidth = measureText('(', parenSize, p.serifFont);
  // A breath directly before an ordinary rest is centered below that rest
  // (user, Bogoroditse Devo m. 14), so it reserves no room after the note.
  const breathRest = (e: EventLayout): EventLayout | undefined => {
    if (!e.event.breathAfter) return undefined;
    const next = flat[flat.indexOf(e) + 1];
    return next && next.event.kind === 'rest' && !next.condensed && !next.multiRest ? next : undefined;
  };
  const breathSpace = (e: EventLayout): number => e.event.breathAfter && !breathRest(e) ?
    breathWidth + 2 * breathGap + (e.event.breathAfter === 'parenthesized' ? 2 * parenWidth : 0) : 0;
  if (p.systems > 1 && p.systemStep < staffHeight + 36) throw new Error('Music needs more space between systems for lyrics and markings. Increase systemStep or reduce systems/semitoneStep.');
  const flat: EventLayout[] = [];
  // Whole-measure rests before the first sung note (or anywhere, with
  // condenseRests: "all") are condensed to one dot and a beat count. With
  // condenseRests: "multi" none are; rests merge only into multi-measure rests
  // (user, Rutter Gloria: no "× 3" measures).
  // Divisi voices keep full rests on their shared grid.
  const firstSung = score.part.measures.findIndex(m => m.events.some(e => e.kind === 'note'));
  const condensedRest = (source: ScoreMeasure, index: number): boolean => !pass.prepare && !pass.shared &&
    ((index < firstSung && p.condenseRests !== 'multi') || p.condenseRests === 'all') && !cueAt.has(source.number) && !leadIn.has(source.number) && source.events.length === 1 && source.events[0].kind === 'rest' && !source.events[0].fermata &&
    beats(source.events[0].duration) === meterBeats(source) && meterBeats(source) > 1;
  const measures = score.part.measures.map((source, index) => {
    const m = { source, events: [], minWidth: 0, x: 0, width: 0, lyricOffset: 0 } as unknown as MeasureLayout;
    m.events = source.events.map(event => {
      const duration = beats(event.duration), onset = beats(event.onset);
      if (!Number.isInteger(duration * 2) || !Number.isInteger(onset * 2)) throw new Error(`Event ${event.id}: only whole and half ACN beats can currently be rendered. Choose a smaller beat unit when importing.`);
      // Dots follow the beats: a note is split where it crosses a beat, so a
      // part of a beat is a half dot and a whole beat a full dot. A note
      // starting on a half beat therefore begins with a half dot that mates
      // with the half dot before it (user, Go Where I Send Thee m. 19: the
      // quarter "for" after the eighth "One" is two half dots facing out).
      const dots: Dot[] = [];
      for (let t = onset, end = onset + duration; t < end - 1e-9;) {
        const next = Math.min(end, Math.floor(t + 1e-9) + 1);
        dots.push({ beat: t, half: next - t < 1 - 1e-9, x: 0 });
        t = next;
      }
      const e: EventLayout = { event, measure: m, pitch: event.pitch?.midi ?? 0, group: 0, gap: 0, width: 0, trailingSpace: 0, x: 0, dots };
      if (condensedRest(source, index)) { e.condensed = duration; dots.splice(1); }
      if (multiRests.has(source)) { e.condensed = duration; e.multiRest = multiRests.get(source); dots.splice(1); }
      flat.push(e);
      return e;
    });
    return m;
  });
  // Displayed measure numbers stay in sync with the original score. A copy
  // made by unfolding a repeat shows its original's number with one prime per
  // earlier instance (14, 14', 14''); later measures continue from the highest
  // original number shown so far. An explicit sourceNumber takes precedence.
  const measureLabels = new Map<ScoreMeasure, { base: number; primes: number }>();
  {
    const labeled = [...full.slice(0, aloneCount), ...score.part.measures];
    const byNumber = new Map(labeled.map(m => [m.number, m]));
    const instances = new Map<number, number>();
    let highest = 0;
    for (const m of labeled) {
      // A new section (e.g. a movement) restarts numbering: its first measure
      // shows its sourceNumber (or 1), and primes count afresh.
      if (m.section !== undefined) { instances.clear(); highest = (m.sourceNumber ?? 1) - 1; }
      const base = m.sourceNumber ?? (m.repeatOf !== undefined ? measureLabels.get(byNumber.get(m.repeatOf)!)!.base : highest + 1);
      const primes = instances.get(base) ?? 0;
      instances.set(base, primes + 1);
      highest = Math.max(highest, base + (multiRests.get(m) ?? 1) - 1);
      measureLabels.set(m, { base, primes });
    }
  }
  const primeMarks = (m: ScoreMeasure): string => "'".repeat(measureLabels.get(m)!.primes);
  const measureLabel = (m: ScoreMeasure): string => `${measureLabels.get(m)!.base}${primeMarks(m)}`;
  const firstNote = flat.find(e => e.event.kind === 'note');
  if (!firstNote) throw new Error('An all-rest score needs an explicit rest-placement rule; this renderer requires a sung note.');
  // Breaths and repeat boundaries terminate capsules; ordinary barlines do not.
  const barriers = flat.map((e, i) => i === 0 || !!flat[i - 1].event.breathAfter || (e.measure !== flat[i - 1].measure &&
    (e.measure.source.startRepeat || flat[i - 1].measure.source.repeatCount !== undefined ||
     score.repeatEndings.some(v => v.from.measure === e.measure.source.number))));
  // A connector also ends its capsule, so one between notes at one pitch
  // leaves a gap for its arrow (user, Rutter Gloria Finale mm. 173-174,
  // divisi divergence); unlike a breath it does not end a sustained syllable.
  const connectorTargets = new Set(score.part.spans.filter(s => s.kind === 'connector').map(s => s.to));
  const capsuleBreaks = barriers.map((b, i) => b || connectorTargets.has(flat[i].event.id));
  const internalRest = new Set<EventLayout>();
  const multiRestFollowers = new Map<EventLayout, { multi: EventLayout; pitch: number }>();
  let lastPitch = firstNote.pitch;
  for (let i = 0; i < flat.length;) {
    if (flat[i].event.kind === 'note') { lastPitch = flat[i].pitch; i++; continue; }
    let end = i;
    while (end < flat.length && flat[end].event.kind === 'rest' && (end === i || !barriers[end])) end++;
    // Rests under another part's cue stay separate from the sung capsules around
    // them, even at the same pitch (O Holy Night mm. 38-41).
    const cued = flat.slice(i, end).some(e => cueAt.has(e.measure.source.number));
    const internal = !cued && i > 0 && end < flat.length && !barriers[i] && !barriers[end] && flat[i - 1].event.kind === 'note' && flat[end].pitch === lastPitch;
    // Multi-measure rests sit on the A+ row, the middle of the pitch range,
    // whatever the preceding sung note. The whole-measure rests after one
    // stay on that row until singing resumes, while they share its staff
    // (checked after pagination; user, Rutter Gloria mm. 105-107, 185-192,
    // but not mm. 129-130 on a new staff).
    let multi: EventLayout | undefined;
    for (let j = i; j < end; j++) {
      if (flat[j].multiRest) multi = flat[j];
      else if (!flat[j].measure.events.every(e => e.event.kind === 'rest')) multi = undefined;
      flat[j].pitch = multi ? multiRestPitch : lastPitch;
      if (multi && !flat[j].multiRest) multiRestFollowers.set(flat[j], { multi, pitch: lastPitch });
      if (internal && !multi) internalRest.add(flat[j]);
    }
    i = end;
  }
  for (const e of flat) {
    const row = pass.sharedRests?.get(e.event.id);
    if (row !== undefined && !e.multiRest && !multiRestFollowers.has(e)) { e.pitch = row; internalRest.delete(e); }
  }
  for (const [i, e] of flat.entries()) if (pass.joinedRests?.has(e.event.id) && flat[i - 1]?.event.kind === 'note' && !e.multiRest && !e.condensed) internalRest.add(e);
  let group = -1;
  const groups: EventLayout[][] = [];
  for (const [i, e] of flat.entries()) {
    const previous = flat[i - 1];
    const joined = previous && !capsuleBreaks[i] && !previous.condensed && !e.condensed && previous.pitch === e.pitch &&
      ((previous.event.kind === e.event.kind) || internalRest.has(previous) || internalRest.has(e));
    if (!joined) { group++; groups.push([]); }
    e.group = group;
    groups[group].push(e);
    const lyric = e.event.lyrics[0];
    if (joined && previous.event.kind === 'note' && lyric) {
      // A barline already separates words across measures; only internal
      // word dividers need their additional clearance.
      // Syllables of one word get the same modest dot clearance as an
      // internal word divider; the hyphen itself needs only its text space.
      e.gap = ['middle', 'end'].includes(lyric.syllabic) || e.measure === previous.measure ? 2 * p.wordDividerPadding : 0;
    }
    const rhythmicWidth = Math.max(beats(e.event.duration) * p.beatSpacing, e.dots.length * (p.dotRadius * 2 + p.dotGap));
    e.width = Math.max(rhythmicWidth, lyric ? measureText(lyric.text, p.lyricSize, p.sansSerifFont, p.lyricFontWeight) + 12 : 0);
  }
  // A hyphen between adjacent syllables, with equal clearance on each side.
  const hyphenWidth = measureText('-', p.lyricSize, p.sansSerifFont, p.lyricFontWeight);
  const hyphenSpace = hyphenWidth + 2 * hyphenClearance;
  const lyricWidth = (e: EventLayout): number => e.event.lyrics[0] ? measureText(e.event.lyrics[0].text, p.lyricSize, p.sansSerifFont, p.lyricFontWeight) : 0;
  /** Dots sung to this event's syllable within its capsule and measure. */
  const syllableDots = (e: EventLayout): number => {
    const g = groups[e.group];
    let count = 0;
    for (let i = g.indexOf(e); i < g.length; i++) {
      const item = g[i];
      if (item.event.kind !== 'note' || item.measure !== e.measure || (item !== e && item.event.lyrics.length > 0)) break;
      count += item.dots.length;
    }
    return count;
  };
  // A syllable is centered under its dot only when that dot is a capsule by
  // itself, or under its own two-dot pair. Otherwise its text starts at the
  // left edge of its first dot (Bogoroditse Devo mm. 27-28, NAH and sheekh).
  const centeredLyric = (e: EventLayout): boolean =>
    groups[e.group].reduce((count, item) => count + item.dots.length, 0) === 1 || syllableDots(e) === 2;
  /** Distance from the lyric's anchor (its dot, or two-dot pair center) back to the text's left edge. */
  const lyricInset = (e: EventLayout): number => !e.event.lyrics[0] ? 0 : centeredLyric(e) ? lyricWidth(e) / 2 : p.dotRadius;
  /** Distance from the lyric's anchor to the text's right edge. */
  const lyricRight = (e: EventLayout): number => lyricWidth(e) - lyricInset(e);
  const dotStep = (e: EventLayout): number => {
    const step = (e.width - e.trailingSpace) / Math.max(beats(e.event.duration), 1);
    // Centered two-dot syllables keep a compact pair; extra lyric width goes
    // between syllables rather than stretching the dots within the pair.
    return e.dots.length === 2
      ? Math.min(step, p.beatSpacing) : step;
  };
  // Center each lyric under its first dot and reserve room for neighboring text.
  for (let i = 0; i < flat.length - 1; i++) {
    const e = flat[i], next = flat[i + 1], lyric = e.event.lyrics[0];
    if (!lyric || !next.event.lyrics.length) continue;
    if (e.group === next.group && e.measure === next.measure &&
        e.dots.length !== 2 && next.dots.length !== 2) {
      // Centered syllables need half of each text width between their anchor
      // dots, plus a word divider or a hyphen with clearance. Count that once,
      // rather than adding it to a full-syllable cell, so same-pitch capsules
      // within a word stay as compact as those between words.
      const sameWord = ['middle', 'end'].includes(next.event.lyrics[0].syllabic);
      const separator = sameWord ? hyphenSpace : 12;
      const rhythmicWidth = Math.max(beats(e.event.duration) * p.beatSpacing, e.dots.length * (p.dotRadius * 2 + p.dotGap));
      e.width = Math.max(rhythmicWidth, lyricRight(e) + lyricInset(next) + separator - next.gap);
      continue;
    }
    const sameWord = ['begin', 'middle'].includes(lyric.syllabic) && ['middle', 'end'].includes(next.event.lyrics[0].syllabic);
    e.width = Math.max(e.width, measureText(lyric.text, p.lyricSize, p.sansSerifFont, p.lyricFontWeight) + (sameWord ? hyphenSpace : 12) + lyricInset(next) - lyricInset(e));
  }
  // Reserve room between distinct capsules, including adjacent half beats.
  // Extra end padding must not spread into the neighboring capsule.
  for (let i = 0; i < flat.length - 1; i++) {
    const e = flat[i], next = flat[i + 1];
    if (e.group === next.group || e.measure !== next.measure) continue;
    const step = dotStep(e);
    const trailing = e.width - (e.dots.length - 1) * step;
    e.trailingSpace = Math.max(0, 2 * capsuleInset + 4 + breathSpace(e) - trailing - next.gap);
    e.width += e.trailingSpace;
  }
  // In a twelve-beat measure the dotted divider falls midway between the
  // sixth and seventh dots; a syllable starting on the seventh keeps its
  // text clear of it (Bogoroditse Devo m. 24, SAH).
  for (let i = 0; i < flat.length - 1; i++) {
    const e = flat[i], next = flat[i + 1], m = e.measure.source;
    if (next.measure !== e.measure || meterBeats(m) !== 12 || beats(m.duration) !== 12 || beats(next.event.onset) !== 6 || !next.event.lyrics.length) continue;
    const trailing = e.width - (e.dots.length - 1) * dotStep(e);
    const needed = 2 * (lyricInset(next) + 3);
    if (trailing < needed) { e.width += needed - trailing; e.trailingSpace += needed - trailing; }
  }
  for (let i = 0; i < flat.length; i++) {
    const e = flat[i];
    for (let j = 0; j < e.dots.length; j++) {
      const dot = e.dots[j];
      if (!dot.half || dot.edge) continue;
      const nextEvent = flat[i + 1];
      const next = e.dots[j + 1] ?? (!capsuleBreaks[i + 1] ? nextEvent?.dots[0] : undefined);
      // Two half dots of one beat face each other.
      if (next?.half && Math.floor(next.beat + 1e-9) === Math.floor(dot.beat + 1e-9)) { dot.edge = 'right'; next.edge = 'left'; }
      else {
        const g = groups[e.group], atStart = g[0] === e && j === 0, atEnd = g.at(-1) === e && j === e.dots.length - 1;
        dot.edge = atStart && atEnd ? 'up' : atStart ? 'left' : atEnd ? 'right' : 'up';
      }
    }
  }
  const lyrics: LyricSpan[] = [];
  for (const [i, e] of flat.entries()) {
    if (!e.event.lyrics.length) continue;
    const events = [e];
    for (let j = i + 1; j < flat.length && !barriers[j] && flat[j].event.kind === 'note' && !flat[j].event.lyrics.length; j++) events.push(flat[j]);
    lyrics.push({ first: e, events, lyricOffset: 0 });
  }
  // Start below each capsule with the default one-pitch-space clearance,
  // then align sustained syllables and the syllables of each word.
  // A fall beneath the capsule pushes its lyric down below the wavy line
  // (user, Go Where I Send Thee m. 51 "I").
  const lyricPosition = (e: EventLayout, gap = p.lyricGap): number =>
    (68 - e.pitch) * p.semitoneStep + p.capsuleHeight / 2 + (e.event.fall ? Math.max(gap, fallRoom) : gap) + p.lyricSize / 2;
  // Keep every syllable of a word (and its hyphens/extensions) on one baseline.
  // Store this per lyric so lowering a word need not lower unrelated neighbors.
  const words: LyricSpan[][] = [];
  for (const [i, span] of lyrics.entries()) {
    // Later notes in a sustained syllable carry only the underscore. Its
    // thin stroke needs clearance below the capsule, not a full text box.
    span.lyricOffset = Math.max(...span.events.map((e, index) =>
      lyricPosition(e) - (index === 0 ? 0 : p.lyricSize * 0.95)));
    const previous = lyrics[i - 1];
    const joinsWord = previous && ['begin', 'middle'].includes(previous.first.event.lyrics[0].syllabic) &&
      ['middle', 'end'].includes(span.first.event.lyrics[0].syllabic) &&
      !barriers.slice(flat.indexOf(previous.events.at(-1)!) + 1, flat.indexOf(span.first) + 1).some(Boolean);
    if (!joinsWord) words.push([]);
    words.at(-1)!.push(span);
  }
  for (const span of lyrics) span.natural = span.lyricOffset;
  for (const word of words) {
    const baselines = wordBaselines(word.map(span => span.lyricOffset), p.semitoneStep);
    word.forEach((span, i) => { span.lyricOffset = baselines[i]; });
  }
  // Derive pagination bounds from the final word positions, not vice versa.
  for (const span of lyrics) for (const e of span.events) e.measure.lyricOffset = Math.max(e.measure.lyricOffset, span.lyricOffset);
  const pad = Math.max(14, capsuleInset + 4);
  const condensedSize = p.lyricSize - 2;
  const condensedLabel = (e: EventLayout): string => `× ${e.condensed}`;
  /** Distance from a condensed rest's dot to its capsule's right edge. */
  const condensedRight = (e: EventLayout): number => p.dotRadius + condensedLabelGap +
    measureText(condensedLabel(e), condensedSize, p.sansSerifFont, p.lyricFontWeight) + p.capsuleEndPadding + condensedCapsulePad;
  /** Distance from a condensed rest's capsule's left edge to its dot. */
  const condensedLeft = capsuleInset + condensedCapsulePad;
  const continuesWord = (a: EventLayout | undefined, b: EventLayout | undefined): boolean =>
    !!a && !!b && ['begin', 'middle'].includes(a.event.lyrics[0]?.syllabic) && ['middle', 'end'].includes(b.event.lyrics[0]?.syllabic);
  for (const m of measures) {
    const first = m.events[0], last = m.events.at(-1)!;
    const i = flat.indexOf(first), j = flat.indexOf(last);
    // A word crossing the barline splits its hyphen space between the measures.
    const hyphenStart = continuesWord(flat[i - 1], first) ? lyricInset(first) + hyphenSpace / 2 - first.gap : 0;
    const hyphenEnd = continuesWord(last, flat[j + 1]) ? lyricRight(last) + hyphenSpace / 2 : 0;
    const startsCapsule = groups[first.group][0] === first;
    m.startPadding = Math.max(startsCapsule ? Math.max(pad, capsuleInset + p.measureStartPadding) : pad, lyricInset(first) + 2, hyphenStart);
    const endsCapsule = groups[last.group].at(-1) === last;
    m.endPadding = Math.max(endsCapsule ? capsuleInset + p.measureEndPadding : pad, lyricRight(last) + 2, hyphenEnd);
    if (first.condensed) m.startPadding = Math.max(m.startPadding, condensedLeft + p.measureStartPadding + condensedMeasurePad);
    if (last.condensed) m.endPadding = condensedRight(last) + p.measureEndPadding + condensedMeasurePad;
    m.endPadding += breathSpace(last);
    // Measure end clearance from the innermost stroke of a compound barline,
    // not the outer staff edge; the bar must not consume capsule padding.
    const endBarInset = m.source.repeatCount ? 5 + p.barLineWidth / 2
      : m.source.endBarline === 'end' ? 12.5 * p.barLineWidth
      : m.source.endBarline === 'double' ? 4 + p.barLineWidth / 2 : 0;
    m.endPadding += endBarInset;
    // Stop the content at its final dot, not at the unused tail of the event cell.
    const lastStep = dotStep(last);
    m.contentWidth = m.events.reduce((sum, e) => sum + e.width + e.gap, 0) - last.width + (last.dots.length - 1) * lastStep;
    m.minWidth = m.startPadding + m.contentWidth + m.endPadding;
    if (changes.has(m.source)) m.minWidth = Math.max(m.minWidth, 2 * (capsuleInset + 4) + (meterBeats(m.source) - 1) * (2 * p.dotRadius + 4) + 12);
    if (first.multiRest) m.minWidth = Math.max(m.minWidth, multiRestLength + p.measureStartPadding + p.measureEndPadding + 2 * condensedMeasurePad + endBarInset);
  }
  // A cue measure is at least as wide as its traditional notation needs. Widen
  // the ACN events in proportion to their beats, so the extra room becomes beat
  // spacing rather than empty space at the end of the measure.
  for (const m of measures) {
    const c = cueAt.get(m.source.number);
    if (!c) continue;
    const need = cueMeasureWidth({ cue: c.measure, duration: m.source.duration, meter: m.source.meter, clef: c.cue.clef }, beatUnit, measureText, p.serifFont);
    for (let k = 0; k < 12 && m.minWidth < need - 0.01; k++) {
      const extra = need - m.minWidth, total = beats(m.source.duration);
      for (const e of m.events) e.width += extra * beats(e.event.duration) / total;
      const last = m.events.at(-1)!;
      m.contentWidth = m.events.reduce((sum, e) => sum + e.width + e.gap, 0) - last.width + (last.dots.length - 1) * dotStep(last);
      m.minWidth = Math.max(m.minWidth, m.startPadding + m.contentWidth + m.endPadding);
    }
  }
  if (pass.prepare) { pass.prepare({ measures, lyrics }); return []; }
  if (pass.shared) {
    for (const [i, m] of measures.entries()) {
      const shared = pass.shared[i];
      m.minWidth = shared.minimum; m.startPadding = shared.start; m.endPadding = shared.end;
      m.contentWidth = shared.content; m.lyricOffset = shared.lyricOffset;
    }
    for (const span of lyrics) span.lyricOffset = pass.lyricOffsets!.get(lyricKey(span.first))!;
  }
  const meterY = (m: MeasureLayout, scale = m.system?.scale ?? 1): number => scale < 1 ? staffHeight * scale + 20 : Math.max(staffHeight + 20, m.lyricOffset + p.lyricSize / 2 + 2 + 8 + p.capsuleHeight / 2);
  const measureLimit = p.musicMeasuresPerSystem === 'auto' ? Infinity : p.musicMeasuresPerSystem;
  const aloneTempo = full.slice(0, Math.min(1, aloneCount)).flatMap(m => m.directions).find(d => d.kind === 'tempo' && d.metronome);
  const aloneLines = aloneRuns(alone, p.margin, p.width - p.margin, beatUnit, measureText, p.serifFont);
  const hasTitles = [p.leftTitle, p.centerTitle, p.rightTitle, p.centerSubtitle].some(Boolean);
  const systemBottom = (s: SystemLayout, hasIndex: boolean): number => s.top + Math.max(staffHeight * s.scale + (hasIndex ? 28 : 7),
    ...s.measures.map(m => Math.max(s.scale < 1 ? 0 : m.lyricOffset + p.lyricSize / 2 + 3, changes.has(m.source) ? meterY(m, s.scale) + Math.max(9, p.capsuleHeight / 2) : 0)));
  // Other-part staves alone at the top of page 1: a tempo row, then lines each
  // with a measure number, the part name, the stave, and its words.
  const aloneNumberRoom = p.measureNumberGap + p.measureNumberSize / 2 + 6;
  const aloneTop = (hasTitles ? p.firstPageTop : p.top) + (aloneTempo ? 20 : 0);
  aloneLines.forEach(({ run }, i) => { run.staffTop = aloneTop + (i + 1) * (cueMetrics.lift + aloneNumberRoom); });
  const aloneBottom = aloneLines.length ? aloneLines.at(-1)!.run.staffTop + aloneStaffGap : undefined;
  if (aloneBottom !== undefined && aloneBottom + staffHeight > p.height - p.margin) throw new Error('The opening staves of the other part do not leave room for an ACN staff on page 1.');
  // Paginate, optionally raising page 1's first staff by `raise` so its opening
  // marks extend into the title area (see the five-staff fit below).
  const indexOnPage = (page: number): boolean => p.pitchIndexPages === 'every' || (p.pitchIndexPages === 'odd' ? page % 2 === 1 : page % 2 === 0);
  // Vertical extent, relative to the staff top, of the above-staff marks that
  // are lowered under a pitch index: measure number, rehearsal box, text row.
  const marksBelowIndex = (m: ScoreMeasure): { top: number; bottom: number } => {
    const numberTop = -p.measureNumberGap - p.measureNumberSize / 2, numberBottom = -p.measureNumberGap + p.measureNumberSize / 2;
    const textual = directionTextRow(m.directions).length > 0, rehearsal = m.directions.some(d => d.kind === 'rehearsal');
    const rowY = -12 - (rehearsal ? rehearsalBoxLift : 0);
    const rowTop = rehearsal ? rowY - rehearsalBoxSize / 2 : rowY - 7, rowBottom = rehearsal ? rowY + rehearsalBoxSize / 2 : rowY + 7;
    return { top: textual ? Math.min(numberTop, rowTop) : numberTop, bottom: textual ? Math.max(numberBottom, rowBottom) : numberBottom };
  };
  const squeezable = (m: MeasureLayout): number => {
    const shared = pass.shared?.[measures.indexOf(m)];
    const resting = m.events.every(e => e.event.kind === 'rest' && !e.condensed) && (!shared || shared.resting);
    return resting ? m.minWidth * restSqueeze : 0;
  };
  const paginate = (raise: number): SystemLayout[] => {
  const systems: SystemLayout[] = [];
  let page = 1, row = 0, cursor = 0, nextTop = 0;
  while (cursor < measures.length) {
    const opening = measures[0].source.directions;
    // An opening metronome beside the page-1 pitch index shares the text row;
    // its tempo word, if any, takes a row above it.
    const indexedFirstPage = p.pitchIndexPages !== 'even';
    const openingText = directionTextRow(opening).filter(d => !aboveIndex(d, true, indexedFirstPage)).length ? 1 : 0;
    const openingMetronomes = opening.filter(d => d.kind === 'tempo' && d.metronome).length;
    const openingWords = opening.filter(d => aboveIndex(d, true, indexedFirstPage)).length;
    const openingDirections = page === 1 && row === 0
      ? (indexedFirstPage ? Math.max(openingText, openingMetronomes) + openingWords : openingText + openingMetronomes) : 0;
    const openingLift = page === 1 && row === 0 && opening.some(d => d.kind === 'rehearsal') ? rehearsalBoxLift : 0;
    let top = row === 0 ? (page === 1 && aloneBottom !== undefined ? aloneBottom : page === 1 && hasTitles ? p.firstPageTop : p.top) + openingDirections * 20 + openingLift - (page === 1 ? raise : 0) : nextTop;
    const hasIndex = row === 0 && (p.pitchIndexPages === 'every' || (p.pitchIndexPages === 'odd' ? page % 2 === 1 : page % 2 === 0));
    const left = p.margin + (hasIndex ? p.guideWidth : 0), right = p.width - p.margin;
    const system: SystemLayout = { page, row, top, left, right, measures: [], scale: 1, cueTextRoom: 0 };
    let minimum = 0;
    // An explicit newSystem measure always begins a system.
    while (cursor < measures.length && system.measures.length < measureLimit && minimum + measures[cursor].minWidth <= right - left &&
        !(system.measures.length && startsSystem(measures[cursor].source))) {
      const m = measures[cursor++];
      minimum += m.minWidth; system.measures.push(m);
    }
    // musicMeasuresBelowFit: leave that many measures for the next staff,
    // keeping at least one, so justification gives the rest more room. A
    // final staff that already holds the remaining measures is unchanged.
    // A staff ended by an explicit newSystem keeps all its measures.
    const broken = cursor < measures.length && startsSystem(measures[cursor].source);
    for (let n = 0; n < p.musicMeasuresBelowFit && !broken && system.measures.length > 1 && cursor < measures.length; n++) {
      minimum -= system.measures.pop()!.minWidth;
      cursor--;
    }
    // Avoid a lone final measure when the preceding measure can join it.
    // Use the narrower indexed width so this also fits after a page break.
    if (p.musicMeasuresPerSystem === 'auto' && cursor === measures.length - 1 && system.measures.length > 1 && !startsSystem(measures[cursor].source) &&
        system.measures.at(-1)!.minWidth + measures[cursor].minWidth <= p.width - 2 * p.margin - p.guideWidth) {
      minimum -= system.measures.pop()!.minWidth;
      cursor--;
    }
    // Avoid a lone measure before a forced break (a newSystem or section) or
    // a multi-measure rest: when the measures up to it need two staffs only
    // because of their first measure, that measure joins this staff instead,
    // which may squeeze its measures by up to a tenth, whole-measure rests
    // first (user, Rutter Gloria: m. 177 joins mm. 167-176 so the 7-bar rest
    // through m. 192 share one staff; m. 142 joins mm. 136-141, squeezing
    // mm. 138-140, so mm. 143-149 share a staff and the 11-bar rest follows).
    if (p.musicMeasuresPerSystem === 'auto' && cursor < measures.length && system.measures.length && !startsSystem(measures[cursor].source)) {
      let end = cursor + 1;
      while (end < measures.length && !startsSystem(measures[end].source) && !measures[end].events[0].multiRest) end++;
      const following = measures.slice(cursor, end), span = (ms: MeasureLayout[]): number => ms.reduce((sum, m) => sum + m.minWidth, 0);
      const nextWidth = p.width - 2 * p.margin - (indexOnPage(page + 1) ? p.guideWidth : 0);
      if (end < measures.length && span(following) > nextWidth && span(following.slice(1)) <= nextWidth &&
          minimum + following[0].minWidth <= (right - left) * (1 + maxSqueeze)) {
        minimum += following[0].minWidth;
        system.measures.push(measures[cursor++]);
      }
    }
    if (!system.measures.length) throw new Error(`Measure ${measures[cursor].source.number} does not fit. Increase page width or reduce lyricSize/beatSpacing.`);
    // A multi-measure rest is short. When its rehearsal letter and tempo or
    // expression text would run into a dynamic that opens the next measure on
    // the same staff, the rest widens so the text ends first (Rutter Gloria
    // Finale m. 155: [32] "Più mosso" before the f of m. 163). If the staff
    // then overfills, its last measure moves to the next staff.
    const overhangs = (): Map<MeasureLayout, number> => new Map(system.measures.slice(0, -1).map((m, i) => {
      const next = system.measures[i + 1];
      if (!m.events[0].multiRest || !next.source.directions.some(d => d.kind === 'dynamic' && beats(d.onset) === 0)) return [m, 0];
      const rowEnd = directionTextRow(m.source.directions).filter(d => !aboveIndex(d, m === measures[0], hasIndex)).reduce((x, d) => d.kind === 'rehearsal'
        ? x + Math.max(rehearsalBoxSize, measureText(d.text, 20, p.serifFont) + 10) + 12
        : x + measureText(d.text, 14, p.serifFont, d.kind === 'tempo' ? 700 : 400) + 12, i === 0 ? 36 : 8) - 12;
      return [m, Math.max(0, rowEnd + 8 - Math.max(0, next.startPadding - 11) - m.minWidth)];
    }));
    let widen = overhangs();
    const widened = (): number => [...widen.values()].reduce((sum, w) => sum + w, 0);
    while (system.measures.length > 1 && widened() > 0 && minimum + widened() > right - left + system.measures.reduce((sum, m) => sum + squeezable(m), 0)) {
      minimum -= system.measures.pop()!.minWidth;
      cursor--;
      widen = overhangs();
    }
    minimum += widened();
    // A section title takes its own room above the system's other marks.
    if (system.measures[0].source.section !== undefined) system.top = top += sectionRoom;
    // A system with a cue stave is lowered to make room for it above the staff.
    if (system.measures.some(m => cueAt.has(m.source.number))) system.top = top += cueMetrics.lift;
    // The singer's own expression and tempo words in cued measures stay just
    // above the ACN staff, below the cue, which rises by a text row to make
    // room (user, Rutter Gloria m. 205 "poco a poco cresc.").
    const textUnderCue = system.measures.filter(m => cueAt.has(m.source.number) &&
      m.source.directions.some(d => (tempoWord(d) || d.kind === 'expression') && !aboveIndex(d, m === measures[0], hasIndex)));
    if (textUnderCue.length) {
      system.cueTextRoom = cueTextRow + (textUnderCue.some(m => m.source.directions.some(d => d.kind === 'rehearsal')) ? rehearsalBoxLift : 0);
      system.top = top += system.cueTextRoom;
    }
    // An ACN staff holding only rests beneath a cue stave is drawn at reduced
    // height, unless it carries the pitch index, which needs every row.
    if (!hasIndex && system.measures.some(m => cueAt.has(m.source.number)) &&
        system.measures.every(m => m.source.events.every(e => e.kind === 'rest'))) system.scale = compactRestStaffScale;
    // The second staff below a pitch index lowers its opening marks to clear
    // the time signature under the index (Star Carol m. 6). If they would then
    // cover the first note, the staff moves down instead, just
    // enough to keep them clear.
    const openingSystem = systems.find(s => s.page === page && s.row === 0);
    if (row === 1 && openingSystem && indexOnPage(page)) {
      const first = system.measures[0].source, lowered = marksBelowIndex(first);
      const meterBottom = openingSystem.top + staffHeight * openingSystem.scale + 20 + 9 + 4;
      // With a rehearsal letter, the staff moves down instead, far enough
      // that its opening marks keep their usual places above its top line,
      // as on any other staff (user, Rutter Gloria m. 227: 227 and [11]).
      const clearance = meterBottom - (top + lowered.top);
      if (first.directions.some(d => d.kind === 'rehearsal') && clearance > 0) system.top = top += clearance;
      const shift = meterBottom - (top + lowered.top);
      if (shift > 0) {
        const shared = pass.shared?.[measures.indexOf(system.measures[0])];
        const downbeat = shared ? shared.pitches.filter(x => x.start === 0 && x.pitch > 0).map(x => x.pitch)
          : system.measures[0].events.filter(e => value(e.event.onset) === 0 && e.pitch > 0).map(e => e.pitch);
        if (downbeat.length) {
          // A downbeat dynamic does not count: lowered text and rehearsal
          // boxes move right beside it (Star Carol m. 11': p, "lightly";
          // Rutter Gloria m. 227: [11] beside ff).
          const obstacle = top + ((68 - Math.max(...downbeat)) * p.semitoneStep - p.capsuleHeight / 2) * system.scale;
          const cover = meterBottom + (lowered.bottom - lowered.top) + 2 - obstacle;
          if (cover > 0) system.top = top += cover;
        }
      }
    }
    const bottom = systemBottom(system, hasIndex);
    if (bottom > p.height - p.margin) {
      cursor -= system.measures.length;
      if (row === 0) throw new Error('Music does not fit vertically within the page margins.');
      page++; row = 0; continue;
    }
    // Minimum widths already pay for lyrics, capsules, and barlines. Share
    // the remaining space by duration so word-heavy measures do not also
    // monopolize the stretch that gives sustained notes room to breathe.
    // The final system is not stretched across the page: each of its measures
    // takes the typical (median) width of earlier measures with the same beat
    // count and duration, but no less than its content needs. Its staff ends at
    // the final barline. If those widths would overfill the line, justify it.
    // The last system before a new section ends its section the same way.
    let finalWidths: Map<MeasureLayout, number> | undefined;
    const endsSection = cursor === measures.length || measures[cursor].source.section !== undefined;
    if (endsSection && systems.length && p.musicMeasuresPerSystem === 'auto') {
      const earlier = systems.flatMap(s => s.measures);
      finalWidths = new Map(system.measures.map(final => {
        const comparable = earlier.filter(m =>
          meterBeats(m.source) === meterBeats(final.source) && beats(m.source.duration) === beats(final.source.duration))
          .map(m => m.width).sort((a, b) => a - b);
        const typical = comparable.length ? comparable[Math.floor(comparable.length / 2)] : final.minWidth;
        return [final, Math.max(final.minWidth + (widen.get(final) ?? 0), typical)];
      }));
      const natural = [...finalWidths.values()].reduce((sum, w) => sum + w, 0);
      if (natural < right - left) system.right = left + natural;
      else finalWidths = undefined;
    }
    const extra = system.right - left - minimum;
    // A condensed rest shares line surplus like a single beat, not its full count.
    const weight = (m: MeasureLayout): number => m.events[0].condensed ? 1 : beats(m.source.duration);
    const duration = system.measures.reduce((sum, m) => sum + weight(m), 0);
    // A staff over its width squeezes its whole-measure rests first, then
    // shares any remaining shortfall like surplus.
    const restSlack = system.measures.reduce((sum, m) => sum + squeezable(m), 0);
    const restCut = Math.min(Math.max(0, -extra), restSlack), spread = extra + restCut;
    let x = left;
    for (const m of system.measures) {
      m.x = x; m.width = finalWidths?.get(m) ?? m.minWidth + (widen.get(m) ?? 0) - (restSlack ? restCut * squeezable(m) / restSlack : 0) + spread * weight(m) / duration; m.system = system;
      const firstBeat = m.events[0].dots[0].beat;
      const beatSpan = m.events.at(-1)!.dots.at(-1)!.beat - firstBeat;
      const stretch = beatSpan > 0 ? (m.width - m.minWidth) / beatSpan : 0;
      // A condensed rest centers in its whole measure, including any width the
      // measure gained for a time signature below it (O Holy Night m. 59).
      const contentMinimum = m.events[0].condensed ? m.startPadding + m.contentWidth + m.endPadding : m.minWidth;
      let eventX = x + m.startPadding + (beatSpan === 0 ? (m.width - contentMinimum) / 2 : 0);
      for (const e of m.events) {
        // Stretch musical intervals, not the fixed room reserved for words,
        // capsule ends, and syllable separators.
        eventX += e.gap; e.x = eventX + stretch * (e.dots[0].beat - firstBeat);
        const step = dotStep(e);
        for (const [j, dot] of e.dots.entries()) dot.x = eventX + j * step + stretch * (dot.beat - firstBeat);
        eventX += e.width;
      }
      if (pass.shared) {
        const shared = pass.shared[measures.indexOf(m)];
        const lastBeat = Math.max(...shared.positions.keys());
        const surplus = m.width - shared.start - shared.end - shared.content;
        for (const e of m.events) {
          for (const dot of e.dots) dot.x = m.x + shared.start + shared.positions.get(dot.beat)! + (lastBeat ? surplus * dot.beat / lastBeat : surplus / 2);
          e.x = e.dots[0].x;
        }
      }
      x += m.width;
    }
    // Tighten two-dot capsules crossing an ordinary barline after justification.
    // Move only the pair inward, preserving room to neighboring capsules and
    // enough space for the lyrics and any syllable-separating hyphen.
    for (let i = 1; !pass.shared && i < system.measures.length; i++) {
      const previous = system.measures[i - 1], current = system.measures[i];
      const last = previous.events.at(-1)!, first = current.events[0];
      if (last.group !== first.group || previous.source.endBarline !== 'normal') continue;
      const g = groups[last.group];
      const twoDots = g.length === 2 && g.every(e => e.event.kind === 'note' && e.dots.length === 1);
      const sameWord = ['begin', 'middle'].includes(last.event.lyrics[0]?.syllabic) &&
        ['middle', 'end'].includes(first.event.lyrics[0]?.syllabic);
      if (twoDots) {
        const textSpace = last.event.lyrics.length && first.event.lyrics.length
          ? lyricRight(last) + lyricInset(first) + (sameWord ? hyphenSpace : 12) : 0;
        const spacing = Math.max(p.beatSpacing + first.gap, 2 * p.dotRadius + p.dotGap, textSpace);
        const shift = Math.max(0, (first.dots[0].x - last.dots[0].x - spacing) / 2);
        last.x += shift; last.dots[0].x += shift;
        first.x -= shift; first.dots[0].x -= shift;
      }
      if (!twoDots && !sameWord) continue;
      // Transfer measure space so the barline bisects the final dot gap.
      const boundary = (last.dots.at(-1)!.x + first.dots[0].x) / 2;
      const right = current.x + current.width;
      previous.width = boundary - previous.x;
      current.x = boundary;
      current.width = right - boundary;
    }
    nextTop = Math.max(top + p.systemStep - staffHeight * (1 - system.scale), ...system.measures.filter(m => changes.has(m.source)).map(m => top + meterY(m, system.scale) + Math.max(9, p.capsuleHeight / 2) + 40));
    systems.push(system);
    row++;
    if (row === p.systems) { page++; row = 0; }
  }
  return systems;
  };
  // If page 1 has fewer staves than later pages, let the space reserved for
  // its opening marks (tempo word, metronome, direction rows) overlap the
  // title area, just enough to fit another staff. The staff itself stays below
  // the titles; the marks rise beside them, so this needs an empty left title.
  const openingMarks = measures[0].source.directions;
  const reserved = (() => {
    const indexed = p.pitchIndexPages !== 'even';
    const text = directionTextRow(openingMarks).filter(d => !aboveIndex(d, true, indexed)).length ? 1 : 0;
    const metronomes = openingMarks.filter(d => d.kind === 'tempo' && d.metronome).length;
    const words = openingMarks.filter(d => aboveIndex(d, true, indexed)).length;
    return (indexed ? Math.max(text, metronomes) + words : text + metronomes) * 20 + (openingMarks.some(d => d.kind === 'rehearsal') ? rehearsalBoxLift : 0);
  })();
  const firstPageCount = (list: SystemLayout[]): number => list.filter(s => s.page === 1).length;
  let systems = paginate(0);
  if (hasTitles && !p.leftTitle && !aloneCount && reserved > 0 && firstPageCount(systems) < p.systems && systems.at(-1)!.page > 1) {
    let fitted: SystemLayout[] | undefined;
    for (let raise = 2; raise <= reserved && !fitted; raise += 2) {
      const attempt = paginate(raise);
      if (firstPageCount(attempt) > firstPageCount(systems)) fitted = attempt;
    }
    // Pagination positions measures in place, so restore the chosen layout.
    systems = fitted ?? paginate(0);
  }
  // Rests after a multi-measure rest keep its row only on its own staff.
  for (const [e, { multi, pitch }] of multiRestFollowers) if (e.measure.system !== multi.measure.system) e.pitch = pitch;
  // A page that holds fewer than `systems` staves, because the next would not
  // fit, shares its spare height equally between them (O Holy Night page 1;
  // Rutter Gloria pages 1-3, whose titles and cue staves leave room for four). The first
  // staff stays in place; the last page keeps its normal spacing.
  for (let n = 1; n < systems.at(-1)!.page; n++) {
    const onPage = systems.filter(s => s.page === n);
    if (onPage.length < 2 || onPage.length >= p.systems) continue;
    const spare = p.height - p.margin - sparsePageBottom - systemBottom(onPage.at(-1)!, false);
    onPage.forEach((s, i) => { s.top += Math.max(0, spare) * i / (onPage.length - 1); });
  }
  // A word broken across staffs shares a baseline only within each staff:
  // syllables on different staffs keep their own heights (No Small Wonder
  // mm. 26-27, "a-" / "dore"). Raising lyrics only frees space, so the
  // pagination above remains valid. Divisi voices keep their shared offsets.
  if (!pass.shared) for (const word of words) {
    const bySystem = new Map<SystemLayout, LyricSpan[]>();
    for (const span of word) {
      const system = span.first.measure.system;
      if (!bySystem.has(system)) bySystem.set(system, []);
      bySystem.get(system)!.push(span);
    }
    if (bySystem.size < 2) continue;
    for (const group of bySystem.values()) {
      const baselines = wordBaselines(group.map(span => span.natural!), p.semitoneStep);
      group.forEach((span, i) => { span.lyricOffset = baselines[i]; });
    }
  }
  const pageCount = systems.at(-1)!.page;
  const pages: PageScene[] = [];
  for (let n = 1; n <= pageCount; n++) {
    const onPage = systems.filter(s => s.page === n);
    const plans: SystemPlan[] = onPage.map(s => ({ top: s.top, right: s.right, scale: s.scale, measures: s.measures.map(m => ({ number: m.source.number, label: m.source.pickup ? '' : measureLabel(m.source), width: m.width })) }));
    const scene = layoutBlankPage({ ...p, pages: pageCount }, n, plans);
    scene.title = [p.centerTitle, p.centerSubtitle].filter(Boolean).join(' — ') || 'Accessible Choral Notation';
    const pageFirst = onPage[0].measures[0].source, pageLast = onPage.at(-1)!.measures.at(-1)!.source;
    scene.description = `Accessible Choral Notation, ${score.part.name}, measures ${measureLabel(pageFirst)}–${measureLabel(pageLast)}. ${p.noteColorMode === 'pitch-based' ? 'Pitch-colored' : 'Black'} dots are sung; white dots are rests. Full dots are whole beats and semicircles half beats. ${onPage.some(sys => sys.measures.some(m => m.events[0].multiRest)) ? 'A bar with a number is a multi-measure rest lasting that many measures. ' : ''}${onPage.some(sys => sys.measures.some(m => m.events[0].condensed && !m.events[0].multiRest)) ? (p.condenseRests === 'all' ? 'Whole-measure rests' : 'Opening whole-measure rests') + ' show one white dot with their beat count. ' : ''}${[...new Set(onPage.flatMap(s => s.measures.map(m => meterBeats(m.source))))].join(' or ')} ACN beats per measure. Pitch increases vertically from C3 to G+4.`;
    // Bars are painted after the capsules so measure boundaries remain visible.
    scene.shapes = scene.shapes.filter(s => s.role !== 'barline');
    pages.push(scene);
  }
  const shapes = (s: SystemLayout): Shape[] => pages[s.page - 1].shapes;
  const highPitch = (e: EventLayout): number => Math.max(e.pitch, ...(pass.shared?.[measures.indexOf(e.measure)].pitches.filter(other => other.start < value(e.event.onset) + value(e.event.duration) && other.end > value(e.event.onset)).map(other => other.pitch) ?? []));
  // Top edge of a capsule at `pitch`. A compact staff scales positions about
  // that edge, so a capsule's top touches the same pitch line as on a full
  // staff while keeping its size (user, Rutter Gloria mm. 185-192 vs m. 193).
  const capsuleTop = (system: SystemLayout, pitch: number): number => system.top + ((68 - pitch) * p.semitoneStep - p.capsuleHeight / 2) * system.scale;
  const y = (e: EventLayout): number => capsuleTop(e.measure.system, e.pitch) + p.capsuleHeight / 2;
  for (const g of groups) {
    const segments = new Map<SystemLayout, EventLayout[]>();
    for (const e of g) { const s = e.measure.system; if (!segments.has(s)) segments.set(s, []); segments.get(s)!.push(e); }
    for (const [system, events] of segments) {
      const first = events[0], last = events.at(-1)!, openLeft = first !== g[0], openRight = last !== g.at(-1);
      if (first.multiRest) {
        // Traditional multi-measure rest: a thick bar with end strokes, centered
        // in its measure at the rest row, with the measure count above it.
        const m = first.measure, cy = y(first), thickness = p.capsuleHeight / 2, stroke = 1.4 * p.capsuleHeight;
        const startX = m.x + p.measureStartPadding + condensedMeasurePad;
        const endInset = m.source.endBarline === 'end' ? 12.5 * p.barLineWidth : m.source.endBarline === 'double' ? 4 + p.barLineWidth / 2 : 0;
        const endX = m.x + m.width - p.measureEndPadding - condensedMeasurePad - endInset;
        const target = shapes(system), eventId = first.event.id;
        target.push({ kind: 'rect', x: startX, y: cy - thickness / 2, width: endX - startX, height: thickness, fill: '#000000', role: 'multi-rest-bar', eventId });
        for (const x of [startX, endX]) target.push({ ...line(x, cy - stroke / 2, x, cy + stroke / 2, '#000000', 2 * p.barLineWidth, 'multi-rest-bar'), eventId });
        const count = String(first.multiRest), countY = cy - p.capsuleHeight - 4 - multiRestCountSize / 2;
        const countWidth = measureText(count, multiRestCountSize, p.serifFont, 700);
        target.push({ kind: 'rect', x: (startX + endX) / 2 - countWidth / 2 - 3, y: countY - multiRestCountSize / 2, width: countWidth + 6, height: multiRestCountSize,
          fill: '#ffffff', opacity: p.lyricBackgroundOpacity, role: 'multi-rest-count-background', eventId });
        target.push({ kind: 'text', text: count, x: (startX + endX) / 2, y: countY, size: multiRestCountSize, bold: true, fontFamily: p.serifFont,
          anchor: 'middle', fill: '#000000', role: 'multi-rest-count', eventId });
        continue;
      }
      if (first.condensed) {
        const dot = first.dots[0], height = p.capsuleHeight + condensedLift;
        shapes(system).push({ kind: 'path', d: capsule(dot.x - condensedLeft, dot.x + condensedRight(first), y(first), height, false, false), fill: capsuleFill, role: 'capsule-condensed-rest', eventId: first.event.id });
        shapes(system).push({ kind: 'text', text: condensedLabel(first), x: dot.x + p.dotRadius + condensedLabelGap, y: y(first), size: condensedSize,
          fontWeight: p.lyricFontWeight, fontFamily: weightedFamily(p.sansSerifFont, p.lyricFontWeight), anchor: 'start', fill: '#000000', role: 'rest-count', eventId: first.event.id });
        continue;
      }
      const left = openLeft ? system.left : first.dots[0].x - capsuleInset;
      const right = openRight ? system.right : last.dots.at(-1)!.x + capsuleInset;
      shapes(system).push({ kind: 'path', d: capsule(left, right, y(first), p.capsuleHeight, openLeft, openRight), fill: capsuleFill, role: `capsule${openLeft ? '-continued-left' : ''}${openRight ? '-continued-right' : ''}`, eventId: first.event.id });
      const held = events.find(e => e.event.fermata);
      if (held) {
        // Center on the actual capsule segment, including continued ends.
        // A filled arch avoids dependence on music-font glyph availability.
        // A held rest inside a sung capsule centers over its own dots.
        // A held note sharing its capsule with earlier or later notes centers
        // over its own stretch of the capsule (Go Where I Send Thee m. 79).
        const overRest = held.event.kind === 'rest' && events.some(e => e.event.kind === 'note');
        // A held note reached by ties holds the whole tied note: the stretch
        // starts at the first note of its tie chain (user, Manz m. 38 "be").
        let start = held;
        for (let i = events.indexOf(held); i > 0 && score.part.spans.some(s => s.kind === 'tie' && s.from === events[i - 1].event.id && s.to === events[i].event.id); i--) start = events[i - 1];
        const heldLeft = start === events[0] ? left : start.dots[0].x - capsuleInset;
        const heldRight = held === events.at(-1) ? right : held.dots.at(-1)!.x + capsuleInset;
        const x = overRest ? (held.dots[0].x + held.dots.at(-1)!.x) / 2 : (heldLeft + heldRight) / 2, radius = p.capsuleHeight;
        const bottom = y(first) - p.capsuleHeight / 2 - 7;
        const target = shapes(system), eventId = held.event.id;
        target.push({ kind: 'rect', x: x - radius - 2, y: bottom - radius - 2,
          width: 2 * radius + 4, height: radius + 4, fill: '#ffffff',
          opacity: p.lyricBackgroundOpacity, role: 'fermata-background', eventId });
        // A short fermata is the traditional pointed (triangular) arch over its dot.
        target.push({ kind: 'path', d: held.event.fermata === 'short'
          ? `M ${x - radius} ${bottom} L ${x} ${bottom - radius} L ${x + radius} ${bottom} L ${x + radius * 0.84} ${bottom} L ${x} ${bottom - radius * 0.78} L ${x - radius * 0.84} ${bottom} Z`
          : `M ${x - radius} ${bottom} A ${radius} ${radius} 0 0 1 ${x + radius} ${bottom} L ${x + radius * 0.93} ${bottom} A ${radius * 0.93} ${radius * 0.76} 0 0 0 ${x - radius * 0.93} ${bottom} Z`,
          fill: '#000000', role: 'fermata-arch', eventId });
        target.push(circle(x, bottom - radius * 0.2, radius * 0.2, '#000000', 'fermata-dot', eventId));
      }
    }
    for (let i = 1; i < g.length; i++) {
      const e = g[i], previous = g[i - 1], lyric = e.event.lyrics[0];
      if (!lyric || previous.event.kind !== 'note' || e.measure !== previous.measure) continue;
      // A same-word syllable starting a new four-beat group gets a white
      // divider, like rest beat groups (Star Carol mm. 67, 70 "Ma-ry").
      if (!['single', 'begin'].includes(lyric.syllabic)) {
        if (meterBeats(e.measure.source) % 4 === 0 && e.dots[0].beat > 0 && e.dots[0].beat % 4 === 0) {
          const x = (e.dots[0].x + previous.dots.at(-1)!.x) / 2;
          shapes(e.measure.system).push(line(x, y(e) - p.capsuleHeight / 2, x, y(e) + p.capsuleHeight / 2, '#ffffff', 1.5, 'syllable-divider'));
        }
        continue;
      }
      const x = (e.dots[0].x + previous.dots.at(-1)!.x) / 2;
      shapes(e.measure.system).push(line(x, y(e) - p.capsuleHeight / 2, x, y(e) + p.capsuleHeight / 2, wordDividerColor, 1.4, 'word-divider'));
    }
  }
  for (const e of flat) {
    const target = shapes(e.measure.system), fill = e.event.kind === 'note' ? noteColor(e.pitch, p.noteColorMode) : '#ffffff';
    for (const dot of e.multiRest ? [] : e.dots) target.push(dot.half ?
      { kind: 'path', d: halfDot(dot.x, y(e), p.dotRadius, dot.edge!), fill, role: `${e.event.kind === 'note' ? 'sung' : 'rest'}-half-${dot.edge}`, eventId: e.event.id } :
      circle(dot.x, y(e), p.dotRadius, fill, e.event.kind === 'note' ? 'sung-dot' : 'rest-dot', e.event.id));
    // A staccato: a small dot just above the capsule, centered over the
    // note's dots, halfway between the two dots of a two-dot note (user, Go
    // Where I Send Thee m. 35 "the door").
    if (e.event.staccato) {
      const cx = (e.dots[0].x + e.dots.at(-1)!.x) / 2, cy = y(e) - p.capsuleHeight / 2 - staccatoGap - staccatoRadius;
      target.push(circle(cx, cy, staccatoRadius + 1.5, '#ffffff', 'staccato-background', e.event.id));
      target.push(circle(cx, cy, staccatoRadius, '#000000', 'staccato', e.event.id));
    }
    // A fall: a wavy line descending beneath the capsule across the note's
    // full duration, from its first dot to its last (user, Go Where I Send
    // Thee m. 51 "I").
    if (e.event.fall) {
      const top = y(e) + p.capsuleHeight / 2 + fallGap + fallAmplitude;
      const x0 = e.dots[0].x - p.dotRadius, x1 = e.dots.at(-1)!.x + p.dotRadius;
      target.push({ kind: 'path', d: wavyLine(x0, top, x1, top + fallDrop, fallAmplitude, fallStroke), fill: '#000000', role: 'fall', eventId: e.event.id });
    }
    // A tenuto: a short line just above the capsule (above any staccato
    // dot), centered over the note's dots (user, Go Where I Send Thee m. 48
    // "don't", m. 53 "for").
    if (e.event.tenuto) {
      const cx = (e.dots[0].x + e.dots.at(-1)!.x) / 2;
      const top = y(e) - p.capsuleHeight / 2 - (e.event.staccato ? staccatoRoom : 0) - tenutoCenter - tenutoThickness / 2;
      target.push({ kind: 'rect', x: cx - tenutoLength / 2 - 1.5, y: top - 1.5, width: tenutoLength + 3, height: tenutoThickness + 3, fill: '#ffffff',
        opacity: p.lyricBackgroundOpacity, role: 'tenuto-background', eventId: e.event.id });
      target.push({ kind: 'rect', x: cx - tenutoLength / 2, y: top, width: tenutoLength, height: tenutoThickness, fill: '#000000', role: 'tenuto', eventId: e.event.id });
    }
    // An unstress mark: a small cup, open at the top, above any staccato or
    // tenuto, centered over the note's dots (user, Rutter Gloria m. 77 "tis.").
    if (e.event.unstress) {
      const cx = (e.dots[0].x + e.dots.at(-1)!.x) / 2;
      const bottom = y(e) - p.capsuleHeight / 2 - (e.event.staccato ? staccatoRoom : 0) - (e.event.tenuto ? tenutoRoom : 0) - unstressGap - unstressStroke / 2;
      const top = bottom - unstressDepth, rx = unstressWidth / 2, ry = unstressDepth, t = unstressStroke;
      target.push({ kind: 'rect', x: cx - rx - 1.5 - t / 2, y: top - 1.5, width: unstressWidth + t + 3, height: unstressDepth + t + 3, fill: '#ffffff',
        opacity: p.lyricBackgroundOpacity, role: 'unstress-background', eventId: e.event.id });
      // Line segments rather than arcs, so generic path bounds stay exact.
      const half = (a: number, b: number, reverse: boolean): string[] => Array.from({ length: 13 }, (_, i) => {
        const angle = Math.PI * (reverse ? 12 - i : i) / 12;
        return `${(cx - a * Math.cos(angle)).toFixed(2)} ${(top + b * Math.sin(angle)).toFixed(2)}`;
      });
      const outer = half(rx + t / 2, ry + t / 2, false), inner = half(rx - t / 2, ry - t / 2, true);
      target.push({ kind: 'path', d: `M ${outer[0]} L ${[...outer.slice(1), ...inner].join(' L ')} Z`, fill: '#000000', role: 'unstress', eventId: e.event.id });
    }
    // An accent: a traditional ">" just above the capsule (above any
    // staccato dot, as in traditional notation), over the note's first dot.
    if (e.event.accent) {
      const x = e.dots[0].x, bottom = y(e) - p.capsuleHeight / 2 - accentGap - (e.event.staccato ? staccatoRoom : 0) - (e.event.tenuto ? tenutoRoom : 0) - (e.event.unstress ? unstressRoom : 0), top = bottom - accentHeight, thick = 1.3;
      target.push({ kind: 'rect', x: x - accentWidth / 2 - 1.5, y: top - 1.5, width: accentWidth + 3, height: accentHeight + 3, fill: '#ffffff',
        opacity: p.lyricBackgroundOpacity, role: 'accent-background', eventId: e.event.id });
      target.push({ kind: 'path', d: `M ${x - accentWidth / 2} ${top} L ${x + accentWidth / 2} ${top + accentHeight / 2} L ${x - accentWidth / 2} ${bottom} L ${x - accentWidth / 2} ${bottom - thick} L ${x + accentWidth / 2 - 2.2 * thick} ${top + accentHeight / 2} L ${x - accentWidth / 2} ${top + thick} Z`,
        fill: '#000000', role: 'accent', eventId: e.event.id });
    }
    if (e.event.breathAfter) {
      const parenthesized = e.event.breathAfter === 'parenthesized', rest = breathRest(e);
      let x = e.dots.at(-1)!.x + capsuleInset + breathGap;
      // The stroke's middle is level with its capsule's middle (user); below a
      // following rest it starts breathGap under the rest's capsule.
      let cy = y(e);
      if (rest) {
        x = (rest.dots[0].x + rest.dots.at(-1)!.x) / 2 - (breathWidth + (parenthesized ? 2 * parenWidth : 0)) / 2;
        cy = y(rest) + p.capsuleHeight / 2 + breathGap + caesuraHeight / 2;
      }
      // A parenthesis's ink centers about a tenth of an em below its text center.
      const paren = (text: string): void => {
        target.push({ kind: 'text', text, x, y: cy - 0.1 * parenSize, size: parenSize, fontFamily: p.serifFont,
          anchor: 'start', fill: '#000000', role: 'breath-paren', eventId: e.event.id });
      };
      if (parenthesized) { paren('('); x += parenWidth; }
      const x0 = x + caesuraStroke / 2, x1 = x + breathWidth - caesuraStroke / 2;
      target.push({ ...line(x0, cy + caesuraHeight / 2, x1, cy - caesuraHeight / 2, '#000000', caesuraStroke, 'breath-mark'), eventId: e.event.id });
      if (parenthesized) { x += breathWidth; paren(')'); }
    }
  }
  // White rest dividers align to measure beat groups, never to capsule-relative counts.
  for (const m of measures) {
    // 12/8 rests are grouped by the dotted group dividers instead.
    if (meterBeats(m.source) % 4 !== 0 || (m.source.meter.numerator === 12 && m.source.meter.denominator === 8 && meterBeats(m.source) === 12)) continue;
    const dots = m.events.flatMap(e => e.dots.map(dot => ({ e, dot })));
    for (let i = 1; i < dots.length; i++) {
      const a = dots[i - 1], b = dots[i];
      if (b.dot.beat > 0 && b.dot.beat % 4 === 0 && a.e.event.kind === 'rest' && b.e.event.kind === 'rest' && a.e.group === b.e.group) {
        const x = (a.dot.x + b.dot.x) / 2;
        shapes(m.system).push({ ...line(x, y(b.e) - p.capsuleHeight / 2, x, y(b.e) + p.capsuleHeight / 2, '#ffffff', 1.5, 'rest-divider'), eventId: b.e.event.id });
      }
      // A sung note held across a four-beat group, or continued there without
      // a new syllable, gets the same white divider (user, Go Where I Send
      // Thee mm. 42 and 50, "door!" held for eight beats).
      // Compound meters (6/8, 12/8, 6/4) group their beats in threes, so only
      // simple meters take these four-beat dividers.
      const compound = m.source.meter.numerator > 3 && m.source.meter.numerator % 3 === 0;
      if (!compound && b.dot.beat > 0 && b.dot.beat % 4 === 0 && a.e.event.kind === 'note' && b.e.event.kind === 'note' && a.e.group === b.e.group &&
          (a.e === b.e || !b.e.event.lyrics.length)) {
        const x = (a.dot.x + b.dot.x) / 2;
        shapes(m.system).push({ ...line(x, y(b.e) - p.capsuleHeight / 2, x, y(b.e) + p.capsuleHeight / 2, '#ffffff', 1.5, 'sustain-divider'), eventId: b.e.event.id });
      }
    }
  }
  const lyricText = (target: Shape[], text: string, x: number, y: number, eventId: string, role: string): void => {
    const width = measureText(text, p.lyricSize, p.sansSerifFont, p.lyricFontWeight);
    target.push({ kind: 'rect', x: x - 2, y: y - p.lyricSize / 2 - 2, width: width + 4, height: p.lyricSize + 4, fill: '#ffffff', opacity: p.lyricBackgroundOpacity, role: 'lyric-background', eventId });
    target.push({ kind: 'text', text, x, y, size: p.lyricSize, fontWeight: p.lyricFontWeight, fontFamily: weightedFamily(p.sansSerifFont, p.lyricFontWeight), anchor: 'start', role, eventId });
  };
  const lyricX = (e: EventLayout): number => {
    const g = groups[e.group];
    // Center each word/syllable's own two-dot group, including groups within
    // a shared capsule and pairs split into multiple source events.
    const pair: Dot[] = [];
    for (let i = g.indexOf(e); i < g.length; i++) {
      const item = g[i];
      if (item.event.kind !== 'note' || item.measure !== e.measure ||
          (item !== e && item.event.lyrics.length > 0)) break;
      pair.push(...item.dots);
    }
    const center = pair.length === 2 ? (pair[0].x + pair[1].x) / 2 : e.dots[0].x;
    return center - lyricInset(e);
  };
  // A lyric's one-off raise, in pitch spaces, applied after all automatic
  // placement (user, Bogoroditse Devo m. 24 "spa"; see AGENTS.md).
  for (const span of lyrics) span.lyricOffset -= (span.first.event.lyrics[0].raise ?? 0) * p.semitoneStep;
  for (const span of lyrics) {
    const first = span.first, lyric = first.event.lyrics[0];
    const involved = [...new Set(span.events.map(e => e.measure.system))];
    for (const system of involved) {
      const target = shapes(system), here = span.events.filter(e => e.measure.system === system), starts = here[0] === first;
      const baseline = system.top + span.lyricOffset;
      let start = system.left;
      if (starts) {
        lyricText(target, lyric.text, lyricX(first), baseline, first.event.id, 'lyric');
        start = lyricX(first) + measureText(lyric.text, p.lyricSize, p.sansSerifFont, p.lyricFontWeight);
      }
      const last = here.at(-1)!, index = flat.indexOf(last), next = flat[index + 1];
      const continues = last !== span.events.at(-1);
      const sustained = span.events.reduce((count, e) => count + e.dots.length, 0) > 1;
      const splitWord = !continues && ['begin', 'middle'].includes(lyric.syllabic);
      const end = continues ? system.right : next?.measure.system === system ? (next.event.lyrics.length ? lyricX(next) : next.x) - 10 : Math.min(system.right - 4, last.measure.x + last.measure.width - 8);
      const availableEnd = end - (splitWord ? 12 : 0);
      // When the syllable ends with its capsule, stop at that capsule's edge.
      // Keep an otherwise warranted extension even if this trimming shortens it.
      const underscoreEnd = Math.min(availableEnd,
        !continues && groups[last.group].at(-1) === last ? last.dots.at(-1)!.x + capsuleInset : Infinity);
      // A trailing extension signals continuation onto the next system even
      // when it is shorter than the usual threshold for optional underscores.
      if (sustained && underscoreEnd > start && (continues || availableEnd - start >= p.lyricContinuationMinLength)) {
        target.push({ kind: 'rect', x: start, y: baseline - p.lyricSize / 2 - 2, width: Math.min(system.right, underscoreEnd + 2) - start, height: p.lyricSize + 4, fill: '#ffffff', opacity: p.lyricBackgroundOpacity, role: 'lyric-background', eventId: first.event.id });
        const underscoreY = baseline + p.lyricSize * 0.45;
        target.push({ ...line(start, underscoreY, underscoreEnd, underscoreY, '#202020', 1, 'lyric-continuation'), eventId: first.event.id });
      }
      // Without an extension, center the hyphen between the two syllables.
      const nextText = next?.measure.system === system && next.event.lyrics.length ? lyricX(next) : end + 10;
      // Between syllables at different heights, the hyphen sits midway.
      const nextSpan = lyrics[lyrics.indexOf(span) + 1];
      const between = nextSpan && nextSpan.first === next && next.measure.system === system;
      let hyphenY = between ? system.top + (span.lyricOffset + nextSpan.lyricOffset) / 2 : baseline;
      const hyphenX = sustained ? end - 5 : (start + nextText - hyphenWidth) / 2;
      // A midway hyphen that would sit on a capsule drops to the lower
      // syllable's baseline (Bogoroditse Devo m. 27, NAH- over the low C).
      if (between && flat.some(e => e.measure.system === system && e.dots.some(dot =>
        dot.x + capsuleInset > hyphenX - 2 && dot.x - capsuleInset < hyphenX + hyphenWidth + 2) &&
        Math.abs(y(e) - hyphenY) < p.capsuleHeight / 2 + p.lyricSize / 2)) hyphenY = system.top + Math.max(span.lyricOffset, nextSpan.lyricOffset);
      if (splitWord && end - start > 5) lyricText(target, '-', hyphenX, hyphenY, first.event.id, 'lyric-hyphen');
    }
  }
  const positionX = (m: MeasureLayout, onset: Rational): number => {
    const time = beats(onset);
    if (time <= 0) return m.x;
    if (time >= beats(m.source.duration)) return m.x + m.width;
    if (pass.shared) {
      const shared = pass.shared[measures.indexOf(m)], times = [...shared.positions.keys()];
      const last = Math.max(...times), surplus = m.width - shared.start - shared.end - shared.content;
      const anchor = (beat: number): number => m.x + shared.start + shared.positions.get(beat)! + (last ? surplus * beat / last : surplus / 2);
      const before = Math.max(...times.filter(beat => beat <= time));
      const after = Math.min(...times.filter(beat => beat > time));
      const endTime = Number.isFinite(after) ? after : beats(m.source.duration);
      const endX = Number.isFinite(after) ? anchor(after) : m.x + m.width;
      return anchor(before) + (time - before) / (endTime - before) * (endX - anchor(before));
    }
    const e = [...m.events].reverse().find(e => beats(e.event.onset) <= time)!;
    const next = m.events[m.events.indexOf(e) + 1];
    return e.x + (time - beats(e.event.onset)) / beats(e.event.duration) * ((next?.x ?? m.x + m.width - m.endPadding) - e.x);
  };
  // Twelve ACN beats are displayed as two six-beat groups within the
  // original numbered measure. Put the divider between dot columns.
  const subdivided = (m: MeasureLayout): boolean => meterBeats(m.source) === 12 && beats(m.source.duration) === 12;
  const subdivisionX = (m: MeasureLayout, at = 6): number => {
    const dots = m.events.flatMap(e => e.dots);
    const before = dots.filter(dot => dot.beat < at), after = dots.filter(dot => dot.beat >= at);
    return before.length && after.length
      ? (Math.max(...before.map(dot => dot.x)) + Math.min(...after.map(dot => dot.x))) / 2
      : m.x + m.width * at / 12;
  };
  // In 12/8 each six-beat half is two dotted-quarter groups of three: a
  // shorter dotted line, two staff spaces (four semitones) short of the top
  // and bottom lines, divides them (user, O Holy Night mm. 34-45).
  const compoundTwelve = (m: MeasureLayout): boolean => subdivided(m) && m.source.meter.numerator === 12 && m.source.meter.denominator === 8;
  /** A metronome mark: an ACN capsule of the tempo unit's beats, "=" and its rate. Returns its left edge. */
  const drawMetronome = (target: Shape[], mark: { unit: Rational; bpm: number }, centerY: number, place: (total: number) => number): number => {
    const count = value(mark.unit) / beatUnit;
    if (!Number.isInteger(count) || count < 1 || count > 16) throw new Error('Metronome capsules require 1–16 whole ACN beats per tempo unit.');
    const size = 16, label = `= ${mark.bpm}`;
    const width = 2 * capsuleInset + (count - 1) * metronomeDotStep;
    const left = place(width + 8 + measureText(label, size, p.serifFont));
    target.push({ kind: 'path', d: capsule(left, left + width, centerY, p.capsuleHeight, false, false), fill: capsuleFill, role: 'tempo-capsule' });
    for (let i = 0; i < count; i++) target.push(circle(left + capsuleInset + i * metronomeDotStep, centerY, p.dotRadius, '#000000', 'tempo-dot'));
    target.push({ kind: 'text', x: left + width + 8, y: centerY, text: label, size, fontFamily: p.serifFont, anchor: 'start', role: 'tempo-value' });
    return left;
  };
  for (const system of systems) {
    const target = shapes(system), top = system.top, bottom = top + staffHeight * system.scale;
    const bar = (x: number, width = p.barLineWidth): void => { target.push(line(x, top, x, bottom, '#000000', width, 'barline')); };
    bar(system.left);
    // A section title is centered on the page above all of the system's other
    // marks (user, Rutter Gloria "Finale").
    const section = system.measures[0].source.section;
    if (section !== undefined) target.push({ kind: 'text', x: p.width / 2, y: top - 30 - sectionRoom / 2, text: section, size: sectionTitleSize,
      fontFamily: p.serifFont, anchor: 'middle', bold: true, role: 'section-title' });
    for (const [index, m] of system.measures.entries()) {
      const right = m.x + m.width;
      // A dotted line, so the half-measure grouping is not read as a barline.
      if (subdivided(m)) target.push({ ...(line(subdivisionX(m), top, subdivisionX(m), bottom, '#999999', 2 * p.barLineWidth, 'subdivision-barline') as Extract<Shape, {kind: 'line'}>), dash: `${2 * p.barLineWidth} ${4 * p.barLineWidth}`, measureNumber: m.source.number });
      if (compoundTwelve(m) && !m.events.some(e => e.condensed || e.multiRest)) for (const at of [3, 9]) {
        const x = subdivisionX(m, at), inset = 4 * p.semitoneStep * system.scale;
        target.push({ ...(line(x, top + inset, x, bottom - inset, '#999999', 2 * p.barLineWidth, 'group-divider') as Extract<Shape, {kind: 'line'}>), dash: `${2 * p.barLineWidth} ${4 * p.barLineWidth}`, measureNumber: m.source.number });
      }
      if (m.source.endBarline !== 'end' || m.source.repeatCount) bar(right);
      if (m.source.startRepeat) {
        bar(m.x + 1, 2.5); bar(m.x + 5);
        for (const offset of [-5, 5]) target.push(circle(m.x + 10, top + (bottom - top) / 2 + offset, 1.7, '#000000', 'repeat-dot'));
      }
      if (m.source.repeatCount) {
        bar(right - 1, 2.5); bar(right - 5);
        for (const offset of [-5, 5]) target.push(circle(right - 10, top + (bottom - top) / 2 + offset, 1.7, '#000000', 'repeat-dot'));
      } else if (m.source.endBarline === 'end') {
        const thickWidth = 6 * p.barLineWidth;
        const thickX = right - thickWidth / 2;
        bar(thickX, thickWidth);
        bar(thickX - 9 * p.barLineWidth);
      }
      else if (m.source.endBarline === 'double') bar(right - 4);
      let directionRow = 0;
      // Rehearsal letters and textual tempo/expression marks share one row:
      // letters first, then text to their right.
      const textual = directionTextRow(m.source.directions).filter(d => !aboveIndex(d, m === measures[0], pages[0].hasPitchIndex));
      // Rehearsal letters are always framed in a rounded square, whatever the
      // source styling; the square sits a little higher to clear the staff.
      // Text beside it stays at the usual height, so every tempo and
      // expression word is the same distance above the top line (user,
      // Rutter Gloria mm. 244-245: "poco rall.", [12] "a tempo").
      const boxLift = textual.some(d => d.kind === 'rehearsal') ? rehearsalBoxLift : 0;
      if (textual.length) {
        const rowY = top - 12 - directionRow++ * 20, y = rowY - boxLift, baseline = rowY + 20 * 0.35;
        let x = m.x + (index === 0 ? 36 : 8);
        for (const d of textual) {
          const rehearsal = d.kind === 'rehearsal', size = rehearsal ? 20 : 14;
          const text = rehearsal ? d.text + primeMarks(m.source) : d.text;
          // Tempo words ("Brightly", "rall.") are bold upright; expressions stay italic.
          const tempo = d.kind === 'tempo';
          const textWidth = measureText(text, size, p.serifFont, tempo ? 700 : 400);
          if (rehearsal) {
            const height = rehearsalBoxSize, width = Math.max(height, textWidth + 10);
            target.push({ kind: 'rect', x, y: y - height / 2, width, height, radius: 4, fill: '#ffffff', stroke: '#000000', strokeWidth: 1.2, role: 'rehearsal-box' });
            target.push({ kind: 'text', x: x + width / 2, y, text, size, fontFamily: p.serifFont, anchor: 'middle', role: d.kind });
            x += width + 12;
          } else {
            target.push({ kind: 'text', x, y: baseline - size * 0.35, text, size, fontFamily: p.serifFont, anchor: 'start', ...(tempo ? { bold: true } : { italic: true }), role: d.kind });
            x += textWidth + 12;
          }
        }
      }
      for (const d of m.source.directions) {
        if (d.kind === 'dynamic') {
          const x = positionX(m, d.onset) || m.events[0].x;
          const event = [...m.events].reverse().find(e => beats(e.event.onset) <= beats(d.onset)) ?? m.events[0];
          // Under a cue stave nothing of the ACN staff rises above the cue: a
          // dynamic on a note that would meet the cue moves just left of that
          // note's capsule, level with it, reaching back into the previous
          // measure if need be (user, Rutter Gloria m. 131 f before "Lau").
          // One with room beneath the cue stays above its note as usual
          // (m. 141 mf). The cue pass decides, once the cue is drawn.
          const onNote = cueAt.has(m.source.number) && event.event.kind === 'note' && beats(d.onset) === beats(event.event.onset);
          const dynamicX = beats(d.onset) === beats(event.event.onset) ? event.x : x;
          // A modifier word ("più f", "sub. p") is part of the dynamic, set in
          // the same bold italic just before the letters. The letters alone
          // size the backing square, so the whole dynamic keeps the usual
          // height (user, Rutter Gloria m. 221).
          const split = splitDynamic(d.text), text = split.letters;
          const size = 18, side = Math.max(size + 4, measureText(text, size, p.serifFont) + 6);
          const aboveY = capsuleTop(event.measure.system, highPitch(event)) - side / 2 - 7 - articulationHeight(event.event);
          const atX = dynamicX, centerY = aboveY;
          const beside = onNote ? { beside: { id: `${m.source.number}:${m.source.directions.indexOf(d)}`, x: event.dots[0].x - capsuleInset - side / 2 - 2, y: y(event) } } : {};
          const dynamicId = split.modifier ? `${m.source.number}:${m.source.directions.indexOf(d)}` : undefined;
          target.push({ kind: 'rect', x: atX - side / 2, y: centerY - side / 2, width: side, height: side, fill: '#ffffff', role: 'dynamic-background', ...(dynamicId ? { dynamicId } : {}), ...beside });
          target.push({ kind: 'text', x: atX, y: centerY, text, size, fontFamily: p.serifFont, italic: true, bold: true, role: 'dynamic', ...(dynamicId ? { dynamicId } : {}), ...beside });
          if (split.modifier) {
            target.push({ kind: 'rect', x: 0, y: 0, width: 0, height: 0, fill: '#ffffff', role: 'dynamic-modifier-background', dynamicId, ...beside });
            target.push({ kind: 'text', x: 0, y: 0, text: split.modifier, size, fontFamily: p.serifFont, anchor: 'end', italic: true, bold: true, role: 'dynamic-modifier', dynamicId, ...beside });
            attachDynamicModifiers(target, measureText, p.serifFont);
          }
        } else if (d.kind === 'tempo' && d.metronome) {
          const opening = m === measures[0] && beats(d.onset) === 0;
          const indexed = opening && pages[0].hasPitchIndex;
          const centerY = top - 20 - (indexed ? 0 : boxLift + directionRow++ * 20);
          const left = drawMetronome(target, d.metronome, centerY, total => indexed ? p.margin + (p.guideWidth - total) / 2 : m.x + 8);
          if (aboveIndex(d, m === measures[0], indexed)) {
            target.push({ kind: 'text', x: left, y: centerY - 20, text: d.text, size: 14, fontFamily: p.serifFont, anchor: 'start', bold: true, role: 'tempo' });
          }
        }
      }
    }
    const drawMeter = (left: number, right: number, centerY: number, count: number, change?: ScoreMeasure): void => {
      const barGap = change ? 7 : 4;
      const dotSpan = right - left - 2 * (capsuleInset + barGap);
      if (dotSpan <= 0) throw new Error('Capsule end padding is too large for the time signature. Increase its available width.');
      const compactSpan = dotSpan * (count === 8 ? 1 : 0.9), step = compactSpan / Math.max(1, count - 1);
      const mark = (shape: Shape): void => { target.push({ ...shape, ...(change ? { measureNumber: change.number } : {}) }); };
      mark({ kind: 'path', d: capsule(left + barGap, right - barGap, centerY, p.capsuleHeight, false, false), fill: capsuleFill, role: change ? 'meter-change' : 'beat-example' });
      mark(line(left, centerY - 9, left, centerY + 9));
      mark(line(right, centerY - 9, right, centerY + 9));
      if (change) {
        // "8 × •" centered in the capsule: the beat count and one sung-size dot.
        const size = Math.min(11, p.capsuleHeight * 0.8), label = `${count} ×`, gap = 4;
        const labelWidth = measureText(label, size, p.sansSerifFont, 700);
        const start = (left + right - labelWidth - gap - 2 * p.dotRadius) / 2;
        mark({ kind: 'text', x: start, y: centerY, text: label, size, fontFamily: weightedFamily(p.sansSerifFont, 700), fontWeight: 700,
          anchor: 'start', fill: '#000000', role: 'meter-change-count' });
        mark(circle(start + labelWidth + gap + p.dotRadius, centerY, p.dotRadius, '#000000', 'meter-change-dot'));
        return;
      }
      for (let i = 0; i < count; i++) {
        const x = count === 1 ? (left + right) / 2 : (left + right - compactSpan) / 2 + step * i;
        mark(circle(x, centerY, Math.min(p.dotRadius, step / 3), '#000000', 'example-dot'));
      }
    };
    if (system.row === 0 && pages[system.page - 1].hasPitchIndex) {
      drawMeter(p.margin, p.margin + p.guideWidth, bottom + 20, meterBeats(system.measures[0].source) === 12 ? 6 : meterBeats(system.measures[0].source));
    }
    for (const m of system.measures.filter(m => changes.has(m.source))) {
      drawMeter(m.x, subdivided(m) ? subdivisionX(m) : m.x + m.width, top + meterY(m), subdivided(m) ? 6 : meterBeats(m.source), m.source);
    }
  }
  const absoluteTime = (position: ScorePosition): number => {
    let t = 0;
    for (const m of measures) { if (m.source.number === position.measure) return t + beats(position.onset); t += beats(m.source.duration); }
    throw new Error('Missing ending measure');
  };
  const startTimes = new Map<MeasureLayout, number>();
  let t = 0;
  for (const m of measures) { startTimes.set(m, t); t += beats(m.source.duration); }
  for (const ending of score.repeatEndings) {
    const from = absoluteTime(ending.from), to = absoluteTime(ending.to);
    const first = measures.find(m => m.source.number === ending.from.measure)!, last = measures.find(m => m.source.number === ending.to.measure)!;
    for (const system of systems) {
      const sysStart = startTimes.get(system.measures[0])!, sysEnd = startTimes.get(system.measures.at(-1)!)! + beats(system.measures.at(-1)!.source.duration);
      if (from >= sysEnd || to <= sysStart) continue;
      const left = from >= sysStart ? positionX(first, ending.from.onset) : system.left;
      const right = to <= sysEnd ? positionX(last, ending.to.onset) : system.right;
      // A zero-onset endpoint belongs to the preceding system's right edge.
      const endX = to === sysEnd ? system.right : right;
      const y = system.top - 30, target = shapes(system);
      target.push(line(left, y, endX, y, '#000000', 1, 'repeat-ending'));
      if (from >= sysStart) target.push(line(left, y, left, y + 7));
      if (to <= sysEnd) target.push(line(endX, y, endX, y + 7));
      target.push({ kind: 'text', x: left + 5, y: y + 10, text: ending.text || ending.numbers.join(', '), size: 12, anchor: 'start', fontFamily: p.serifFont, role: 'ending-label' });
    }
  }
  type HairpinSegment = { system: SystemLayout; from: number; to: number; wedge: Shape[]; connected: boolean; /** Center above its own notes, before clearance moves. */ natural: number };
  const connectedDynamics: { labels: Extract<Shape, {kind: 'text'}>[]; boxes: Extract<Shape, {kind: 'rect'}>[]; wedge: Shape[]; segment: HairpinSegment }[] = [];
  const hairpinSegments: HairpinSegment[] = [];
  for (const h of score.part.hairpins ?? []) {
    const from = absoluteTime(h.from), to = absoluteTime(h.to);
    const affected = flat.filter(e => {
      const start = startTimes.get(e.measure)! + beats(e.event.onset);
      return start <= to && start + beats(e.event.duration) > from;
    });
    const highest = Math.max(...affected.map(highPitch));
    for (const system of systems) {
      const first = system.measures[0], last = system.measures.at(-1)!;
      const sysStart = startTimes.get(first)!, sysEnd = startTimes.get(last)! + beats(last.source.duration);
      if (from >= sysEnd || to <= sysStart) continue;
      const segmentStart = Math.max(from, sysStart), segmentEnd = Math.min(to, sysEnd);
      const anchor = (position: ScorePosition): number => {
        const m = measures.find(m => m.source.number === position.measure)!;
        if (beats(position.onset) === 0) return m.events[0].dots[0].x;
        if (beats(position.onset) === beats(m.source.duration)) return m.events.at(-1)!.dots.at(-1)!.x + capsuleInset;
        return positionX(m, position.onset);
      };
      const target = shapes(system);
      // An endpoint on a barline at a system break (e.g. "to" = beat 1 of the
      // next system's first measure) belongs to the other system: this
      // segment runs to the system edge and does not attach to that
      // measure's dynamic (Bogoroditse Devo mm. 20-21, 25-26).
      const inSystem = (position: ScorePosition): boolean => system.measures.some(m => m.source.number === position.measure);
      const startsHere = from >= sysStart && inSystem(h.from), endsHere = to <= sysEnd && inSystem(h.to);
      let left = startsHere ? anchor(h.from) : system.left;
      let right = endsHere ? anchor(h.to) : system.right;
      // Shapes are stored per page, and the opening measures of two systems
      // share an x. A dynamic belongs to the first system on its page whose
      // bottom staff line lies below it (Bogoroditse Devo: the m. 16
      // crescendo must not claim m. 21's ff).
      const ownerOf = (y: number): SystemLayout | undefined => systems
        .filter(s => s.page === system.page && y < s.top + staffHeight * s.scale).sort((a, b) => a.top - b.top)[0];
      const endpointDynamic = (x: number): Extract<Shape, {kind: 'text'}> | undefined =>
        target.find((shape): shape is Extract<Shape, {kind: 'text'}> => shape.kind === 'text' && shape.role === 'dynamic' && Math.abs(shape.x - x) < 1e-6 &&
          ownerOf(shape.y) === system);
      const startDynamic = startsHere ? endpointDynamic(left) : undefined;
      const endDynamic = endsHere ? endpointDynamic(right) : undefined;
      // A hairpin starting or ending at a dynamic points at its letters: it
      // stops a small gap short of them, on their vertical center.
      const backingOf = (label: Extract<Shape, {kind: 'text'}>): Extract<Shape, {kind: 'rect'}> => target.find((shape): shape is Extract<Shape, {kind: 'rect'}> =>
        shape.kind === 'rect' && shape.role === 'dynamic-background' &&
        Math.abs(shape.x + shape.width / 2 - label.x) < 1e-6 && Math.abs(shape.y + shape.height / 2 - label.y) < 1e-6)!;
      const labels = [startDynamic, endDynamic].filter((label): label is Extract<Shape, {kind: 'text'}> => !!label);
      const boxes = labels.map(backingOf);
      if (startDynamic) left = backingOf(startDynamic).x + backingOf(startDynamic).width + 4;
      if (endDynamic) right = backingOf(endDynamic).x - 4;
      // Otherwise a hairpin spans whole capsules: one starting on a capsule's
      // first note begins at the capsule's left end, and one ending where the
      // next capsule begins stops at the right end of the capsule before (user,
      // Star Carol mm. 11'-12', crescendo over "hem ... and").
      const eventAt = (position: ScorePosition): EventLayout | undefined => {
        const m = measures.find(m => m.source.number === position.measure)!;
        return m.events.find(e => beats(e.event.onset) === beats(position.onset));
      };
      const opensCapsule = (e: EventLayout | undefined): e is EventLayout => !!e && groups[e.group][0] === e;
      const startEvent = eventAt(h.from), endEvent = eventAt(h.to);
      if (startsHere && !startDynamic && opensCapsule(startEvent) && startEvent.measure.system === system) left = startEvent.dots[0].x - capsuleInset;
      if (endsHere && !endDynamic && opensCapsule(endEvent) && endEvent.group > 0) {
        const before = groups[endEvent.group - 1].at(-1)!;
        if (before.measure.system === system && before.event.kind === 'note') right = before.dots.at(-1)!.x + capsuleInset;
      }
      if (right <= left) continue;
      const opening = (time: number): number => {
        const progress = (time - from) / (to - from);
        return 4 * (h.kind === 'crescendo' ? progress : 1 - progress);
      };
      const a = opening(segmentStart), b = opening(segmentEnd);
      let center = capsuleTop(system, highest) - 12;
      const natural = center;
      if (labels.length === 2) center = Math.min(center, ...labels.map(label => label.y));
      // Keep the wedge above overlapping dynamics, fermatas, and other wedges.
      for (const shape of target) {
        if (shape.kind !== 'rect' || !['dynamic-background', 'fermata-background', 'hairpin-background'].includes(shape.role ?? '')) continue;
        if (shape.x < right + 2 && shape.x + shape.width > left - 2 &&
            shape.y < center + 6 && shape.y + shape.height > center - 6) center = shape.y - 8;
      }
      target.push({ kind: 'rect', x: left - 2, y: center - 6, width: right - left + 4, height: 12,
        fill: '#ffffff', opacity: p.lyricBackgroundOpacity, role: 'hairpin-background' });
      target.push(line(left, center - a, right, center - b, '#000000', 1.2, h.kind));
      target.push(line(left, center + a, right, center + b, '#000000', 1.2, h.kind));
      for (const shape of target.slice(-3)) shape.hairpinId = `${h.kind}:${from}:${to}`;
      const segment: HairpinSegment = { system, from, to, wedge: target.slice(-3), connected: labels.length > 0, natural };
      hairpinSegments.push(segment);
      if (labels.length) connectedDynamics.push({ labels, boxes, wedge: target.slice(-3), segment });
    }
  }
  // Traditional tapered arcs; lower divisi voices curve below. Short spans
  // are placed first so enclosing slurs can clear them.
  const eventIndex = new Map(flat.map((e, i) => [e.event.id, i]));
  type ArcBound = { left: number; right: number; top: number; bottom: number; /** Upper edge, sampled left to right. */ curve?: { x: number; y: number }[] };
  const arcBounds = new Map<SystemLayout, ArcBound[]>();
  const lowerBounds: { system: SystemLayout; left: number; right: number; bottom: number }[] = [];
  const lowerArcBounds = new Map<SystemLayout, ArcBound[]>();
  // Lower divisi voices curve below; so does any arc touching a cued
  // measure, which must not rise above the cue stave (user, Rutter Gloria
  // m. 133).
  const belowArc = (span: AcnScore['part']['spans'][number]): boolean => (pass.lowerSpans?.has(`${span.kind}:${span.from}:${span.to}`) ?? false) ||
    flat.slice(eventIndex.get(span.from)!, eventIndex.get(span.to)! + 1).some(e => cueAt.has(e.measure.source.number));
  // A slur enclosing a tie and sharing its first or last note already covers
  // it: draw one arc, not two (Star Carol m70 "Ma-ry!" slurred through its tie
  // into m71; m6' "glo-ry," slurred from the tied "glo").
  // A slur over exactly one chain of ties (every consecutive note pair it
  // spans is tied) replaces the whole chain's arcs with its single arc (user,
  // Rutter Gloria Finale mm. 167-168, 175-176: one arc, not two or three).
  const tied = new Set(score.part.spans.filter(s => s.kind === 'tie').map(s => `${s.from}>${s.to}`));
  const tieChainSlur = (o: ScoreSpan): boolean => o.kind === 'slur' &&
    flat.slice(eventIndex.get(o.from)!, eventIndex.get(o.to)!).every((e, i) => tied.has(`${e.event.id}>${flat[eventIndex.get(o.from)! + i + 1].event.id}`));
  const coveredTie = (t: ScoreSpan): boolean => t.kind === 'tie' && score.part.spans.some(o => o.kind === 'slur' &&
    eventIndex.get(o.from)! <= eventIndex.get(t.from)! && eventIndex.get(o.to)! >= eventIndex.get(t.to)! && (o.from === t.from || o.to === t.to || tieChainSlur(o)));
  // Connectors (user, Rutter Gloria Finale mm. 165-166): a straight black
  // line from the end of one capsule to the start of the next, through their
  // centers, with an arrowhead at the second capsule. Across a system break
  // each half runs to the system edge.
  const connector = (system: SystemLayout, x1: number, y1: number, x2: number, y2: number, eventId: string, arrow: boolean): void => {
    const length = Math.hypot(x2 - x1, y2 - y1);
    if (x2 <= x1 || length === 0) return;
    const ux = (x2 - x1) / length, uy = (y2 - y1) / length, head = arrow ? Math.min(connectorArrowLength, length) : 0;
    const bx = x2 - ux * head, by = y2 - uy * head;
    shapes(system).push({ ...line(x1, y1, bx + ux * 0.5, by + uy * 0.5, '#000000', connectorWidth, 'connector'), eventId });
    if (arrow) shapes(system).push({ kind: 'path', d: `M ${x2} ${y2} L ${bx - uy * connectorArrowHalf} ${by + ux * connectorArrowHalf} L ${bx + uy * connectorArrowHalf} ${by - ux * connectorArrowHalf} Z`,
      fill: '#000000', role: 'connector-arrow', eventId });
  };
  for (const span of score.part.spans.filter(s => s.kind === 'connector')) {
    const from = flat[eventIndex.get(span.from)!], to = flat[eventIndex.get(span.to)!];
    // A rest drawn by the first voice inside its capsule is pointed at its first dot.
    const x1 = from.dots.at(-1)!.x + capsuleInset, y1 = y(from), y2 = y(to);
    const x2 = to.dots[0].x - (pass.sharedRests?.has(to.event.id) ? p.dotRadius + 2 : capsuleInset);
    if (from.measure.system === to.measure.system) connector(from.measure.system, x1, y1, x2, y2, span.from, true);
    else {
      const mid = (y1 + y2) / 2;
      connector(from.measure.system, x1, y1, from.measure.system.right, mid, span.from, false);
      connector(to.measure.system, to.measure.system.left, mid, x2, y2, span.to, true);
    }
  }
  const spans = score.part.spans.filter(s => s.kind !== 'connector' && !coveredTie(s)).sort((a, b) =>
    (eventIndex.get(a.to)! - eventIndex.get(a.from)!) - (eventIndex.get(b.to)! - eventIndex.get(b.from)!));
  for (const span of spans) {
    const covered = flat.slice(eventIndex.get(span.from)!, eventIndex.get(span.to)! + 1);
    const from = covered[0], to = covered.at(-1)!;
    const below = belowArc(span);
    const direction = below ? -1 : 1;
    const sideBounds = below ? lowerArcBounds : arcBounds;
    const arcY = (e: EventLayout): number => direction * y(e);
    for (const system of systems) {
      const local = covered.filter(e => e.measure.system === system);
      if (!local.length) continue;
      const starts = from.measure.system === system, ends = to.measure.system === system;
      // Where one arc ends on the note the next arc on the same side starts
      // from, both stop just short of that note's middle so they sit side by
      // side instead of stacking (user, Rutter Gloria mm. 255-261 ties).
      const middle = (e: EventLayout): number => (e.dots[0].x + e.dots.at(-1)!.x) / 2;
      const chainedFrom = spans.some(other => other !== span && other.to === span.from && belowArc(other) === below);
      const chainedTo = spans.some(other => other !== span && other.from === span.to && belowArc(other) === below);
      const left = starts ? (chainedFrom ? middle(from) + chainGap : from.dots[0].x) : system.left;
      const right = ends ? (chainedTo ? middle(to) - chainGap : to.dots.at(-1)!.x) : system.right;
      if (right <= left) continue;
      let startY = arcY(local[0]) - p.capsuleHeight / 2 - 5;
      let endY = arcY(local.at(-1)!) - p.capsuleHeight / 2 - 5;
      let rise = Math.min(22, Math.max(7, (right - left) * 0.12));
      // Clear the full capsule envelope, including its padded ends, rather
      // than testing only dot centers. Endpoints remain attached to their notes.
      for (const e of local) for (const x of [
        ...e.dots.map(dot => dot.x),
        e.dots[0].x - capsuleInset,
        e.dots.at(-1)!.x + capsuleInset,
      ]) {
        const t = (x - left) / (right - left);
        if (t <= 0 || t >= 1) continue;
        const straightY = startY + (endY - startY) * t;
        rise = Math.max(rise, (straightY - (arcY(e) - p.capsuleHeight / 2 - 5)) / (3 * t * (1 - t)));
      }
      // When an inner note stands above both ends, the arc peaks right over
      // it: two smooth halves meeting level at the apex, a little above that
      // capsule. Only dot centers are cleared, so a capsule corner may be
      // slightly clipped. An end close to the peak need not drop all the way
      // to its note; it ends over the note, higher if needed, so the arc keeps
      // a gentle bend (Bogoroditse Devo m. 4, peak over the D on the fifth eighth).
      const capsuleTop = (e: EventLayout): number => arcY(e) - p.capsuleHeight / 2;
      const inner = local.slice(1, -1).filter(e => e.event.kind === 'note');
      const peakTop = inner.length ? Math.min(...inner.map(capsuleTop)) : Infinity;
      let apex: { x: number; y: number } | undefined;
      if (starts && ends && peakTop < capsuleTop(local[0]) && peakTop < capsuleTop(local.at(-1)!)) {
        const peaks = inner.filter(e => capsuleTop(e) === peakTop);
        const x = (peaks[0].dots[0].x + peaks.at(-1)!.dots.at(-1)!.x) / 2;
        let y = Math.min(peakTop - 7, startY - 3, endY - 3);
        startY = Math.min(startY, y + apexArcMaxSlope * (x - left));
        endY = Math.min(endY, y + apexArcMaxSlope * (right - x));
        // Raise the apex until every covered dot center clears its capsule top.
        for (let clear = false; !clear; ) {
          clear = true;
          for (const e of local) for (const dot of e.dots) {
            if (dot.x <= left || dot.x >= right) continue;
            if (apexArcY(left, startY, x, y, right, endY, dot.x) > capsuleTop(e) - 2) { y -= 1; clear = false; }
          }
        }
        apex = { x, y };
        rise = Math.min(startY, endY) - y;
      }
      const lowOffset = Math.max(startY, endY) - Math.min(startY, endY);
      let baseline = Math.min(startY, endY);
      const initialBaseline = baseline;
      const target = shapes(system);
      const obstacles = sideBounds.get(system) ?? [];
      // Only other arcs can displace an arc from the notes, and only as far as
      // its own curve meets theirs: an arc with one low end is not lifted as
      // if that end lay under the other arc (user, Rutter Gloria mm. 194-196,
      // the slur from "glo" over the tie into m. 196).
      const shapeY = (x: number): number => {
        if (apex) return apexArcY(left, startY, apex.x, apex.y, right, endY, x);
        const c1x = left + (right - left) / 3, c2x = right - (right - left) / 3;
        const c1y = startY + (endY - startY) / 3 - rise, c2y = startY + (endY - startY) * 2 / 3 - rise;
        let lo = 0, hi = 1;
        for (let k = 0; k < 30; k++) {
          const t = (lo + hi) / 2, m = 1 - t;
          if (m ** 3 * left + 3 * m * m * t * c1x + 3 * m * t * t * c2x + t ** 3 * right < x) lo = t; else hi = t;
        }
        const t = (lo + hi) / 2, m = 1 - t;
        return m ** 3 * startY + 3 * m * m * t * c1y + 3 * m * t * t * c2y + t ** 3 * endY;
      };
      let lift = 0;
      for (let pass = 0; pass < 8; pass++) {
        let need = 0;
        for (const box of obstacles) {
          if (box.left >= right || box.right <= left) continue;
          const samples = box.curve ?? [{ x: box.left, y: box.top }, { x: (box.left + box.right) / 2, y: box.top }, { x: box.right, y: box.top }];
          for (const sample of samples) {
            if (sample.x <= left || sample.x >= right) continue;
            need = Math.max(need, shapeY(sample.x) - lift - (sample.y - 5));
          }
        }
        if (need <= 0) break;
        lift += need;
      }
      baseline -= lift;
      const c1 = left + (right - left) / 3, c2 = right - (right - left) / 3;
      const thickness = 1.8;
      const leftY = startY + baseline - initialBaseline, rightY = endY + baseline - initialBaseline;
      const ay = apex ? apex.y + baseline - initialBaseline : 0;
      const control1Y = leftY + (rightY - leftY) / 3 - rise;
      const control2Y = leftY + (rightY - leftY) * 2 / 3 - rise;
      const curve: { x: number; y: number }[] = [];
      for (let i = 0; i <= 48; i++) {
        const t = i / 48;
        if (apex) {
          const x = left + (right - left) * t;
          curve.push({ x, y: apexArcY(left, leftY, apex.x, ay, right, rightY, x) });
          continue;
        }
        const m = 1 - t;
        curve.push({ x: m ** 3 * left + 3 * m * m * t * c1 + 3 * m * t * t * c2 + t ** 3 * right,
          y: m ** 3 * leftY + 3 * m * m * t * control1Y + 3 * m * t * t * control2Y + t ** 3 * rightY });
      }
      curve.sort((a, b) => a.x - b.x);
      // All other above-note symbols yield to the arc where they actually
      // meet it: the arc's height over their own span, not its peak (a
      // hairpin touching a slur's low end stays low; Bogoroditse Devo mm. 16, 22).
      const markings = target.filter((shape): shape is Extract<Shape, {kind: 'rect'}> =>
        shape.kind === 'rect' && ['dynamic-background', 'hairpin-background', 'fermata-background'].includes(shape.role ?? ''));
      for (const box of below ? [] : markings) {
        // A dynamic's modifier word ("sub. p") clears the arc with its letters
        // (Go Where I Send Thee m. 75, after the slur ending in m. 74).
        const modifier = box.role === 'dynamic-background' && box.dynamicId ? target.filter(shape => shape.dynamicId === box.dynamicId &&
          ['dynamic-modifier', 'dynamic-modifier-background'].includes(shape.role ?? '')) : [];
        const modifierBacking = modifier.find((shape): shape is Extract<Shape, {kind: 'rect'}> => shape.kind === 'rect');
        const spanLeft = Math.min(box.x, modifierBacking?.x ?? Infinity), spanRight = box.x + box.width;
        if (spanLeft >= right + 2 || spanRight <= left - 2) continue;
        const arcTop = curveTop(curve, spanLeft - 2, spanRight + 2);
        const centerX = box.x + box.width / 2, centerY = box.y + box.height / 2;
        const members = target.filter(shape => {
          if (box.role === 'dynamic-background') return shape.kind === 'text' && shape.role === 'dynamic' &&
            Math.abs(shape.x - centerX) < 1e-6 && Math.abs(shape.y - centerY) < 1e-6;
          if (box.role === 'fermata-background') return shape !== box && shape.eventId === box.eventId &&
            ['fermata-arch', 'fermata-dot'].includes(shape.role ?? '');
          return shape.kind === 'line' && ['crescendo', 'diminuendo'].includes(shape.role ?? '') &&
            shape.x1 >= box.x && shape.x2 <= box.x + box.width &&
            Math.min(shape.y1, shape.y2) >= box.y && Math.max(shape.y1, shape.y2) <= box.y + box.height;
        });
        // A hairpin's visible wedge, not its translucent backing, clears the arc.
        members.push(...modifier);
        const wedgeLines = members.filter((shape): shape is Extract<Shape, {kind: 'line'}> => shape.kind === 'line');
        if (box.y >= baseline + lowOffset + 2) continue;
        let newY: number;
        if (box.role === 'hairpin-background' && wedgeLines.length) {
          const gap = wedgeArcGap(wedgeLines, curve);
          if (gap >= hairpinArcGap) continue;
          newY = box.y + gap - hairpinArcGap;
        } else {
          if (box.y + box.height <= arcTop - 2) continue;
          newY = arcTop - 4 - box.height;
        }
        let collision: boolean;
        do {
          collision = false;
          for (const other of markings) if (other !== box && other.x < box.x + box.width && other.x + other.width > box.x &&
              other.y < newY + box.height + 3 && other.y + other.height > newY - 3) {
            newY = other.y - box.height - 4; collision = true;
          }
        } while (collision);
        const shift = newY - box.y;
        for (const member of members) {
          if (member.kind === 'line') { member.y1 += shift; member.y2 += shift; }
          else if (member.kind === 'text' || member.kind === 'ellipse' || member.kind === 'rect') member.y += shift;
          else if (member.kind === 'path') {
            // Fermata arches use absolute M/L/A commands; their final operand
            // is the endpoint y. Arc radii and flags must remain unchanged.
            member.d = member.d.replace(/([MLA])([^MLAZ]+)/g, (_, command: string, args: string) => {
              const values = args.trim().split(/\s+/).map(Number);
              values[values.length - 1] += shift;
              return command + ' ' + values.join(' ') + ' ';
            });
          }
        }
        box.y = newY;
      }
      if (apex) {
        const Y = (v: number): number => direction * v;
        const [a, b] = apexArcHalves(left, leftY, apex.x, ay, right, rightY);
        const [c, d] = apexArcHalves(left, leftY, apex.x, ay + thickness, right, rightY);
        const C = (h: number[][]): string => `C ${h[1][0]} ${Y(h[1][1])} ${h[2][0]} ${Y(h[2][1])} ${h[3][0]} ${Y(h[3][1])} `;
        const reverse = (h: number[][]): number[][] => [...h].reverse();
        target.push({ kind: 'path', d: `M ${left} ${Y(leftY)} ${C(a)}${C(b)}${C(reverse(d))}${C(reverse(c))}Z`,
          fill: '#000000', role: span.kind, eventId: span.from });
      } else target.push({ kind: 'path', d: `M ${left} ${direction * leftY} C ${c1} ${direction * control1Y} ${c2} ${direction * control2Y} ${right} ${direction * rightY} C ${c2} ${direction * (control2Y + thickness)} ${c1} ${direction * (control1Y + thickness)} ${left} ${direction * leftY} Z`,
        fill: '#000000', role: span.kind, eventId: span.from });
      if (!sideBounds.has(system)) sideBounds.set(system, []);
      sideBounds.get(system)!.push({ left, right, top: baseline - rise, bottom: baseline + lowOffset, curve });
      if (below) lowerBounds.push({ system, left, right, bottom: -Math.min(leftY, rightY, ...(apex ? [ay] : [control1Y, control2Y])) });
    }
  }
  // Feed exact lower-arc bounds back into lyric placement and pagination.
  for (const box of lowerBounds) for (const span of lyrics) {
    const here = span.events.filter(e => e.measure.system === box.system);
    if (!here.length) continue;
    const textWidth = measureText(span.first.event.lyrics[0].text, p.lyricSize, p.sansSerifFont, p.lyricFontWeight);
    const left = span.first.measure.system === box.system ? lyricX(span.first) : box.system.left;
    const right = Math.max(left + textWidth, here.at(-1)!.dots.at(-1)!.x + capsuleInset);
    if (left > box.right + 4 || right < box.left - 4) continue;
    const offset = box.bottom - box.system.top + p.lyricSize / 2 + 7;
    const key = lyricKey(span.first);
    pass.lowerClearance?.set(key, Math.max(pass.lowerClearance.get(key) ?? 0, offset));
  }
  // A hairpin between two dynamics forms one horizontal row with them. Arcs
  // may have raised any member; raise the rest to the highest position.
  // A single dynamic at one end is lifted level with the tip too (No Small
  // Wonder m. 43) unless that would run it into a rehearsal letter or
  // tempo/expression text above. Then it stays just above its note, and the
  // hairpin keeps its height, stops short of the letters, and may pair with
  // its neighbors (Bogoroditse Devo mm. 8-9, > into pp under box B).
  const directionBoxes = (system: SystemLayout): { left: number; right: number; top: number; bottom: number }[] => shapes(system).flatMap(shape => {
    if (shape.kind === 'rect' && shape.role === 'rehearsal-box') return [{ left: shape.x, right: shape.x + shape.width, top: shape.y, bottom: shape.y + shape.height }];
    if (shape.kind === 'text' && (shape.role === 'tempo' || shape.role === 'expression')) {
      const width = measureText(shape.text, shape.size, shape.fontFamily ?? p.serifFont, shape.bold ? 700 : 400);
      return [{ left: shape.x, right: shape.x + width, top: shape.y - shape.size / 2, bottom: shape.y + shape.size / 2 }];
    }
    return [];
  });
  const soundingTimes = flat.filter(e => e.event.kind === 'note').map(e => startTimes.get(e.measure)! + beats(e.event.onset));
  const pairedHairpin = (segment: HairpinSegment): boolean => hairpinSegments.some(other => other !== segment && other.system === segment.system &&
    ((other.to <= segment.from && !soundingTimes.some(t => t > other.to && t < segment.from)) ||
     (segment.to <= other.from && !soundingTimes.some(t => t > segment.to && t < other.from))));
  for (const group of connectedDynamics) {
    const backing = group.wedge[0] as Extract<Shape, {kind: 'rect'}>;
    const wedgeCenter = backing.y + backing.height / 2;
    // A single dynamic standing a little higher than the hairpin lifts it
    // level (user, Rutter Gloria m. 199, > into the m. 200 mp). One raised far
    // above it, as over a slur, or a hairpin pairing with a neighbor, does
    // not: the hairpin stays low and may pair with its neighbors (Bogoroditse
    // Devo m. 12, > into the m. 13 pp raised over a slur).
    if (group.labels.length === 1 && group.labels[0].y < wedgeCenter &&
        (wedgeCenter - group.labels[0].y > hairpinLiftLimit || pairedHairpin(group.segment))) { group.segment.connected = false; continue; }
    if (group.labels.length === 1 && wedgeCenter < group.labels[0].y) {
      const box = group.boxes[0], lifted = box.y + wedgeCenter - group.labels[0].y;
      if (directionBoxes(group.segment.system).some(o => o.left < box.x + box.width + 2 && o.right > box.x - 2 && o.top < lifted + box.height + 2 && o.bottom > lifted - 2)) {
        group.segment.connected = false;
        continue;
      }
    }
    const center = Math.min(backing.y + backing.height / 2, ...group.labels.map(label => label.y));
    for (const [i, label] of group.labels.entries()) {
      const shift = center - label.y;
      label.y += shift; group.boxes[i].y += shift;
    }
    const shift = center - (backing.y + backing.height / 2);
    backing.y += shift;
    for (const shape of group.wedge) if (shape.kind === 'line') { shape.y1 += shift; shape.y2 += shift; }
  }
  // Paired hairpins (e.g. < followed by >) share one height: the lowest at
  // which every member clears its own notes, upper arcs, and other marks
  // (a member raised only to clear its partner does not lift the pair;
  // Bogoroditse Devo m. 8). Two hairpins on a system pair when the second
  // starts at or after the first ends with no new sung note in between.
  // Hairpins level with a dynamic keep its row.
  const noteTimes = flat.filter(e => e.event.kind === 'note').map(e => startTimes.get(e.measure)! + beats(e.event.onset));
  for (const system of systems) {
    const here = hairpinSegments.filter(s => s.system === system).sort((a, b) => a.from - b.from);
    const chains: typeof here[] = [];
    for (const segment of here) {
      const previous = chains.at(-1)?.at(-1);
      if (previous && segment.from >= previous.to && !noteTimes.some(t => t > previous.to && t < segment.from)) chains.at(-1)!.push(segment);
      else chains.push([segment]);
    }
    for (const whole of chains.filter(c => c.length > 1)) {
      const backing = (s: typeof whole[number]): Extract<Shape, {kind: 'rect'}> => s.wedge[0] as Extract<Shape, {kind: 'rect'}>;
      const own = new Set(whole.flatMap(s => s.wedge));
      const others = shapes(system).filter((shape): shape is Extract<Shape, {kind: 'rect'}> => shape.kind === 'rect' && !own.has(shape) &&
        ['dynamic-background', 'fermata-background', 'hairpin-background'].includes(shape.role ?? ''));
      const arcs = arcBounds.get(system) ?? [];
      const wedgeLinesOf = (s: typeof whole[number]): Extract<Shape, {kind: 'line'}>[] => s.wedge.filter((shape): shape is Extract<Shape, {kind: 'line'}> => shape.kind === 'line');
      const blocked = (s: typeof whole[number], top: number): boolean => {
        const box = backing(s);
        return others.some(other => other.x < box.x + box.width && other.x + other.width > box.x && other.y < top + box.height + 2 && other.y + other.height > top - 2) ||
          arcs.some(arc => arc.left < box.x + box.width && arc.right > box.x && arc.bottom > top - 2 && (arc.curve
            ? wedgeArcGap(wedgeLinesOf(s), arc.curve, top - box.y) < hairpinArcGap
            : arc.top < top + box.height + 2));
      };
      // A hairpin joined to a dynamic keeps that row; a neighbor in the pair
      // comes level with it when it fits there (Bogoroditse Devo m. 8,
      // < beside the > into the m. 9 pp).
      const anchor = whole.find(s => s.connected);
      const chain = whole.filter(s => !s.connected);
      if (anchor) {
        const row = backing(anchor).y;
        for (const s of chain) if (!blocked(s, row)) {
          const shift = row - backing(s).y;
          for (const shape of s.wedge) {
            if (shape.kind === 'rect') shape.y += shift;
            else if (shape.kind === 'line') { shape.y1 += shift; shape.y2 += shift; }
          }
        }
      }
      if (anchor || chain.length < 2) continue;
      let top = Math.min(...chain.map(s => s.natural - backing(s).height / 2));
      let collision: boolean;
      do {
        collision = false;
        for (const s of chain) for (const other of others) {
          const box = backing(s);
          if (other.x < box.x + box.width && other.x + other.width > box.x && other.y < top + box.height + 2 && other.y + other.height > top - 2) {
            top = other.y - box.height - 4; collision = true;
          }
        }
        for (const s of chain) for (const arc of arcs) {
          const box = backing(s);
          if (arc.left >= box.x + box.width || arc.right <= box.x || arc.bottom <= top - 2) continue;
          if (arc.curve) {
            const gap = wedgeArcGap(wedgeLinesOf(s), arc.curve, top - box.y);
            if (gap < hairpinArcGap - 1e-6) { top += gap - hairpinArcGap; collision = true; }
          } else if (arc.top < top + box.height + 2) {
            top = arc.top - box.height - 4; collision = true;
          }
        }
      } while (collision);
      for (const s of chain) {
        const shift = top - backing(s).y;
        for (const shape of s.wedge) {
          if (shape.kind === 'rect') shape.y += shift;
          else if (shape.kind === 'line') { shape.y1 += shift; shape.y2 += shift; }
        }
      }
      // Members that meet or nearly meet are pulled apart to a clear gap.
      const lines = (s: typeof chain[number]): Extract<Shape, {kind: 'line'}>[] => s.wedge.filter((shape): shape is Extract<Shape, {kind: 'line'}> => shape.kind === 'line');
      for (let i = 1; i < chain.length; i++) {
        const before = lines(chain[i - 1]), after = lines(chain[i]);
        const end = Math.max(...before.map(l => l.x2)), start = Math.min(...after.map(l => l.x1));
        if (start - end >= hairpinPairGap) continue;
        const middle = (end + start) / 2;
        const newEnd = middle - hairpinPairGap / 2, newStart = middle + hairpinPairGap / 2;
        if (newEnd - Math.min(...before.map(l => l.x1)) < 8 || Math.max(...after.map(l => l.x2)) - newStart < 8) continue;
        for (const l of before) l.x2 = newEnd;
        for (const l of after) l.x1 = newStart;
        const b = backing(chain[i - 1]), a = backing(chain[i]);
        b.width = newEnd + 2 - b.x;
        a.width = a.x + a.width - (newStart - 2); a.x = newStart - 2;
      }
    }
  }
  // Lift a system's measure number clear of nearby hairpins and upper arcs.
  // Dynamics do not displace it; the number is drawn above them instead.
  for (const page of pages) for (const number of page.shapes) {
    if (number.kind !== 'text' || number.role !== 'measure-number') continue;
    const numberWidth = measureText(number.text, number.size, number.fontFamily ?? p.serifFont);
    for (let iteration = 0; iteration < page.shapes.length; iteration++) {
      let moved = false;
      for (const shape of page.shapes) {
        let box: { left: number; right: number; top: number; bottom: number } | undefined;
        if (shape.kind === 'rect' && ['hairpin-background', 'fermata-background'].includes(shape.role ?? ''))
          box = { left: shape.x, right: shape.x + shape.width, top: shape.y, bottom: shape.y + shape.height };
        if (shape.kind === 'path' && ['slur', 'tie'].includes(shape.role ?? '')) {
          const coordinates = shape.d.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/g)!.map(Number);
          const xs = coordinates.filter((_, i) => i % 2 === 0), ys = coordinates.filter((_, i) => i % 2 === 1);
          box = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
        }
        if (box && box.left < number.x + numberWidth + 2 && box.right > number.x - 2 && box.top < number.y + number.size / 2 && box.bottom > number.y - number.size / 2) {
          const left = box.left - numberWidth - 4;
          if (left >= p.margin - 24) number.x = left;
          else number.y = box.top - number.size / 2 - 4;
          moved = true;
        }
      }
      if (!moved) break;
    }
  }
  const box = (shape: Shape): { left: number; right: number; top: number; bottom: number } | undefined => {
    if (shape.kind === 'text') {
      const width = measureText(shape.text, shape.size, shape.fontFamily ?? p.serifFont, shape.bold ? 700 : shape.fontWeight ?? 400);
      const left = shape.anchor === 'start' ? shape.x : shape.anchor === 'end' ? shape.x - width : shape.x - width / 2;
      return { left, right: left + width, top: shape.y - shape.size / 2, bottom: shape.y + shape.size / 2 };
    }
    if (shape.kind === 'rect') return { left: shape.x, right: shape.x + shape.width, top: shape.y, bottom: shape.y + shape.height };
    if (shape.kind === 'ellipse') return { left: shape.x - shape.rx, right: shape.x + shape.rx, top: shape.y - shape.ry, bottom: shape.y + shape.ry };
    if (shape.kind === 'line') return { left: Math.min(shape.x1, shape.x2), right: Math.max(shape.x1, shape.x2), top: Math.min(shape.y1, shape.y2), bottom: Math.max(shape.y1, shape.y2) };
    if (shape.kind === 'path') {
      const c = shape.d.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/g)!.map(Number);
      const xs = c.filter((_, i) => i % 2 === 0), ys = c.filter((_, i) => i % 2 === 1);
      return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
    }
    return undefined;
  };
  // The time signature under a page's pitch index hangs into the space above
  // the second system. Lower that system's opening measure number and other
  // above-staff marks in its first measure to clear it, backing text in white
  // so it reads over the staff lines.
  for (const system of systems) {
    const opening = systems.find(s => s.page === system.page && s.row === 0);
    if (system.row !== 1 || !opening || !pages[system.page - 1].hasPitchIndex) continue;
    const meterBottom = opening.top + staffHeight + 20 + 9 + 4;
    const aboveStaffRoles = new Set(['measure-number', 'rehearsal', 'rehearsal-box', 'tempo', 'expression', 'tempo-capsule', 'tempo-dot', 'tempo-value']);
    const first = system.measures[0], page = pages[system.page - 1];
    // Above-staff marks starting within the first measure, between the
    // previous system's lowest content and this staff's top line.
    const above = page.shapes.filter(shape => {
      if (!aboveStaffRoles.has(shape.role ?? '')) return false;
      const b = box(shape);
      return !!b && b.bottom <= system.top + 0.01 && b.bottom > opening.top + staffHeight && b.left >= system.left - 4 && b.left < first.x + first.width;
    });
    const highest = Math.min(...above.map(shape => box(shape)!.top));
    const shift = above.length ? meterBottom - highest : 0;
    // A rehearsal box here steps right past a dynamic rather than rising
    // back over the time signature (see clearRehearsalBoxes).
    for (const shape of above) if (shape.role === 'rehearsal-box') shape.lowered = true;
    if (shift <= 0) continue;
    for (const shape of above) {
      if (shape.kind === 'text' || shape.kind === 'rect' || shape.kind === 'ellipse') shape.y += shift;
      else if (shape.kind === 'line') { shape.y1 += shift; shape.y2 += shift; }
      else if (shape.kind === 'path') { let i = 0; shape.d = shape.d.replace(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/g, n => String(i++ % 2 ? Number(n) + shift : Number(n))); }
    }
    for (const shape of above) {
      if (shape.kind !== 'text' || ['rehearsal', 'tempo-value'].includes(shape.role ?? '')) continue;
      const b = box(shape)!;
      page.shapes.splice(page.shapes.indexOf(shape), 0, { kind: 'rect', x: b.left - 2, y: b.top - 2, width: b.right - b.left + 4, height: b.bottom - b.top + 4,
        fill: '#ffffff', opacity: p.lyricBackgroundOpacity, role: `${shape.role}-background` });
    }
  }
  for (const page of pages) { attachDynamicModifiers(page.shapes, measureText, p.serifFont); clearRehearsalBoxes(page.shapes); }
  // A dynamic level with a system's measure number moves right just far
  // enough to sit beside it (Bogoroditse Devo m. 23, p after "23"). This runs
  // before tempo/expression text is moved clear of dynamics, so the moved
  // dynamic cannot land back on that text (Go Where I Send Thee m. 75).
  for (const page of pages) {
    const numbers = page.shapes.filter(shape => shape.role === 'measure-number').map(shape => box(shape)!).filter(Boolean);
    for (const backing of page.shapes.filter((shape): shape is Extract<Shape, {kind: 'rect'}> => shape.kind === 'rect' && shape.role === 'dynamic-background')) {
      const label = page.shapes.find((shape): shape is Extract<Shape, {kind: 'text'}> => shape.kind === 'text' && shape.role === 'dynamic' &&
        Math.abs(shape.x - (backing.x + backing.width / 2)) < 1e-6 && Math.abs(shape.y - (backing.y + backing.height / 2)) < 1e-6);
      const glyph = label && box(label);
      if (!label || !glyph) continue;
      // A modifier word moves with its letters and sits next to the number
      // (Rutter Gloria m. 221: "221", più, f).
      const modifier = label.dynamicId ? page.shapes.filter(shape => shape.dynamicId === label.dynamicId && shape.role?.startsWith('dynamic-modifier')) : [];
      const word = modifier.find(shape => shape.kind === 'text');
      const extent = word ? { ...glyph, left: box(word)!.left - 2, top: Math.min(glyph.top, box(word)!.top), bottom: Math.max(glyph.bottom, box(word)!.bottom) } : glyph;
      for (const n of numbers) {
        if (n.left < extent.right && n.right + numberDynamicGap > extent.left && n.top < extent.bottom && n.bottom > extent.top) {
          const shift = n.right + numberDynamicGap - extent.left;
          label.x += shift; backing.x += shift;
          for (const shape of modifier) if (shape.kind === 'text' || shape.kind === 'rect') shape.x += shift;
          break;
        }
      }
    }
  }
  // Tempo and expression text moves right past any dynamic it would bump
  // into (Star Carol 11': "lightly" beside p), then paints in front of it.
  for (const page of pages) {
    const dynamics = page.shapes.filter(shape => shape.role === 'dynamic-background' || shape.role === 'dynamic-modifier-background').map(shape => box(shape)!);
    const texts = page.shapes.filter((shape): shape is Extract<Shape, { kind: 'text' }> =>
      shape.kind === 'text' && (shape.role === 'tempo' || shape.role === 'expression')).sort((a, b) => a.x - b.x);
    const dynamicLabels = page.shapes.filter(shape => shape.role === 'dynamic-background' || shape.role === 'dynamic-modifier-background').map(backing => {
      const id = backing.dynamicId, b = box(backing)!;
      return page.shapes.find((shape): shape is Extract<Shape, { kind: 'text' }> => shape.kind === 'text' && shape.role === 'dynamic' &&
        (id ? shape.dynamicId === id : Math.abs(shape.x - (b.left + b.right) / 2) < 1e-6 && Math.abs(shape.y - (b.top + b.bottom) / 2) < 1e-6));
    });
    // Dots stand for their capsules, which reach capsuleHeight / 2 past each dot center.
    const notes = page.shapes.filter(shape => shape.kind === 'ellipse').map(shape => box(shape)!)
      .map(b => ({ left: b.left - 4, right: b.right + 4, top: (b.top + b.bottom) / 2 - p.capsuleHeight / 2, bottom: (b.top + b.bottom) / 2 + p.capsuleHeight / 2 }));
    const placed: NonNullable<ReturnType<typeof box>>[] = [];
    for (const text of texts) {
      let beside: Extract<Shape, { kind: 'text' }> | undefined;
      for (let moved = true; moved;) {
        moved = false;
        const b = box(text)!;
        for (const [i, o] of [...dynamics, ...placed].entries()) {
          if (o.left < b.right + 2 && o.right > b.left - 2 && o.top < b.bottom && o.bottom > b.top) {
            text.x += o.right + 4 - b.left; moved = true; beside = dynamicLabels[i]; break;
          }
        }
      }
      // Text moved beside a dynamic shares its baseline (user, Bogoroditse
      // Devo m. 21: ff explosivo), unless that would put it on a note.
      if (beside) {
        const shift = beside.y + (beside.size - text.size) * 0.35 - text.y, b = box(text)!;
        const to = { ...b, top: b.top + shift, bottom: b.bottom + shift };
        if (shift && !notes.some(n => n.left < to.right && n.right > to.left && n.top < to.bottom && n.bottom > to.top)) {
          const backing = page.shapes.find(shape => shape.kind === 'rect' && shape.role === `${text.role}-background` &&
            Math.abs(shape.y + shape.height / 2 - text.y) < 1e-6 && shape.x <= b.left && shape.x + shape.width >= b.left);
          text.y += shift;
          if (backing?.kind === 'rect') backing.y += shift;
        }
      }
      placed.push(box(text)!);
    }
    page.shapes = [...page.shapes.filter(shape => !texts.includes(shape as never)), ...texts];
  }
  // Tempo and expression text above the staff rises just clear of any upper
  // arc or articulation beneath it (user, Rutter Gloria m. 218 "allargando"
  // over a slur and accent).
  for (const system of systems) {
    const page = pages[system.page - 1], arcs = arcBounds.get(system) ?? [];
    const marks = page.shapes.filter(shape => /^(accent|staccato|tenuto|unstress)$/.test(shape.role ?? '')).map(shape => box(shape)!).filter(Boolean);
    for (const text of page.shapes.filter((shape): shape is Extract<Shape, { kind: 'text' }> => shape.kind === 'text' &&
        (shape.role === 'tempo' || shape.role === 'expression') && shape.y < system.top && shape.y > system.top - 60)) {
      const b = box(text)!;
      const tops = [
        ...arcs.filter(a => a.curve && a.left < b.right && a.right > b.left).map(a => curveTop(a.curve!, Math.max(a.left, b.left), Math.min(a.right, b.right))),
        ...marks.filter(m => m.left < b.right && m.right > b.left && m.top < b.bottom + textArcGap && m.bottom > b.top && m.top > system.top - 60).map(m => m.top),
      ];
      const shift = Math.min(0, Math.min(...tops) - textArcGap - b.bottom);
      if (!tops.length || shift >= 0) continue;
      for (const backing of page.shapes) if (backing.kind === 'rect' && backing.role === `${text.role}-background` &&
          Math.abs(backing.y + backing.height / 2 - text.y) < 1e-6 && backing.x <= b.left && backing.x + backing.width >= b.left) backing.y += shift;
      // A dynamic whose baseline the text shares rises with it (Gloria
      // Finale m. 163: f sonore over the slur).
      for (const backing of page.shapes.filter((shape): shape is Extract<Shape, { kind: 'rect' }> => shape.kind === 'rect' && shape.role === 'dynamic-background' &&
          Math.abs(shape.x + shape.width + 4 - b.left) < 1e-6)) {
        const label = page.shapes.find((shape): shape is Extract<Shape, { kind: 'text' }> => shape.kind === 'text' && shape.role === 'dynamic' &&
          Math.abs(shape.x - (backing.x + backing.width / 2)) < 1e-6 && Math.abs(shape.y - (backing.y + backing.height / 2)) < 1e-6);
        if (!label || Math.abs(label.y + (label.size - text.size) * 0.35 - text.y) > 1e-6) continue;
        const modifier = label.dynamicId ? page.shapes.filter(shape => shape.dynamicId === label.dynamicId && shape !== label && shape !== backing) : [];
        for (const shape of [label, backing, ...modifier]) if (shape.kind === 'text' || shape.kind === 'rect') shape.y += shift;
      }
      text.y += shift;
    }
  }
  // A word qualifying a hairpin ("molto") is centered above its first
  // segment, wherever earlier passes left the wedge (user, Rutter Gloria
  // m. 254: mf < molto ff).
  for (const h of score.part.hairpins ?? []) {
    if (!h.text) continue;
    const id = `${h.kind}:${absoluteTime(h.from)}:${absoluteTime(h.to)}`;
    const first = pages.map(page => page.shapes.filter((shape): shape is Extract<Shape, {kind: 'line'}> => shape.kind === 'line' && shape.hairpinId === id))
      .map((lines, i) => ({ i, lines: lines.filter(l => Math.min(l.y1, l.y2) <= Math.min(...lines.map(o => Math.min(o.y1, o.y2))) + 8) }))
      .find(entry => entry.lines.length);
    if (!first) continue;
    const { lines } = first, page = pages[first.i];
    const left = Math.min(...lines.map(l => Math.min(l.x1, l.x2))), right = Math.max(...lines.map(l => Math.max(l.x1, l.x2)));
    const size = 14, width = measureText(h.text, size, p.serifFont), y = Math.min(...lines.map(l => Math.min(l.y1, l.y2))) - 4 - size / 2;
    page.shapes.push({ kind: 'rect', x: (left + right) / 2 - width / 2 - 2, y: y - size / 2 - 1, width: width + 4, height: size + 2, fill: '#ffffff', opacity: p.lyricBackgroundOpacity, role: 'hairpin-text-background', hairpinId: id });
    page.shapes.push({ kind: 'text', x: (left + right) / 2, y, text: h.text, size, fontFamily: p.serifFont, anchor: 'middle', italic: true, role: 'hairpin-text', hairpinId: id });
  }
  // Measure numbers (and any white backing) paint above dynamics and other marks.
  for (const page of pages) {
    const numbers = page.shapes.filter(shape => shape.role === 'measure-number' || shape.role === 'measure-number-background');
    page.shapes = [...page.shapes.filter(shape => !numbers.includes(shape)), ...numbers];
  }
  if (aloneCount) {
    const target = pages[0].shapes;
    if (aloneTempo?.metronome) {
      const wordWidth = aloneTempo.text ? measureText(aloneTempo.text, 14, p.serifFont, 700) + 12 : 0;
      const y = aloneTop - 10;
      if (aloneTempo.text) target.push({ kind: 'text', x: p.margin, y, text: aloneTempo.text, size: 14, fontFamily: p.serifFont, anchor: 'start', bold: true, role: 'tempo' });
      drawMetronome(target, aloneTempo.metronome, y, () => p.margin + wordWidth);
    }
    for (const { number, run } of aloneLines) {
      target.push(...cueRunShapes(run, beatUnit, measureText, p.serifFont, cueMetrics.below, true));
      target.push({ kind: 'text', text: measureLabel(full.find(m => m.number === number)!), x: p.margin + p.measureNumberInset, y: run.staffTop - cueMetrics.lift - p.measureNumberGap,
        size: p.measureNumberSize, fontFamily: p.serifFont, anchor: 'middle', role: 'measure-number' });
    }
    pages[0].description = `${pages[0].description ?? ''} Before them, measures ${measureLabel(full[0])}–${measureLabel(full[aloneCount - 1])} show only ${[...new Set(alone.map(m => m.cue.name))].join(' and ')}, on small traditional staves.`.trim();
  }
  // Cue staves: consecutive cue measures on a system form one run. Marks that
  // would sit above the ACN staff where the cue is drawn (measure numbers,
  // rehearsal letters, tempo and expression text, dynamics, hairpins, arcs)
  // move up by the cue's height, into the room reserved above the system.
  if (cueAt.size) {
    const above = /^(section-title|measure-number|rehearsal|tempo|expression|dynamic|hairpin|crescendo|diminuendo|fermata|slur$|tie$|repeat-ending|ending-label)/;
    // The first cue stave in the score shows its clef; later staves show one
    // only when their clef differs from the cue stave before them.
    let lastClef: Cue['clef'] | undefined = aloneLines.at(-1)?.run.cue.clef;
    for (const system of systems) {
      const runs: CueRun[] = [];
      let current: CueRun | undefined;
      for (const m of system.measures) {
        const c = cueAt.get(m.source.number);
        if (!c) { current = undefined; continue; }
        if (!current || current.cue !== c.cue) {
          current = { cue: c.cue, measures: [], staffTop: system.top - system.cueTextRoom, clef: c.cue.clef !== lastClef };
          lastClef = c.cue.clef;
          runs.push(current);
        }
        const dots = m.events.flatMap(e => e.dots).map(d => ({ beat: d.beat, x: d.x })).sort((a, b) => a.beat - b.beat);
        const step = dots.length > 1 ? (dots.at(-1)!.x - dots[0].x) / (dots.at(-1)!.beat - dots[0].beat) : p.beatSpacing;
        const beatX = (beat: number): number => {
          if (beat <= dots[0].beat) return dots[0].x - (dots[0].beat - beat) * step;
          for (let i = 1; i < dots.length; i++) if (beat <= dots[i].beat) {
            const a = dots[i - 1], b = dots[i];
            return a.x + (b.x - a.x) * (beat - a.beat) / (b.beat - a.beat);
          }
          return dots.at(-1)!.x + (beat - dots.at(-1)!.beat) * step;
        };
        current.measures.push({ cue: c.measure, duration: m.source.duration, meter: m.source.meter, left: m.x, right: m.x + m.width, endBarline: m.source.endBarline, beatX });
      }
      const page = pages[system.page - 1];
      for (const run of runs) {
        const x0 = run.measures[0].left - cuePrefixWidth(run.clef, run.cue.clef), x1 = run.measures.at(-1)!.right;
        const rehearsals: Shape[] = [];
        const besideGroups = new Map<string, Shape[]>();
        for (const shape of page.shapes) {
          if (!shape.role || !above.test(shape.role)) continue;
          // The singer's own expression and tempo words stay beneath the cue.
          if (system.cueTextRoom && (shape.role === 'expression' || shape.role === 'tempo')) continue;
          // Measure numbers stay just above the ACN staff, as on any other
          // staff (user, Rutter Gloria mm. 136, 143).
          if (shape.role.startsWith('measure-number')) continue;
          const b = box(shape);
          if (shape.beside) {
            if (b && b.right >= x0 - 2 && b.left <= x1 + 2) besideGroups.set(shape.beside.id, [...(besideGroups.get(shape.beside.id) ?? []), shape]);
            continue;
          }
          if (!b || b.right < x0 - 2 || b.left > x1 + 2 || b.bottom > system.top + 1 || b.top < system.top - 150) continue;
          // Boxed rehearsal numbers are the one mark allowed above the cue
          // (user); they sit a little farther above its top line than above
          // an ACN staff.
          if (shape.role === 'rehearsal' || shape.role === 'rehearsal-box') { rehearsals.push(shape); continue; }
          translateShape(shape, -cueMetrics.lift - system.cueTextRoom);
        }
        // A cue opening the staff starts its first word just right of the
        // measure number, which stays above the ACN staff; the cue does not
        // rise (user, Rutter Gloria mm. 129, 143).
        if (run.measures[0].left === system.measures[0].x) {
          const number = page.shapes.find(shape => shape.role === 'measure-number' && Math.abs((shape as { y: number }).y - (system.top - p.measureNumberGap)) < 1);
          if (number?.kind === 'text') {
            const width = measureText(number.text, number.size, number.fontFamily ?? p.serifFont);
            run.clearLeft = number.x + (number.anchor === 'middle' ? width / 2 : number.anchor === 'end' ? 0 : width) + 3;
          }
        }
        const cueShapes = cueRunShapes(run, beatUnit, measureText, p.serifFont, cueMetrics.below, true);
        page.shapes.push(...cueShapes);
        // A dynamic above its note that meets the cue moves beside the note.
        const cueBoxes = cueShapes.map(shape => box(shape)).filter((b): b is NonNullable<typeof b> => !!b);
        for (const group of besideGroups.values()) {
          const meets = group.some(shape => {
            const b = box(shape);
            return b && b.right > b.left && cueBoxes.some(c => c.left < b.right && c.right > b.left && c.top < b.bottom && c.bottom > b.top);
          });
          const letters = group.find(shape => shape.role === 'dynamic');
          if (!meets || !letters || letters.kind !== 'text') continue;
          const dx = letters.beside!.x - letters.x, dy = letters.beside!.y - letters.y;
          for (const shape of group) { translateShape(shape, dy); if (shape.kind === 'text' || shape.kind === 'rect') shape.x += dx; }
        }
        const cueTop = Math.min(...cueShapes.filter(shape => shape.kind === 'line' && shape.role === 'cue-staff').map(shape => (shape as { y1: number }).y1));
        for (const shape of rehearsals) translateShape(shape, cueTop - system.top - cueRehearsalLift);
        // A box that meets the cue's part name steps just right of it.
        for (const frame of rehearsals) {
          if (frame.kind !== 'rect') continue;
          const letter = rehearsals.find(shape => shape.kind === 'text' && Math.abs(shape.x - (frame.x + frame.width / 2)) < 1e-6);
          for (const label of cueShapes) {
            if (label.kind !== 'text' || label.role !== 'cue-label') continue;
            const right = label.x + measureText(label.text, label.size, label.fontFamily ?? p.serifFont);
            const top = label.y - label.size / 2, bottom = label.y + label.size / 2;
            if (frame.x > right + 4 || frame.x + frame.width < label.x - 4 || frame.y > bottom || frame.y + frame.height < top) continue;
            const shift = right + 4 - frame.x;
            frame.x += shift;
            if (letter && letter.kind === 'text') letter.x += shift;
          }
        }
      }
      if (runs.length) page.description = `${page.description ?? ''} A small traditional staff above the ACN staff shows ${[...new Set(runs.map(r => r.cue.name))].join(' and ')} as a cue.`.trim();
    }
  }
  return pages;
}

/** Move a shape vertically; paths use absolute commands. */
function translateShape(shape: Shape, dy: number): void {
  if (shape.kind === 'line') { shape.y1 += dy; shape.y2 += dy; return; }
  if (shape.kind !== 'path') { shape.y += dy; return; }
  const tokens = shape.d.match(/[A-Za-z]|-?\d*\.?\d+(?:e[+-]?\d+)?/g) ?? [];
  const out: string[] = [];
  let command = '', index = 0;
  for (const token of tokens) {
    if (/[A-Za-z]/.test(token)) { command = token; index = 0; out.push(token); continue; }
    let v = Number(token);
    const shiftY = command === 'V' ? true : command === 'A' ? index % 7 === 6 : 'MLTCSQ'.includes(command) ? index % 2 === 1 : false;
    if (shiftY) v += dy;
    out.push(String(v));
    index++;
  }
  shape.d = out.join(' ');
}

/**
 * Two cubic halves of an apex-peaked arc, each from its end to the level
 * apex. Handle lengths at the apex follow the square root of each side's
 * drop, so both halves bend equally there and the peak stays smooth.
 */
function apexArcHalves(left: number, leftY: number, ax: number, ay: number, right: number, rightY: number): number[][][] {
  const sides = [[left, leftY], [right, rightY]].map(([x0, y0]) => ({ x0, y0, w: Math.abs(ax - x0), h: Math.max(0.1, y0 - ay), dir: Math.sign(ax - x0) || 1 }));
  const long = sides[0].w >= sides[1].w ? sides[0] : sides[1];
  const handle = 0.45 * long.w;
  const half = (s: typeof sides[number]): number[][] => {
    const length = Math.min(0.65 * s.w, handle * Math.sqrt(s.h / long.h));
    return [[s.x0, s.y0], [s.x0 + s.dir * 0.3 * s.w, s.y0 - 0.6 * s.h], [ax - s.dir * length, ay], [ax, ay]];
  };
  return [half(sides[0]), half(sides[1]).reverse()];
}

/** Height of an apex-peaked arc's upper edge at x. */
function apexArcY(left: number, leftY: number, ax: number, ay: number, right: number, rightY: number, x: number): number {
  const h = apexArcHalves(left, leftY, ax, ay, right, rightY)[x <= ax ? 0 : 1];
  let lo = 0, hi = 1;
  const increasing = h[3][0] > h[0][0];
  for (let i = 0; i < 30; i++) {
    const t = (lo + hi) / 2, m = 1 - t;
    const bx = m ** 3 * h[0][0] + 3 * m * m * t * h[1][0] + 3 * m * t * t * h[2][0] + t ** 3 * h[3][0];
    if ((bx < x) === increasing) lo = t; else hi = t;
  }
  const t = (lo + hi) / 2, m = 1 - t;
  return m ** 3 * h[0][1] + 3 * m * m * t * h[1][1] + 3 * m * t * t * h[2][1] + t ** 3 * h[3][1];
}
