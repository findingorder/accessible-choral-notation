import test from 'node:test';
import assert from 'node:assert/strict';
import { readMuseScore, importMuseScore } from '../dist/musescore.js';
import { rational } from '../dist/score.js';
import { parseScore } from '../dist/score-reader.js';
import { layoutMusic } from '../dist/music-layout.js';
import { parseLayout } from '../dist/settings.js';
import { createTextMeasurer } from '../dist/text-metrics.js';
import { cueSpace } from '../dist/cue-layout.js';

// Cue staves: another part's notes in small traditional notation above the
// ACN staff (O Holy Night: the soloist before tenor entrances). Tests use
// arbitrary measures and pitches; no measure numbers or words are special.
const base = importMuseScore(await readMuseScore('tests/fixtures/If Ye Love Me - Tallis - Original.mscz'), 'Tenor');
base.transcription.beatUnit = rational(1, 4);
const measureText = createTextMeasurer();
const settings = parseLayout({});
const all = pages => pages.flatMap(p => p.shapes);

/** Tenor: rests for `rests` measures, then one sung measure. Cue on the measures listed. */
function scoreWithCue(rests, cueMeasures, events = defaultCue) {
  const s = structuredClone(base);
  s.part.spans = []; s.repeatEndings = [];
  s.part.measures = Array.from({ length: rests + 1 }, (_, i) => ({
    number: i + 1, duration: rational(1), meter: { numerator: 4, denominator: 4 }, keySignature: 0, directions: [], startRepeat: false, endBarline: 'normal',
    events: i < rests ? [{ id: `t${i + 1}`, kind: 'rest', onset: rational(0), duration: rational(1), lyrics: [] }]
      : [0, 1, 2, 3].map(b => ({ id: `t${i + 1}-${b}`, kind: 'note', onset: rational(b, 4), duration: rational(1, 4), lyrics: [{ verse: 1, text: 'la', syllabic: 'single' }], pitch: { midi: 55, name: 'G', octave: 3 } })),
  }));
  if (cueMeasures.length) s.part.cues = [{ name: 'Soloist', clef: 'treble', spans: [],
    measures: cueMeasures.map(m => ({ measure: m, keySignature: 0, events: events(m) })) }];
  return s;
}
/** Make every tenor measure sung, so cued staves keep their full height. */
function sungThroughout(s) {
  for (const m of s.part.measures) if (m.events.every(e => e.kind === 'rest'))
    m.events = [{ id: `t${m.number}`, kind: 'note', onset: rational(0), duration: rational(1), lyrics: [{ verse: 1, text: 'la', syllabic: 'single' }], pitch: { midi: 55, name: 'G', octave: 3 } }];
  return s;
}
function defaultCue(m) {
  return ['G', 'A', 'D', 'G'].map((step, b) => ({ id: `c${m}-${b}`, kind: 'note', onset: rational(b, 4), duration: rational(1, 4),
    pitch: { step, alter: 0, octave: 4 }, lyrics: [{ verse: 1, text: 'oh', syllabic: 'single' }] }));
}

test('cue measures are validated against their ACN measures', () => {
  assert.doesNotThrow(() => parseScore(scoreWithCue(2, [1, 2])));
  assert.throws(() => parseScore(scoreWithCue(2, [9])), /measures must exist/);
  const gap = scoreWithCue(2, [1]);
  gap.part.cues[0].measures[0].events.pop();
  assert.throws(() => parseScore(gap), /do not fill/);
  const odd = scoreWithCue(2, [1], () => [{ id: 'x', kind: 'rest', onset: rational(0), duration: rational(1, 4), lyrics: [] },
    { id: 'y', kind: 'rest', onset: rational(1, 4), duration: rational(5, 8), lyrics: [] }, { id: 'z', kind: 'rest', onset: rational(7, 8), duration: rational(1, 8), lyrics: [] }]);
  assert.throws(() => parseScore(odd), /unsupported note value/);
  const tie = scoreWithCue(2, [1]);
  tie.part.cues[0].spans = [{ kind: 'tie', from: 'c1-0', to: 'c1-1' }];
  assert.throws(() => parseScore(tie), /tie must connect/);
});

test('a cue draws one small notehead per cued note, above a lowered system, and never sounds as ACN dots', () => {
  const plain = layoutMusic(scoreWithCue(2, []), settings, measureText);
  const cued = layoutMusic(scoreWithCue(2, [1, 2]), settings, measureText);
  const shapes = all(cued);
  assert.equal(shapes.filter(s => s.role === 'cue-note').length, 8);
  assert.equal(shapes.filter(s => s.role === 'cue-lyric').length, 8);
  assert.equal(shapes.filter(s => s.role === 'cue-staff').length, 5);
  assert.ok(shapes.some(s => s.role === 'cue-clef') && shapes.some(s => s.role === 'cue-label' && s.text === 'Soloist'));
  assert.ok(!shapes.some(s => /^sung-/.test(s.role ?? '') && /^c\d/.test(s.eventId ?? '')), 'cue events are not ACN dots');
  const firstDot = pages => all(pages).find(s => /^(sung|rest)-dot/.test(s.role ?? '')).y;
  assert.ok(firstDot(cued) > firstDot(plain) + 40, 'the system moves down to make room for the cue');
  // The cue staff sits entirely above the ACN staff's top line.
  // Rests sit on the row of the first sung note (G3); the staff's top line is G+4.
  const top = firstDot(cued) - (68 - 55) * settings.semitoneStep;
  for (const s of shapes.filter(s => s.role === 'cue-staff')) assert.ok(s.y1 < top);
});

