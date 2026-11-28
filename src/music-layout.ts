import { noteColor } from './pitch.js';
import { weightedFamily } from './font-families.js';
import { layoutBlankPage, type PageScene, type Shape, type SystemPlan } from './layout.js';
import type { LayoutSettings } from './settings.js';
import type { AcnScore, Direction, Rational, ScoreEvent, ScoreMeasure, ScorePosition } from './score.js';
import { parseScore } from './score-reader.js';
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
interface SystemLayout { page: number; row: number; top: number; left: number; right: number; measures: MeasureLayout[] }
interface LyricSpan { first: EventLayout; events: EventLayout[]; lyricOffset: number }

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
interface SharedMeasure { positions: Map<number, number>; start: number; end: number; content: number; minimum: number; lyricOffset: number; pitches: { start: number; end: number; pitch: number }[] }
interface LayoutPass { prepare?: (plan: VoicePlan) => void; shared?: SharedMeasure[]; lyricOffsets?: Map<string, number>; lowerSpans?: Set<string>; lowerClearance?: Map<string, number> }
const rehearsalBoxSize = 24, rehearsalBoxLift = 4, hyphenClearance = 5;
/** Dot spacing inside metronome capsules, a little tighter than beat spacing. */
const metronomeDotStep = 14;
/** Opening rest capsules are a little taller to hold their "× n" count. */
const condensedLift = 4, condensedLabelGap = 4;
/** Extra room inside each end of a condensed rest capsule, and around it in its measure. */
const condensedCapsulePad = 4, condensedMeasurePad = 4;
/** Multi-measure rest: bar length and thickness, end-stroke height, count size. */
const multiRestLength = 120, multiRestCountSize = 20;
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

