// Standard MIDI File export of a saved ACN score, for listening to the notes.
// Pure data transformation, no Node APIs, like the layout layers.
//
// Interpretation (playback choices, not notation rules):
// - Playback starts at the first measure containing a sung note, so a long
//   tacet opening is not heard as silence; that measure's rests remain.
// - Tied notes sound as one note. Each voice has its own channel.
// - Tempo comes from the first metronome mark (default quarter = 100). Tempo
//   words (rit., a tempo) are not interpreted.
// - A fermata holds its note or rest for 1.75 times its length (a short
//   fermata 1.35 times), delaying what follows.
// - A breath shortens the note before it slightly; durations are otherwise exact.
// - Textual dynamics set loudness; hairpins ramp toward the dynamic at their
//   end, or by about one dynamic level when none follows.

import type { AcnScore, Hairpin, Rational, ScoreMeasure } from './score.js';

/** Ticks per quarter note. */
export const ticksPerQuarter = 480;
/** General MIDI program 53 ("Choir Aahs"), zero-based. */
export const choirProgram = 52;
const fermataHold = 0.75, shortFermataHold = 0.35;
const breathGap = 1 / 16;
const dynamicVelocity: Record<string, number> = { ppp: 30, pp: 42, p: 56, mp: 70, mf: 84, f: 98, ff: 110, fff: 122 };
const defaultVelocity = 84, hairpinStep = 14;

const value = (r: Rational): number => r.numerator / r.denominator;

interface Voice { measures: ScoreMeasure[]; spans: AcnScore['part']['spans'] }
interface Note { channel: number; pitch: number; start: number; end: number; fermata: boolean | 'short'; breath: boolean }
interface MidiEvent { tick: number; order: number; bytes: number[] }

export interface MidiOptions { program?: number }