test('cue notes align with the ACN beat they share when there is room', () => {
  const pages = layoutMusic(scoreWithCue(2, [1]), settings, measureText);
  const shapes = all(pages);
  const rests = shapes.filter(s => s.eventId === 't1' && /^rest-dot/.test(s.role ?? '')).map(s => s.x).sort((a, b) => a - b);
  const heads = shapes.filter(s => s.role === 'cue-note').map(s => {
    const xs = s.d.match(/-?\d+(?:\.\d+)?/g).map(Number).filter((_, i) => i % 2 === 0);
    return (Math.min(...xs) + Math.max(...xs)) / 2;
  }).sort((a, b) => a - b);
  assert.equal(rests.length, 4, 'a cued rest measure keeps all its rest dots');
  heads.forEach((x, i) => assert.ok(Math.abs(x - rests[i]) < 1, `beat ${i + 1}: cue ${x} vs ACN ${rests[i]}`));
});

test('cued rest measures are never condensed or merged into a multi-measure rest', () => {
  const p = parseLayout({ condenseRests: 'all', multiMeasureRests: true });
  const shapes = all(layoutMusic(scoreWithCue(6, [5, 6]), p, measureText));
  assert.deepEqual(shapes.filter(s => s.role === 'multi-rest-count').map(s => s.text), ['4'], 'measures 1-4 merge; cued 5-6 stay separate');
  assert.equal(shapes.filter(s => /^rest-dot/.test(s.role ?? '') && ['t5', 't6'].includes(s.eventId)).length, 8);
});

test('cued rests never join the sung capsules around them, even at the same pitch', () => {
  // Sung, rest, rest, sung, all on one pitch.
  const build = cueMeasures => {
    const s = scoreWithCue(3, cueMeasures);
    const first = s.part.measures[0], sung = s.part.measures[3];
    first.events = structuredClone(sung.events).map((e, b) => ({ ...e, id: `t1-${b}` }));
    return s;
  };
  const capsules = cueMeasures => all(layoutMusic(build(cueMeasures), settings, measureText)).filter(x => x.role === 'capsule').length;
  const plain = capsules([]), cued = capsules([2]);
  assert.equal(cued, plain + 2, 'the sung, rest, and resumed capsules are separate');
});

test('two measures of rest stay as two condensed measures; three or more become a counted bar', () => {
  const p = parseLayout({ condenseRests: 'all', multiMeasureRests: true });
  const draw = rests => all(layoutMusic(scoreWithCue(rests, []), p, measureText));
  assert.equal(draw(2).filter(s => s.role === 'capsule-condensed-rest').length, 2);
  assert.equal(draw(2).filter(s => s.role === 'multi-rest-count').length, 0);
  assert.deepEqual(draw(3).filter(s => s.role === 'multi-rest-count').map(s => s.text), ['3']);
});

test('a condensed rest is centered in its measure even when a new meter widens it', () => {
  const s = scoreWithCue(3, []);
  const changed = s.part.measures[1];
  changed.duration = rational(3); changed.meter = { numerator: 12, denominator: 4 };
  changed.events[0].duration = rational(3);
  const shapes = all(layoutMusic(s, parseLayout({ condenseRests: 'all', musicMeasuresPerSystem: 4 }), measureText));
  const path = shapes.find(x => x.role === 'capsule-condensed-rest' && x.eventId === 't2');
  // "M left-arc-x top H right-arc-x": both inset by the same radius.
  const [, from, to] = path.d.match(/^M (-?[\d.]+) -?[\d.]+ H (-?[\d.]+) /).map(Number);
  const center = (from + to) / 2;
  const bars = shapes.filter(x => x.kind === 'line' && x.x1 === x.x2 && !x.dash && x.y2 - x.y1 > 100).map(x => x.x1);
  const left = Math.max(...bars.filter(x => x < from)), right = Math.min(...bars.filter(x => x > to));
  assert.ok(Math.abs(center - (left + right) / 2) < 1, `capsule ${center}, measure ${left}-${right}`);
});