/** Independent voices use one spacing ruler, then contribute to one scene. */
export function layoutMusic(input: AcnScore, p: LayoutSettings, measureText: MeasureText): PageScene[] {
  const score = parseScore(input);
  if (!score.part.additionalVoices?.length) return layoutVoice(score, p, measureText);
  const voices = [score.part, ...score.part.additionalVoices].map(v => ({
    ...score, part: { ...score.part, ...v, additionalVoices: undefined }
  }));
  const plans: VoicePlan[] = [];
  for (const voice of voices) layoutVoice(voice, p, measureText, { prepare: plan => plans.push(plan) });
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
    return { positions, start, end, content, minimum: Math.max(start + content + end, ...ms.map(m => m.minWidth)), lyricOffset: 0, pitches: ms.flatMap(m => m.events.map(e => ({ start: value(e.event.onset), end: value(e.event.onset) + value(e.event.duration), pitch: e.pitch }))) };
  });
  // Classify by simultaneous sounding pitch, not by voice number or score name.
  const lowerSpans = plans.map((plan, voice) => {
    const flat = plan.measures.flatMap(m => m.events);
    return new Set(voices[voice].part.spans.filter(span => {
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
      const offset = Math.max(...word.map(span => lyricOffsets.get(lyricKey(span.first))!));
      for (const span of word) lyricOffsets.set(lyricKey(span.first), offset);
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
    rendered = voices.map((voice, index) => layoutVoice(voice, p, measureText, { shared, lyricOffsets, lowerSpans: lowerSpans[index], lowerClearance }));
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
  const musical = (shape: Shape): boolean => !!shape.role && /^(capsule|sung-|rest-|word-divider|breath-mark|fermata-|slur$|tie$|lyric|dynamic|hairpin|crescendo$|diminuendo$|tempo$|expression$|rehearsal(-box)?$)/.test(shape.role);
  for (const [pageIndex, page] of primary.entries()) {
    let all = rendered.flatMap((pages, voice) => pages[pageIndex].shapes.filter(shape =>
      (voice === 0 || musical(shape)) && (!shape.role?.startsWith('lyric') || !shape.eventId || ownedLyrics[voice].has(shape.eventId))));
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
  // multiMeasureRests: a run of two or more whole-measure rests that would be
  // condensed becomes one measure drawn as a traditional multi-measure rest
  // with its measure count. It shows the first measure's number, meter, and
  // directions; meter changes and other directions inside it are not shown.
  // A rehearsal mark, repeat, or special barline starts a new run.
  const multiRests = new Map<ScoreMeasure, number>();
  if (p.multiMeasureRests && !pass.prepare && !pass.shared) {
    const all = score.part.measures;
    const sungAt = all.findIndex(m => m.events.some(e => e.kind === 'note'));
    const resting = (m: ScoreMeasure, i: number): boolean => (sungAt < 0 || i < sungAt || p.condenseRests === 'all') &&
      m.events.length === 1 && m.events[0].kind === 'rest' && beats(m.events[0].duration) === meterBeats(m) && beats(m.duration) === meterBeats(m);
    const joins = (previous: ScoreMeasure, m: ScoreMeasure): boolean => previous.endBarline === 'normal' && !previous.repeatCount &&
      !m.startRepeat && m.repeatOf === undefined && m.sourceNumber === undefined && !m.directions.some(d => d.kind === 'rehearsal');
    const merged: ScoreMeasure[] = [];
    for (let i = 0; i < all.length;) {
      let j = i;
      if (resting(all[i], i)) while (j + 1 < all.length && resting(all[j + 1], j + 1) && joins(all[j], all[j + 1])) j++;
      const run = all.slice(i, j + 1);
      if (run.length > 1) {
        const duration = run.slice(1).reduce((sum, m) => addRational(sum, m.duration), run[0].duration);
        const synthetic: ScoreMeasure = { ...run[0], duration, endBarline: run.at(-1)!.endBarline, events: [{ ...run[0].events[0], duration }] };
        multiRests.set(synthetic, run.length);
        merged.push(synthetic);
      } else merged.push(all[i]);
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
  const breathSize = 3 * p.capsuleHeight, breathGap = 4;
  const breathWidth = measureText(',', breathSize, p.serifFont);
  const breathSpace = breathWidth + 2 * breathGap;
  if (p.systems > 1 && p.systemStep < staffHeight + 36) throw new Error('Music needs more space between systems for lyrics and markings. Increase systemStep or reduce systems/semitoneStep.');
  const flat: EventLayout[] = [];
  // Whole-measure rests before the first sung note (or anywhere, with
  // condenseRests: "all") are condensed to one dot and a beat count.
  // Divisi voices keep full rests on their shared grid.
  const firstSung = score.part.measures.findIndex(m => m.events.some(e => e.kind === 'note'));
  const condensedRest = (source: ScoreMeasure, index: number): boolean => !pass.prepare && !pass.shared &&
    (index < firstSung || p.condenseRests === 'all') && source.events.length === 1 && source.events[0].kind === 'rest' &&
    beats(source.events[0].duration) === meterBeats(source) && meterBeats(source) > 1;
  const measures = score.part.measures.map((source, index) => {
    const m = { source, events: [], minWidth: 0, x: 0, width: 0, lyricOffset: 0 } as unknown as MeasureLayout;
    m.events = source.events.map(event => {
      const duration = beats(event.duration), onset = beats(event.onset);
      if (!Number.isInteger(duration * 2) || !Number.isInteger(onset * 2)) throw new Error(`Event ${event.id}: only whole and half ACN beats can currently be rendered. Choose a smaller beat unit when importing.`);
      const dots: Dot[] = [];
      for (let n = 0; n < Math.floor(duration); n++) dots.push({ beat: onset + n, half: false, x: 0 });
      if (duration % 1) dots.push({ beat: onset + Math.floor(duration), half: true, x: 0 });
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
    const byNumber = new Map(score.part.measures.map(m => [m.number, m]));
    const instances = new Map<number, number>();
    let highest = 0;
    for (const m of score.part.measures) {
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
  const internalRest = new Set<EventLayout>();
  let lastPitch = firstNote.pitch;
  for (let i = 0; i < flat.length;) {
    if (flat[i].event.kind === 'note') { lastPitch = flat[i].pitch; i++; continue; }
    let end = i;
    while (end < flat.length && flat[end].event.kind === 'rest' && (end === i || !barriers[end])) end++;
    const internal = i > 0 && end < flat.length && !barriers[i] && !barriers[end] && flat[i - 1].event.kind === 'note' && flat[end].pitch === lastPitch;
    for (let j = i; j < end; j++) { flat[j].pitch = lastPitch; if (internal) internalRest.add(flat[j]); }
    i = end;
  }
  let group = -1;
  const groups: EventLayout[][] = [];
  for (const [i, e] of flat.entries()) {
    const previous = flat[i - 1];
    const joined = previous && !barriers[i] && !previous.condensed && !e.condensed && previous.pitch === e.pitch &&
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
    const rhythmicWidth = Math.max(beats(e.event.duration) * p.beatSpacing, e.dots.length * (p.dotRadius * 2 + 6));
    e.width = Math.max(rhythmicWidth, lyric ? measureText(lyric.text, p.lyricSize, p.sansSerifFont, p.lyricFontWeight) + 12 : 0);
  }
  // A hyphen between adjacent syllables, with equal clearance on each side.
  const hyphenWidth = measureText('-', p.lyricSize, p.sansSerifFont, p.lyricFontWeight);
  const hyphenSpace = hyphenWidth + 2 * hyphenClearance;
  const lyricInset = (e: EventLayout): number => e.event.lyrics[0] ? measureText(e.event.lyrics[0].text, p.lyricSize, p.sansSerifFont, p.lyricFontWeight) / 2 : 0;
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
      const rhythmicWidth = Math.max(beats(e.event.duration) * p.beatSpacing, e.dots.length * (p.dotRadius * 2 + 6));
      e.width = Math.max(rhythmicWidth, lyricInset(e) + lyricInset(next) + separator - next.gap);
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
    e.trailingSpace = Math.max(0, 2 * capsuleInset + 4 + (e.event.breathAfter ? breathSpace : 0) - trailing - next.gap);
    e.width += e.trailingSpace;
  }
  for (let i = 0; i < flat.length; i++) {
    const e = flat[i];
    for (let j = 0; j < e.dots.length; j++) {
      const dot = e.dots[j];
      if (!dot.half || dot.edge) continue;
      const nextEvent = flat[i + 1];
      const next = e.dots[j + 1] ?? (!barriers[i + 1] ? nextEvent?.dots[0] : undefined);
      if (next?.half) { dot.edge = 'right'; next.edge = 'left'; }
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
  const lyricPosition = (e: EventLayout, gap = p.lyricGap): number =>
    (68 - e.pitch) * p.semitoneStep + p.capsuleHeight / 2 + gap + p.lyricSize / 2;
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
  for (const word of words) {
    const offset = Math.max(...word.map(span => span.lyricOffset));
    for (const span of word) span.lyricOffset = offset;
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
    const hyphenEnd = continuesWord(last, flat[j + 1]) ? lyricInset(last) + hyphenSpace / 2 : 0;
    const startsCapsule = groups[first.group][0] === first;
    m.startPadding = Math.max(startsCapsule ? Math.max(pad, capsuleInset + p.measureStartPadding) : pad, lyricInset(first) + 2, hyphenStart);
    const endsCapsule = groups[last.group].at(-1) === last;
    m.endPadding = Math.max(endsCapsule ? capsuleInset + p.measureEndPadding : pad, lyricInset(last) + 2, hyphenEnd);
    if (first.condensed) m.startPadding = Math.max(m.startPadding, condensedLeft + p.measureStartPadding + condensedMeasurePad);
    if (last.condensed) m.endPadding = condensedRight(last) + p.measureEndPadding + condensedMeasurePad;
    if (last.event.breathAfter) m.endPadding += breathSpace;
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
  if (pass.prepare) { pass.prepare({ measures, lyrics }); return []; }
  if (pass.shared) {
    for (const [i, m] of measures.entries()) {
      const shared = pass.shared[i];
      m.minWidth = shared.minimum; m.startPadding = shared.start; m.endPadding = shared.end;
      m.contentWidth = shared.content; m.lyricOffset = shared.lyricOffset;
    }
    for (const span of lyrics) span.lyricOffset = pass.lyricOffsets!.get(lyricKey(span.first))!;
  }
  const meterY = (m: MeasureLayout): number => Math.max(staffHeight + 20, m.lyricOffset + p.lyricSize / 2 + 2 + 8 + p.capsuleHeight / 2);
  const measureLimit = p.musicMeasuresPerSystem === 'auto' ? Infinity : p.musicMeasuresPerSystem;
  const hasTitles = [p.leftTitle, p.centerTitle, p.rightTitle, p.centerSubtitle].some(Boolean);
  // Paginate, optionally raising page 1's first staff by `raise` so its opening
  // marks extend into the title area (see the five-staff fit below).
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
    const top = row === 0 ? (page === 1 && hasTitles ? p.firstPageTop : p.top) + openingDirections * 20 + openingLift - (page === 1 ? raise : 0) : nextTop;
    const hasIndex = row === 0 && (p.pitchIndexPages === 'every' || (p.pitchIndexPages === 'odd' ? page % 2 === 1 : page % 2 === 0));
    const left = p.margin + (hasIndex ? p.guideWidth : 0), right = p.width - p.margin;
    const system: SystemLayout = { page, row, top, left, right, measures: [] };
    let minimum = 0;
    while (cursor < measures.length && system.measures.length < measureLimit && minimum + measures[cursor].minWidth <= right - left) {
      const m = measures[cursor++];
      minimum += m.minWidth; system.measures.push(m);
    }
    // Avoid a lone final measure when the preceding measure can join it.
    // Use the narrower indexed width so this also fits after a page break.
    if (p.musicMeasuresPerSystem === 'auto' && cursor === measures.length - 1 && system.measures.length > 1 &&
        system.measures.at(-1)!.minWidth + measures[cursor].minWidth <= p.width - 2 * p.margin - p.guideWidth) {
      minimum -= system.measures.pop()!.minWidth;
      cursor--;
    }
    if (!system.measures.length) throw new Error(`Measure ${measures[cursor].source.number} does not fit. Increase page width or reduce lyricSize/beatSpacing.`);
    const bottom = top + Math.max(staffHeight + (hasIndex ? 28 : 7), ...system.measures.map(m => Math.max(m.lyricOffset + p.lyricSize / 2 + 3, changes.has(m.source) ? meterY(m) + Math.max(9, p.capsuleHeight / 2) : 0)));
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
    let finalWidths: Map<MeasureLayout, number> | undefined;
    if (cursor === measures.length && systems.length && p.musicMeasuresPerSystem === 'auto') {
      const earlier = systems.flatMap(s => s.measures);
      finalWidths = new Map(system.measures.map(final => {
        const comparable = earlier.filter(m =>
          meterBeats(m.source) === meterBeats(final.source) && beats(m.source.duration) === beats(final.source.duration))
          .map(m => m.width).sort((a, b) => a - b);
        const typical = comparable.length ? comparable[Math.floor(comparable.length / 2)] : final.minWidth;
        return [final, Math.max(final.minWidth, typical)];
      }));
      const natural = [...finalWidths.values()].reduce((sum, w) => sum + w, 0);
      if (natural < right - left) system.right = left + natural;
      else finalWidths = undefined;
    }
    const extra = system.right - left - minimum;
    // A condensed rest shares line surplus like a single beat, not its full count.
    const weight = (m: MeasureLayout): number => m.events[0].condensed ? 1 : beats(m.source.duration);
    const duration = system.measures.reduce((sum, m) => sum + weight(m), 0);
    let x = left;
    for (const m of system.measures) {
      m.x = x; m.width = finalWidths?.get(m) ?? m.minWidth + extra * weight(m) / duration; m.system = system;
      const firstBeat = m.events[0].dots[0].beat;
      const beatSpan = m.events.at(-1)!.dots.at(-1)!.beat - firstBeat;
      const stretch = beatSpan > 0 ? (m.width - m.minWidth) / beatSpan : 0;
      let eventX = x + m.startPadding + (beatSpan === 0 ? (m.width - m.minWidth) / 2 : 0);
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
          ? lyricInset(last) + lyricInset(first) + (sameWord ? hyphenSpace : 12) : 0;
        const spacing = Math.max(p.beatSpacing + first.gap, 2 * p.dotRadius + 6, textSpace);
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
    nextTop = Math.max(top + p.systemStep, ...system.measures.filter(m => changes.has(m.source)).map(m => top + meterY(m) + Math.max(9, p.capsuleHeight / 2) + 40));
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
  if (hasTitles && !p.leftTitle && reserved > 0 && firstPageCount(systems) < p.systems && systems.at(-1)!.page > 1) {
    let fitted: SystemLayout[] | undefined;
    for (let raise = 2; raise <= reserved && !fitted; raise += 2) {
      const attempt = paginate(raise);
      if (firstPageCount(attempt) > firstPageCount(systems)) fitted = attempt;
    }
    // Pagination positions measures in place, so restore the chosen layout.
    systems = fitted ?? paginate(0);
  }
  const pageCount = systems.at(-1)!.page;
  const pages: PageScene[] = [];
  for (let n = 1; n <= pageCount; n++) {
    const onPage = systems.filter(s => s.page === n);
    const plans: SystemPlan[] = onPage.map(s => ({ top: s.top, right: s.right, measures: s.measures.map(m => ({ number: m.source.number, label: measureLabel(m.source), width: m.width })) }));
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
  const y = (e: EventLayout): number => e.measure.system.top + (68 - e.pitch) * p.semitoneStep;
  for (const g of groups) {
    const segments = new Map<SystemLayout, EventLayout[]>();
    for (const e of g) { const s = e.measure.system; if (!segments.has(s)) segments.set(s, []); segments.get(s)!.push(e); }
    for (const [system, events] of segments) {
      const first = events[0], last = events.at(-1)!, openLeft = first !== g[0], openRight = last !== g.at(-1);
      if (first.multiRest) {
        // Traditional multi-measure rest: a thick bar with end strokes, centered
        // in its measure at the rest row, with the measure count above it.
        const m = first.measure, cy = y(first), thickness = p.capsuleHeight / 2, stroke = 2 * p.capsuleHeight;
        const startX = m.x + p.measureStartPadding + condensedMeasurePad;
        const endInset = m.source.endBarline === 'end' ? 12.5 * p.barLineWidth : m.source.endBarline === 'double' ? 4 + p.barLineWidth / 2 : 0;
        const endX = m.x + m.width - p.measureEndPadding - condensedMeasurePad - endInset;
        const target = shapes(system), eventId = first.event.id;
        target.push({ kind: 'rect', x: startX, y: cy - thickness / 2, width: endX - startX, height: thickness, fill: '#000000', role: 'multi-rest-bar', eventId });
        for (const x of [startX, endX]) target.push({ ...line(x, cy - stroke / 2, x, cy + stroke / 2, '#000000', 2 * p.barLineWidth, 'multi-rest-bar'), eventId });
        const count = String(first.multiRest), countY = cy - stroke / 2 - 4 - multiRestCountSize / 2;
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
        const x = (left + right) / 2, radius = p.capsuleHeight;
        const bottom = y(first) - p.capsuleHeight / 2 - 7;
        const target = shapes(system), eventId = held.event.id;
        target.push({ kind: 'rect', x: x - radius - 2, y: bottom - radius - 2,
          width: 2 * radius + 4, height: radius + 4, fill: '#ffffff',
          opacity: p.lyricBackgroundOpacity, role: 'fermata-background', eventId });
        target.push({ kind: 'path', d: `M ${x - radius} ${bottom} A ${radius} ${radius} 0 0 1 ${x + radius} ${bottom} L ${x + radius * 0.93} ${bottom} A ${radius * 0.93} ${radius * 0.76} 0 0 0 ${x - radius * 0.93} ${bottom} Z`,
          fill: '#000000', role: 'fermata-arch', eventId });
        target.push(circle(x, bottom - radius * 0.2, radius * 0.2, '#000000', 'fermata-dot', eventId));
      }
    }
    for (let i = 1; i < g.length; i++) {
      const e = g[i], previous = g[i - 1], lyric = e.event.lyrics[0];
      if (!lyric || previous.event.kind !== 'note' || e.measure !== previous.measure || !['single', 'begin'].includes(lyric.syllabic)) continue;
      const x = (e.dots[0].x + previous.dots.at(-1)!.x) / 2;
      shapes(e.measure.system).push(line(x, y(e) - p.capsuleHeight / 2, x, y(e) + p.capsuleHeight / 2, wordDividerColor, 1.4, 'word-divider'));
    }
  }
  for (const e of flat) {
    const target = shapes(e.measure.system), fill = e.event.kind === 'note' ? noteColor(e.pitch, p.noteColorMode) : '#ffffff';
    for (const dot of e.multiRest ? [] : e.dots) target.push(dot.half ?
      { kind: 'path', d: halfDot(dot.x, y(e), p.dotRadius, dot.edge!), fill, role: `${e.event.kind === 'note' ? 'sung' : 'rest'}-half-${dot.edge}`, eventId: e.event.id } :
      circle(dot.x, y(e), p.dotRadius, fill, e.event.kind === 'note' ? 'sung-dot' : 'rest-dot', e.event.id));
    if (e.event.breathAfter) {
      target.push({ kind: 'text', text: ',', x: e.dots.at(-1)!.x + capsuleInset + breathGap,
        y: y(e) - breathSize * 0.35, size: breathSize, fontFamily: p.serifFont,
        anchor: 'start', fill: '#000000', role: 'breath-mark', eventId: e.event.id });
    }
  }
  // White rest dividers align to measure beat groups, never to capsule-relative counts.
  for (const m of measures) {
    if (meterBeats(m.source) % 4 !== 0) continue;
    const dots = m.events.flatMap(e => e.dots.map(dot => ({ e, dot })));
    for (let i = 1; i < dots.length; i++) {
      const a = dots[i - 1], b = dots[i];
      if (b.dot.beat > 0 && b.dot.beat % 4 === 0 && a.e.event.kind === 'rest' && b.e.event.kind === 'rest' && a.e.group === b.e.group) {
        const x = (a.dot.x + b.dot.x) / 2;
        shapes(m.system).push(line(x, y(b.e) - p.capsuleHeight / 2, x, y(b.e) + p.capsuleHeight / 2, '#ffffff', 1.5, 'rest-divider'));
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
      if (item.event.kind !== 'note' || item.measure.system !== e.measure.system ||
          (item !== e && item.event.lyrics.length > 0)) break;
      pair.push(...item.dots);
    }
    const center = pair.length === 2 ? (pair[0].x + pair[1].x) / 2 : e.x;
    return center - lyricInset(e);
  };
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
      if (splitWord && end - start > 5) lyricText(target, '-', (sustained ? end - 5 : (start + nextText - hyphenWidth) / 2), baseline, first.event.id, 'lyric-hyphen');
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
  const subdivisionX = (m: MeasureLayout): number => {
    const dots = m.events.flatMap(e => e.dots);
    const before = dots.filter(dot => dot.beat < 6), after = dots.filter(dot => dot.beat >= 6);
    return before.length && after.length
      ? (Math.max(...before.map(dot => dot.x)) + Math.min(...after.map(dot => dot.x))) / 2
      : m.x + m.width / 2;
  };
  for (const system of systems) {
    const target = shapes(system), top = system.top, bottom = top + staffHeight;
    const bar = (x: number, width = p.barLineWidth): void => { target.push(line(x, top, x, bottom, '#000000', width, 'barline')); };
    bar(system.left);
    for (const [index, m] of system.measures.entries()) {
      const right = m.x + m.width;
      if (subdivided(m)) target.push({ ...line(subdivisionX(m), top, subdivisionX(m), bottom, '#999999', p.barLineWidth, 'subdivision-barline'), measureNumber: m.source.number });
      if (m.source.endBarline !== 'end' || m.source.repeatCount) bar(right);
      if (m.source.startRepeat) {
        bar(m.x + 1, 2.5); bar(m.x + 5);
        for (const offset of [-5, 5]) target.push(circle(m.x + 10, top + staffHeight / 2 + offset, 1.7, '#000000', 'repeat-dot'));
      }
      if (m.source.repeatCount) {
        bar(right - 1, 2.5); bar(right - 5);
        for (const offset of [-5, 5]) target.push(circle(right - 10, top + staffHeight / 2 + offset, 1.7, '#000000', 'repeat-dot'));
      } else if (m.source.endBarline === 'end') {
        const thickWidth = 6 * p.barLineWidth;
        const thickX = right - thickWidth / 2;
        bar(thickX, thickWidth);
        bar(thickX - 9 * p.barLineWidth);
      }
      else if (m.source.endBarline === 'double') bar(right - 4);
      let directionRow = 0;
      // Rehearsal letters and textual tempo/expression marks share one row:
      // letters first, then text to their right on a common baseline.
      const textual = directionTextRow(m.source.directions).filter(d => !aboveIndex(d, m === measures[0], pages[0].hasPitchIndex));
      // Rehearsal letters are always framed in a rounded square, whatever the
      // source styling; the framed row sits a little higher to clear the staff.
      const boxLift = textual.some(d => d.kind === 'rehearsal') ? rehearsalBoxLift : 0;
      if (textual.length) {
        const y = top - 12 - boxLift - directionRow++ * 20, baseline = y + 20 * 0.35;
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
          const dynamicX = beats(d.onset) === beats(event.event.onset) ? event.x : x;
          const size = 18, side = Math.max(size + 4, measureText(d.text, size, p.serifFont) + 6), centerY = event.measure.system.top + (68 - highPitch(event)) * p.semitoneStep - p.capsuleHeight / 2 - side / 2 - 7;
          target.push({ kind: 'rect', x: dynamicX - side / 2, y: centerY - side / 2, width: side, height: side, fill: '#ffffff', role: 'dynamic-background' });
          target.push({ kind: 'text', x: dynamicX, y: centerY, text: d.text, size, fontFamily: p.serifFont, italic: true, bold: true, role: 'dynamic' });
        } else if (d.kind === 'tempo' && d.metronome) {
          const count = value(d.metronome.unit) / beatUnit;
          if (!Number.isInteger(count) || count < 1 || count > 16) throw new Error('Metronome capsules require 1–16 whole ACN beats per tempo unit.');
          const opening = m === measures[0] && beats(d.onset) === 0;
          const indexed = opening && pages[0].hasPitchIndex;
          const size = 16, label = `= ${d.metronome.bpm}`;
          const width = 2 * capsuleInset + (count - 1) * metronomeDotStep;
          const totalWidth = width + 8 + measureText(label, size, p.serifFont);
          const left = indexed ? p.margin + (p.guideWidth - totalWidth) / 2 : m.x + 8;
          const centerY = top - 20 - (indexed ? 0 : boxLift + directionRow++ * 20);
          target.push({ kind: 'path', d: capsule(left, left + width, centerY, p.capsuleHeight, false, false), fill: capsuleFill, role: 'tempo-capsule' });
          for (let i = 0; i < count; i++) target.push(circle(left + capsuleInset + i * metronomeDotStep, centerY, p.dotRadius, '#000000', 'tempo-dot'));
          target.push({ kind: 'text', x: left + width + 8, y: centerY, text: label, size, fontFamily: p.serifFont, anchor: 'start', role: 'tempo-value' });
          if (aboveIndex(d, m === measures[0], indexed)) {
            target.push({ kind: 'text', x: left, y: centerY - 20, text: d.text, size: 14, fontFamily: p.serifFont, anchor: 'start', bold: true, role: 'tempo' });
          }
        }
      }
    }
    const drawMeter = (left: number, right: number, centerY: number, count: number, change?: ScoreMeasure): void => {
      const barGap = change ? 7 : 4;
      const countSize = Math.min(11, p.capsuleHeight * 0.8);
      const countWidth = change ? measureText(String(count), countSize, p.sansSerifFont, 700) : 0;
      const countSpace = change ? countWidth + 13 : 0;
      const dotSpan = right - left - 2 * (capsuleInset + barGap) - countSpace;
      if (dotSpan <= 0) throw new Error('Capsule end padding is too large for the time signature. Increase its available width.');
      const compactSpan = dotSpan * (count === 8 ? 1 : 0.9), step = compactSpan / Math.max(1, count - 1);
      const mark = (shape: Shape): void => { target.push({ ...shape, ...(change ? { measureNumber: change.number } : {}) }); };
      mark({ kind: 'path', d: capsule(left + barGap, right - barGap, centerY, p.capsuleHeight, false, false), fill: capsuleFill, role: change ? 'meter-change' : 'beat-example' });
      if (change) mark({ kind: 'text', x: left + barGap + p.capsuleHeight / 2 + 5,
        y: centerY, text: String(count), size: countSize, fontFamily: weightedFamily(p.sansSerifFont, 700), fontWeight: 700,
        anchor: 'start', fill: '#000000', role: 'meter-change-count' });
      mark(line(left, centerY - 9, left, centerY + 9));
      mark(line(right, centerY - 9, right, centerY + 9));
      for (let i = 0; i < count; i++) {
        const x = count === 1 ? (left + right + countSpace) / 2 : (left + right + countSpace - compactSpan) / 2 + step * i;
        mark(circle(x, centerY, Math.min(p.dotRadius, step / 3), '#000000', change ? 'meter-change-dot' : 'example-dot'));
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
  const connectedDynamics: { labels: Extract<Shape, {kind: 'text'}>[]; boxes: Extract<Shape, {kind: 'rect'}>[]; wedge: Shape[] }[] = [];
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
      let left = from < sysStart ? system.left : anchor(h.from);
      let right = to > sysEnd ? system.right : anchor(h.to);
      const endpointDynamic = (x: number): Extract<Shape, {kind: 'text'}> | undefined =>
        target.find((shape): shape is Extract<Shape, {kind: 'text'}> => shape.kind === 'text' && shape.role === 'dynamic' && Math.abs(shape.x - x) < 1e-6);
      const startDynamic = from >= sysStart ? endpointDynamic(left) : undefined;
      const endDynamic = to <= sysEnd ? endpointDynamic(right) : undefined;
      const labels = startDynamic && endDynamic ? [startDynamic, endDynamic] : [];
      const boxes = labels.map(label => target.find((shape): shape is Extract<Shape, {kind: 'rect'}> =>
        shape.kind === 'rect' && shape.role === 'dynamic-background' &&
        Math.abs(shape.x + shape.width / 2 - label.x) < 1e-6 && Math.abs(shape.y + shape.height / 2 - label.y) < 1e-6)!);
      if (boxes.length === 2) { left = boxes[0].x + boxes[0].width + 4; right = boxes[1].x - 4; }
      if (right <= left) continue;
      const opening = (time: number): number => {
        const progress = (time - from) / (to - from);
        return 4 * (h.kind === 'crescendo' ? progress : 1 - progress);
      };
      const a = opening(segmentStart), b = opening(segmentEnd);
      let center = system.top + (68 - highest) * p.semitoneStep - p.capsuleHeight / 2 - 12;
      if (labels.length) center = Math.min(center, ...labels.map(label => label.y));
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
      if (labels.length) connectedDynamics.push({ labels, boxes, wedge: target.slice(-3) });
    }
  }
  // Traditional tapered arcs; lower divisi voices curve below. Short spans
  // are placed first so enclosing slurs can clear them.
  const eventIndex = new Map(flat.map((e, i) => [e.event.id, i]));
  const arcBounds = new Map<SystemLayout, { left: number; right: number; top: number; bottom: number }[]>();
  const lowerBounds: { system: SystemLayout; left: number; right: number; bottom: number }[] = [];
  const lowerArcBounds = new Map<SystemLayout, { left: number; right: number; top: number; bottom: number }[]>();
  const spans = [...score.part.spans].sort((a, b) =>
    (eventIndex.get(a.to)! - eventIndex.get(a.from)!) - (eventIndex.get(b.to)! - eventIndex.get(b.from)!));
  for (const span of spans) {
    const covered = flat.slice(eventIndex.get(span.from)!, eventIndex.get(span.to)! + 1);
    const from = covered[0], to = covered.at(-1)!;
    const below = pass.lowerSpans?.has(`${span.kind}:${span.from}:${span.to}`) ?? false;
    const direction = below ? -1 : 1;
    const sideBounds = below ? lowerArcBounds : arcBounds;
    const arcY = (e: EventLayout): number => direction * y(e);
    for (const system of systems) {
      const local = covered.filter(e => e.measure.system === system);
      if (!local.length) continue;
      const starts = from.measure.system === system, ends = to.measure.system === system;
      const left = starts ? from.dots[0].x : system.left;
      const right = ends ? to.dots.at(-1)!.x : system.right;
      if (right <= left) continue;
      const startY = arcY(local[0]) - p.capsuleHeight / 2 - 5;
      const endY = arcY(local.at(-1)!) - p.capsuleHeight / 2 - 5;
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
      const lowOffset = Math.max(startY, endY) - Math.min(startY, endY);
      let baseline = Math.min(startY, endY);
      const initialBaseline = baseline;
      const target = shapes(system);
      const obstacles = sideBounds.get(system) ?? [];
      // Only other arcs can displace an arc from the notes.
      let moved: boolean;
      do {
        moved = false;
        for (const box of obstacles) if (box.left < right && box.right > left && box.top < baseline + lowOffset + 2 && box.bottom > baseline - rise - 2) {
          baseline = box.top - lowOffset - 5; moved = true;
        }
      } while (moved);
      // All other above-note symbols yield to the arc. Move each symbol
      // together with its backing, preserving its internal geometry.
      const markings = target.filter((shape): shape is Extract<Shape, {kind: 'rect'}> =>
        shape.kind === 'rect' && ['dynamic-background', 'hairpin-background', 'fermata-background'].includes(shape.role ?? ''));
      for (const box of below ? [] : markings) {
        if (box.x >= right + 2 || box.x + box.width <= left - 2 ||
            box.y >= baseline + lowOffset + 2 || box.y + box.height <= baseline - rise - 2) continue;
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
        let newY = baseline - rise - 4 - box.height;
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
          else if (member.kind === 'text' || member.kind === 'ellipse') member.y += shift;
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
      const c1 = left + (right - left) / 3, c2 = right - (right - left) / 3;
      const thickness = 1.8;
      const leftY = startY + baseline - initialBaseline, rightY = endY + baseline - initialBaseline;
      const control1Y = leftY + (rightY - leftY) / 3 - rise;
      const control2Y = leftY + (rightY - leftY) * 2 / 3 - rise;
      target.push({ kind: 'path', d: `M ${left} ${direction * leftY} C ${c1} ${direction * control1Y} ${c2} ${direction * control2Y} ${right} ${direction * rightY} C ${c2} ${direction * (control2Y + thickness)} ${c1} ${direction * (control1Y + thickness)} ${left} ${direction * leftY} Z`,
        fill: '#000000', role: span.kind, eventId: span.from });
      if (!sideBounds.has(system)) sideBounds.set(system, []);
      sideBounds.get(system)!.push({ left, right, top: baseline - rise, bottom: baseline + lowOffset });
      if (below) lowerBounds.push({ system, left, right, bottom: -Math.min(leftY, rightY, control1Y, control2Y) });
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
  // A hairpin joining two dynamics is one horizontal row. Arcs may have
  // raised any member; raise the rest to match the highest required position.
  for (const group of connectedDynamics) {
    const backing = group.wedge[0] as Extract<Shape, {kind: 'rect'}>;
    const center = Math.min(backing.y + backing.height / 2, ...group.labels.map(label => label.y));
    for (const [i, label] of group.labels.entries()) {
      const shift = center - label.y;
      label.y += shift; group.boxes[i].y += shift;
    }
    const shift = center - (backing.y + backing.height / 2);
    backing.y += shift;
    for (const shape of group.wedge) if (shape.kind === 'line') { shape.y1 += shift; shape.y2 += shift; }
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
      return !!b && b.bottom <= system.top + 0.01 && b.top > opening.top + staffHeight && b.left >= system.left - 4 && b.left < first.x + first.width;
    });
    const highest = Math.min(...above.map(shape => box(shape)!.top));
    const shift = above.length ? meterBottom - highest : 0;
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
  // Tempo and expression text moves right past any dynamic it would bump
  // into (Star Carol 11': "lightly" beside p), then paints in front of it.
  for (const page of pages) {
    const dynamics = page.shapes.filter(shape => shape.role === 'dynamic-background').map(shape => box(shape)!);
    const texts = page.shapes.filter((shape): shape is Extract<Shape, { kind: 'text' }> =>
      shape.kind === 'text' && (shape.role === 'tempo' || shape.role === 'expression')).sort((a, b) => a.x - b.x);
    const placed: NonNullable<ReturnType<typeof box>>[] = [];
    for (const text of texts) {
      for (let moved = true; moved;) {
        moved = false;
        const b = box(text)!;
        for (const o of [...dynamics, ...placed]) {
          if (o.left < b.right + 2 && o.right > b.left - 2 && o.top < b.bottom && o.bottom > b.top) {
            text.x += o.right + 4 - b.left; moved = true; break;
          }
        }
      }
      placed.push(box(text)!);
    }
    page.shapes = [...page.shapes.filter(shape => !texts.includes(shape as never)), ...texts];
  }
  // Measure numbers (and any white backing) paint above dynamics and other marks.
  for (const page of pages) {
    const numbers = page.shapes.filter(shape => shape.role === 'measure-number' || shape.role === 'measure-number-background');
    page.shapes = [...page.shapes.filter(shape => !numbers.includes(shape)), ...numbers];
  }
  return pages;
}