export function scoreToMidi(score: AcnScore, options: MidiOptions = {}): Uint8Array {
  const program = options.program ?? choirProgram;
  const measures = score.part.measures;
  const starts: number[] = [];
  let clock = 0;
  for (const m of measures) { starts.push(clock); clock += value(m.duration); }
  const voices: Voice[] = [score.part, ...(score.part.additionalVoices ?? [])];
  if (voices.length > 16) throw new Error('MIDI export supports at most 16 voices.');
  // Begin at the first measure in which any voice sings.
  const firstSung = measures.findIndex((_, i) => voices.some(v => v.measures[i]?.events.some(e => e.kind === 'note')));
  if (firstSung < 0) throw new Error('The score has no sung notes to play.');
  const origin = starts[firstSung];

  // Collect notes in whole-note time, joining ties into single notes.
  const notes: Note[] = [];
  const heldRests: { start: number; end: number; fermata: boolean | 'short' }[] = [];
  voices.forEach((voice, channel) => {
    const tieTargets = new Map(voice.spans.filter(s => s.kind === 'tie').map(s => [s.to, s.from]));
    const byId = new Map<string, Note>();
    voice.measures.forEach((m, i) => {
      if (i < firstSung) return;
      for (const e of m.events) {
        const start = starts[i] + value(e.onset) - origin, end = start + value(e.duration);
        if (e.kind === 'rest' && e.fermata) heldRests.push({ start, end, fermata: e.fermata });
        if (e.kind !== 'note' || !e.pitch) continue;
        const tiedFrom = tieTargets.get(e.id), previous = tiedFrom ? byId.get(tiedFrom) : undefined;
        if (previous && previous.pitch === e.pitch.midi) {
          previous.end = end; previous.fermata = previous.fermata || (e.fermata ?? false); previous.breath = !!e.breathAfter;
          byId.set(e.id, previous);
          continue;
        }
        const note: Note = { channel, pitch: e.pitch.midi, start, end, fermata: e.fermata ?? false, breath: !!e.breathAfter };
        notes.push(note); byId.set(e.id, note);
      }
    });
  });

  // Fermatas add time at the end of their note or rest; later music is delayed.
  // Simultaneous holds in several voices delay the music once, by the longest.
  const holds = new Map<number, number>();
  for (const n of [...notes.filter(n => n.fermata), ...heldRests]) holds.set(n.end, Math.max(holds.get(n.end) ?? 0, (n.fermata === 'short' ? shortFermataHold : fermataHold) * (n.end - n.start)));
  const tick = (t: number): number => {
    let extra = 0;
    for (const [at, hold] of holds) if (at <= t + 1e-9) extra += hold;
    return Math.round((t + extra) * 4 * ticksPerQuarter);
  };

  // Loudness from the primary voice's dynamics and hairpins.
  const marks = measures.flatMap((m, i) => m.directions.filter(d => d.kind === 'dynamic' && dynamicVelocity[d.text.trim()] !== undefined)
    .map(d => ({ time: starts[i] + value(d.onset) - origin, velocity: dynamicVelocity[d.text.trim()] })));
  const position = (p: Hairpin['from']): number => {
    const i = measures.findIndex(m => m.number === p.measure);
    return starts[i] + value(p.onset) - origin;
  };
  const ramps = (score.part.hairpins ?? []).map(h => ({ kind: h.kind, from: position(h.from), to: position(h.to) }));
  const velocityAt = (t: number): number => {
    const items = [
      ...marks.map(m => ({ time: m.time, apply: (_: number) => m.velocity, ramp: undefined as undefined | typeof ramps[number] })),
      ...ramps.map(r => ({ time: r.from, apply: (level: number) => level, ramp: r })),
    ].sort((a, b) => a.time - b.time || (a.ramp ? 1 : 0) - (b.ramp ? 1 : 0));
    let level = defaultVelocity;
    for (const item of items) {
      if (item.time > t + 1e-9) break;
      if (!item.ramp) { level = item.apply(level); continue; }
      const r = item.ramp;
      const arriving = marks.find(m => m.time >= r.to - 1e-9 && m.time <= r.to + 1 / 4);
      const target = arriving?.velocity ?? level + (r.kind === 'crescendo' ? hairpinStep : -hairpinStep);
      if (t < r.to) return clamp(level + (target - level) * (t - r.from) / Math.max(r.to - r.from, 1e-9));
      level = target;
    }
    return clamp(level);
  };

  // Build the single-track event list.
  const events: MidiEvent[] = [];
  const meta = (t: number, type: number, data: number[], order = 0): void => { events.push({ tick: t, order, bytes: [0xff, type, ...varLength(data.length), ...data] }); };
  meta(0, 0x03, [...new TextEncoder().encode(score.part.name)]);
  const tempo = measures.flatMap(m => m.directions).find(d => d.kind === 'tempo' && d.metronome)?.metronome;
  const microsPerQuarter = Math.round(60_000_000 / ((tempo?.bpm ?? 100) * (tempo ? value(tempo.unit) * 4 : 1)));
  meta(0, 0x51, [(microsPerQuarter >> 16) & 0xff, (microsPerQuarter >> 8) & 0xff, microsPerQuarter & 0xff]);
  let previousMeter = '';
  measures.forEach((m, i) => {
    if (i < firstSung) return;
    const meter = `${m.meter.numerator}/${m.meter.denominator}`;
    if (meter === previousMeter) return;
    previousMeter = meter;
    meta(tick(starts[i] - origin), 0x58, [m.meter.numerator, Math.log2(m.meter.denominator), 24, 8]);
  });
  voices.forEach((_, channel) => events.push({ tick: 0, order: 1, bytes: [0xc0 | channel, program] }));
  for (const n of notes) {
    const on = tick(n.start);
    // A held note's end already includes its own hold (see tick).
    let off = tick(n.end);
    if (n.breath) off -= Math.min(Math.round(breathGap * 4 * ticksPerQuarter), Math.round((off - on) / 4));
    // Note-offs sort before note-ons at the same tick so repeated pitches re-sound.
    events.push({ tick: on, order: 3, bytes: [0x90 | n.channel, n.pitch, velocityAt(n.start)] });
    events.push({ tick: Math.max(off, on + 1), order: 2, bytes: [0x80 | n.channel, n.pitch, 0] });
  }
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const track: number[] = [];
  let last = 0;
  for (const e of events) { track.push(...varLength(e.tick - last), ...e.bytes); last = e.tick; }
  track.push(0, 0xff, 0x2f, 0);
  return new Uint8Array([
    ...ascii('MThd'), 0, 0, 0, 6, 0, 0, 0, 1, (ticksPerQuarter >> 8) & 0xff, ticksPerQuarter & 0xff,
    ...ascii('MTrk'), ...uint32(track.length), ...track,
  ]);
}

const clamp = (v: number): number => Math.max(1, Math.min(127, Math.round(v)));
const ascii = (s: string): number[] => [...s].map(c => c.charCodeAt(0));
const uint32 = (n: number): number[] => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
function varLength(n: number): number[] {
  const bytes = [n & 0x7f];
  for (n >>>= 7; n > 0; n >>>= 7) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}