test('measure numbers stay just above the ACN staff, below a cue (user, Rutter Gloria mm. 129, 143); the cue keeps traditional accidentals', () => {
  const s = scoreWithCue(2, [1], m => [
    { id: `a${m}`, kind: 'note', onset: rational(0), duration: rational(1, 4), pitch: { step: 'F', alter: 1, octave: 4 }, lyrics: [] },
    { id: `b${m}`, kind: 'note', onset: rational(1, 4), duration: rational(1, 4), pitch: { step: 'F', alter: 1, octave: 4 }, lyrics: [] },
    { id: `c${m}`, kind: 'note', onset: rational(1, 2), duration: rational(1, 4), pitch: { step: 'F', alter: 0, octave: 4 }, lyrics: [] },
    { id: `d${m}`, kind: 'rest', onset: rational(3, 4), duration: rational(1, 4), lyrics: [] },
  ]);
  const shapes = all(layoutMusic(s, settings, measureText));
  assert.equal(shapes.filter(x => x.role === 'cue-accidental').length, 2, 'sharp once, then a natural; the repeated F+ needs none');
  const number = shapes.find(x => x.role === 'measure-number');
  const cueBottom = Math.max(...shapes.filter(x => x.role === 'cue-staff').map(x => x.y1));
  const acnTop = Math.min(...shapes.filter(x => x.role === 'barline').map(x => Math.min(x.y1, x.y2)));
  assert.equal(number.y, acnTop - settings.measureNumberGap, 'the measure number keeps its usual place above the ACN staff');
  assert.ok(number.y - settings.measureNumberSize / 2 > cueBottom, 'the cue stave sits above the measure number');
  const keyed = structuredClone(s);
  keyed.part.cues[0].measures[0].keySignature = 1;
  const k = all(layoutMusic(keyed, settings, measureText));
  assert.equal(k.filter(x => x.role === 'cue-key').length, 0, 'no key signature is drawn');
  assert.equal(k.filter(x => x.role === 'cue-accidental').length, 2, 'the sharp is written out even in G major');
});

test('only the first cue stave in the score shows a clef; no stave shows a key signature', () => {
  const s = sungThroughout(scoreWithCue(24, Array.from({ length: 24 }, (_, i) => i + 1)));
  for (const m of s.part.cues[0].measures) m.keySignature = 2;
  const pages = layoutMusic(s, settings, measureText);
  assert.ok(pages.length > 1, 'spans more than one page');
  for (const page of pages) {
    const count = role => page.shapes.filter(x => x.role === role).length;
    const staves = count('cue-staff') / 5;
    if (!staves) continue;
    assert.equal(count('cue-clef'), page === pages[0] ? 1 : 0);
    assert.equal(count('cue-key'), 0);
    if (page !== pages[0]) continue;
    const clefX = Math.min(...page.shapes.find(x => x.role === 'cue-clef').d.match(/-?\d+(?:\.\d+)?/g).map(Number).filter((_, i) => i % 2 === 0));
    const tops = page.shapes.filter(x => x.role === 'cue-staff').map(x => x.y1);
    const first = page.shapes.find(x => x.role === 'cue-staff' && x.y1 === Math.min(...tops));
    assert.ok(clefX >= first.x1 && clefX < first.x1 + 10, 'clef is on the topmost cue stave');
  }
  assert.ok(pages.some(page => page.shapes.filter(x => x.role === 'cue-staff').length > 5), 'some page has several cue staves');
});

test('cues from two parts are each labeled with their part, and only the first shows a clef', () => {
  const s = scoreWithCue(4, [1]);
  s.part.cues.push({ name: 'Women', clef: 'treble', spans: [], measures: [{ measure: 3, keySignature: 0, events: defaultCue(3) }] });
  const shapes = all(layoutMusic(parseScore(s), settings, measureText));
  assert.deepEqual(shapes.filter(x => x.role === 'cue-label').map(x => x.text), ['Soloist', 'Women']);
  assert.equal(shapes.filter(x => x.role === 'cue-clef').length, 1);
});

test('openingCuesAlone prints opening cue measures without ACN staves, then the index and staff', () => {
  const s = scoreWithCue(4, [1, 2, 3, 4]);
  s.part.measures[0].directions = [{ kind: 'tempo', onset: rational(0), text: '', metronome: { unit: rational(1, 2), bpm: 55 } }];
  s.part.measures[2].duration = rational(3, 4); s.part.measures[2].meter = { numerator: 3, denominator: 4 };
  s.part.measures[2].events[0].duration = rational(3, 4);
  s.part.cues[0].measures[2].events.pop();
  const original = JSON.stringify(s);
  const pages = layoutMusic(s, parseLayout({ openingCuesAlone: true }), measureText), shapes = all(pages);
  assert.equal(JSON.stringify(s), original);
  assert.ok(!shapes.some(x => /^t[1-4]$/.test(x.eventId ?? '')), 'no ACN dots or capsules for the opening rests');
  assert.equal(shapes.filter(x => x.role === 'cue-note').length, 15, 'every note of the other part is drawn');
  assert.equal(shapes.filter(x => x.role === 'cue-clef').length, 1);
  assert.deepEqual(shapes.filter(x => x.role === 'cue-meter').map(x => x.text), ['4', '4', '3', '4', '4', '4'], 'time signatures at the start and at each change');
  assert.equal(shapes.filter(x => x.role === 'tempo-capsule').length, 1, 'the opening tempo is kept');
  const numbers = shapes.filter(x => x.role === 'measure-number').map(x => x.text);
  assert.ok(numbers.includes('1') && numbers.includes('5'), 'the ACN staff starts at measure 5, with its own number');
  assert.equal(pages[0].hasPitchIndex, true);
  const cueBottom = Math.max(...shapes.filter(x => x.role === 'cue-lyric').map(x => x.y));
  const dots = shapes.filter(x => /^sung-dot/.test(x.role ?? '')).map(x => x.y);
  assert.ok(dots.length && dots.every(y => y > cueBottom), 'the ACN staff is below the other part');
  // Off by default, and a rest measure without a cue ends the opening.
  assert.ok(all(layoutMusic(scoreWithCue(4, [1, 2, 3, 4]), settings, measureText)).some(x => x.eventId === 't1'));
  const partial = all(layoutMusic(scoreWithCue(4, [1, 2]), parseLayout({ openingCuesAlone: true }), measureText));
  assert.ok(partial.some(x => x.eventId === 't3') && !partial.some(x => x.eventId === 't2'));
  assert.throws(() => parseLayout({ openingCuesAlone: 'yes' }), /openingCuesAlone/);
});

