/** Exact musical time in whole-note units; independent of the chosen ACN beat. */
export interface Rational { numerator: number; denominator: number }
export function rational(numerator: number, denominator = 1): Rational {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator === 0) throw new Error('Invalid rational time');
  const gcd = (a: number, b: number): number => b === 0 ? a : gcd(b, a % b);
  const divisor = gcd(Math.abs(numerator), Math.abs(denominator)) * Math.sign(denominator);
  return { numerator: numerator / divisor, denominator: denominator / divisor };
}
export const addTime = (a: Rational, b: Rational): Rational => rational(a.numerator * b.denominator + b.numerator * a.denominator, a.denominator * b.denominator);
export const equalTime = (a: Rational, b: Rational): boolean => a.numerator * b.denominator === b.numerator * a.denominator;
export const compareTime = (a: Rational, b: Rational): number => Math.sign(a.numerator * b.denominator - b.numerator * a.denominator);
export function parseTime(text: string): Rational {
  if (!/^-?\d+\/\d+$/.test(text)) throw new Error(`Invalid musical fraction: ${text}`);
  const [n, d] = text.split('/').map(Number);
  return rational(n, d);
}
export interface Lyric {
  verse: number;
  text: string;
  syllabic: 'single' | 'begin' | 'middle' | 'end';
  /** One-off upward nudge in pitch spaces, only where the user asks for one (Bogoroditse Devo m. 24 "spa"). */
  raise?: number;

}
export interface ScoreEvent {
  id: string;
  kind: 'note' | 'rest';
  /**
   * A breath after this sung event, without changing its musical duration.
   * "parenthesized" draws the breath mark in parentheses, as marked in the source.
   */
  breathAfter?: boolean | 'parenthesized';
  /** A hold on this note or rest, displayed above its capsule. "short" is a
   * brief hold, drawn as the traditional pointed (triangular) fermata. */
  fermata?: boolean | 'short';
  /** An accent (>) on this sung note, displayed above its first dot. */
  accent?: boolean;
  /** A staccato on this sung note: a small dot above its capsule, centered over its dots. */
  staccato?: boolean;
  /** A tenuto on this sung note: a short horizontal line above its capsule, centered over its dots. */
  tenuto?: boolean;
  /** An unstress mark on this sung note: a small cup (˘) above its capsule, centered over its dots. */
  unstress?: boolean;
  /** A fall: the voice slides down off this sung note, drawn as a wavy line descending beneath its capsule. */
  fall?: boolean;
  onset: Rational;
  duration: Rational;
  pitch?: { midi: number; name: string; octave: number };
  lyrics: Lyric[];
}
export interface ScorePosition { measure: number; onset: Rational }
export interface Hairpin {
  kind: 'crescendo' | 'diminuendo';
  from: ScorePosition;
  to: ScorePosition;
  /** A word qualifying the hairpin, printed above it, e.g. "molto". */
  text?: string;
}
export interface ScoreSpan {
  /** A connector is a straight black arrow from the end of one note's capsule to
   * the start of the next note's capsule (user, Rutter Gloria Finale mm. 165-166);
   * ACN does not yet define its musical meaning. */
  kind: 'tie' | 'slur' | 'connector';
  from: string;
  to: string;
}
export interface Direction { kind: 'rehearsal' | 'tempo' | 'expression' | 'dynamic'; onset: Rational; text: string; metronome?: { unit: Rational; bpm: number } }
export interface ScoreMeasure {
  number: number;
  /** Original score number for display after repeats are written out. */
  sourceNumber?: number;
  /** Earlier ACN measure copied when unfolding a repeat; does not change numbering. */
  repeatOf?: number;
  /**
   * An incomplete opening measure (anacrusis). It counts toward measure
   * numbering, so the next measure is 2, but its own number is not displayed.
   */
  pickup?: boolean;
  duration: Rational;
  meter: { numerator: number; denominator: number };
  keySignature: number;
  events: ScoreEvent[];
  directions: Direction[];
  startRepeat: boolean;
  repeatCount?: number;
  endBarline: string;
  /** Start a new system (stave) at this measure, as a MuseScore system break would. */
  newSystem?: boolean;
  /**
   * Title of a section (e.g. a movement) beginning at this measure. It starts
   * a new system with the title above it, and measure numbers restart from
   * this measure's sourceNumber (or 1).
   */
  section?: string;
}
/** A spelled pitch for traditional cue notation (sounding pitch). */
export interface CuePitch { step: 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B'; alter: -1 | 0 | 1; octave: number }
export interface CueEvent {
  id: string;
  kind: 'note' | 'rest';
  onset: Rational;
  duration: Rational;
  pitch?: CuePitch;
  /** Further pitches sounding with `pitch` as one chord (one stem, one lyric). */
  chord?: CuePitch[];
  lyrics: Lyric[];
}
/** One measure of another part, aligned with the ACN measure of the same number. */
export interface CueMeasure { measure: number; keySignature: number; events: CueEvent[] }
/**
 * Portions of another part (for example a soloist) shown in traditional
 * notation on a small stave above the ACN staff, to help with entrances.
 * Only the listed measures are shown; they are not sung by this part.
 */
export type CueClef = 'treble' | 'bass';
export interface Cue { name: string; clef: CueClef; measures: CueMeasure[]; spans: ScoreSpan[] }
const steps = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 } as const;
export const cueMidi = (p: CuePitch): number => 12 * (p.octave + 1) + steps[p.step] + p.alter;
export interface AcnScore {
  formatVersion: '0.1';
  metadata: { copyright: string };
  source: { file: string; sha256: string; format: 'MuseScore' | 'PDF'; version: string; programVersion?: string; archiveEntry?: string };
  part: { id: string; name: string; staffId: string; voice: number; measures: ScoreMeasure[]; spans: ScoreSpan[];
    hairpins?: Hairpin[];
    /** Independent additional lines of the same part, sharing measure timelines. */
    additionalVoices?: { voice: number; name: string; measures: ScoreMeasure[]; spans: ScoreSpan[]; hairpins?: Hairpin[] }[];
    /** Other parts shown as small traditional-notation cues above the staff. */
    cues?: Cue[];
  };
  repeatEndings: { numbers: number[]; text: string; from: ScorePosition; to: ScorePosition }[];
  transcription: { beatUnit: Rational | null; staffRange: { low: number; high: number } | null };
  importNotes: string[];
}
