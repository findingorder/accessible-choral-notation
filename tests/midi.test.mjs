import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreToMidi, ticksPerQuarter, choirProgram } from '../dist/midi.js';

const r = (numerator, denominator = 1) => ({ numerator, denominator });
/** A one-part score from measures of [quarterBeats, midi|null, extra] events in 3/4 or 4/4. */
function score(measures, extra = {}) {
  return {
    formatVersion: '0.1', metadata: { copyright: '' }, source: { file: 'x', sha256: '', format: 'PDF', version: '1' },
    part: {
      id: 't', name: 'Tenor', staffId: 't', voice: 1, spans: [], hairpins: [],
      measures: measures.map((events, i) => {
        let onset = 0;
        const total = events.reduce((sum, [q]) => sum + q, 0);
        return { number: i + 1, duration: r(total, 4), meter: { numerator: total, denominator: 4 }, keySignature: 0, directions: [], startRepeat: false, endBarline: 'normal',
          events: events.map(([q, midi, more = {}], j) => {
            const e = { id: `m${i + 1}e${j + 1}`, kind: midi === null ? 'rest' : 'note', onset: r(onset, 4), duration: r(q, 4), lyrics: [], ...(midi === null ? {} : { pitch: { midi, name: 'C', octave: 4 } }), ...more };
            onset += q; return e;
          }) };
      }),
      ...extra,
    },
    repeatEndings: [], transcription: { beatUnit: r(1, 4), staffRange: null }, importNotes: [],
  };
}

/** Decode a single-track Standard MIDI File into notes and meta events. */
function parse(bytes) {
  const data = [...bytes];
  assert.equal(String.fromCharCode(...data.slice(0, 4)), 'MThd');
  const division = (data[12] << 8) | data[13];
  let i = 14 + 8, tick = 0, status = 0;
  const notes = [], open = new Map(), meta = [], programs = [];
  const varLen = () => { let n = 0, b; do { b = data[i++]; n = (n << 7) | (b & 0x7f); } while (b & 0x80); return n; };
  while (i < data.length) {
    tick += varLen();
    if (data[i] & 0x80) status = data[i++];
    if (status === 0xff) {
      const type = data[i++], length = varLen();
      meta.push({ tick, type, data: data.slice(i, i + length) }); i += length;
      if (type === 0x2f) break;
    } else if ((status & 0xf0) === 0xc0) programs.push({ channel: status & 15, program: data[i++] });
    else {
      const pitch = data[i++], velocity = data[i++], channel = status & 15, key = `${channel}:${pitch}`;
      if ((status & 0xf0) === 0x90 && velocity > 0) open.set(key, { channel, pitch, velocity, on: tick });
      else { const n = open.get(key); notes.push({ ...n, off: tick }); open.delete(key); }
    }
  }
  return { division, notes: notes.sort((a, b) => a.on - b.on || a.channel - b.channel), meta, programs };
}
const q = ticksPerQuarter;

test('MIDI export plays pitches and durations in order, from the first sung measure, on a choir sound', () => {
  const s = score([[[3, null]], [[3, null]], [[2, null], [1, 57]], [[1.5, 59], [0.5, 55], [1, 57]]]);
  s.part.measures[0].directions = [{ kind: 'tempo', onset: r(0), text: 'Smooth', metronome: { unit: r(1, 4), bpm: 92 } }];
  const midi = parse(scoreToMidi(s));
  assert.equal(midi.division, q);
  assert.deepEqual(midi.notes.map(n => [n.pitch, n.on, n.off]), [[57, 2 * q, 3 * q], [59, 3 * q, 4.5 * q], [55, 4.5 * q, 5 * q], [57, 5 * q, 6 * q]],
    'starts at measure 3 (the first with singing), keeping its rests');
  assert.deepEqual(midi.programs, [{ channel: 0, program: choirProgram }]);
  const tempo = midi.meta.find(m => m.type === 0x51).data;
  assert.equal((tempo[0] << 16) | (tempo[1] << 8) | tempo[2], Math.round(60_000_000 / 92), 'quarter = 92');
  assert.deepEqual(midi.meta.filter(m => m.type === 0x58).map(m => [m.tick, m.data[0], 2 ** m.data[1]]), [[0, 3, 4]]);
  assert.equal(new TextDecoder().decode(new Uint8Array(midi.meta.find(m => m.type === 0x03).data)), 'Tenor');
});

test('ties join notes; repeated pitches re-sound; fermatas hold and delay; breaths shorten', () => {
  const s = score([[[2, 60], [1, 60]], [[3, 62, { fermata: true }]], [[2, 64, { breathAfter: true }], [1, 64]]]);
  s.part.spans = [{ kind: 'tie', from: 'm1e2', to: 'm2e1' }];
  s.part.measures[1].events[0].pitch.midi = 60;
  const midi = parse(scoreToMidi(s));
  assert.deepEqual(midi.notes.map(n => n.pitch), [60, 60, 64, 64], 'the tied C sounds once after the repeated C');
  const [first, tied, breath, last] = midi.notes;
  assert.equal(first.off, 2 * q);
  assert.equal(tied.on, 2 * q, 'the repeated note starts as the first ends');
  assert.equal(tied.off, 6 * q + 0.75 * 4 * q, 'tied note through the fermata: 4 beats, held 1.75 times its fermata note');
  assert.equal(breath.on, tied.off, 'music after the fermata is delayed by the hold');
  assert.ok(breath.off < last.on, 'a breath leaves a gap before the next note');
  assert.equal(last.on - breath.on, 2 * q);
});

test('a fermata over a rest delays the music after it', () => {
  const s = score([[[2, 60], [2, null]], [[4, 62]]]);
  s.part.measures[0].events[1].fermata = true;
  const [before, after] = parse(scoreToMidi(s)).notes;
  assert.equal(before.off, 2 * q, 'the note before is not lengthened');
  assert.equal(after.on, 4 * q + 0.75 * 2 * q);
});

test('dynamics set velocity and hairpins ramp toward the next dynamic; extra voices get their own channels', () => {
  const s = score([[[1, 60], [1, 62], [1, 64]], [[1, 65], [1, 67], [1, 69]]], {
    hairpins: [{ kind: 'crescendo', from: { measure: 1, onset: r(0) }, to: { measure: 2, onset: r(0) } }],
  });
  s.part.measures[0].directions = [{ kind: 'dynamic', onset: r(0), text: 'p' }];
  s.part.measures[1].directions = [{ kind: 'dynamic', onset: r(0), text: 'f' }];
  s.part.additionalVoices = [{ voice: 2, name: 'Tenor 2', measures: structuredClone(s.part.measures), spans: [] }];
  for (const m of s.part.additionalVoices[0].measures) for (const e of m.events) e.pitch.midi -= 4;
  const midi = parse(scoreToMidi(s));
  const upper = midi.notes.filter(n => n.channel === 0).map(n => n.velocity);
  assert.equal(upper[0], 56, 'p');
  assert.ok(upper[0] < upper[1] && upper[1] < upper[2] && upper[2] < upper[3], `crescendo rises: ${upper}`);
  assert.equal(upper[3], 98, 'reaches f');
  assert.deepEqual(midi.programs.map(p => p.channel), [0, 1]);
  assert.equal(midi.notes.filter(n => n.channel === 1).length, 6, 'the second voice plays on channel 1');
  assert.throws(() => scoreToMidi(score([[[3, null]]])), /no sung notes/);
});