test('a page with three or fewer staves spreads them down the page with extra bottom room; fuller and last pages do not', () => {
  const s = sungThroughout(scoreWithCue(24, Array.from({ length: 24 }, (_, i) => i + 1)));
  const tops = page => [...new Set(page.shapes.filter(x => x.role === 'measure-number').map(x => x.y))];
  const gaps = list => list.slice(1).map((y, i) => y - list[i]);
  // A cue on every staff leaves room for only three staves on a page.
  const pages = layoutMusic(s, settings, measureText);
  assert.ok(pages.length > 1);
  const sparse = gaps(tops(pages[0])), last = tops(pages.at(-1));
  assert.equal(tops(pages[0]).length, 3);
  assert.ok(Math.abs(sparse[0] - sparse[1]) < 1e-6, 'equal spacing');
  const staffBottom = Math.max(...pages[0].shapes.filter(x => x.kind === 'line' && !x.role).map(x => Math.max(x.y1, x.y2)));
  assert.ok(staffBottom <= settings.height - settings.margin - 48, 'keeps extra room above the margin');
  assert.ok(staffBottom > settings.height - settings.margin - 88, 'fills the page');
  if (last.length > 1) assert.ok(gaps(last)[0] < sparse[0] + 1e-6, 'the last page is not spread');
});

test('a cue slur clears the beam of the eighths beneath it (Rutter Gloria mm. 186-188)', () => {
  const note = (id, onset, duration, step, alter = 0, octave = 4) => ({ id, kind: 'note', onset: rational(...onset), duration: rational(...duration),
    pitch: { step, alter, octave }, lyrics: [] });
  const rest = (id, onset, duration) => ({ id, kind: 'rest', onset: rational(...onset), duration: rational(...duration), lyrics: [] });
  const bars = {
    1: [rest('r1', [0], [3, 4]), note('a', [3, 4], [1, 4], 'G')],
    2: [note('b', [0], [1, 8], 'G'), note('c', [1, 8], [1, 8], 'F'), note('d', [1, 4], [1, 8], 'B', -1), note('e', [3, 8], [1, 8], 'G'),
      note('f', [1, 2], [1, 4], 'C', 0, 5), rest('r2', [3, 4], [1, 4])],
  };
  const s = scoreWithCue(2, [1, 2], m => bars[m]);
  s.part.cues[0].spans = [{ kind: 'slur', from: 'a', to: 'f' }];
  const shapes = all(layoutMusic(s, settings, measureText));
  const numbers = d => d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  const beam = shapes.find(x => x.role === 'cue-beam'), slur = shapes.find(x => x.role === 'cue-slur');
  const bx = numbers(beam.d).filter((_, i) => i % 2 === 0), by = numbers(beam.d).filter((_, i) => i % 2 === 1);
  const [xa, ya, cx, cy, xb, yb] = numbers(slur.d);
  // Height of the slur's quadratic curve at x, solved for its parameter t.
  const curveY = x => { let lo = 0, hi = 1; for (let k = 0; k < 40; k++) { const t = (lo + hi) / 2;
    ((1 - t) ** 2 * xa + 2 * t * (1 - t) * cx + t * t * xb) < x ? lo = t : hi = t; } const t = lo; return (1 - t) ** 2 * ya + 2 * t * (1 - t) * cy + t * t * yb; };
  for (const x of [Math.min(...bx), Math.max(...bx)]) assert.ok(curveY(x) < Math.min(...by), `slur at x=${x} must pass above the beam`);
});

test('an all-rest ACN staff under a cue is half height; a staff with singing or the pitch index keeps full height (Rutter Gloria mm. 185-192)', () => {
  // Measures 1-2 carry the index; 3-4 are cued rests on a later staff; 5 is sung.
  const s = scoreWithCue(4, [3, 4]);
  s.part.measures[2].newSystem = true;
  s.part.measures[4].newSystem = true;
  const all = layoutMusic(s, { ...settings, condenseRests: 'all' }, measureText).flatMap(p => p.shapes);
  const staffHeight = 20 * settings.semitoneStep;
  const barlines = all.filter(x => x.role === 'barline').map(x => Math.round(Math.abs(x.y2 - x.y1)));
  assert.ok(barlines.includes(staffHeight) && barlines.includes(staffHeight / 2), `full and half-height barlines (${[...new Set(barlines)]})`);
  const restY = all.filter(x => /^rest-dot/.test(x.role ?? '') && x.eventId === 't3').map(x => x.y);
  const cueBottom = Math.max(...all.filter(x => x.role === 'cue-staff').map(x => x.y1));
  const compactBars = all.filter(x => x.role === 'barline' && Math.round(Math.abs(x.y2 - x.y1)) === staffHeight / 2);
  const top = Math.min(...compactBars.map(x => Math.min(x.y1, x.y2)));
  assert.ok(top > cueBottom, 'the compact staff sits below its cue');
  assert.equal(restY.length, 4, 'a cued rest measure keeps its rest dots');
  for (const y of restY) assert.ok(y > top && y < top + staffHeight / 2, 'rest dots lie within the compact staff');
  // The rests sit on the G3 row (first sung pitch); a capsule's top edge touches
  // the G+3 line, 12 semitones below the top line, as on a full staff.
  const gSharpLine = top + 12 * settings.semitoneStep / 2;
  for (const y of restY) assert.ok(Math.abs(y - settings.capsuleHeight / 2 - gSharpLine) < 1e-6, 'capsule top on the G+3 line, size unchanged');
  const firstNumber = all.filter(x => x.role === 'measure-number').map(x => [x.text, x.y]);
  const yOf = n => firstNumber.find(([t]) => t === n)[1];
  assert.ok(yOf('5') - yOf('3') < settings.systemStep, 'the staff after a compact one moves up');
  // With singing in the cued staff, it keeps its full height.
  const sung = layoutMusic(sungThroughout(structuredClone(s)), settings, measureText).flatMap(p => p.shapes);
  assert.ok(!sung.some(x => x.role === 'barline' && Math.round(Math.abs(x.y2 - x.y1)) === staffHeight / 2), 'no compact staff when the tenor sings');
});

test('a bass-clef cue places notes from the G2 bottom line, and a change of clef shows the new clef (Rutter Gloria m. 203)', () => {
  const s = scoreWithCue(5, [1]);
  const bassNote = (id, onset, step, octave) => ({ id, kind: 'note', onset: rational(onset, 4), duration: rational(1, 4), pitch: { step, alter: 0, octave }, lyrics: [] });
  s.part.cues.push({ name: 'Basses', clef: 'bass', spans: [], measures: [{ measure: 3, keySignature: 0,
    events: [bassNote('b1', 0, 'G', 2), bassNote('b2', 1, 'F', 3), bassNote('b3', 2, 'A', 3), bassNote('b4', 3, 'D', 3)] }] });
  s.part.cues.push({ name: 'Women', clef: 'treble', spans: [], measures: [{ measure: 5, keySignature: 0, events: defaultCue(5) }] });
  const shapes = all(layoutMusic(parseScore(s), settings, measureText));
  assert.equal(shapes.filter(x => x.role === 'cue-clef').length, 3, 'treble, then bass (a change), then treble again (a change)');
  const numbers = d => d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  const headY = id => { const ys = numbers(shapes.find(x => x.role === 'cue-note' && x.eventId === id).d).filter((_, i) => i % 2 === 1); return (Math.min(...ys) + Math.max(...ys)) / 2; };
  // The bass staff is the one holding b1; its lines from the bottom are G2 B2 D3 F3 A3.
  const lines = [...new Set(shapes.filter(x => x.role === 'cue-staff').map(x => x.y1))].sort((a, b) => b - a);
  const staff = lines.filter(y => Math.abs(y - headY('b1')) < 25).slice(0, 5);
  for (const [id, line] of [['b1', 0], ['b4', 2], ['b2', 3], ['b3', 4]]) assert.ok(Math.abs(headY(id) - staff[line]) < 0.6, `${id} on line ${line + 1}`);
  assert.throws(() => parseScore({ ...s, part: { ...s.part, cues: [{ ...s.part.cues[0], clef: 'alto' }] } }), /treble or bass clef/);
});

test("the singer's expression text in a cued measure stays between the ACN staff and the cue; rehearsal letters still go above (Rutter Gloria m. 205)", () => {
  const s = scoreWithCue(4, [2, 3]);
  s.part.measures[1].directions = [{ kind: 'rehearsal', onset: rational(0), text: 'A' }];
  s.part.measures[2].directions = [{ kind: 'expression', onset: rational(0), text: 'poco a poco cresc.' }];
  const shapes = all(layoutMusic(s, settings, measureText));
  const text = shapes.find(x => x.role === 'expression'), letter = shapes.find(x => x.role === 'rehearsal');
  const cueLines = shapes.filter(x => x.role === 'cue-staff').map(x => x.y1);
  const cueLyricBottom = Math.max(...shapes.filter(x => x.role === 'cue-lyric').map(x => x.y)) + 9 / 2;
  const staffTop = Math.min(...shapes.filter(x => x.role === 'barline').map(x => Math.min(x.y1, x.y2)));
  assert.ok(text.y > cueLyricBottom + 7 && text.y < staffTop, `expression (${text.y}) lies between the cue lyrics (${cueLyricBottom}) and the staff top (${staffTop})`);
  assert.ok(letter.y < Math.min(...cueLines), 'the rehearsal letter moves above the cue stave');
});

test('divisi voices work with cues and multi-measure rests where every voice rests (Rutter Gloria mm. 224-227)', () => {
  // Rests in mm. 1-5, a cue over m. 5, singing in m. 6 where the second voice divides lower.
  const s = scoreWithCue(5, [5]);
  const second = structuredClone(s.part.measures).map(m => ({ ...m, events: m.events.map(e => ({ ...e, id: `v2-${e.id}` })) }));
  for (const e of second[5].events) e.pitch = { midi: 52, name: 'E', octave: 3 };
  s.part.additionalVoices = [{ voice: 2, name: 'Tenor 2', measures: second, spans: [] }];
  const shapes = all(layoutMusic(parseScore(s), { ...settings, condenseRests: 'multi', multiMeasureRests: true }, measureText));
  assert.deepEqual(shapes.filter(x => x.role === 'multi-rest-count').map(x => x.text), ['4'], 'mm. 1-4 merge once; the cued m. 5 keeps its dots');
  assert.equal(shapes.filter(x => x.role === 'cue-staff').length, 5, 'one cue stave, drawn once');
  const pitches = new Set(shapes.filter(x => /^sung-dot/.test(x.role ?? '')).map(x => Math.round(x.y)));
  assert.equal(pitches.size, 2, 'both divided pitches are drawn');
  // A measure where only one voice rests never merges.
  second[2].events = [{ id: 'v2-sing', kind: 'note', onset: rational(0), duration: rational(1), lyrics: [], pitch: { midi: 55, name: 'G', octave: 3 } }];
  const split = all(layoutMusic(parseScore(s), { ...settings, condenseRests: 'multi', multiMeasureRests: true }, measureText));
  assert.equal(split.filter(x => x.role === 'multi-rest-count').length, 0, 'runs broken by one voice singing stay as measures');
});

test('a cue word beside the staff\'s measure number moves right with its note; the cue does not rise (user, Rutter Gloria m. 129 "Lau-")', () => {
  const words = m => [
    { id: `a${m}`, kind: 'note', onset: rational(0), duration: rational(1, 2), pitch: { step: 'C', alter: 0, octave: 5 }, lyrics: [{ verse: 1, text: 'Laudamus', syllabic: 'single' }] },
    { id: `b${m}`, kind: 'note', onset: rational(1, 2), duration: rational(1, 2), pitch: { step: 'A', alter: 0, octave: 4 }, lyrics: [{ verse: 1, text: 'te', syllabic: 'single' }] },
  ];
  const plain = all(layoutMusic(scoreWithCue(2, [1], m => words(m).map(e => ({ ...e, lyrics: [] }))), settings, measureText));
  const shapes = all(layoutMusic(scoreWithCue(2, [1], words), settings, measureText));
  const number = shapes.find(x => x.role === 'measure-number');
  const numberRight = number.x + (number.anchor === 'middle' ? 0.5 : 1) * measureText(number.text, number.size, number.fontFamily);
  const word = shapes.find(x => x.role === 'cue-lyric' && x.text === 'Laudamus');
  assert.ok(word.x - measureText(word.text, word.size, word.fontFamily) / 2 > numberRight, 'the word starts right of the number');
  const head = shapes.find(x => x.role === 'cue-note' && x.eventId === 'a1'), plainHead = plain.find(x => x.role === 'cue-note' && x.eventId === 'a1');
  assert.notEqual(head.d, plainHead.d, 'its note moves with it');
  const staffTop = list => Math.min(...list.filter(x => x.role === 'cue-staff').map(x => x.y1));
  assert.equal(staffTop(shapes), staffTop(plain), 'the cue stays at its usual height');
});

test('nothing of the ACN staff rises above a cue: a dynamic that would meet the cue sits just left of its note, level with it; one with room stays above; arcs curve below (user, Rutter Gloria mm. 131, 133, 141)', () => {
  const draw = midi => {
    const s = scoreWithCue(2, [3]);
    const m = s.part.measures[2];
    for (const e of m.events) e.pitch = { ...e.pitch, midi };
    m.directions = [{ kind: 'dynamic', text: 'f', onset: rational(0) }];
    s.part.spans = [{ kind: 'tie', from: m.events[0].id, to: m.events[1].id }];
    const shapes = all(layoutMusic(s, settings, measureText));
    return { shapes, dots: shapes.filter(x => /^sung-dot/.test(x.role ?? '') && x.eventId === m.events[0].id), f: shapes.find(x => x.role === 'dynamic'),
      cueBottom: Math.max(...shapes.filter(x => x.role === 'cue-staff').map(x => x.y1)) };
  };
  const high = draw(68);
  assert.ok(Math.abs(high.f.y - high.dots[0].y) < 1e-6, 'a high note\'s f is level with it');
  assert.ok(high.f.x < high.dots[0].x - settings.capsuleHeight / 2, 'and left of the capsule');
  const low = draw(60);
  assert.ok(Math.abs(low.f.x - low.dots[0].x) < 1e-6 && low.f.y < low.dots[0].y - settings.capsuleHeight, 'a lower note keeps its f above it, as usual');
  for (const { shapes, dots, f, cueBottom } of [high, low]) {
    const tie = shapes.find(x => x.role === 'tie');
    const ys = tie.d.match(/-?\d*\.?\d+/g).map(Number).filter((_, i) => i % 2 === 1);
    assert.ok(Math.min(...ys) > dots[0].y, 'the tie curves below the note');
    assert.ok(Math.min(f.y - 11, ...ys) > cueBottom, 'everything stays below the cue stave');
  }
});

test('a rehearsal box over a cue sits a little farther above the cue stave than above an ACN staff, right of the part name (user, Rutter Gloria [5], [9], [10])', () => {
  const s = scoreWithCue(2, [3]);
  s.part.measures[2].directions = [{ kind: 'rehearsal', text: '5', onset: rational(0) }];
  const shapes = all(layoutMusic(s, settings, measureText));
  const frame = shapes.find(x => x.role === 'rehearsal-box');
  const cueTop = Math.min(...shapes.filter(x => x.role === 'cue-staff').map(x => x.y1));
  const plain = all(layoutMusic((() => { const t = scoreWithCue(2, []); t.part.measures[2].directions = [{ kind: 'rehearsal', text: '5', onset: rational(0) }]; return t; })(), settings, measureText));
  const plainFrame = plain.find(x => x.role === 'rehearsal-box');
  const plainTop = Math.min(...plain.filter(x => x.role === 'barline').map(x => Math.min(x.y1, x.y2)));
  assert.ok(Math.abs((cueTop - (frame.y + frame.height)) - (plainTop - (plainFrame.y + plainFrame.height) + 6)) < 1e-6, '6 units more than its usual gap');
  const label = shapes.find(x => x.role === 'cue-label');
  assert.ok(frame.x > label.x + measureText(label.text, label.size, label.fontFamily), 'the box is right of the part name');
});

/** Vertical center of a cue path (notehead, accidental) in page units. */
const centerY = shape => { const ys = shape.d.match(/-?\d+(?:\.\d+)?/g).map(Number).filter((_, i) => i % 2 === 1); return (Math.min(...ys) + Math.max(...ys)) / 2; };
const centerX = shape => { const xs = shape.d.match(/-?\d+(?:\.\d+)?/g).map(Number).filter((_, i) => i % 2 === 0); return (Math.min(...xs) + Math.max(...xs)) / 2; };
const staffLines = shapes => [...new Set(shapes.filter(s => s.role === 'cue-staff').map(s => s.y1))].sort((a, b) => a - b);

test('a bass-clef cue places its notes by the bass staff and draws the bass clef', () => {
  const s = scoreWithCue(2, [1]);
  s.part.cues[0].clef = 'bass';
  // G2 bottom line, D3 middle line, A3 top line, F2 the space below.
  s.part.cues[0].measures[0].events = [['G', 2], ['D', 3], ['A', 3], ['F', 2]].map(([step, octave], b) => ({ id: `c-${b}`, kind: 'note',
    onset: rational(b, 4), duration: rational(1, 4), pitch: { step, alter: 0, octave }, lyrics: [] }));
  const shapes = all(layoutMusic(parseScore(s), settings, measureText));
  const lines = staffLines(shapes), heads = shapes.filter(x => x.role === 'cue-note').sort((a, b) => centerX(a) - centerX(b)).map(centerY);
  assert.ok(Math.abs(heads[0] - lines[4]) < 0.5 && Math.abs(heads[1] - lines[2]) < 0.5 && Math.abs(heads[2] - lines[0]) < 0.5);
  assert.ok(Math.abs(heads[3] - (lines[4] + cueSpace / 2)) < 0.5, 'F2 hangs in the space below the staff');
  assert.equal(shapes.filter(x => x.role === 'cue-clef').length, 1);
  const treble = scoreWithCue(2, [1]);
  assert.notEqual(all(layoutMusic(treble, settings, measureText)).find(x => x.role === 'cue-clef').d,
    shapes.find(x => x.role === 'cue-clef').d, 'the bass clef glyph differs from the treble clef');
  const bad = scoreWithCue(2, [1]); bad.part.cues[0].clef = 'alto';
  assert.throws(() => parseScore(bad), /treble or bass clef/);
});

test('a cue chord shares one stem and lyric; accidentals stack in columns; ties join each held pitch', () => {
  const chord = (id, onset, duration, pitches, lyric) => ({ id, kind: 'note', onset: rational(...onset), duration: rational(...duration),
    pitch: pitches[0], ...(pitches.length > 1 ? { chord: pitches.slice(1) } : {}), lyrics: lyric ? [{ verse: 1, text: lyric, syllabic: 'single' }] : [] });
  const E5 = { step: 'E', alter: -1, octave: 5 }, C5 = { step: 'C', alter: 0, octave: 5 }, F4 = { step: 'F', alter: 1, octave: 4 };
  const s = scoreWithCue(2, [1], () => [chord('c1', [0], [1, 2], [E5, C5, F4], 'Se'), chord('c2', [1, 2], [1, 2], [E5, C5, F4])]);
  s.part.cues[0].spans = [{ kind: 'tie', from: 'c1', to: 'c2' }];
  const shapes = all(layoutMusic(parseScore(s), settings, measureText));
  assert.equal(shapes.filter(x => x.role === 'cue-note').length, 6, 'three heads per chord');
  assert.equal(shapes.filter(x => x.role === 'cue-stem').length, 2, 'one stem per chord');
  assert.equal(shapes.filter(x => x.role === 'cue-lyric').length, 1);
  assert.equal(shapes.filter(x => x.role === 'cue-tie').length, 3, 'a tie for each held pitch');
  // E-flat and F-sharp are a ninth apart and share a column; only the first chord carries them.
  const accidentals = shapes.filter(x => x.role === 'cue-accidental');
  assert.equal(accidentals.length, 2);
  const rights = accidentals.map(a => Math.max(...a.d.match(/-?\d+(?:\.\d+)?/g).map(Number).filter((_, i) => i % 2 === 0)));
  assert.ok(Math.abs(rights[0] - rights[1]) < 0.8, 'far-apart accidentals share one column');
  // A third apart, two accidentals move into separate columns.
  const close = scoreWithCue(2, [1], () => [chord('c1', [0], [1], [{ step: 'D', alter: -1, octave: 5 }, { step: 'B', alter: -1, octave: 4 }])]);
  const two = all(layoutMusic(parseScore(close), settings, measureText)).filter(x => x.role === 'cue-accidental')
    .map(a => Math.max(...a.d.match(/-?\d+(?:\.\d+)?/g).map(Number).filter((_, i) => i % 2 === 0)));
  assert.ok(Math.abs(two[0] - two[1]) > 2, 'accidentals a third apart use two columns');
  const repeat = scoreWithCue(2, [1], () => [chord('c1', [0], [1], [C5, { step: 'C', alter: 1, octave: 5 }])]);
  assert.throws(() => parseScore(repeat), /repeats a staff position/);
  const loose = scoreWithCue(2, [1], () => [chord('c1', [0], [1, 2], [E5, C5]), chord('c2', [1, 2], [1, 2], [F4])]);
  loose.part.cues[0].spans = [{ kind: 'tie', from: 'c1', to: 'c2' }];
  assert.throws(() => parseScore(loose), /tie must connect/);
});

test('a cue stave shows its clef again only when its clef differs from the cue stave before it', () => {
  const s = scoreWithCue(8, [1]);
  const bass = events => ({ name: 'Bass', clef: 'bass', spans: [], measures: events });
  s.part.cues.push(bass([{ measure: 3, keySignature: 0, events: defaultCue(3).map(e => ({ ...e, id: `b${e.id}`, pitch: { ...e.pitch, octave: 3 } })) }]));
  s.part.cues.push({ name: 'Women', clef: 'treble', spans: [], measures: [5, 7].map(m => ({ measure: m, keySignature: 0, events: defaultCue(m).map(e => ({ ...e, id: `w${e.id}` })) })) });
  const shapes = all(layoutMusic(parseScore(s), settings, measureText));
  // Soloist (treble, clef), Bass (bass, clef), Women (treble, clef), Women again (same clef, none).
  assert.equal(shapes.filter(x => x.role === 'cue-clef').length, 3);
});

test('cueLeadInRests keeps the rests just before a cue in full, outside the multi-measure rest', () => {
  const p = layout => parseLayout({ multiMeasureRests: true, ...layout });
  const draw = layout => all(layoutMusic(scoreWithCue(8, [8]), p(layout), measureText));
  assert.deepEqual(draw({}).filter(s => s.role === 'multi-rest-count').map(s => s.text), ['7'], 'by default the rests run up to the cue');
  const kept = draw({ cueLeadInRests: 1 });
  assert.deepEqual(kept.filter(s => s.role === 'multi-rest-count').map(s => s.text), ['6']);
  assert.equal(kept.filter(s => /^rest-dot/.test(s.role ?? '') && s.eventId === 't7').length, 4, 'the lead-in measure shows every rest dot');
  assert.throws(() => parseLayout({ cueLeadInRests: -1 }), /whole number/);
});
