import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { readMuseScore, importMuseScore } from '../dist/musescore.js';
import { rational } from '../dist/score.js';
import { parseScore } from '../dist/score-reader.js';
import { layoutMusic } from '../dist/music-layout.js';
import { parseLayout } from '../dist/settings.js';
import { loadLayout } from '../dist/layout-settings.js';
import { createTextMeasurer } from '../dist/text-metrics.js';
import { renderSvg } from '../dist/svg.js';

const score = importMuseScore(await readMuseScore('tests/fixtures/If Ye Love Me - Tallis - Original.mscz'), 'Tenor');
score.transcription.beatUnit = rational(1, 4);
const measureText = createTextMeasurer();
const settings = parseLayout({});
const shapes = pages => pages.flatMap(p => p.shapes);
const isDot = s => /^(sung|rest)-(dot|half-)/.test(s.role ?? '');
const draw = (s = score, p = settings) => layoutMusic(s, p, measureText);
function small(measures) {
  const copy = structuredClone(score);
  copy.part.spans = []; copy.repeatEndings = [];
  copy.part.measures = measures.map((events, i) => {
    let onset = 0;
    return { number: i + 1, duration: rational(1), meter: { numerator: 4, denominator: 4 }, keySignature: 0, directions: [], startRepeat: false, endBarline: 'normal', events: events.map(([beats, pitch, text, syllabic = 'single'], j) => {
      const e = { id: `m${i + 1}e${j + 1}`, kind: pitch === null ? 'rest' : 'note', onset: rational(onset, 16), duration: rational(beats * 4, 16), lyrics: text ? [{ verse: 1, text, syllabic }] : [], ...(pitch === null ? {} : { pitch: { midi: pitch, name: 'C', octave: 4 } }) };
      onset += beats * 4; return e;
    }) };
  });
  return copy;
}

test('Tallis renders all 27 measures, exact durations and pitches, with automatic page count', () => {
  const original = JSON.stringify(score);
  const pages = draw(score, { ...settings, pages: 99 });
  assert.equal(pages.length, 2);
  assert.deepEqual(draw(score, { ...settings, pages: 1 }), pages);
  assert.equal(JSON.stringify(score), original, 'layout never edits musical time or source data');
  const all = shapes(pages), dots = all.filter(isDot);
  const events = score.part.measures.flatMap(m => m.events);
  for (const e of events) {
    const rendered = dots.filter(s => s.eventId === e.id);
    assert.ok(rendered.length, e.id);
    assert.equal(rendered.reduce((sum, s) => sum + (s.role.includes('half') ? 0.5 : 1), 0), e.duration.numerator / e.duration.denominator * 4, e.id);
  }
  assert.equal(dots.reduce((sum, s) => sum + (s.role.includes('half') ? 0.5 : 1), 0), 108);
  const first = dots.find(s => s.eventId === events[0].id);
  assert.equal(first.y, settings.top + (68 - 57) * settings.semitoneStep);
  assert.equal(all.filter(s => s.role === 'lyric').length, 69);
  assert.deepEqual(all.filter(s => s.role === 'rehearsal').map(s => s.text), ['A', 'B', 'C', 'D']);
  assert.deepEqual(all.filter(s => s.role === 'ending-label').map(s => s.text), ['1.', '2.']);
  assert.equal(all.filter(s => s.role === 'repeat-dot').length, 4);
  assert.equal(all.filter(s => s.role === 'example-dot').length, 4);
  const giveDots = dots.filter(s => s.eventId === 's3-v1-m10-e3');
  const giveExtension = all.find(s => s.role === 'lyric-continuation' && s.eventId === 's3-v1-m10-e3');
  assert.ok(giveExtension, 'retain the extension after give');
  assert.ok(Math.abs(giveExtension.x2 - giveDots.at(-1).x - Math.max(settings.capsuleHeight / 2, settings.dotRadius + settings.capsuleEndPadding)) < 1e-8,
    'give extension ends at the capsule edge before the next pitch');
  const lineStarts = all.filter(s => s.role === 'measure-number').map(s => Number(s.text));
  assert.ok(lineStarts.some((n, i) => i > 0 && n - lineStarts[i - 1] > 4), 'automatic fitting allows more than four measures');
  const secondPageStart = pages[1].shapes.find(s => s.role === 'measure-number').text;
  assert.ok(pages[1].description.includes(`${secondPageStart}–27`));
  for (const page of pages) assert.doesNotMatch(renderSvg(page), /NaN|undefined|Infinity/);
  const extensions = all.filter(s => s.role === 'lyric-continuation');
  assert.ok(!extensions.some(s => s.eventId === 's3-v1-m2-e1'), 'omit the short underscore after love');
  assert.ok(extensions.some(s => s.eventId === 's3-v1-m2-e2'), 'retain the longer continuation after me');
  for (const e of score.part.measures[1].events.slice(0, 1)) {
    const pair = all.filter(s => isDot(s) && s.eventId === e.id);
    const lyric = all.find(s => s.role === 'lyric' && s.eventId === e.id);
    const textCenter = lyric.x + measureText(lyric.text, settings.lyricSize, settings.sansSerifFont, settings.lyricFontWeight) / 2;
    assert.ok(Math.abs(textCenter - (pair[0].x + pair[1].x) / 2) < 1e-8);
  }
  const lyrics = all.filter(s => s.role === 'lyric');
  const wordGap = (left, right) => {
    const a = lyrics.find(s => s.eventId === left), b = lyrics.find(s => s.eventId === right);
    return b.x - a.x - measureText(a.text, settings.lyricSize, settings.sansSerifFont, settings.lyricFontWeight);
  };
  // One-dot syllables inside a shared capsule start at their dot's left
  // edge; neighboring words still keep the word clearance between texts.
  for (const [a, b] of [['s3-v1-m3-e2', 's3-v1-m3-e3'], ['s3-v1-m2-e1', 's3-v1-m2-e2']])
    assert.ok(wordGap(a, b) >= 12 - 1e-6, `word clearance between ${a} and ${b} (${wordGap(a, b)})`);
  const keep = lyrics.find(s => s.eventId === 's3-v1-m3-e2'), keepDot = all.find(s => isDot(s) && s.eventId === 's3-v1-m3-e2');
  assert.ok(Math.abs(keep.x - (keepDot.x - settings.dotRadius)) < 1e-8, '"keep" shares a capsule, so it starts at its dot\'s left edge');
  const compact = all;
  const ments = compact.find(s => s.role === 'lyric' && s.eventId === 's3-v1-m4-e2');
  const outgoing = compact.find(s => s.role === 'lyric-continuation' && s.eventId === ments.eventId && Math.abs(s.y1 - (ments.y + settings.lyricSize * 0.45)) < 1e-8);
  assert.ok(outgoing && outgoing.x2 > outgoing.x1, 'ments signals continuation onto the next system');
  assert.ok(outgoing.x2 - outgoing.x1 < settings.lyricContinuationMinLength, 'keep the necessary short outgoing underscore');
  assert.ok(Math.abs(outgoing.x1 - ments.x - measureText(ments.text, settings.lyricSize, settings.sansSerifFont, settings.lyricFontWeight)) < 1e-8, 'underscore touches the lyric');
  const incoming = compact.find(s => s.role === 'lyric-continuation' && s.eventId === ments.eventId && s.y1 > outgoing.y1);
  const lastSungDot = compact.filter(s => isDot(s) && s.eventId === 's3-v1-m5-e1').at(-1);
  const capsuleInset = Math.max(settings.capsuleHeight / 2, settings.dotRadius + settings.capsuleEndPadding);
  assert.ok(Math.abs(incoming.x2 - lastSungDot.x - capsuleInset) < 1e-8, 'measure 5 continuation ends at its sung capsule before the rest');
  for (const e of score.part.measures[3].events) {
    const pair = compact.filter(s => isDot(s) && s.eventId === e.id);
    const text = compact.find(s => s.role === 'lyric' && s.eventId === e.id);
    const center = text.x + measureText(text.text, settings.lyricSize, settings.sansSerifFont, settings.lyricFontWeight) / 2;
    assert.ok(Math.abs(center - (pair[0].x + pair[1].x) / 2) < 1e-8, 'center each syllable beneath its pair');
  }
});

test('two-dot syllable groups center within entire or shared capsules', () => {
  const all = shapes(draw());
  const id = 's3-v1-m22-e2';
  const pair = all.filter(s => isDot(s) && s.eventId === id);
  const text = all.find(s => s.role === 'lyric' && s.eventId === id);
  const center = t => t.x + measureText(t.text, settings.lyricSize, settings.sansSerifFont, settings.lyricFontWeight) / 2;
  assert.equal(pair.length, 2);
  assert.ok(Math.abs(center(text) - (pair[0].x + pair[1].x) / 2) < 1e-8, 'truth centers automatically');
  for (const id of ['s3-v1-m26-e1', 's3-v1-m26-e2']) {
    const dots = all.filter(s => isDot(s) && s.eventId === id);
    const lyric = all.find(s => s.role === 'lyric' && s.eventId === id);
    assert.equal(dots.length, 2);
    assert.ok(Math.abs(center(lyric) - (dots[0].x + dots[1].x) / 2) < 1e-8, `${lyric.text} centers under its own pair in measure 26`);
  }
  const s = small([[[1, 60, 'one'], [1, 60], [2, 62, 'two']]]);
  const rendered = shapes(draw(s));
  const dots = rendered.filter(isDot);
  assert.ok(Math.abs(center(rendered.find(s => s.role === 'lyric' && s.text === 'one')) - (dots[0].x + dots[1].x) / 2) < 1e-8, 'pair may span source events');
  s.part.measures[0].events[1].lyrics = [{ verse: 1, text: 'next', syllabic: 'single' }];
  const separate = shapes(draw(s));
  assert.ok(Math.abs(separate.find(s => s.role === 'lyric' && s.text === 'one').x - (separate.find(isDot).x - settings.dotRadius)) < 1e-8,
    'separate one-dot words in one capsule start at their own dots\' left edges');
  const alone = shapes(draw(small([[[1, 60, 'one'], [1, 62, 'two'], [2, 64, 'three']]])));
  assert.ok(Math.abs(center(alone.find(s => s.role === 'lyric' && s.text === 'one')) - alone.find(isDot).x) < 1e-8, 'a dot alone in its capsule centers its syllable');
  const held = shapes(draw(small([[[3, 60, 'held'], [1, 62, 'x']]])));
  assert.ok(Math.abs(held.find(s => s.role === 'lyric' && s.text === 'held').x - (held.find(isDot).x - settings.dotRadius)) < 1e-8,
    'a syllable held over three dots starts at its first dot\'s left edge (Bogoroditse Devo mm. 27-28)');

});

test('final barlines use a spaced thin/thick pair ending at the staff edge', () => {
  const s = small([[[4, 60, 'end']]]);
  s.part.measures[0].endBarline = 'end';
  for (const width of [0.8, 1.2]) {
    const p = { ...settings, barLineWidth: width };
    const bars = shapes(draw(s, p)).filter(s => s.role === 'barline');
    const thick = bars.find(s => s.width === 6 * width);
    assert.ok(thick);
    assert.ok(Math.abs(thick.x1 + thick.width / 2 - (p.width - p.margin)) < 1e-8);
    assert.ok(bars.some(s => s.width === width && Math.abs(thick.x1 - s.x1 - 9 * width) < 1e-8));
    assert.equal(bars.length, 3, 'one starting bar and exactly two ending strokes');
    const lastDot = shapes(draw(s, p)).filter(isDot).at(-1);
    const capsuleRight = lastDot.x + Math.max(p.capsuleHeight / 2, p.dotRadius + p.capsuleEndPadding);
    const innerEdge = thick.x1 - 9 * width - width / 2;
    assert.ok(innerEdge - capsuleRight >= p.measureEndPadding - 1e-8, 'final bar preserves capsule end clearance');
  }
});

test('line surplus is shared by duration rather than lyric-driven measure width', () => {
  const s = small([[[1, 60, 'several'], [1, 62, 'longer'], [1, 64, 'lyric'], [1, 65, 'words']], [[4, 57, 'held']]]);
  const boundary = width => {
    const pages = draw(s, { ...settings, width, musicMeasuresPerSystem: 2 });
    const bars = pages[0].shapes.filter(s => s.role === 'barline');
    assert.equal(bars.length, 3, 'both measures fit on the same line');
    return bars[1].x1;
  };
  assert.ok(Math.abs(boundary(1100) - boundary(1000) - 50) < 1e-8, 'equal-duration measures each receive half of the extra space');
});

test('internal rests remain in the sung capsule; trailing and initial rests are separate at the prescribed pitch', () => {
  const s = small([[[1, null], [1, 60, 'a'], [1, null], [1, 60, 'b']], [[1, null], [3, 62, 'c']]]);
  const all = shapes(draw(s));
  assert.equal(all.filter(s => s.role?.startsWith('capsule')).length, 4);
  const rest = all.filter(s => s.role === 'rest-dot');
  assert.equal(rest.length, 3);
  assert.ok(rest.every(s => s.y === settings.top + 8 * settings.semitoneStep));
});

test('written-out measures retain source numbers while keeping unique internal order', () => {
  const s = small([[[4, 60, 'one']], [[4, 62, 'two']], [[4, 60, 'one']]]);
  s.part.measures.forEach((m, i) => { m.sourceNumber = [14, 15, 14][i]; });
  const pages = draw(s, { ...settings, musicMeasuresPerSystem: 1 });
  assert.deepEqual(shapes(pages).filter(s => s.role === 'measure-number').map(s => s.text), ['14', '15', "14'"]);
  assert.ok(!shapes(pages).some(s => ['repeat-dot', 'repeat-ending', 'ending-label'].includes(s.role)));
  s.part.measures[2].sourceNumber = 0;
  assert.throws(() => draw(s), /source number/);
});

test('same-pitch half beats within a word need only hyphen clearance beyond a word pair (Star Carol m6 Beth-le, m8 low-ly)', () => {
  const s = small([[[0.5, 55, 'Beth', 'begin'], [0.5, 55, 'le', 'middle'], [0.5, 60, 'boy'], [0.5, 60, 'is'], [2, 52, 'hem,', 'end']]]);
  const dots = shapes(draw(s)).filter(isDot), x = id => Number(dots.find(d => d.eventId === id).d.split(' ')[1]);
  // These one-dot syllables share capsules, so each text starts at its dot's left edge.
  const width = text => measureText(text, settings.lyricSize, settings.sansSerifFont, settings.lyricFontWeight);
  const hyphen = measureText('-', settings.lyricSize, settings.sansSerifFont, settings.lyricFontWeight);
  const word = x('m1e4') - x('m1e3') - width('boy');
  const syllable = x('m1e2') - x('m1e1') - width('Beth');
  // A word pair has 12 units of divider clearance; a syllable pair has the hyphen plus 5 on each side.
  assert.ok(Math.abs(syllable - word - (hyphen - 2)) < 1e-6, `${syllable} vs ${word}`);
  const text = shapes(draw(s)).filter(t => ['lyric', 'lyric-hyphen'].includes(t.role) && ['m1e1', 'm1e2'].includes(t.eventId)).sort((a, b) => a.x - b.x);
  const w = t => measureText(t.text, settings.lyricSize, settings.sansSerifFont, settings.lyricFontWeight);
  assert.ok(Math.abs((text[1].x - text[0].x - w(text[0])) - (text[2].x - text[1].x - w(text[1]))) < 1e-6, 'hyphen centered between syllables');
});

test('rehearsal letters share one row with following text directions, which keep the usual text height (Star Carol A, Rutter Gloria mm. 244-245)', () => {
  const s = small([[[4, 60]], [[4, 60]]]);
  s.part.measures[1].directions = [
    { kind: 'expression', text: 'Refrain – all voices', onset: rational(0) },
    { kind: 'rehearsal', text: 'A', onset: rational(0) },
  ];
  const all = shapes(draw(s, { ...settings, musicMeasuresPerSystem: 2 }));
  const letter = all.find(x => x.role === 'rehearsal'), text = all.find(x => x.role === 'expression');
  const box = all.find(x => x.role === 'rehearsal-box');
  assert.ok(box && box.radius > 0 && box.stroke && box.width >= box.height, 'letter is framed in a rounded square');
  assert.ok(Math.abs(box.x + box.width / 2 - letter.x) < 1e-9 && Math.abs(box.y + box.height / 2 - letter.y) < 1e-9, 'letter centered in its frame');
  assert.ok(box.y + box.height < Math.min(...all.filter(x => x.role === 'barline').map(x => x.y1)), 'frame clears the staff');
  assert.ok(text.x >= box.x + box.width + 12 - 1e-9, 'text follows the frame horizontally');
  const alone = small([[[4, 60]], [[4, 60]], [[4, 60]]]);
  alone.part.measures[1].directions = [{ kind: 'tempo', text: 'poco rall.', onset: rational(0) }];
  alone.part.measures[2].directions = [{ kind: 'rehearsal', text: '12', onset: rational(0) }, { kind: 'tempo', text: 'a tempo', onset: rational(0) }];
  const tempos = shapes(draw(alone, { ...settings, musicMeasuresPerSystem: 3 })).filter(x => x.role === 'tempo');
  assert.equal(tempos.length, 2);
  assert.equal(tempos[0].y, tempos[1].y, 'text beside a rehearsal letter is as high as text without one');
});

test('rehearsal letters copied by unfolded repeats get a prime across pages without changing source text', () => {
  const s = small([[[4, 60]], [[4, 60]], [[4, 60]]]);
  for (const m of s.part.measures) m.directions = [
    { kind: 'rehearsal', text: 'K', onset: rational(0) },
    { kind: 'tempo', text: 'Adagio', onset: rational(0) },
  ];
  s.part.measures[1].repeatOf = 1;
  const original = JSON.stringify(s);
  const p = { ...settings, systems: 1, musicMeasuresPerSystem: 1 };
  const rendered = draw(s, p);
  assert.equal(rendered.length, 3);
  assert.deepEqual(shapes(rendered).filter(s => s.role === 'rehearsal').map(s => s.text), ['K', "K'", 'K']);
  assert.deepEqual(shapes(rendered).filter(s => s.role === 'tempo').map(s => s.text), ['Adagio', 'Adagio', 'Adagio']);
  assert.equal(JSON.stringify(s), original);
  assert.deepEqual(draw(s, p), rendered, 'rerendering never accumulates primes');
  for (const invalid of [0, 2, 3, 1.5, '1']) {
    s.part.measures[1].repeatOf = invalid;
    assert.throws(() => draw(s, p), /repeatOf must identify an earlier measure/);
  }
});

test('word boundaries and syllable gaps are different and do not add beats', () => {
  const s = small([[[1, 60, 'Je', 'begin'], [1, 60, 'sus', 'end'], [2, 60, 'lives']]]);
  const all = shapes(draw(s)), dots = all.filter(isDot);
  assert.equal(dots.length, 4);
  assert.equal(all.filter(s => s.role === 'word-divider').length, 1);
  const unsplit = small([[[1, 60, 'Je'], [1, 60, 'sus'], [2, 60, 'lives']]]);
  const ordinaryDots = shapes(draw(unsplit)).filter(isDot);
  assert.ok(dots[1].x - dots[0].x > ordinaryDots[1].x - ordinaryDots[0].x);
  const acrossBar = shapes(draw(small([[[4, 60, 'and']], [[2, 60, 'I'], [2, 60, 'will']]])));
  const dividers = acrossBar.filter(s => s.role === 'word-divider');
  assert.equal(dividers.length, 1, 'barline replaces the and/I divider; I/will keeps its divider');
  const iDots = acrossBar.filter(s => isDot(s) && s.eventId === 'm2e1');
  const willDot = acrossBar.find(s => isDot(s) && s.eventId === 'm2e2');
  assert.ok(dividers[0].x1 > iDots.at(-1).x && dividers[0].x1 < willDot.x);
  assert.equal(acrossBar.filter(s => s.role?.startsWith('capsule')).length, 1, 'capsule stays connected across the barline');
});

test('half dots face across pitch changes; a note crossing a beat splits there, so every half dot mates within its beat', () => {
  const s = small([[[0.5, 60], [0.5, 62], [3, 64]], [[2.5, 60], [1, 62], [0.5, 64]]]);
  const all = shapes(draw(s));
  const halves = all.filter(s => s.role?.includes('-half-'));
  // m2: the quarter starting on beat 2½ is two half dots, mating with the
  // halves on either side (formerly one full dot, leaving both neighbors unpaired).
  assert.deepEqual(halves.map(s => s.role), ['sung-half-right', 'sung-half-left', 'sung-half-right', 'sung-half-left', 'sung-half-right', 'sung-half-left']);
  assert.deepEqual(halves.slice(3, 5).map(s => s.eventId), ['m2e2', 'm2e2']);
});

test('eighth, syncopated quarter, eighths: each half dot has a mate in its beat (Go Where I Send Thee m. 19 "One for the lit-tle bit-ty")', () => {
  const s = small([[[0.5, 60, 'One'], [1, 62, 'for'], [0.5, 60, 'the'], [0.5, 62, 'lit'], [0.5, 60, 'tle'], [0.5, 62, 'bit'], [0.5, 60, 'ty']]]);
  const all = shapes(draw(s));
  assert.equal(all.filter(x => x.role === 'sung-dot').length, 0, 'no full dots');
  const halves = all.filter(x => x.role?.startsWith('sung-half-'));
  assert.deepEqual(halves.map(x => `${x.eventId}:${x.role.slice(10)}`),
    ['m1e1:right', 'm1e2:left', 'm1e2:right', 'm1e3:left', 'm1e4:right', 'm1e5:left', 'm1e6:right', 'm1e7:left']);
});

test('rest dividers follow the measure midpoint, including partial-measure rests', () => {
  const s = small([[[1, 60, 'a'], [2.5, null], [0.5, 62]], [[4, null]]]);
  s.transcription.beatUnit = rational(1, 8);
  const all = shapes(draw(s));
  assert.equal(all.filter(s => s.role === 'rest-divider').length, 2);
  const restDots = all.filter(s => s.role === 'rest-dot' && s.eventId === 'm1e2');
  const separator = all.find(s => s.role === 'rest-divider');
  assert.ok(separator.x1 > restDots[1].x && separator.x1 < restDots[2].x);
});

test('capsules and melismatic lyrics continue through system and page breaks at the same pitch and baseline', () => {
  const s = small([[[4, 60, 'sing']], [[4, 60]]]);
  const p = { ...settings, systems: 1, musicMeasuresPerSystem: 1, centerTitle: 'Title' };
  const pages = draw(s, p);
  assert.equal(pages.length, 2);
  assert.ok(pages[0].shapes.some(s => s.role === 'capsule-continued-right'));
  assert.ok(pages[1].shapes.some(s => s.role === 'capsule-continued-left'));
  const text = pages[0].shapes.find(s => s.role === 'lyric');
  const continuation = pages[1].shapes.find(s => s.role === 'lyric-continuation');
  assert.equal(continuation.kind, 'line');
  assert.ok(continuation.x2 > continuation.x1);
  assert.ok(Math.abs(text.y + p.lyricSize * 0.45 - p.firstPageTop - (continuation.y1 - p.top)) < 1e-8);
  assert.equal(continuation.y1, continuation.y2);
  assert.equal(continuation.x1, p.margin, 'incoming underscore meets the left barline');
  const outgoing = pages[0].shapes.find(s => s.role === 'lyric-continuation');
  assert.equal(outgoing.x2, p.width - p.margin, 'outgoing underscore meets the right barline');
  assert.ok(!shapes(pages).some(s => s.kind === 'text' && s.text === '-'));
  assert.ok(!pages[1].shapes.some(s => s.role === 'lyric'));
});

test('a word shares one baseline within a staff unless a syllable is more than a minor third higher; staffs are independent', () => {
  const all = shapes(draw());
  const forDot = all.find(s => isDot(s) && s.eventId === 's3-v1-m15-e4');
  const evDot = all.find(s => isDot(s) && s.eventId === 's3-v1-m16-e1');
  const boundary = all.find(s => s.role === 'barline' && s.x1 > forDot.x && s.x1 < evDot.x && s.y1 < forDot.y && s.y2 > forDot.y);
  assert.ok(boundary, 'barline separates for and ev');
  assert.ok(Math.abs((boundary.x1 - forDot.x) - (evDot.x - boundary.x1)) < 1e-8, 'for and ev dots are equally far from the barline');
  const lyric = id => all.find(s => s.role === 'lyric' && s.eventId === id);
  // Tallis 15-16: for/ev (C4) share; er (G3) is a fourth lower, so for/ev keep their own height.
  assert.equal(lyric('s3-v1-m15-e4').y, lyric('s3-v1-m16-e1').y, 'for and ev share a baseline');
  assert.ok(lyric('s3-v1-m16-e3').y > lyric('s3-v1-m15-e4').y, 'er sits lower, under its own note');
  // Tallis 18-19: A3 B3 C4 spans a minor third and keeps one baseline (on one staff).
  const word = ['s3-v1-m18-e2', 's3-v1-m18-e3', 's3-v1-m19-e1'].map(lyric);
  if (word.every(s => Math.abs(s.y - word[0].y) < settings.systemStep / 2)) assert.ok(word.every(s => s.y === word[0].y), JSON.stringify(word.map(s => [s.text, s.y])));
  // A word broken across pages: each staff's syllables sit under their own notes.
  const s = small([[[2, 67, 'sing'], [2, 60, 'for', 'begin']], [[2, 53, 'ev', 'middle'], [2, 55, 'er', 'end']]]);
  const p = { ...settings, systems: 1, musicMeasuresPerSystem: 1, centerTitle: 'Title' };
  const pages = draw(s, p);
  const first = pages[0].shapes.find(s => s.role === 'lyric' && s.text === 'for');
  const second = pages[1].shapes.filter(s => s.role === 'lyric');
  assert.equal(second[0].y, second[1].y, 'ev and er share a baseline on their staff');
  assert.ok(first.y - p.firstPageTop < second[0].y - p.top, '"for" keeps its own, higher position on its staff');
  for (const hyphen of pages[0].shapes.filter(s => s.role === 'lyric-hyphen')) assert.equal(hyphen.y, first.y, 'a hyphen before a staff break stays on its syllable');
  assert.ok(pages[0].shapes.find(s => s.role === 'lyric' && s.text === 'sing').y < first.y, 'unrelated word keeps its closer baseline');
});

test('a syllable more than a minor third above the rest of its word, or a minor third by a leap, takes its own height, level with its neighbors (No Small Wonder m22, m36)', () => {
  const s = small([[[1, 52, 'won', 'begin'], [1, 60, 'der', 'end'], [1, 60, 'they'], [1, 59, 'bore']]]);
  const all = shapes(draw(s));
  const y = text => all.find(x => x.role === 'lyric' && x.text === text).y;
  assert.equal(y('der'), y('they'), '"der" aligns with "they"');
  assert.ok(y('won') > y('der'), '"won" stays below its own low note');
  const hyphen = all.find(x => x.role === 'lyric-hyphen');
  assert.ok(Math.abs(hyphen.y - (y('won') + y('der')) / 2) < 1e-6, 'hyphen sits midway between the syllables');
  const close = shapes(draw(small([[[1, 57, 'won', 'begin'], [1, 60, 'der', 'end'], [2, 60, 'they']]])));
  const yc = text => close.find(x => x.role === 'lyric' && x.text === text).y;
  assert.ok(yc('won') > yc('der'), 'a leap of a minor third splits the word');
  // Star Carol m6: Beth-lee (G3) leap a minor third down to hem (E3); Beth-lee rise together.
  const leap = shapes(draw(small([[[1, 55, 'Beth', 'begin'], [1, 55, 'lee', 'middle'], [2, 52, 'hem', 'end']]])));
  const yl = text => leap.find(x => x.role === 'lyric' && x.text === text).y;
  assert.equal(yl('Beth'), yl('lee'), 'Beth and lee share a baseline');
  assert.ok(yl('lee') < yl('hem'), 'Beth-lee rise above hem, under their own notes');
  // A stepwise minor third keeps one baseline (Tallis 18-19, A3 B3 C4).
  const step = shapes(draw(small([[[1, 57, 'for', 'begin'], [1, 59, 'ev', 'middle'], [2, 60, 'er', 'end']]])));
  const ys = text => step.find(x => x.role === 'lyric' && x.text === text).y;
  assert.ok(ys('for') === ys('ev') && ys('ev') === ys('er'), 'a stepwise minor third keeps one word baseline');
  const third = shapes(draw(small([[[1.5, 59, 'won', 'begin'], [0.5, 55, 'der', 'end'], [2, 57, 'the']]])));
  const yt = text => third.find(x => x.role === 'lyric' && x.text === text).y;
  assert.ok(yt('won') < yt('der'), 'a major third (B3 over G3) splits: "won" rises under its own note');
  // Bogoroditse Devo m20: "i" (E4) between "du" (C4) and "sya" (D4) stays on the word baseline.
  const inner = shapes(draw(small([[[1, 60, 'RAH', 'begin'], [1, 60, 'du', 'middle'], [1, 64, 'i', 'middle'], [1, 62, 'sya', 'end']]])));
  const yi = text => inner.find(x => x.role === 'lyric' && x.text === text).y;
  assert.ok(['RAH', 'du', 'sya'].every(t => yi(t) === yi('i')), 'a high syllable enclosed by lower ones keeps the word baseline');
});

test('two-dot capsules across barlines tighten only as far as lyrics allow', () => {
  for (const [left, right] of [['for', 'ev'], ['considerably', 'longer-syllable']]) {
    const s = small([[[3, 64, 'before'], [1, 60, left, 'begin']], [[1, 60, right, 'middle'], [1, 55, 'er', 'end'], [2, 62, 'after']]]);
    const p = { ...settings, width: 1200 };
    const all = shapes(draw(s, p));
    const a = all.find(s => isDot(s) && s.eventId === 'm1e2');
    const b = all.find(s => isDot(s) && s.eventId === 'm2e1');
    const width = text => measureText(text, p.lyricSize, p.sansSerifFont, p.lyricFontWeight);
    // Neither dot is alone in the capsule, so both texts start at their dots.
    const required = Math.max(p.beatSpacing + 2 * p.wordDividerPadding, width(left) + width('-') + 10);
    assert.ok(Math.abs(b.x - a.x - required) < 1e-8, 'pair keeps only the rhythmic/lyric clearance it needs');
    const bar = all.find(s => s.role === 'barline' && s.x1 > a.x && s.x1 < b.x);
    assert.ok(Math.abs(bar.x1 - (a.x + b.x) / 2) < 1e-8, 'barline stays centered');
    const texts = all.filter(s => ['lyric', 'lyric-hyphen'].includes(s.role) && ['m1e2', 'm2e1'].includes(s.eventId)).sort((a, b) => a.x - b.x);
    for (let i = 1; i < texts.length; i++) assert.ok(texts[i - 1].x + width(texts[i - 1].text) <= texts[i].x, 'words and hyphens do not overlap');
    const split = draw(s, { ...p, musicMeasuresPerSystem: 1 });
    assert.ok(shapes(split).some(s => s.role === 'capsule-continued-right'), 'system breaks still use capsule continuation');
  }
});

test('default lyric clearance follows each word across page breaks without lowering neighboring words', () => {
  const s = small([[[4, 60, "ev'n"]], [[1, 60], [1, 53, 'the'], [1, 60, "sp'rit"], [1, 58, 'of']]]);
  const p = { ...settings, systems: 1, musicMeasuresPerSystem: 1 };
  const pages = draw(s, p);
  assert.equal(pages.length, 2);
  for (const page of pages) for (const text of page.shapes.filter(s => s.role === 'lyric')) {
    const dot = page.shapes.find(s => isDot(s) && s.eventId === text.eventId);
    assert.equal(text.y - p.lyricSize / 2 - (dot.y + p.capsuleHeight / 2), 14);
  }
  const outgoing = pages[0].shapes.find(s => s.role === 'lyric-continuation');
  const incoming = pages[1].shapes.find(s => s.role === 'lyric-continuation');
  assert.equal(outgoing.y1, incoming.y1, 'continuation retains the local lyric height');

});

test('saved lyrics reject local presentation overrides', () => {
  for (const field of [{ alignment: 'first-dot' }, { capsuleGap: 14 }, { y: 100 }]) {
    const s = small([[[4, 60, 'sing']]]);
    Object.assign(s.part.measures[0].events[0].lyrics[0], field);
    assert.throws(() => draw(s), /presentation overrides belong in a score-wide \.acn-layout\.json/);
  }
});

test('a user-requested lyric raise lifts only that syllable by pitch spaces (Bogoroditse Devo m. 24 "spa")', () => {
  const build = raise => {
    const s = small([[[2, 60, 'spa', 'begin'], [2, 57, 'SAH', 'end']]]);
    if (raise !== undefined) s.part.measures[0].events[0].lyrics[0].raise = raise;
    const all = shapes(draw(s));
    return text => all.find(x => x.role === 'lyric' && x.text === text).y;
  };
  const plain = build(), raised = build(1.5);
  assert.ok(Math.abs(plain('spa') - raised('spa') - 1.5 * settings.semitoneStep) < 1e-6, '"spa" rises 1.5 pitch spaces');
  assert.equal(raised('SAH'), plain('SAH'), 'its neighbor stays put');
  assert.throws(() => build('high'), /raise must be a number/);
});

test('word placement is independent of measure numbers, event IDs, and text', () => {
  for (const transpose of [0, -5]) {
    const s = small([[[1, 60 + transpose, 'low'], [2, 67 + transpose, 'high'], [1, 60 + transpose, 'last']]]);
    s.part.measures[0].number = 73;
    s.part.measures[0].events.forEach((e, i) => { e.id = `arbitrary-${i}`; });
    const rendered = shapes(draw(s));
    for (const lyric of rendered.filter(s => s.role === 'lyric')) {
      const dot = rendered.find(s => isDot(s) && s.eventId === lyric.eventId);
      assert.equal(lyric.y - dot.y, settings.capsuleHeight / 2 + settings.lyricGap + settings.lyricSize / 2);
    }
  }
  const all = shapes(draw());
  const text = all.find(s => s.role === 'lyric' && s.eventId === 's3-v1-m19-e2');
  const dot = all.find(s => isDot(s) && s.eventId === text.eventId);
  assert.equal(text.y - dot.y, settings.capsuleHeight / 2 + settings.lyricGap + settings.lyricSize / 2);
});

test('score identity, event IDs, and absolute measure numbers do not affect engraving', () => {
  const renamed = structuredClone(score);
  renamed.metadata = { copyright: 'Another copyright' };
  renamed.source.file = 'unrelated-source.mscz';
  renamed.part.name = 'Selected voice';
  const ids = new Map();
  for (const m of renamed.part.measures) {
    m.number += 100;
    for (const e of m.events) {
      const id = `note-${ids.size}`;
      ids.set(e.id, id);
      e.id = id;
    }
  }
  for (const span of renamed.part.spans) {
    span.from = ids.get(span.from);
    span.to = ids.get(span.to);
  }
  for (const ending of renamed.repeatEndings) {
    ending.from.measure += 100;
    ending.to.measure += 100;
  }
  const engraving = pages => pages.map(({ title, description, shapes, ...page }) => ({
    ...page,
    // Number text (and the width of any white backing behind it) may differ.
    shapes: shapes.map(({ eventId, ...shape }) => shape.role === 'measure-number' ? { ...shape, text: 'number' }
      : shape.role === 'measure-number-background' ? { ...shape, x: 'number', width: 'number' } : shape),
  }));
  assert.deepEqual(engraving(draw(renamed)), engraving(draw()));
});

test('lyric boxes fit within each system and text does not collide horizontally', () => {
  const pages = draw();
  for (const page of pages) {
    const texts = page.shapes.filter(s => s.role === 'lyric' || s.role === 'lyric-hyphen');
    for (const text of texts) {
      const right = text.x + measureText(text.text, settings.lyricSize, settings.sansSerifFont, settings.lyricFontWeight);
      assert.ok(right < settings.width - settings.margin, text.text);
      assert.ok(text.y + settings.lyricSize / 2 < settings.height - settings.margin, text.text);
      for (const other of texts) if (text !== other && Math.abs(other.y - text.y) < settings.lyricSize && other.x > text.x) assert.ok(right <= other.x, `${text.text} collides with ${other.text}`);
    }
  }
});

test('unsupported rhythmic subdivisions, missing beat unit, invalid timelines and out-of-range pitches fail explicitly', () => {
  for (const mutate of [
    s => { s.transcription.beatUnit = null; },
    s => { s.metadata.title = 'Must live in layout'; },
    s => { s.metadata.composer = 'Must live in layout'; },
    s => { s.part.measures[0].events[0].pitch.midi = 80; },
    s => { s.part.measures[0].events[0].onset = rational(1, 4); },
    s => { s.part.measures[1].meter = { numerator: 3, denominator: 8 }; },
    s => { s.part.spans[0].to = 'missing'; },
  ]) {
    const s = structuredClone(score); mutate(s); assert.throws(() => draw(s));
  }
  const s = small([[[0.25, 60], [3.75, 62]]]);
  assert.throws(() => draw(s), /whole and half/);
  assert.throws(() => parseScore({}), /formatVersion/);
});

test('required companion holds all titles, inherits defaults, and accepts explicit overrides', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'acn-overrides-'));
  try {
    const input = join(dir, 'piece.acn.json');
    const companion = join(dir, 'piece.acn-layout.json');
    await assert.rejects(loadLayout(undefined, input), /Cannot load layout.*piece\.acn-layout\.json/);
    await writeFile(companion, JSON.stringify({ centerTitle: 'Incomplete' }));
    await assert.rejects(loadLayout(undefined, input), /must contain leftTitle/);
    await writeFile(companion, JSON.stringify({ lyricSize: 18, leftTitle: '', centerTitle: 'Custom title', rightTitle: '', centerSubtitle: '' }));
    const actual = await loadLayout(undefined, input);
    const defaults = JSON.parse(await readFile('default-layout.json', 'utf8'));
    assert.equal(actual.pages, defaults.pages);
    assert.equal(actual.width, defaults.width);
    assert.equal(actual.lyricSize, 18);
    assert.equal(actual.centerTitle, 'Custom title');
    assert.equal(actual.centerSubtitle, '');
    assert.equal(actual.rightTitle, '');
    const explicit = join(dir, 'explicit.json');
    await writeFile(explicit, JSON.stringify({ lyricSize: 12 }));
    const selected = await loadLayout(explicit, input);
    assert.equal(selected.lyricSize, 12);
    assert.equal(selected.centerTitle, 'Custom title');
    await rm(companion);
    await assert.rejects(loadLayout(explicit, input), /Cannot load layout.*piece\.acn-layout\.json/);
    await writeFile(companion, '{bad');
    await assert.rejects(loadLayout(undefined, input), /Cannot load layout/);
    await assert.rejects(loadLayout(join(dir, 'missing.json'), input), /Cannot load layout/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('CLI renders saved music without its source, writes only SVG and vector PDF, and keeps outputs on invalid input', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'acn-render-'));
  try {
    const input = join(dir, 'piece.acn.json');
    const s = structuredClone(score); s.source.file = '/does/not/exist.mscz';
    await writeFile(input, JSON.stringify(s));
    await writeFile(join(dir, 'piece.acn-layout.json'), JSON.stringify({ pages: 100, leftTitle: '', centerTitle: 'Override title', rightTitle: '', centerSubtitle: '' }));
    const run = () => spawnSync(process.execPath, ['dist/cli.js', '-r', input, '--svg'], { encoding: 'utf8' });
    const rendered = run();
    assert.equal(rendered.status, 0, rendered.stderr);
    const pdf = await readFile(join(dir, 'piece.pdf'), 'latin1');
    assert.match(pdf, /\/Count 2\b/);
    // Music is vector; the only images are the notice's three logos (each with its transparency mask).
    assert.ok((pdf.match(/\/Subtype \/Image\b/g) ?? []).length <= 6);
    const svg = await readFile(join(dir, 'piece-page-1.svg'), 'utf8');
    assert.match(svg, /Override title/);
    assert.doesNotMatch(svg, /If Ye Love Me|Thomas Tallis/);
    await rm(join(dir, 'piece.acn-layout.json'));
    const missingLayout = run();
    assert.equal(missingLayout.status, 1);
    assert.match(missingLayout.stderr, /Cannot load layout.*piece\.acn-layout\.json/);
    assert.equal(await readFile(join(dir, 'piece-page-1.svg'), 'utf8'), svg);
    assert.equal(await readFile(join(dir, 'piece.pdf'), 'latin1'), pdf);
    assert.ok(!(await readdir(dir)).some(name => name.endsWith('.png')));
    s.transcription.beatUnit = null; await writeFile(input, JSON.stringify(s));
    assert.equal(run().status, 1);
    assert.equal(await readFile(join(dir, 'piece-page-1.svg'), 'utf8'), svg);
    assert.equal(await readFile(join(dir, 'piece.pdf'), 'latin1'), pdf);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('music uses the selected staff palette without changing engraving or lyric underscores', () => {
  const standard = draw();
  const monochrome = draw(score, { ...settings, lineColorMode: 'monochrome' });
  assert.deepEqual(monochrome, standard.map(page => ({
    ...page,
    shapes: page.shapes.map(s => s.kind === 'line' && ['#e53935', '#4589cf'].includes(s.color)
      ? { ...s, color: '#202020' } : s),
  })));
  const colors = { '#202020': '#B22222', '#e53935': '#008000', '#4589cf': '#0000FF' };
  const pitchBased = draw(score, { ...settings, lineColorMode: 'pitch-based' });
  assert.deepEqual(pitchBased, standard.map(page => ({
    ...page,
    shapes: page.shapes.map(s => s.kind === 'line' && !s.role && s.y1 === s.y2 && colors[s.color]
      ? { ...s, color: colors[s.color] } : s),
  })));
});

test('pitch-colored notes use the exact palette for full and half dots while rests remain white', () => {
  const palette = ['#B22222', '#FF8000', '#A38300', '#89BC21', '#008000', '#008B8B',
    '#20B2AA', '#6495ED', '#0000FF', '#7F00FF', '#BA55D3', '#FF1493'];
  const s = small(Array.from({ length: 21 }, (_, i) => [[1.5, 48 + i], [0.5, null], [2, 48 + i]]));
  const pitches = new Map(s.part.measures.flatMap(m => m.events).filter(e => e.kind === 'note').map(e => [e.id, e.pitch.midi]));
  for (const lineColorMode of ['standard', 'monochrome', 'pitch-based']) {
    const options = { ...settings, lineColorMode };
    const softenLine = shape => lineColorMode === 'monochrome' && shape.kind === 'line' && !shape.role && shape.y1 === shape.y2 &&
      [0, 4, 12, 16].includes(((shape.y1 - options.top) % options.systemStep) / options.semitoneStep)
      ? { ...shape, color: '#999999' } : shape;
    const mono = draw(s, options);
    const colored = draw(s, { ...options, noteColorMode: 'pitch-based' });
    const withoutIndex = pages => pages.map(page => ({ ...page, shapes: page.shapes.filter(shape => !shape.role?.startsWith('pitch-index-')) }));
    assert.deepEqual(withoutIndex(colored), withoutIndex(mono.map(page => ({
      ...page,
      description: page.description.replace('Black dots', 'Pitch-colored dots'),
      shapes: page.shapes.map(shape => shape.role?.startsWith('sung-')
        ? { ...shape, fill: palette[pitches.get(shape.eventId) % 12] }
        : shape.role?.startsWith('capsule') || shape.role === 'beat-example' ? { ...shape, fill: '#d9d9d9' } : softenLine(shape)),
    }))));
    for (const shape of shapes(colored).filter(shape => shape.role?.startsWith('rest-') && isDot(shape))) assert.equal(shape.fill, '#ffffff');
    assert.ok(shapes(colored).some(shape => shape.role?.startsWith('sung-half-')));
    assert.ok(shapes(colored).some(shape => shape.role?.startsWith('rest-half-')));
    assert.ok(shapes(colored).filter(shape => shape.role === 'example-dot').every(shape => shape.fill === '#000000'));
    const svg = colored.map(page => renderSvg(page)).join('');
    for (const color of palette) assert.ok(svg.includes(`fill="${color}"`), color);
  }
});

test('breaths end capsules, reserve space, and stay with their preceding notes across system breaks', () => {
  const s = small([[[2, 60, 'sing'], [2, 60, 'again']], [[4, 62, 'next']]]);
  const events = s.part.measures.flatMap(m => m.events);
  events[0].breathAfter = true;
  events[1].breathAfter = true;
  const original = JSON.stringify(s);
  for (const noteColorMode of ['monochrome', 'pitch-based']) {
    const p = { ...settings, noteColorMode, musicMeasuresPerSystem: 1, systems: 1 };
    const pages = draw(s, p);
    const marks = pages[0].shapes.filter(shape => shape.role === 'breath-mark');
    assert.equal(marks.length, 2);
    assert.ok(!pages[1].shapes.some(shape => shape.role === 'breath-mark'));
    assert.equal(pages[0].shapes.filter(shape => shape.role === 'capsule').length, 2, 'same pitch separates at the breath');
    for (const mark of marks) {
      const dots = pages[0].shapes.filter(shape => isDot(shape) && shape.eventId === mark.eventId);
      const inset = Math.max(p.capsuleHeight / 2, p.dotRadius + p.capsuleEndPadding);
      assert.equal(mark.kind, 'line', 'a breath is a short caesura stroke');
      assert.equal(mark.color, '#000000');
      assert.ok(mark.x2 > mark.x1 && mark.y2 < mark.y1, 'the stroke rises to the right');
      assert.ok(mark.y1 - mark.y2 > p.capsuleHeight, 'taller than a capsule');
      assert.ok(mark.x1 > dots.at(-1).x + inset);
      const right = mark.x2;
      assert.ok(right < p.width - p.margin, 'caesura fits before the end barline');
      if (mark.eventId === events[0].id) {
        const next = pages[0].shapes.find(shape => isDot(shape) && shape.eventId === events[1].id);
        assert.ok(right < next.x - inset, 'caesura clears the next capsule');
      }
    }
  }
  assert.equal(JSON.stringify(s), original, 'breaths do not change timing or lyrics');
  events[0].breathAfter = 'yes';
  assert.throws(() => draw(s), /breathAfter/);
  const rest = small([[[1, 60], [3, null]]]);
  rest.part.measures[0].events[1].breathAfter = true;
  assert.throws(() => draw(rest), /breathAfter/);
});

test('parenthesized breaths enclose the caesura in parentheses and reserve room for them', () => {
  const s = small([[[2, 60, 'sing'], [2, 60, 'again']], [[4, 62, 'next']]]);
  const events = s.part.measures.flatMap(m => m.events);
  events[0].breathAfter = 'parenthesized';
  const p = { ...settings, musicMeasuresPerSystem: 1, systems: 1 };
  const shapes = draw(s, p)[0].shapes;
  const stroke = shapes.find(shape => shape.role === 'breath-mark');
  const parens = shapes.filter(shape => shape.role === 'breath-paren');
  assert.equal(stroke.kind, 'line');
  assert.deepEqual(parens.map(shape => shape.text), ['(', ')']);
  assert.ok(parens.every(shape => shape.eventId === events[0].id && shape.fill === '#000000'));
  assert.ok(parens[0].x < stroke.x1 && stroke.x2 <= parens[1].x);
  const inset = Math.max(p.capsuleHeight / 2, p.dotRadius + p.capsuleEndPadding);
  const next = shapes.find(shape => isDot(shape) && shape.eventId === events[1].id);
  assert.ok(parens[1].x + measureText(')', parens[1].size, parens[1].fontFamily) < next.x - inset, 'closing parenthesis clears the next capsule');
  assert.equal(shapes.filter(shape => shape.role === 'capsule').length, 2, 'a parenthesized breath also ends its capsule');
});

test('a pickup measure counts toward numbering but shows no measure number', () => {
  const s = small([[[1, null]], [[4, 60, 'one']], [[4, 62, 'two']]]);
  const [pickup] = s.part.measures;
  pickup.duration = { numerator: 1, denominator: 4 };
  pickup.events[0].duration = { numerator: 1, denominator: 4 };
  pickup.pickup = true;
  const numbers = (p) => draw(s, p).flatMap(page => page.shapes).filter(shape => shape.role === 'measure-number').map(shape => shape.text);
  assert.deepEqual(numbers({ ...settings, musicMeasuresPerSystem: 1 }), ['2', '3'], 'the pickup system is unnumbered; the next measure is 2');
  assert.deepEqual(numbers({ ...settings, musicMeasuresPerSystem: 2 }), ['3']);
  s.part.measures[1].pickup = true;
  assert.throws(() => draw(s), /pickup/);
  s.part.measures[1].pickup = undefined;
  pickup.duration = { numerator: 1, denominator: 1 };
  pickup.events[0].duration = { numerator: 1, denominator: 1 };
  assert.throws(() => draw(s), /pickup/, 'a pickup must be shorter than its meter');
});

test('fermatas center over the held note within its capsule and follow its marked system segment', () => {
  const s = small([[[2, 60, 'hold'], [2, 60]], [[4, 60, 'on']]]);
  const held = s.part.measures[0].events[1];
  held.fermata = true;
  const original = JSON.stringify(s);
  for (const noteColorMode of ['monochrome', 'pitch-based']) {
    for (const musicMeasuresPerSystem of [1, 2]) {
      const p = { ...settings, noteColorMode, musicMeasuresPerSystem, systems: 1 };
      const pages = draw(s, p), all = shapes(pages);
      const dot = all.find(shape => shape.role === 'fermata-dot');
      const arch = all.filter(shape => shape.role === 'fermata-arch');
      assert.equal(arch.length, 1);
      assert.equal(arch[0].eventId, held.id);
      assert.equal(arch[0].fill, '#000000');
      assert.equal(dot.fill, '#000000');
      const notes = pages[0].shapes.filter(isDot);
      const inset = Math.max(p.capsuleHeight / 2, p.dotRadius + p.capsuleEndPadding);
      const left = notes[0].x - inset;
      const right = musicMeasuresPerSystem === 1 ? p.width - p.margin : notes.at(-1).x + inset;
      // The held note ends the capsule's first measure ("hold" + held) when it
      // continues across the barline; it centers over its own stretch.
      const heldDots = notes.filter(shape => shape.eventId === held.id);
      const heldLeft = heldDots[0].x - inset, heldRight = musicMeasuresPerSystem === 1 ? right : heldDots.at(-1).x + inset;
      assert.ok(Math.abs(dot.x - (heldLeft + heldRight) / 2) < 1e-8, 'centers over the held note, not the whole capsule (Go Where I Send Thee m. 79)');
      if (musicMeasuresPerSystem === 2) assert.ok(dot.x < (left + right) / 2);
      assert.ok(dot.y + dot.ry < notes[0].y - p.capsuleHeight / 2, 'symbol clears capsule');
      assert.ok(!pages[1]?.shapes.some(shape => shape.role === 'fermata-dot'), 'does not repeat on unmarked continuation');
      assert.ok(renderSvg(pages[0]).includes('data-role="fermata-arch"'));
    }
  }
  assert.equal(JSON.stringify(s), original, 'hold does not change duration or source');
  held.fermata = 'yes';
  assert.throws(() => draw(s), /fermata/);
});

test('a fermata over a rest centers on its rest capsule, and keeps a whole-measure rest uncondensed (O Holy Night m75)', () => {
  const s = small([[[1, 60, 'la'], [3, null]], [[4, 62, 'on']]]);
  const rest = s.part.measures[0].events[1];
  rest.fermata = true;
  const all = shapes(draw(s)), dots = all.filter(x => isDot(x) && x.eventId === rest.id);
  const mark = all.find(x => x.role === 'fermata-dot');
  assert.equal(mark.eventId, rest.id);
  assert.ok(Math.abs(mark.x - (dots[0].x + dots.at(-1).x) / 2) < 1e-8);
  assert.ok(mark.y < dots[0].y);
  const internal = small([[[1, 60, 'la'], [2, null], [1, 60, 'la']]]);
  const inner = internal.part.measures[0].events[1];
  inner.fermata = true;
  const within = shapes(draw(internal)), innerDots = within.filter(x => isDot(x) && x.eventId === inner.id);
  assert.ok(Math.abs(within.find(x => x.role === 'fermata-dot').x - (innerDots[0].x + innerDots.at(-1).x) / 2) < 1e-8, 'an internal rest centers over its own dots');
  const whole = small([[[4, 60, 'la']], [[4, null]], [[4, null]], [[4, null]], [[4, 60, 'la']]]);
  whole.part.measures[2].events[0].fermata = true;
  const kept = shapes(draw(whole, { ...settings, condenseRests: 'all', multiMeasureRests: true }));
  assert.equal(kept.filter(x => x.role === 'fermata-dot').length, 1);
  assert.equal(kept.filter(x => isDot(x) && x.eventId === whole.part.measures[2].events[0].id).length, 4);
});

test('independent voices validate their own rhythms, share bars, and cannot be silently dropped by rendering', () => {
  const s = small([[[2, 60, 'one'], [2, 62, 'two']]]);
  const lower = small([[[1, 55, 'one'], [1, 57], [2, 55, 'two']]]).part;
  lower.measures[0].events.forEach(e => { e.id = 'lower-' + e.id; });
  s.source = { file: 'score.pdf', sha256: 'fixture', format: 'PDF', version: '1.4' };
  s.part.additionalVoices = [{ voice: 2, name: 'Tenor 2', measures: lower.measures, spans: [] }];
  assert.equal(parseScore(s), s);
  const pages = draw(s);
  const dots = pages.flatMap(page => page.shapes).filter(shape => shape.role === 'sung-dot');
  assert.equal(dots.length, 8, 'both independent voices are visible');
  const upper = dots.filter(dot => !dot.eventId.startsWith('lower-'));
  const bottom = dots.filter(dot => dot.eventId.startsWith('lower-'));
  assert.deepEqual(upper.map(dot => dot.x), bottom.map(dot => dot.x), 'simultaneous beats share a ruler');
  const lyrics = pages.flatMap(page => page.shapes).filter(shape => shape.role === 'lyric');
  assert.deepEqual(lyrics.map(shape => shape.text), ['one', 'two'], 'shared words appear once');
  assert.ok(lyrics.every(lyric => lyric.y > Math.max(...bottom.map(dot => dot.y))), 'lyrics clear lower voice');
  const unison = structuredClone(s);
  unison.part.additionalVoices[0].measures = structuredClone(unison.part.measures);
  unison.part.additionalVoices[0].measures[0].events.forEach(e => { e.id = 'unison-' + e.id; });
  assert.equal(draw(unison).flatMap(page => page.shapes).filter(shape => shape.role === 'sung-dot').length, 4, 'unison dots appear once');
  const duplicate = structuredClone(s);
  duplicate.part.additionalVoices[0].measures[0].events[0].id = s.part.measures[0].events[0].id;
  assert.throws(() => parseScore(duplicate), /unique across voices/);
  const differentMeter = structuredClone(s);
  differentMeter.part.additionalVoices[0].measures[0].meter.numerator = 6;
  assert.throws(() => parseScore(differentMeter), /share measure/);
  const missingBeat = structuredClone(s);
  missingBeat.part.additionalVoices[0].measures[0].events.pop();
  assert.throws(() => parseScore(missingBeat), /do not fill/);
});

test('connectors draw arrows, break capsules without ending syllables, and lower-voice rests merge into the first voice', () => {
  // Unison C, then the upper voice rises while the lower stays; both then rest.
  const s = small([[[4, 60, 'Ah']], [[4, 64]], [[2, 64], [2, null]], [[4, 60, 'la']]]);
  s.source = { file: 'score.pdf', sha256: 'fixture', format: 'PDF', version: '1.4' };
  const lower = small([[[4, 60, 'Ah']], [[4, 60]], [[2, 60], [2, null]], [[4, 60, 'la']]]).part;
  lower.measures.forEach(m => m.events.forEach(e => { e.id = 'lower-' + e.id; }));
  s.part.spans = [{ kind: 'connector', from: 'm1e1', to: 'm2e1' }];
  lower.spans = [{ kind: 'connector', from: 'lower-m1e1', to: 'lower-m2e1' }, { kind: 'connector', from: 'lower-m3e1', to: 'lower-m3e2' }];
  s.part.additionalVoices = [{ voice: 2, name: 'Tenor 2', measures: lower.measures, spans: lower.spans }];
  assert.equal(parseScore(s), s);
  const all = shapes(draw(s));
  assert.equal(all.filter(x => x.role === 'connector-arrow').length, 3, 'each connector has an arrowhead');
  const lowerCapsules = all.filter(x => x.role?.startsWith('capsule') && x.eventId?.startsWith('lower-'));
  assert.ok(lowerCapsules.some(x => x.eventId === 'lower-m2e1'), 'a connector between equal pitches starts a new capsule');
  assert.equal(all.filter(x => /^rest-/.test(x.role ?? '') && x.eventId?.startsWith('lower-')).length, 0, 'the shared rest is drawn only by the first voice');
  const toRest = all.filter(x => x.role === 'connector-arrow').find(x => x.eventId === 'lower-m3e1');
  const restDot = all.find(x => /^rest-/.test(x.role ?? '') && x.eventId === 'm3e2');
  assert.ok(toRest && restDot, 'the arrow leads to the first voice rest');
  assert.ok(!all.some(x => x.role?.startsWith('capsule') && x.eventId === 'm3e2'), 'that rest continues the first voice capsule');
  const underscore = s2 => shapes(draw(s2)).filter(x => x.role === 'lyric-continuation');
  const joined = small([[[4, 60, 'Ah']], [[4, 60]]]);
  joined.part.spans = [{ kind: 'connector', from: 'm1e1', to: 'm2e1' }];
  assert.deepEqual(underscore(joined).map(x => x.kind), underscore(small([[[4, 60, 'Ah']], [[4, 60]]])).map(x => x.kind), 'a connector does not end a sustained syllable');
  assert.ok(underscore(joined).length > 0);
  assert.ok(shapes(draw(joined)).filter(x => x.role?.startsWith('capsule')).length === 2, 'but it does end the capsule');
});

test('a slur over exactly one tie chain replaces the chain arcs; bare chains keep one arc per tie', () => {
  const s = small([[[2, 60, 'Ah'], [1, 60], [1, 60]], [[4, 60]]]);
  const ties = [['m1e1', 'm1e2'], ['m1e2', 'm1e3'], ['m1e3', 'm2e1']].map(([from, to]) => ({ kind: 'tie', from, to }));
  s.part.spans = ties;
  const arcs = x => shapes(draw(x)).filter(shape => shape.role === 'tie' || shape.role === 'slur');
  assert.equal(arcs(s).length, 3);
  const slurred = structuredClone(s);
  slurred.part.spans = [...ties, { kind: 'slur', from: 'm1e1', to: 'm2e1' }];
  assert.deepEqual(arcs(slurred).map(a => a.role), ['slur']);
});

test('a short fermata draws the pointed arch with its dot; other values are rejected', () => {
  const s = small([[[2, 60, 'la'], [2, 62, 'lo']]]);
  s.part.measures[0].events[1].fermata = 'short';
  const arch = shapes(draw(s)).find(x => x.role === 'fermata-arch');
  assert.ok(arch && !arch.d.includes('A '), 'straight-sided, not a rounded arch');
  assert.ok(shapes(draw(s)).some(x => x.role === 'fermata-dot'));
  s.part.measures[0].events[1].fermata = 'long';
  assert.throws(() => draw(s), /fermata/);
});

test('meter examples use the signature, mark each change once, and clear low lyrics', () => {
  const s = small([[[2, 60, 'start']], [[6, 48, 'low']], [[6, 60, 'stay']], [[4, 60, 'return']]]);
  for (const [i, m] of s.part.measures.entries()) {
    m.duration = rational(i === 0 ? 2 : i < 3 ? 6 : 4, 4);
    m.meter.numerator = i === 1 || i === 2 ? 6 : 4;
  }
  const p = { ...settings, musicMeasuresPerSystem: 1, systems: 4, pitchIndexPages: 'every' };
  const pages = draw(s, p), all = shapes(pages);
  assert.equal(pages[0].shapes.filter(s => s.role === 'example-dot').length, 4, 'pickup is not a two-beat signature');
  assert.deepEqual(all.filter(s => s.role === 'meter-change').map(s => s.measureNumber), [2, 4]);
  // Each change shows its count, a times sign, and one dot, centered in a
  // capsule as wide as the measure.
  assert.deepEqual(all.filter(s => s.role === 'meter-change-dot').map(s => s.measureNumber), [2, 4]);
  assert.deepEqual(all.filter(s => s.role === 'meter-change-count').map(s => s.text), ['6 ×', '4 ×']);
  const text = all.find(s => s.role === 'meter-change-count'), mark = all.find(s => s.role === 'meter-change-dot');
  const xs = all.find(s => s.role === 'meter-change').d.match(/^M (\S+) \S+ H (\S+)/).slice(1).map(Number);
  assert.ok(Math.abs((text.x + mark.x + mark.rx) / 2 - (xs[0] + xs[1]) / 2) < 1e-6, 'centered');
  assert.equal(mark.rx, p.dotRadius);
  const dot = all.find(s => s.role === 'meter-change-dot' && s.measureNumber === 2);
  const lyric = all.find(s => s.role === 'lyric' && s.eventId === 'm2e1');
  assert.ok(dot.y - p.capsuleHeight / 2 > lyric.y + p.lyricSize / 2 + 2, 'clears low lyric background');
  const next = all.find(s => isDot(s) && s.eventId === 'm3e1');
  assert.ok(next.y - 8 * p.semitoneStep > dot.y + 9, 'next staff clears the marker');
  assert.ok(all.filter(s => s.role === 'meter-change-dot').every(s => s.fill === '#000000'));
  const separatePages = draw(s, { ...p, systems: 1 });
  assert.deepEqual(separatePages.map(page => page.shapes.filter(s => s.role === 'example-dot').length), [4, 6, 6, 4], 'later pitch indexes use the active meter');
  assert.deepEqual(shapes(separatePages).filter(s => s.role === 'meter-change').map(s => s.measureNumber), [2, 4], 'changes persist at page starts');
  const unsupported = structuredClone(s);
  unsupported.part.measures[1].meter = { numerator: 3, denominator: 8 };
  assert.throws(() => draw(unsupported), /whole ACN beats/);
});

test('hairpins validate musical spans and continue above the highest pitch across pages', () => {
  const s = small([[[2, 60, 'rise'], [2, 64]], [[2, 62], [2, 60, 'fall']]]);
  s.part.hairpins = [{ kind: 'crescendo', from: { measure: 1, onset: rational(0) }, to: { measure: 2, onset: rational(1) } }];
  const original = JSON.stringify(s);
  const endpoint = structuredClone(s);
  endpoint.part.hairpins[0].to = { measure: 1, onset: rational(1, 2) };
  const endpointBackground = shapes(draw(endpoint)).find(s => s.role === 'hairpin-background');
  assert.ok(endpointBackground.y + endpointBackground.height < settings.top + (68 - 64) * settings.semitoneStep - settings.capsuleHeight / 2, 'clears a higher note at the exact endpoint');
  const p = { ...settings, systems: 1, musicMeasuresPerSystem: 1 };
  const pages = draw(s, p);
  const lines = pages.map(page => page.shapes.filter(s => s.role === 'crescendo'));
  assert.deepEqual(lines.map(s => s.length), [2, 2]);
  assert.equal(lines[0][0].y1, lines[0][1].y1, 'closed beginning');
  assert.equal(lines[0][1].y2 - lines[0][0].y2, lines[1][1].y1 - lines[1][0].y1, 'opening continues through page break');
  assert.ok(lines[1][1].y2 - lines[1][0].y2 > lines[1][1].y1 - lines[1][0].y1);
  for (const page of pages) {
    const background = page.shapes.find(s => s.role === 'hairpin-background');
    assert.equal(background.opacity, p.lyricBackgroundOpacity);
    assert.ok(background.y + background.height < p.top + (68 - 64) * p.semitoneStep - p.capsuleHeight / 2);
  }
  assert.equal(JSON.stringify(s), original);
  s.part.hairpins[0].kind = 'diminuendo';
  const dim = shapes(draw(s, p)).filter(s => s.role === 'diminuendo');
  assert.equal(dim.at(-1).y2, dim.at(-2).y2, 'closed diminuendo ending');
  for (const mutate of [
    h => { h.kind = 'wrong'; },
    h => { h.to.measure = 99; },
    h => { h.to.onset = rational(2); },
    h => { h.to = structuredClone(h.from); },
    h => { h.from = { measure: 1, onset: rational(1) }; h.to = { measure: 2, onset: rational(0) }; },
  ]) {
    const invalid = structuredClone(s); mutate(invalid.part.hairpins[0]);
    assert.throws(() => parseScore(invalid), /hairpin/);
  }
});

test('ties and slurs render as black upper arcs and continue across pages', () => {
  const s = small([[[1, 60, 'sing'], [1, 60, 'a'], [2, 60]], [[2, 64], [2, 62, 'on']]]);
  s.part.spans = [{kind:'tie', from:'m1e2', to:'m1e3'}, {kind:'slur', from:'m1e1', to:'m2e2'}];
  const original = JSON.stringify(s);
  for (const noteColorMode of ['monochrome', 'pitch-based']) {
    const p = {...settings, noteColorMode, systems:1, musicMeasuresPerSystem:1};
    const pages = draw(s,p);
    assert.deepEqual(pages.map(page=>page.shapes.filter(s=>s.role==='slur').length),[1,1]);
    assert.deepEqual(pages.map(page=>page.shapes.filter(s=>s.role==='tie').length),[1,0]);
    for (const page of pages) {
      const highest = Math.min(...page.shapes.filter(isDot).map(s=>s.y));
      for (const arc of page.shapes.filter(s=>['tie','slur'].includes(s.role))) {
        assert.equal(arc.fill,'#000000');
        const coordinates=arc.d.match(/-?\d+(?:\.\d+)?/g).map(Number);
        const notes = page.shapes.filter(isDot);
        assert.ok(coordinates[1] < notes[0].y-p.capsuleHeight/2);
        assert.ok(coordinates[7] < notes.at(-1).y-p.capsuleHeight/2);
        assert.match(arc.d,/ C .* C .* Z$/,'filled tapered curve');
      }
    }
    const slur=pages[0].shapes.find(s=>s.role==='slur'), tie=pages[0].shapes.find(s=>s.role==='tie');
    assert.ok(Number(slur.d.split(' ')[2]) < Number(tie.d.split(' ')[2]),'enclosing slur clears tie');
  }
  assert.equal(JSON.stringify(s),original);
});

test('eighth-note beat units preserve meter while rendering eight and twelve full dots', () => {
  const s = small([[[0.5, 60, 'a'], [3.5, 62, 'b']], [[6, 60, 'c']]]);
  s.part.measures[1].duration = rational(6, 4);
  s.part.measures[1].meter.numerator = 6;
  s.transcription.beatUnit = rational(1, 8);
  const original = JSON.stringify(s);
  const all = shapes(draw(s));
  assert.equal(all.filter(shape => shape.role === 'sung-dot').length, 20);
  assert.equal(all.filter(shape => shape.role?.startsWith('sung-half')).length, 0);
  assert.deepEqual(all.filter(shape => shape.role === 'meter-change-count').map(shape => shape.text), ['6 ×'], 'the six-beat half of a twelve-beat measure');
  assert.equal(JSON.stringify(s), original);
});

test('opening metronome capsule uses the tempo unit expressed in ACN beats', () => {
  const s = small([[[4, 60, 'sing']]]);
  s.part.measures[0].directions = [{ kind: 'tempo', onset: rational(0), text: 'Quarter note = 83', metronome: { unit: rational(1, 4), bpm: 83 } }];
  for (const denominator of [4, 8]) {
    s.transcription.beatUnit = rational(1, denominator);
    const all = shapes(draw(s));
    const dots = all.filter(shape => shape.role === 'tempo-dot');
    assert.equal(dots.length, denominator / 4);
    assert.ok(dots.every(dot => dot.fill === '#000000' && dot.x > settings.margin && dot.x < settings.margin + settings.guideWidth && dot.y < settings.top + 20));
    assert.equal(all.find(shape => shape.role === 'tempo-value').text, '= 83');
    assert.ok(!all.some(shape => shape.kind === 'text' && shape.text === 'Quarter note = 83'));
  }
  s.part.measures[0].directions[0].metronome.bpm = 0;
  assert.throws(() => draw(s), /metronome/);
});

test('ties span every dot of both connected notes', () => {
  const s = small([[[2, 60, 'held'], [2, 60]]]);
  s.part.spans = [{ kind: 'tie', from: 'm1e1', to: 'm1e2' }];
  const all = shapes(draw(s));
  const dots = all.filter(shape => shape.role === 'sung-dot');
  const arc = all.find(shape => shape.role === 'tie');
  const coordinates = arc.d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.equal(coordinates[0], dots[0].x);
  assert.equal(coordinates[6], dots.at(-1).x);
});

/** Least y of a cubic arc path's upper edge between x0 and x1. */
function arcTopBetween(d, x0, x1) {
  const [mx, my, ax, ay, bx, by, ex, ey] = d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  let top = Infinity;
  for (let i = 0; i <= 400; i++) {
    const t = i / 400, m = 1 - t;
    const x = m ** 3 * mx + 3 * m * m * t * ax + 3 * m * t * t * bx + t ** 3 * ex;
    const y = m ** 3 * my + 3 * m * m * t * ay + 3 * m * t * t * by + t ** 3 * ey;
    if (x >= x0 && x <= x1) top = Math.min(top, y);
  }
  return top;
}

test('overlapping dynamics move above ties instead of displacing the ties', () => {
  const s = small([[[2, 60, 'held'], [2, 60]]]);
  s.part.spans = [{ kind: 'tie', from: 'm1e1', to: 'm1e2' }];
  const originalArc = shapes(draw(s)).find(shape => shape.role === 'tie');
  s.part.measures[0].directions = [{ kind: 'dynamic', onset: rational(0), text: 'p' }];
  const all = shapes(draw(s));
  assert.equal(all.find(shape => shape.role === 'tie').d, originalArc.d);
  const box = all.find(shape => shape.role === 'dynamic-background');
  const label = all.find(shape => shape.role === 'dynamic');
  assert.ok(box.y + box.height < arcTopBetween(originalArc.d, box.x, box.x + box.width), 'clears the tie where they meet');
  assert.equal(label.y, box.y + box.height / 2);
});

test('hairpins and fermatas yield to arcs while keeping their geometry', () => {
  const s = small([[[2, 60, 'held'], [2, 60]]]);
  s.part.spans = [{ kind: 'tie', from: 'm1e1', to: 'm1e2' }];
  const arc = shapes(draw(s)).find(shape => shape.role === 'tie').d;
  s.part.measures[0].events[1].fermata = true;
  s.part.hairpins = [{kind: 'crescendo', from: {measure: 1, onset: rational(0)}, to: {measure: 1, onset: rational(1)}}];
  const all = shapes(draw(s));
  assert.equal(all.find(shape => shape.role === 'tie').d, arc);
  for (const role of ['fermata-background', 'hairpin-background']) {
    const box = all.find(shape => shape.role === role);
    assert.ok(box.y + box.height < arcTopBetween(arc, box.x, box.x + box.width), `${role} clears the tie where they meet`);
  }
  const box = all.find(shape => shape.role === 'fermata-background');
  const dot = all.find(shape => shape.role === 'fermata-dot');
  assert.ok(dot.y > box.y && dot.y < box.y + box.height);
});

test('chained ties stop short of their shared note so they sit side by side, not staggered (Rutter Gloria mm. 255-261)', () => {
  const s = small([[[4, 58, 'o.']], [[4, 58]], [[4, 58]], [[4, 58]]]);
  s.part.spans = [1, 2, 3].map(i => ({ kind: 'tie', from: `m${i}e1`, to: `m${i + 1}e1` }));
  const arcs = shapes(draw(s, { ...settings, musicMeasuresPerSystem: 4 })).filter(x => x.role === 'tie');
  assert.equal(arcs.length, 3);
  const ends = arcs.map(a => { const n = a.d.match(/-?\d+(?:\.\d+)?/g).map(Number); return { x0: n[0], y0: n[1], x1: Math.max(...n.filter((_, i) => i % 2 === 0)) }; })
    .sort((a, b) => a.x0 - b.x0);
  for (let i = 1; i < ends.length; i++) {
    assert.ok(ends[i].x0 > ends[i - 1].x1, `arc ${i + 1} starts after arc ${i} ends`);
    assert.equal(ends[i].y0, ends[0].y0, 'all on one row');
  }
});

test('a word qualifying a hairpin is italic, centered just above the wedge, and validated (Rutter Gloria m254 "molto")', () => {
  const s = small([[[4, 60, 'De-']], [[4, 58, 'o.']]]);
  s.part.measures[0].directions = [{ kind: 'dynamic', onset: rational(0), text: 'mf' }];
  s.part.measures[1].directions = [{ kind: 'dynamic', onset: rational(0), text: 'ff' }];
  s.part.hairpins = [{ kind: 'crescendo', from: { measure: 1, onset: rational(0) }, to: { measure: 2, onset: rational(0) }, text: 'molto' }];
  assert.doesNotThrow(() => parseScore(structuredClone(s)));
  const all = shapes(draw(s, { ...settings, musicMeasuresPerSystem: 2 }));
  const word = all.find(x => x.role === 'hairpin-text');
  const wedge = all.filter(x => x.role === 'crescendo');
  assert.equal(word.text, 'molto');
  assert.ok(word.italic && !word.bold && word.anchor === 'middle');
  const left = Math.min(...wedge.map(l => l.x1)), right = Math.max(...wedge.map(l => l.x2)), top = Math.min(...wedge.flatMap(l => [l.y1, l.y2]));
  assert.ok(Math.abs(word.x - (left + right) / 2) < 1e-6, 'centered over the wedge');
  assert.ok(word.y + word.size / 2 <= top && word.y + word.size / 2 >= top - 8, 'just above the wedge');
  assert.ok(all.some(x => x.role === 'hairpin-text-background'));
  s.part.hairpins[0].text = ' ';
  assert.throws(() => parseScore(s), /hairpin text/);
});

test('a hairpin between dynamics shares their horizontal row and clears their letters', () => {
  const s = small([[[2, 60, 'a'], [2, 64, 'b']], [[4, 60, 'c']]]);
  for (const [i, text] of ['mp', 'pp'].entries()) s.part.measures[i].directions = [{kind: 'dynamic', onset: rational(0), text}];
  s.part.spans = [{kind:'slur', from:'m1e1', to:'m1e2'}];
  s.part.hairpins = [{kind:'diminuendo', from:{measure:1,onset:rational(0)}, to:{measure:2,onset:rational(0)}}];
  const all = shapes(draw(s));
  const labels = all.filter(shape => shape.role === 'dynamic');
  const boxes = all.filter(shape => shape.role === 'dynamic-background');
  const wedge = all.filter(shape => shape.role === 'diminuendo');
  assert.equal(labels[0].y, labels[1].y);
  assert.equal((wedge[0].y1 + wedge[1].y1) / 2, labels[0].y);
  assert.equal((wedge[0].y2 + wedge[1].y2) / 2, labels[1].y);
  assert.ok(wedge[0].x1 > boxes[0].x + boxes[0].width);
  assert.ok(wedge[0].x2 < boxes[1].x);
});

test('slur endpoints follow ascending and descending pitches with equal clearance', () => {
  for (const pitches of [[60, 64], [64, 60]]) {
    const s = small([[[2, pitches[0], 'a'], [2, pitches[1], 'b']]]);
    s.part.spans = [{kind:'slur',from:'m1e1',to:'m1e2'}];
    const all = shapes(draw(s)), dots = all.filter(isDot);
    const coords = all.find(shape => shape.role === 'slur').d.match(/-?\d+(?:\.\d+)?/g).map(Number);
    assert.equal(dots[0].y - coords[1], dots.at(-1).y - coords[7]);
    assert.equal(dots[0].y - coords[1], settings.capsuleHeight / 2 + 5);
  }
});

test('sloped arcs clear padded capsule edges between their endpoint dots', () => {
  for (const pitches of [[64, 60], [60, 64]]) {
    const s = small([[[3, pitches[0], 'long'], [1, pitches[1], 'end']]]);
    s.part.spans = [{kind:'slur',from:'m1e1',to:'m1e2'}];
    const all = shapes(draw(s)), dots = all.filter(isDot);
    const c = all.find(shape => shape.role === 'slur').d.match(/-?\d+(?:\.\d+)?/g).map(Number);
    const inset = Math.max(settings.capsuleHeight / 2, settings.dotRadius + settings.capsuleEndPadding);
    for (const [x, noteY] of [[dots[2].x + inset, dots[2].y], [dots[3].x - inset, dots[3].y]]) {
      const t = (x - c[0]) / (c[6] - c[0]);
      const curveY = (1-t)**3*c[1] + 3*(1-t)**2*t*c[3] + 3*(1-t)*t*t*c[5] + t**3*c[7];
      assert.ok(curveY < noteY - settings.capsuleHeight / 2 - 3, 'arc clears the capsule edge');
    }
  }
});

test('twelve-beat measures retain numbering and subdivide at six dots', () => {
  const s = small([[[4, 60, 'a']], [[6, 60, 'b']], [[6, 62, 'c']]]);
  s.transcription.beatUnit = rational(1, 8);
  for (const m of s.part.measures.slice(1)) { m.duration = rational(6, 4); m.meter.numerator = 6; }
  const original = JSON.stringify(s);
  const all = shapes(draw(s, {...settings, musicMeasuresPerSystem: 1}));
  const dividers = all.filter(shape => shape.role === 'subdivision-barline');
  assert.deepEqual(dividers.map(shape => shape.measureNumber), [2,3]);
  for (const divider of dividers) {
    const dots = all.filter(shape => shape.role === 'sung-dot' && shape.eventId === `m${divider.measureNumber}e1`);
    assert.equal(dots.length, 12);
    assert.equal(divider.x1, (dots[5].x + dots[6].x) / 2);
    assert.equal(divider.color, '#999999');
    assert.ok(divider.dash, 'the subdivision line is dotted');
  }
  const changes = all.filter(shape => shape.role === 'meter-change-dot');
  assert.equal(changes.length, 1);
  assert.ok(changes.every(dot => dot.x < dividers[0].x1));
  assert.equal(all.find(shape => shape.role === 'meter-change-count').text, '6 ×');
  assert.equal(JSON.stringify(s), original);
});

test('lower divisi arcs sit between capsules and shared lyrics across pages', () => {
  const s = small([[[4, 55, 'one']], [[4, 57, 'two']]]);
  s.part.spans = [{kind:'slur',from:'m1e1',to:'m2e1'}];
  const upper = small([[[4, 64, 'one']], [[4, 65, 'two']]]).part;
  for (const m of upper.measures) for (const e of m.events) e.id = 'upper-' + e.id;
  upper.spans = [{kind:'slur',from:'upper-m1e1',to:'upper-m2e1'}];
  s.part.additionalVoices = [{voice: 2, name:'Upper', measures:upper.measures, spans:upper.spans}];
  const original = JSON.stringify(s);
  const pages = draw(s, {...settings, systems:1, musicMeasuresPerSystem:1});
  assert.equal(pages.length, 2);
  for (const page of pages) {
    const lowArc = page.shapes.find(shape => shape.role === 'slur' && !shape.eventId.startsWith('upper-'));
    const upperArc = page.shapes.find(shape => shape.role === 'slur' && shape.eventId.startsWith('upper-'));
    const ys = arc => arc.d.match(/-?\d+(?:\.\d+)?/g).map(Number).filter((_, i) => i % 2 === 1);
    const lowerDots = page.shapes.filter(shape => shape.role === 'sung-dot' && !shape.eventId.startsWith('upper-'));
    const upperDots = page.shapes.filter(shape => shape.role === 'sung-dot' && shape.eventId.startsWith('upper-'));
    assert.ok(Math.min(...ys(lowArc)) > Math.max(...lowerDots.map(dot => dot.y)) + settings.capsuleHeight/2);
    assert.ok(Math.max(...ys(upperArc)) < Math.min(...upperDots.map(dot => dot.y)) - settings.capsuleHeight/2);
    const lyric = page.shapes.find(shape => shape.role === 'lyric');
    assert.ok(lyric.y - settings.lyricSize/2 > Math.max(...ys(lowArc)));
    assert.equal(page.shapes.filter(shape => shape.role === 'lyric').length, 1);
  }
  assert.equal(JSON.stringify(s), original);
});

test('descending sustained syllables reserve stroke clearance at continuation notes', () => {
  const s = small([[[2, 60, 'of'], [1, 58], [1, 57]]]);
  const all = shapes(draw(s));
  const text = all.find(shape => shape.role === 'lyric');
  const first = all.find(shape => shape.role === 'sung-dot');
  const last = all.filter(shape => shape.role === 'sung-dot').at(-1);
  assert.ok(text.y - settings.lyricSize/2 >= first.y + settings.capsuleHeight/2 + settings.lyricGap - 1e-8);
  assert.ok(text.y + settings.lyricSize*0.45 >= last.y + settings.capsuleHeight/2 + settings.lyricGap - 1e-8);
  assert.ok(text.y < last.y + settings.capsuleHeight/2 + settings.lyricGap + settings.lyricSize/2);
});

test('shared divisi hairpins merge as complete wedges after independent arc clearance', () => {
  const s = small([[[2, 64, 'one'], [2, 65, 'two']]]);
  s.part.spans = [{kind:'slur',from:'m1e1',to:'m1e2'}];
  s.part.hairpins = [{kind:'crescendo',from:{measure:1,onset:rational(0)},to:{measure:1,onset:rational(1)}}];
  const lower = small([[[2, 55, 'one'], [2, 57, 'two']]]).part;
  lower.measures[0].events.forEach(e => { e.id = 'lower-' + e.id; });
  s.part.additionalVoices = [{voice:2,name:'Lower',measures:lower.measures,spans:[],hairpins:structuredClone(s.part.hairpins)}];
  const original = JSON.stringify(s);
  const all = shapes(draw(s));
  const lines = all.filter(shape => shape.role === 'crescendo');
  assert.equal(lines.length, 2);
  const boxes = all.filter(shape => shape.role === 'hairpin-background');
  assert.equal(boxes.length, 1);
  assert.equal((lines[0].y1 + lines[1].y1)/2, boxes[0].y + boxes[0].height/2);
  assert.equal((lines[0].y2 + lines[1].y2)/2, boxes[0].y + boxes[0].height/2);
  assert.equal(JSON.stringify(s), original);
});

test('opening whole-measure rests condense to one dot with a beat count; later rests stay full (Star Carol m1-4)', () => {
  const s = small([[[4, null]], [[4, null]], [[2, 60, 'sing'], [2, 62, 'now']], [[4, null]], [[4, 60, 'end']]]);
  s.transcription.beatUnit = rational(1, 8);
  const all = shapes(draw(s, { ...settings, musicMeasuresPerSystem: 5 }));
  assert.deepEqual(all.filter(x => x.role === 'rest-count').map(x => x.text), ['× 8', '× 8']);
  assert.equal(all.filter(x => x.role === 'capsule-condensed-rest').length, 2);
  for (const id of ['m1e1', 'm2e1']) assert.equal(all.filter(x => x.role === 'rest-dot' && x.eventId === id).length, 1);
  assert.equal(all.filter(x => x.role === 'rest-dot' && x.eventId === 'm4e1').length, 8, 'a whole rest after singing begins keeps every beat');
  // Skip the pitch-index edge; the remaining barlines bound measures 1-5.
  const bars = [...new Set(all.filter(x => x.role === 'barline').map(x => x.x1))].sort((a, b) => a - b).slice(1);
  const widths = bars.slice(1).map((x, i) => x - bars[i]);
  assert.ok(widths[0] < widths[3] / 2, `condensed measure ${widths[0]} is much narrower than a full rest ${widths[3]}`);
});

test('second-system opening marks drop below the pitch-index time signature with white backing (Star Carol m6)', () => {
  const s = small([[[4, 60, 'one']], [[4, 60, 'two']], [[4, 60, 'three']]]);
  s.part.measures[1].directions = [{ kind: 'expression', text: 'lightly', onset: rational(0) }];
  const p = { ...settings, musicMeasuresPerSystem: 1, systemStep: 180 };
  const all = draw(s, p)[0].shapes;
  const meter = all.find(x => x.role === 'beat-example');
  const meterBottom = Math.max(...meter.d.match(/-?\d+(?:\.\d+)?/g).map(Number).filter((_, i) => i % 2 === 1)) + 2;
  const numbers = all.filter(x => x.role === 'measure-number');
  const second = numbers.find(x => x.text === '2');
  for (const mark of [second, all.find(x => x.role === 'expression')]) {
    const top = mark.kind === 'rect' ? mark.y : mark.y - mark.size / 2;
    assert.ok(top >= meterBottom, `${mark.role} clears the time signature`);
  }
  for (const role of ['measure-number-background', 'expression-background']) assert.ok(all.some(x => x.role === role), role);
  const backed = all.filter(x => x.role === 'measure-number-background');
  assert.equal(backed.length, 1, 'only the second system is lowered');
  assert.ok(backed[0].y < second.y && backed[0].y + backed[0].height > second.y, 'backing sits behind the lowered number');
});

test('a second system below a pitch index with a rehearsal letter moves down so its opening marks stay above its top line; the box steps right of a dynamic (Rutter Gloria m227, Tallis m5)', () => {
  const build = (pitch, directions) => {
    const s = small([[[4, 60, 'one']], [[4, pitch, 'two']], [[4, 60, 'three']]]);
    s.part.measures[1].directions = directions;
    return draw(s, { ...settings, musicMeasuresPerSystem: 1 })[0].shapes;
  };
  const staffTop = all => Math.min(...all.filter(x => x.role === 'barline').map(x => Math.min(x.y1, x.y2)).filter(y => y > settings.top + 20));
  const noteTop = all => all.find(x => x.role?.startsWith('sung-dot') && x.eventId === 'm2e1').y - settings.capsuleHeight / 2;
  const all = build(65, [{ kind: 'rehearsal', text: '11', onset: rational(0) }, { kind: 'dynamic', text: 'ff', onset: rational(0) }]);
  const meter = all.find(x => x.role === 'beat-example');
  const meterBottom = Math.max(...meter.d.match(/-?\d+(?:\.\d+)?/g).map(Number).filter((_, i) => i % 2 === 1)) + 2;
  const box = all.find(x => x.role === 'rehearsal-box'), dynamic = all.find(x => x.role === 'dynamic-background');
  const number = all.find(x => x.role === 'measure-number' && x.text === '2');
  assert.ok(box.y >= meterBottom, 'the rehearsal box stays below the time signature');
  // Number and box keep their usual height above the top line, as on the
  // third (ordinary) staff.
  const ordinary = small([[[4, 60, 'one']], [[4, 60, 'two']], [[4, 60, 'three']]]);
  ordinary.part.measures[2].directions = [{ kind: 'rehearsal', text: '11', onset: rational(0) }];
  const third = draw(ordinary, { ...settings, musicMeasuresPerSystem: 1 })[0].shapes;
  const thirdNumber = third.find(x => x.role === 'measure-number' && x.text === '3'), thirdBox = third.find(x => x.role === 'rehearsal-box');
  assert.equal(number.y, staffTop(all) - settings.measureNumberGap, 'the number sits at its usual gap above the top line');
  assert.equal(box.y - number.y, thirdBox.y - thirdNumber.y, 'the box sits at its usual height');
  assert.ok(box.y + box.height <= staffTop(all) && number.y + number.size / 2 <= staffTop(all), 'number and box sit above the top line');
  assert.ok(box.x >= dynamic.x + dynamic.width, 'the box sits beside the dynamic rather than above it');
  for (const [name, bottom] of [['box', box.y + box.height], ['dynamic', dynamic.y + dynamic.height], ['number', number.y + number.size / 2]])
    assert.ok(bottom <= noteTop(all) + 1e-6, `${name} ${bottom} clears the first note ${noteTop(all)}`);
  // Without a rehearsal letter, marks may still be lowered into the staff
  // (Star Carol m6); the staff moves down only if they would cover the note.
  const lightly = [{ kind: 'expression', text: 'lightly', onset: rational(0) }];
  const low = build(57, lightly), high = build(68, lightly);
  assert.equal(staffTop(low), staffTop(build(55, lightly)), 'a low first note leaves the staff where it was');
  assert.ok(staffTop(high) > staffTop(low), 'a high first note moves the staff down');
  const near = build(67, lightly), text = near.find(x => x.role === 'expression');
  assert.ok(text.y + text.size / 2 <= noteTop(near) + 1e-6, 'the lowered text clears the first note');
});

test('page numbers start on page 2: even pages upper right, odd pages upper left', () => {
  const s = small([[[4, 60, 'one']], [[4, 60, 'two']], [[4, 60, 'three']], [[4, 60, 'four']]]);
  const p = { ...settings, systems: 1, musicMeasuresPerSystem: 1, centerTitle: 'Title' };
  const pages = draw(s, p);
  assert.equal(pages.length, 4);
  assert.ok(!pages[0].shapes.some(x => x.role === 'page-number'), 'page 1 is unnumbered');
  for (const [i, page] of pages.slice(1).entries()) {
    const n = i + 2, number = page.shapes.filter(x => x.role === 'page-number');
    assert.equal(number.length, 1);
    assert.equal(number[0].text, String(n));
    if (n % 2 === 0) assert.ok(number[0].anchor === 'end' && number[0].x === p.width - p.margin, `page ${n} upper right`);
    else assert.ok(number[0].anchor === 'start' && number[0].x === p.margin, `page ${n} upper left`);
    assert.ok(number[0].y < p.top - p.measureNumberGap - p.measureNumberSize, 'above the first staff and its measure number');
  }
});

test('unfolded repeats reuse original measure numbers with one prime per later instance (Tallis 14-25, Star Carol 5-23)', () => {
  const s = small([[[4, 60, 'a']], [[4, 62, 'b']], [[4, 62, 'b']], [[4, 62, 'b']], [[4, 64, 'c']]]);
  s.part.measures[2].repeatOf = 2;
  s.part.measures[3].repeatOf = 3;
  for (const m of s.part.measures) m.directions = [{ kind: 'rehearsal', text: 'K', onset: rational(0) }];
  const all = shapes(draw(s, { ...settings, musicMeasuresPerSystem: 1 }));
  assert.deepEqual(all.filter(x => x.role === 'measure-number').map(x => x.text), ['1', '2', "2'", "2''", '3'], 'later measures resume the original numbering');
  assert.deepEqual(all.filter(x => x.role === 'rehearsal').map(x => x.text), ['K', 'K', "K'", "K''", 'K'], 'rehearsal letters take the same primes');
});

test('a system-opening dynamic does not displace the measure number, which paints above it (Star Carol m11)', () => {
  const s = small([[[4, 67, 'a']], [[4, 67, 'b']]]);
  s.part.measures[1].directions = [{ kind: 'dynamic', onset: rational(0), text: 'p' }];
  const p = { ...settings, musicMeasuresPerSystem: 1 };
  const page = draw(s, p)[0];
  const numbers = page.shapes.filter(x => x.role === 'measure-number');
  const second = numbers.find(x => x.text === '2');
  assert.equal(second.x, p.margin + p.measureNumberInset, 'number keeps its usual position');
  const plain = draw(small([[[4, 67, 'a']], [[4, 67, 'b']]]), p)[0].shapes.find(x => x.role === 'measure-number' && x.text === '2');
  assert.equal(second.y, plain.y, 'number is not lifted either');
  const dynamicIndex = Math.max(...page.shapes.flatMap((x, i) => x.role?.startsWith('dynamic') ? [i] : []));
  assert.ok(dynamicIndex >= 0 && page.shapes.indexOf(second) > dynamicIndex, 'number is drawn after the dynamic');
});

test('a dynamic modifier word is bold italic like the letters, just before them, which keep their usual height; at a system start the group sits after the measure number (Rutter Gloria m221)', () => {
  const build = text => {
    const s = small([[[4, 60, 'a']], [[4, 65, 'b']]]);
    s.part.measures[1].directions = [{ kind: 'dynamic', onset: rational(0), text }];
    return draw(s, { ...settings, musicMeasuresPerSystem: 1 })[0].shapes;
  };
  const plain = build('f'), modified = build('più f');
  const letters = modified.find(x => x.role === 'dynamic'), word = modified.find(x => x.role === 'dynamic-modifier');
  assert.equal(letters.text, 'f');
  assert.equal(word.text, 'più');
  assert.ok(word.italic && word.bold && word.size === letters.size, 'the word is the same bold italic as the letters');
  assert.equal(letters.y, plain.find(x => x.role === 'dynamic').y, 'the letters keep their usual height');
  const backing = modified.find(x => x.role === 'dynamic-background');
  assert.equal(backing.width, plain.find(x => x.role === 'dynamic-background').width, 'only the letters size the backing');
  const wordLeft = word.x - measureText('più', word.size, settings.serifFont, 700);
  assert.ok(word.x <= letters.x - measureText('f', letters.size, settings.serifFont, 700) / 2, 'the word ends before the letters begin');
  const number = modified.find(x => x.role === 'measure-number' && x.text === '2');
  assert.ok(wordLeft >= number.x + measureText('2', number.size, settings.serifFont) / 2, 'the word sits after the measure number');
  assert.equal(word.y, letters.y, 'word and letters share a row');
  assert.ok(modified.some(x => x.role === 'dynamic-modifier-background'), 'the word has a white backing');
  assert.equal(build('(f)').find(x => x.role === 'dynamic').text, '(f)', 'a bracketed dynamic is not split');
});

test('expression text moves right of a dynamic it would bump into and paints in front of it (Star Carol 11\')', () => {
  const s = small([[[4, 67, 'a']], [[4, 67, 'b']]]);
  s.part.measures[1].directions = [{ kind: 'dynamic', onset: rational(0), text: 'p' }, { kind: 'expression', text: 'lightly', onset: rational(0) }];
  const page = draw(s, { ...settings, musicMeasuresPerSystem: 2 })[0];
  const text = page.shapes.find(x => x.role === 'expression');
  const backing = page.shapes.find(x => x.role === 'dynamic-background');
  const overlapsVertically = backing.y < text.y + text.size / 2 && backing.y + backing.height > text.y - text.size / 2;
  assert.ok(!overlapsVertically || text.x >= backing.x + backing.width, 'text starts after the dynamic');
  const last = i => Math.max(...page.shapes.flatMap((x, j) => i(x) ? [j] : []));
  assert.ok(page.shapes.indexOf(text) > last(x => x.role?.startsWith('dynamic')), 'text is drawn after the dynamic');
  // Bogoroditse Devo m. 21: "explosivo" beside ff shares its baseline.
  const letters = page.shapes.find(x => x.role === 'dynamic');
  assert.ok(Math.abs((text.y + text.size * 0.35) - (letters.y + letters.size * 0.35)) < 1e-6, 'text shares the dynamic\'s baseline');
});

test('condenseRests: "all" also condenses whole-measure rests after singing begins; partial rests stay full', () => {
  const s = small([[[4, null]], [[2, 60, 'sing'], [2, 62, 'now']], [[4, null]], [[2, null], [2, 60, 'end']]]);
  s.transcription.beatUnit = rational(1, 8);
  const all = shapes(draw(s, { ...settings, musicMeasuresPerSystem: 4, condenseRests: 'all' }));
  assert.deepEqual(all.filter(x => x.role === 'rest-count').map(x => x.eventId), ['m1e1', 'm3e1']);
  assert.equal(all.filter(x => x.role === 'rest-dot' && x.eventId === 'm4e1').length, 4, 'a partial-measure rest keeps every beat');
  const opening = shapes(draw(s, { ...settings, musicMeasuresPerSystem: 4 }));
  assert.deepEqual(opening.filter(x => x.role === 'rest-count').map(x => x.eventId), ['m1e1'], 'default condenses only the opening');
  assert.throws(() => parseLayout({ condenseRests: 'some' }), /condenseRests/);
});

test('the final system takes its measures\' typical widths instead of spanning the page; a hairpin ending there stops at its capsule (No Small Wonder mm47-48)', () => {
  const measure = [[1, 60, 'one'], [1, 62, 'two'], [1, 64, 'three'], [1, 65, 'four']];
  const s = small(Array.from({ length: 9 }, () => measure));
  s.part.measures.at(-1).endBarline = 'end';
  s.part.hairpins = [{ kind: 'diminuendo', from: { measure: 9, onset: rational(1, 2) }, to: { measure: 9, onset: rational(1) } }];
  const all = shapes(draw(s));
  const bars = all.filter(x => x.role === 'barline');
  const rows = [...new Set(bars.map(x => x.y1))].sort((a, b) => a - b);
  const last = rows.at(-1);
  const lastBars = bars.filter(x => x.y1 === last).map(x => x.x1).sort((a, b) => a - b);
  const fullRows = rows.slice(1, -1).map(y => Math.max(...bars.filter(x => x.y1 === y).map(x => x.x1)));
  assert.ok(lastBars.length >= 3, 'final system holds at least two measures');
  assert.ok(lastBars.at(-1) < Math.min(...fullRows) - 50, 'final staff ends well short of the full line');
  const earlierWidths = rows.slice(0, -1).flatMap(y => {
    const xs = [...new Set(bars.filter(x => x.y1 === y).map(x => Math.round(x.x1 * 10) / 10))].sort((a, b) => a - b);
    return xs.slice(1).map((x, i) => x - xs[i]).filter(w => w > 20);
  }).sort((a, b) => a - b);
  const median = earlierWidths[Math.floor(earlierWidths.length / 2)];
  const finalWidth = lastBars.find(x => x > lastBars[0] + 20) - lastBars[0];
  assert.ok(Math.abs(finalWidth - median) < 2, `final measures use the typical width (${finalWidth} vs ${median})`);
  const wedge = all.filter(x => x.role === 'diminuendo');
  const capsuleEnd = Math.max(...all.filter(x => x.role === 'sung-dot' && x.eventId === 'm9e4').map(x => x.x)) + Math.max(settings.capsuleHeight / 2, settings.dotRadius + settings.capsuleEndPadding);
  assert.ok(Math.max(...wedge.map(x => x.x2)) <= capsuleEnd + 1e-6, 'diminuendo stops at the capsule, not the final barline');
});

test('paired hairpins align at the higher position; a hairpin after a new note stays independent (No Small Wonder m48)', () => {
  const s = small([[[1, 55, 'won', 'begin'], [3, 64, 'der', 'end']], [[1, 55, 'low'], [1, 55, 'mid'], [2, 57, 'more']]]);
  s.part.hairpins = [
    { kind: 'crescendo', from: { measure: 1, onset: rational(0) }, to: { measure: 1, onset: rational(1, 4) } },
    { kind: 'diminuendo', from: { measure: 1, onset: rational(1, 4) }, to: { measure: 2, onset: rational(0) } },
    { kind: 'crescendo', from: { measure: 2, onset: rational(1, 2) }, to: { measure: 2, onset: rational(1) } },
  ];
  const all = shapes(draw(s, { ...settings, musicMeasuresPerSystem: 2 }));
  const backs = all.filter(x => x.role === 'hairpin-background').sort((a, b) => a.x - b.x);
  assert.equal(backs.length, 3);
  assert.equal(backs[0].y, backs[1].y, 'the < > pair shares one height');
  assert.ok(backs[1].y + backs[1].height < settings.top + (68 - 64) * settings.semitoneStep - settings.capsuleHeight / 2, 'at the higher position, above the high note');
  assert.ok(backs[2].y > backs[0].y, 'a hairpin after another sung note keeps its own lower position');
  const lines = all.filter(x => x.role === 'crescendo' || x.role === 'diminuendo');
  for (const back of backs) assert.equal(lines.filter(l => l.x1 >= back.x && l.x2 <= back.x + back.width && l.y1 >= back.y && l.y1 <= back.y + back.height).length, 2, 'wedge lines move with their backing');
  const cresc = lines.filter(l => l.role === 'crescendo').sort((a, b) => a.x1 - b.x1).slice(0, 2), dim = lines.filter(l => l.role === 'diminuendo');
  assert.ok(Math.min(...dim.map(l => l.x1)) - Math.max(...cresc.map(l => l.x2)) >= 10 - 1e-6, 'adjoining pair leaves a clear gap');
});

test('a hairpin ending at a dynamic points at it: same vertical center, tip just short of the letters (No Small Wonder m43)', () => {
  const s = small([[[2, 66, 'face'], [2, 59, 'but']]]);
  s.part.measures[0].directions = [{ kind: 'dynamic', onset: rational(1, 2), text: 'mp' }];
  s.part.hairpins = [{ kind: 'diminuendo', from: { measure: 1, onset: rational(0) }, to: { measure: 1, onset: rational(1, 2) } }];
  const all = shapes(draw(s));
  const mark = all.find(x => x.role === 'dynamic'), box = all.find(x => x.role === 'dynamic-background');
  const wedge = all.filter(x => x.role === 'diminuendo');
  const tip = wedge.map(l => l.y2);
  assert.ok(Math.abs((tip[0] + tip[1]) / 2 - mark.y) < 1e-6, 'tip is level with the dynamic');
  assert.ok(Math.max(...wedge.map(l => l.x2)) <= box.x, 'tip stops before the letters');
  assert.ok(box.x - Math.max(...wedge.map(l => l.x2)) <= 5, 'with only a small gap');
});

test('musicMeasuresBelowFit places that many fewer measures on each staff, widening them', () => {
  const measure = [[1, 60, 'one'], [1, 62, 'two'], [1, 64, 'three'], [1, 65, 'four']];
  const s = small(Array.from({ length: 12 }, () => measure));
  const starts = p => shapes(draw(s, p)).filter(x => x.role === 'measure-number').map(x => Number(x.text));
  const greedy = starts(settings), loose = starts({ ...settings, musicMeasuresBelowFit: 1 });
  assert.equal(loose[1] - loose[0], greedy[1] - greedy[0] - 1, 'first staff holds one fewer measure');
  assert.equal(loose[2] - loose[1], greedy[2] - greedy[1] - 1, 'a full later staff also holds one fewer');
  assert.equal(loose.at(-1), 9, 'the final staff, which holds the rest, is not reduced');
  assert.equal(parseLayout({ musicMeasuresBelowFit: 0 }).musicMeasuresBelowFit, 0);
  assert.throws(() => parseLayout({ musicMeasuresBelowFit: -1 }), /musicMeasuresBelowFit/);
  assert.throws(() => parseLayout({ musicMeasuresBelowFit: 1.5 }), /musicMeasuresBelowFit/);
});

test('multiMeasureRests draws a run of condensed rests as one counted bar; a rehearsal mark splits later runs but not the opening tacet (No Small Wonder mm1-18, Rutter Gloria mm1-40)', () => {
  const r = [[4, null]];
  const s = small([r, r, r, r, r, [[2, null], [2, 60, 'sing']], r, r, r, r, r, r, r, [[4, 60, 'end']]]);
  s.part.measures[0].directions = [{ kind: 'expression', onset: rational(0), text: 'first' }];
  s.part.measures[1].directions = [{ kind: 'expression', onset: rational(0), text: 'hidden' }];
  s.part.measures[3].directions = [{ kind: 'rehearsal', onset: rational(0), text: 'A' }];
  s.part.measures[10].directions = [{ kind: 'rehearsal', onset: rational(0), text: 'B' }];
  const p = { ...settings, musicMeasuresPerSystem: 1, condenseRests: 'all', multiMeasureRests: true };
  const all = shapes(draw(s, p));
  assert.deepEqual(all.filter(x => x.role === 'multi-rest-count').map(x => x.text), ['5', '4', '3'], 'mm. 1-5 cross rehearsal A; mm. 7-13 split at rehearsal B');
  assert.deepEqual(all.filter(x => x.role === 'measure-number').map(x => x.text), ['1', '6', '7', '11', '14'], 'numbering resumes after each run');
  assert.deepEqual(all.filter(x => x.role === 'rehearsal').map(x => x.text), ['B'], 'a rehearsal mark inside the opening run is not shown');
  assert.ok(!all.some(x => isDot(x) && x.eventId === 'm1e1'), 'no rest dot on the bar');
  assert.deepEqual(all.filter(x => x.role === 'expression').map(x => x.text), ['first'], 'directions inside the run are not shown');
  assert.equal(shapes(draw(s)).filter(x => x.role?.startsWith('multi-rest')).length, 0, 'off by default');
  assert.throws(() => parseLayout({ multiMeasureRests: 'yes' }), /multiMeasureRests/);
});

test('an opening tempo word is printed above its metronome over the page-1 pitch index (Star Carol "Brightly")', () => {
  const s = small([[[4, 60, 'a']], [[4, 60, 'b']]]);
  const metronome = { unit: rational(1, 2), bpm: 136 };
  s.part.measures[0].directions = [{ kind: 'tempo', onset: rational(0), text: 'Brightly', metronome }];
  const all = draw(s)[0].shapes;
  const word = all.filter(x => x.role === 'tempo');
  assert.equal(word.length, 1, 'not repeated in the measure-1 text row');
  const value = all.find(x => x.role === 'tempo-value');
  assert.ok(word[0].bold && word[0].anchor === 'start');
  assert.ok(word[0].x > settings.margin && word[0].x < settings.margin + settings.guideWidth, 'over the pitch index');
  const dots = all.filter(x => x.role === 'tempo-dot').map(x => x.x);
  const capsuleInset = Math.max(settings.capsuleHeight / 2, settings.dotRadius + settings.capsuleEndPadding);
  assert.ok(Math.abs(word[0].x - (dots[0] - capsuleInset)) < 1e-9, 'left-aligned with the metronome capsule');
  assert.ok(dots[1] - dots[0] < settings.beatSpacing, 'metronome dots are a little closer than beat spacing');
  assert.ok(word[0].y < value.y - 14, 'above the metronome');
  s.part.measures[0].directions = [{ kind: 'tempo', onset: rational(0), text: '', metronome }];
  const plain = draw(s)[0].shapes;
  const staffTop = shapes => Math.min(...shapes.filter(x => x.role === 'barline').map(x => x.y1));
  assert.ok(staffTop(all) > staffTop(plain), 'the opening reserves a row for the word');
  assert.ok(word[0].y - word[0].size / 2 > 0);
});

test('tempo words are bold upright; expressions stay italic (Star Carol "Poco largamente", "rall.", "cresc.")', () => {
  const s = small([[[4, 60, 'a']], [[4, 60, 'b']]]);
  s.part.measures[1].directions = [{ kind: 'expression', onset: rational(0), text: 'cresc.' }, { kind: 'tempo', onset: rational(0), text: 'rall.' }];
  const all = shapes(draw(s, { ...settings, musicMeasuresPerSystem: 2 }));
  const tempo = all.find(x => x.role === 'tempo'), expression = all.find(x => x.role === 'expression');
  assert.ok(tempo.bold && !tempo.italic);
  assert.ok(expression.italic && !expression.bold);
});

test('page 1 lets its opening marks rise into the title area when that fits another staff', () => {
  const measures = Array.from({ length: 30 }, (_, i) => [[4, 60, `w${i}`]]);
  const s = small(measures);
  s.part.measures[0].directions = [{ kind: 'tempo', onset: rational(0), text: 'Brightly', metronome: { unit: rational(1, 2), bpm: 136 } }];
  const titled = { ...settings, centerTitle: 'Title', centerSubtitle: 'Tenor', rightTitle: 'Words and music by\nSomeone', musicMeasuresPerSystem: 1, systemStep: 186 };
  const firstPage = p => draw(s, p)[0].shapes;
  const staves = shapes => shapes.filter(x => x.role === 'measure-number').length;
  const raised = firstPage(titled);
  assert.equal(staves(raised), titled.systems, 'page 1 holds a full page of staves');
  const word = raised.find(x => x.role === 'tempo'), number = raised.find(x => x.role === 'measure-number' && x.text === '1');
  const titleBottom = Math.max(...raised.filter(x => x.kind === 'text' && /Title|Tenor|Someone|Words/.test(x.text)).map(x => x.y + x.size / 2));
  assert.ok(number.y - number.size / 2 > titleBottom, 'the staff and its measure number stay below the titles');
  assert.ok(word.x + 80 < raised.find(x => x.text === 'Title').x - 40, 'the raised marks stay clear of the centered title');
  const withLeft = firstPage({ ...titled, leftTitle: 'Left' });
  assert.equal(staves(withLeft), titled.systems - 1, 'a left title keeps the marks below the title area');
  const unraised = withLeft.find(x => x.role === 'measure-number' && x.text === '1');
  assert.ok(number.y < unraised.y, 'the first staff moved up to make room');
  assert.ok(word.y - word.size / 2 > 0, 'the raised word stays on the page');
});

test('a hairpin ending on the downbeat after a system break stays in its own system and does not claim that downbeat\'s dynamic (Bogoroditse Devo mm. 20-21)', () => {
  const measure = [[1, 60, 'one'], [1, 62, 'two'], [1, 64, 'three'], [1, 65, 'four']];
  const s = small(Array.from({ length: 12 }, () => measure));
  const firstX = id => Math.min(...shapes(draw(s)).filter(x => x.role === 'sung-dot' && x.eventId === id).map(x => x.x));
  const pages = draw(s);
  const pageOf = n => pages.findIndex(page => page.shapes.some(x => x.eventId === `m${n}e1`));
  // Two systems on one page open at the same x: measures a < k.
  let a, k;
  for (let i = 1; i <= 12 && !k; i++) for (let j = i + 2; j <= 12 && !k; j++)
    if (pageOf(i) === pageOf(j) && Math.abs(firstX(`m${i}e1`) - firstX(`m${j}e1`)) < 1e-6 && Math.abs(firstX(`m${j - 1}e1`) - firstX(`m${j}e1`)) > 1) [a, k] = [i, j];
  assert.ok(k, 'fixture has two systems on one page');
  s.part.measures[k - 1].directions = [{ kind: 'dynamic', onset: rational(0), text: 'ff' }];
  s.part.hairpins = [
    { kind: 'crescendo', from: { measure: a, onset: rational(0) }, to: { measure: a, onset: rational(1, 2) } },
    { kind: 'crescendo', from: { measure: k - 1, onset: rational(1, 2) }, to: { measure: k, onset: rational(0) } },
  ];
  const all = shapes(draw(s));
  const ff = all.find(x => x.role === 'dynamic' && x.text === 'ff');
  const dotY = id => all.find(x => x.role === 'sung-dot' && x.eventId === id).y;
  assert.ok(Math.abs(ff.y - dotY(`m${k}e1`)) < 60, 'ff stays above its own note, not in an earlier system');
  const wedges = all.filter(x => x.role === 'crescendo');
  assert.ok(wedges.some(x => Math.abs((x.y1 + x.y2) / 2 - dotY(`m${k - 1}e3`)) < 60 && x.x1 > firstX(`m${k - 1}e1`)),
    'the crescendo before the break is drawn in its own system');
});

test('a dynamic ending a hairpin is not lifted into a rehearsal letter; the letter stays clear and the < > pair aligns (Bogoroditse Devo mm. 8-9)', () => {
  const s = small([[[1, 67, 'a'], [1, 67, 'b'], [2, 67, 'c']], [[4, 60, 'd']], [[4, 60, 'e']]]);
  s.part.measures[1].directions = [{ kind: 'rehearsal', onset: rational(0), text: 'B' }, { kind: 'dynamic', onset: rational(0), text: 'pp' }];
  s.part.hairpins = [{ kind: 'diminuendo', from: { measure: 1, onset: rational(1, 2) }, to: { measure: 2, onset: rational(0) } }];
  s.part.hairpins.unshift({ kind: 'crescendo', from: { measure: 1, onset: rational(0) }, to: { measure: 1, onset: rational(1, 2) } });
  const all = shapes(draw(s));
  const frame = all.find(x => x.role === 'rehearsal-box'), letter = all.find(x => x.role === 'rehearsal');
  const pp = all.find(x => x.role === 'dynamic'), center = role => { const l = all.filter(x => x.role === role); return (l[0].y1 + l[0].y2 + l[1].y1 + l[1].y2) / 4; };
  assert.ok(pp.y > center('diminuendo') + 5, 'blocked by the letter, pp stays just above its own note instead of rising to the tip');
  const level = role => all.filter(x => x.role === role).map(l => (l.y1 + l.y2) / 2);
  assert.ok(Math.abs(Math.max(...level('crescendo')) - Math.max(...level('diminuendo'))) < 1e-6, 'the < > pair shares one height');
  assert.equal(letter.y, frame.y + frame.height / 2, 'the letter moves with its frame');
  for (const o of all.filter(x => ['dynamic-background', 'hairpin-background'].includes(x.role)))
    assert.ok(!(o.x < frame.x + frame.width && o.x + o.width > frame.x && o.y < frame.y + frame.height && o.y + o.height > frame.y), `${o.role} clears the rehearsal box`);
});

test('a slur peaks smoothly over a higher inner note, and a near end stays raised over its note (Bogoroditse Devo m. 4)', () => {
  const s = small([[[1, 60, 'a'], [1, 57], [1, 62], [1, 57]], [[4, 60, 'b']]]);
  s.part.spans = [{ kind: 'slur', from: 'm1e1', to: 'm1e4' }];
  const all = shapes(draw(s));
  const arc = all.find(x => x.role === 'slur');
  const nums = arc.d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  // M x y C c1 c2 apex C c1 c2 end ...: two cubic halves meet at the apex.
  const [apexX, apexY] = [nums[6], nums[7]];
  const peak = all.find(x => isDot(x) && x.eventId === 'm1e3');
  assert.ok(Math.abs(apexX - peak.x) < 1e-6, 'apex is over the highest note');
  assert.ok(Math.abs(nums[5] - apexY) < 1e-6 && Math.abs(nums[9] - apexY) < 1e-6, 'the arc is level (smooth) at the apex');
  const capsuleTop = peak.y - settings.capsuleHeight / 2;
  assert.ok(apexY < capsuleTop && apexY > capsuleTop - 14, `apex sits just above that capsule (${capsuleTop - apexY})`);
  const end = all.find(x => isDot(x) && x.eventId === 'm1e4');
  const [endX, endY] = [nums[12], nums[13]];
  assert.ok(Math.abs(endX - end.x) < 1e-6, 'the arc still ends over its last note');
  assert.ok(endY < end.y - settings.capsuleHeight / 2 - 5 - 1e-6, 'the near end need not drop down to its note');
  assert.ok((endY - apexY) / (endX - apexX) <= 0.12 + 1e-6, 'the end falls gently from the apex');
  for (const dot of all.filter(x => isDot(x) && /^m1e[2-3]$/.test(x.eventId)))
    assert.ok(dot.y - settings.capsuleHeight / 2 > apexY, 'inner dots stay below the arc apex');
});

test('newSystem on a measure starts a new staff there; otherwise measures pack as usual (Rutter Gloria m. 193)', () => {
  const sung = [[4, 60, 'la']];
  const s = small([sung, sung, sung, sung, sung, sung]);
  const numbers = score => shapes(draw(score, { ...settings, musicMeasuresBelowFit: 1 })).filter(x => x.role === 'measure-number').map(x => x.text);
  const before = numbers(s);
  s.part.measures[2].newSystem = true;
  const after = numbers(s);
  assert.deepEqual(before, ['1'], 'without a break all six measures share one staff');
  assert.deepEqual(after, ['1', '3'], 'measure 3 begins the second staff, and musicMeasuresBelowFit does not move it');
  s.part.measures[2].newSystem = 'yes';
  assert.throws(() => draw(s), /newSystem/);
});

test('the last staff before a new section keeps its natural width, like a final staff (Rutter Gloria mm. 261-268 before the Finale)', () => {
  const measure = [[1, 60, 'one'], [1, 62, 'two'], [1, 64, 'three'], [1, 65, 'four']];
  const s = small(Array.from({ length: 12 }, () => measure));
  s.part.measures[8].endBarline = 'end';
  s.part.measures[9].section = 'Finale';
  const bars = shapes(draw(s)).filter(x => x.role === 'barline');
  const rows = [...new Set(bars.map(x => x.y1))].sort((a, b) => a - b);
  const ends = rows.map(y => Math.max(...bars.filter(x => x.y1 === y).map(x => x.x1)));
  const sectionRow = rows.findIndex((y, i) => i > 0 && bars.some(x => x.y1 === y) && ends[i - 1] < Math.max(...ends) - 50);
  assert.ok(sectionRow > 1, 'the staff before the section ends well short of the full line');
  assert.ok(Math.abs(ends[sectionRow - 2] - Math.max(...ends)) < 1, 'earlier staves stay justified');
});

test('a multi-measure rest sits on the A+ row and widens so its rehearsal letter and tempo text end before a dynamic opening the next measure (Rutter Gloria Finale mm. 155-163)', () => {
  const r = [[4, null]], sung = [[4, 60, 'la']];
  const s = small([sung, r, r, r, sung, sung]);
  const p = { ...settings, condenseRests: 'multi', multiMeasureRests: true };
  const plain = shapes(draw(s, p)), bar = plain.find(x => x.role === 'multi-rest-bar');
  const sungY = plain.find(x => isDot(x) && x.eventId === 'm1e1').y;
  assert.ok(Math.abs(bar.y + bar.height / 2 - (sungY + 2 * settings.semitoneStep)) < 1e-6, 'the bar sits on the A+ row, not at the preceding C');
  s.part.measures[1].directions = [{ kind: 'rehearsal', text: '32', onset: rational(0) }, { kind: 'tempo', text: 'Più mosso con brio', onset: rational(0) }];
  s.part.measures[4].directions = [{ kind: 'dynamic', text: 'f', onset: rational(0) }];
  const all = shapes(draw(s, p));
  const tempo = all.find(x => x.role === 'tempo'), dynamic = all.find(x => x.role === 'dynamic-background');
  const tempoEnd = tempo.x + measureText(tempo.text, 14, settings.serifFont, 700);
  assert.ok(tempoEnd < dynamic.x, 'the tempo text ends before the f');
  assert.ok(all.find(x => x.role === 'rehearsal-box').x < tempo.x, 'the letter stays before the text');
});

test('a section starts a new staff under a centered title, restarts measure numbering, and splits multi-measure rests (Rutter Gloria Finale)', () => {
  const r = [[4, null]], sung = [[4, 60, 'la']];
  const s = small([sung, r, r, r, r, r, r, sung]);
  const p = { ...settings, musicMeasuresPerSystem: 8, condenseRests: 'multi', multiMeasureRests: true };
  const plain = structuredClone(s);
  plain.part.measures[4].newSystem = true;
  s.part.measures[4].section = 'Finale';
  s.part.measures[4].sourceNumber = 155;
  const all = shapes(draw(s, p)), broken = shapes(draw(plain, p));
  assert.deepEqual(all.filter(x => x.role === 'measure-number').map(x => x.text), ['1', '155'], 'numbering restarts at the section, without primes');
  assert.deepEqual(all.filter(x => x.role === 'multi-rest-count').map(x => x.text), ['3', '3'], 'rests do not merge across the section');
  const title = all.find(x => x.role === 'section-title');
  assert.equal(title.text, 'Finale');
  assert.equal(title.anchor, 'middle');
  assert.equal(title.x, settings.width / 2);
  assert.ok(title.bold);
  const secondTop = shapes => shapes.filter(x => x.role === 'measure-number')[1].y;
  assert.ok(secondTop(all) > secondTop(broken), 'the titled staff sits lower than a plain break, leaving room for the title');
  assert.ok(title.y < secondTop(all) - 10, 'the title is above the measure number');
  s.part.measures[4].section = 'two\nlines';
  assert.throws(() => draw(s), /section/);
});

test('a lone measure before a forced break is avoided by squeezing the next staff\'s first measure onto the staff before (Rutter Gloria m. 177, so mm. 178-192 share one staff)', () => {
  const measure = [[1, 60], [1, 62], [1, 64], [1, 65]];
  const numbers = brk => {
    const s = small(Array.from({ length: brk + 1 }, () => measure));
    s.part.measures[brk - 1].newSystem = true;
    return shapes(draw(s)).filter(x => x.role === 'measure-number').map(x => x.text);
  };
  assert.deepEqual(numbers(13), ['1', '5', '9', '13'], 'staffs that already end at the break are unchanged');
  assert.deepEqual(numbers(14), ['1', '5', '10', '14'], 'm. 9 joins mm. 5-8 so mm. 10-13 share a staff instead of leaving m. 13 alone');
  const s = small(Array.from({ length: 15 }, () => measure));
  s.part.measures[13].newSystem = true;
  const bars = shapes(draw(s)).filter(x => x.role === 'barline');
  const second = [...new Set(bars.map(x => x.y1))].sort((a, b) => a - b)[1];
  assert.ok(Math.max(...bars.filter(x => x.y1 === second).map(x => x.x1)) <= settings.width - settings.margin + 1, 'the squeezed staff stays within the margins');
});

test('a multi-measure rest counts as a break for the lone-measure rule, so it can begin a staff (Rutter Gloria m. 142 joins mm. 136-141; the 11-bar rest begins a staff)', () => {
  const measure = [[1, 60], [1, 62], [1, 64], [1, 65]], r = [[4, null]];
  const s = small([...Array.from({ length: 13 }, () => measure), r, r, r, measure]);
  const all = shapes(draw(s, { ...settings, condenseRests: 'multi', multiMeasureRests: true }));
  assert.deepEqual(all.filter(x => x.role === 'measure-number').map(x => x.text), ['1', '5', '10', '14'], 'm. 9 joins mm. 5-8, so mm. 10-13 share a staff and the rest at m. 14 begins the next');
});

test('whole-measure rests after a multi-measure rest stay on its A+ row, on its staff only (Rutter Gloria mm. 105-107, 185-192; not mm. 129-130)', () => {
  const r = [[4, null]], sung = [[4, 64, 'la']];
  const u = small([sung, r, r, r, r, sung]);
  u.part.measures[4].directions = [{ kind: 'rehearsal', text: 'B', onset: rational(0) }]; // m. 5 stays a separate rest measure
  const on = { ...settings, condenseRests: 'multi', multiMeasureRests: true, musicMeasuresPerSystem: 8 };
  const all1 = shapes(draw(u, on)), bar = all1.find(x => x.role === 'multi-rest-bar' && x.kind === 'rect');
  assert.ok(Math.abs(all1.find(x => isDot(x) && x.eventId === 'm5e1').y - (bar.y + bar.height / 2)) < 1e-6, 'the rest stays on the multi-measure rest row');
  const broken = structuredClone(u);
  broken.part.measures[4].newSystem = true;
  const all = shapes(draw(broken, on));
  const tops = [...new Set(all.filter(x => x.role === 'barline').map(x => Math.min(x.y1, x.y2)))].sort((a, b) => a - b);
  const rest = all.find(x => isDot(x) && x.eventId === 'm5e1').y, sungDot = all.find(x => isDot(x) && x.eventId === 'm1e1').y;
  assert.ok(Math.abs((rest - tops[1]) - (sungDot - tops[0])) < 1e-6, 'on a new staff it keeps the last sung note\'s row');
});

test('a hairpin rises level with a slightly higher dynamic it leads into, but not with one far above (Rutter Gloria m. 199; Bogoroditse Devo m. 12)', () => {
  // The dynamic is raised by a slur ending on its note, over inner notes.
  const run = (inner, kind) => {
    const s = small([[[1, 60, 'am'], [1, inner], [1, inner], [1, 60]], [[3, 60], [1, null]]]);
    s.part.spans = [{ kind, from: kind === 'tie' ? 'm1e4' : 'm1e1', to: 'm2e1' }];
    s.part.hairpins = [{ kind: 'diminuendo', from: { measure: 1, onset: rational(3, 4) }, to: { measure: 2, onset: rational(0) } }];
    s.part.measures[1].directions = [{ kind: 'dynamic', text: 'mp', onset: rational(0) }];
    const all = shapes(draw(s));
    const wedge = all.filter(x => x.role === 'diminuendo'), mp = all.find(x => x.role === 'dynamic');
    return { center: (Math.min(...wedge.map(l => Math.min(l.y1, l.y2))) + Math.max(...wedge.map(l => Math.max(l.y1, l.y2)))) / 2, mp: mp.y };
  };
  const near = run(64, 'slur');
  assert.ok(Math.abs(near.center - near.mp) < 1e-6, 'a dynamic raised a little by the slur: the hairpin comes level with it');
  const far = run(68, 'slur');
  assert.ok(far.center > far.mp + 12, 'a dynamic raised far over the slur: the hairpin stays low');
});

test('a page before the last with fewer than `systems` staves spreads them evenly, even with four staves (Rutter Gloria pages 1-3)', () => {
  const s = small(Array.from({ length: 6 }, () => [[4, 60, 'la']]));
  const pages = draw(s, { ...settings, musicMeasuresPerSystem: 1, systemStep: 230 });
  const tops = page => [...new Set(page.shapes.filter(x => x.role === 'barline').map(x => Math.min(x.y1, x.y2)))].sort((a, b) => a - b);
  const first = tops(pages[0]), last = tops(pages.at(-1));
  assert.equal(first.length, 4, 'four staves fit on page 1 of a five-staff layout');
  const gaps = first.slice(1).map((y, i) => y - first[i]);
  assert.ok(gaps.every(g => Math.abs(g - gaps[0]) < 1e-6) && gaps[0] > 230, 'page 1 spreads its staves evenly');
  assert.equal(first[0], settings.top, 'the first staff stays in place');
  assert.equal(last[1] - last[0], 230, 'the last page keeps its normal spacing');
});

test('condenseRests "multi" draws lone and paired rest measures in full; only runs of three or more combine (Rutter Gloria)', () => {
  const r = [[4, null]], sung = [[4, 60, 'la']];
  const s = small([r, r, sung, r, sung, r, r, r, sung]);
  const p = { ...settings, musicMeasuresPerSystem: 3, condenseRests: 'multi', multiMeasureRests: true };
  const all = shapes(draw(s, p));
  assert.equal(all.filter(x => x.role === 'rest-count').length, 0, 'no "× n" counts');
  assert.deepEqual(all.filter(x => x.role === 'multi-rest-count').map(x => x.text), ['3'], 'mm. 6-8 form one multi-measure rest after singing begins');
  for (const id of ['m1e1', 'm2e1', 'm4e1']) assert.equal(all.filter(x => isDot(x) && x.eventId === id).length, 4, `${id} keeps all four rest dots`);
  assert.equal(parseLayout({ condenseRests: 'multi' }).condenseRests, 'multi');
  assert.throws(() => parseLayout({ condenseRests: 'some' }), /opening, all, or multi/);
});

test('an accent draws ">" just above its note\'s capsule, over its first dot, below a dynamic on that note (Rutter Gloria m. 219)', () => {
  const s = small([[[2, 60, 'Glo'], [2, 62, 'ri']], [[4, 62, 'a']]]);
  s.part.measures[0].events[0].accent = true;
  s.part.measures[0].events[1].accent = true;
  s.part.measures[0].directions = [{ kind: 'dynamic', onset: rational(0), text: 'f' }];
  const plain = structuredClone(s);
  delete plain.part.measures[0].events[0].accent; delete plain.part.measures[0].events[1].accent;
  const all = shapes(draw(s)), before = shapes(draw(plain));
  const accents = all.filter(x => x.role === 'accent');
  assert.equal(accents.length, 2);
  const numbers = d => d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  for (const [i, accent] of accents.entries()) {
    const id = s.part.measures[0].events[i].id;
    const dot = all.find(x => isDot(x) && x.eventId === id);
    const xs = numbers(accent.d).filter((_, k) => k % 2 === 0), ys = numbers(accent.d).filter((_, k) => k % 2 === 1);
    assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - dot.x) < 1, 'centered over the first dot');
    const capsuleTop = dot.y - settings.capsuleHeight / 2;
    assert.ok(Math.max(...ys) < capsuleTop && Math.max(...ys) > capsuleTop - 6, 'just above the capsule');
  }
  const fY = shapes => shapes.find(x => x.role === 'dynamic').y;
  assert.ok(fY(all) < fY(before) - 6, 'the dynamic on an accented note moves up above the accent');
  s.part.measures[1].events[0].accent = 'yes';
  assert.throws(() => draw(s), /accent must be a boolean/);
});

test('a staccato draws a small dot just above its note\'s capsule, centered over its dots, under any accent and below a dynamic (Go Where I Send Thee m. 35)', () => {
  const s = small([[[2, 60, 'the'], [2, 62, 'door']], [[4, 62, 'a']]]);
  s.part.measures[0].events[0].staccato = true;
  s.part.measures[0].events[1].staccato = true;
  s.part.measures[0].events[1].accent = true;
  s.part.measures[0].directions = [{ kind: 'dynamic', onset: rational(0), text: 'f' }];
  const plain = structuredClone(s);
  for (const e of plain.part.measures[0].events) { delete e.staccato; delete e.accent; }
  const all = shapes(draw(s)), before = shapes(draw(plain));
  const marks = all.filter(x => x.role === 'staccato');
  assert.equal(marks.length, 2);
  for (const [i, mark] of marks.entries()) {
    const id = s.part.measures[0].events[i].id;
    const dots = all.filter(x => isDot(x) && x.eventId === id), dot = dots[0];
    assert.equal(dots.length, 2);
    assert.ok(Math.abs(mark.x - (dots[0].x + dots[1].x) / 2) < 1e-6, 'centered halfway between the note\'s two dots');
    assert.ok(mark.rx < settings.dotRadius, 'smaller than a sung dot');
    const capsuleTop = dot.y - settings.capsuleHeight / 2;
    assert.ok(mark.y + mark.rx < capsuleTop && mark.y > capsuleTop - 10, 'just above the capsule');
  }
  const numbers = d => d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  const accent = all.find(x => x.role === 'accent');
  assert.ok(Math.max(...numbers(accent.d).filter((_, k) => k % 2 === 1)) < marks[1].y - marks[1].rx, 'an accent on the same note sits above the staccato');
  const fY = shapes => shapes.find(x => x.role === 'dynamic').y;
  assert.ok(fY(all) < fY(before) - 4, 'the dynamic on a staccato note moves up above the dot');
  s.part.measures[1].events[0].staccato = 'yes';
  assert.throws(() => draw(s), /staccato must be a boolean/);
});

test('a same-pitch syllable of one word starting a new four-beat group gets a white divider (Star Carol mm. 67, 70 "Ma-ry")', () => {
  const eight = events => { const s = small([events]); Object.assign(s.part.measures[0], { meter: { numerator: 8, denominator: 4 }, duration: rational(2) }); return s; };
  const dividers = s => shapes(draw(s)).filter(x => x.role === 'syllable-divider');
  const half = dividers(eight([[4, 62, 'Ma', 'begin'], [4, 62, 'ry', 'end']]));
  assert.equal(half.length, 1);
  assert.equal(half[0].color, '#ffffff');
  assert.equal(dividers(eight([[3, 62, 'Ma', 'begin'], [5, 62, 'ry', 'end']])).length, 0, 'off the group boundary: no divider');
  assert.equal(dividers(eight([[4, 62, 'Ma'], [4, 62, 'ry']])).length, 0, 'separate words keep the gray word divider');
});

test('a slur enclosing a tie and sharing an end note replaces the tie arc (Star Carol m. 70 "Ma-ry!" into m. 71)', () => {
  const s = small([[[2, 62, 'Ma', 'begin'], [2, 62, 'ry', 'end']], [[1, 62], [3, null]]]);
  s.part.spans = [{ kind: 'tie', from: 'm1e2', to: 'm2e1' }, { kind: 'slur', from: 'm1e1', to: 'm2e1' }];
  const all = shapes(draw(s));
  assert.equal(all.filter(x => x.role === 'slur').length, 1);
  assert.equal(all.filter(x => x.role === 'tie').length, 0);
  // Star Carol m. 6': the slur starts on the tied "glo" and runs on to "ry".
  s.part.spans = [{ kind: 'tie', from: 'm1e1', to: 'm1e2' }, { kind: 'slur', from: 'm1e1', to: 'm2e1' }];
  s.part.measures[0].events[1].lyrics = [];
  const start = shapes(draw(s));
  assert.equal(start.filter(x => x.role === 'tie').length, 0, 'a slur sharing the first note also covers the tie');
});

test('expression text stays clear of a dynamic that moved off the measure number (Go Where I Send Thee m. 75 "sub. p", "cresc.")', () => {
  const s = small([[[4, 63, 'Born'], [4, 64, 'in']]]);
  Object.assign(s.part.measures[0], { meter: { numerator: 8, denominator: 4 }, duration: rational(2) });
  s.part.measures[0].directions = [{ kind: 'dynamic', onset: rational(0), text: 'sub. p' }, { kind: 'expression', onset: rational(1), text: 'cresc.' }];
  const all = shapes(draw(s));
  const box = t => { const w = measureText(t.text, t.size, t.fontFamily, t.bold ? 700 : 400), left = t.anchor === 'start' ? t.x : t.x - w / 2; return { left, right: left + w, top: t.y - t.size / 2, bottom: t.y + t.size / 2 }; };
  const dynamic = box(all.find(x => x.role === 'dynamic')), text = box(all.find(x => x.role === 'expression'));
  assert.ok(!(text.left < dynamic.right && text.right > dynamic.left && text.top < dynamic.bottom && text.bottom > dynamic.top), 'cresc. does not overlap sub. p');
});

test('a dynamic\'s modifier word rises with its letters above an arc ending beneath it (Go Where I Send Thee m. 75 "sub. p" after the m. 74 slur)', () => {
  const s = small([[[2, 62, 'Born'], [2, 64, 'Born']], [[4, 60, 'Born']]]);
  s.part.spans = [{ kind: 'slur', from: 'm1e1', to: 'm1e2' }];
  s.part.measures[1].directions = [{ kind: 'dynamic', onset: rational(0), text: 'sub. p' }];
  const all = shapes(draw(s, { ...settings, measureStartPadding: 6, measureEndPadding: 6, capsuleEndPadding: 7, beatSpacing: 11 }));
  const letters = all.find(x => x.role === 'dynamic'), word = all.find(x => x.role === 'dynamic-modifier');
  const backing = all.find(x => x.role === 'dynamic-modifier-background'), slur = all.find(x => x.role === 'slur');
  assert.equal(word.y, letters.y, 'the word stays level with its letters');
  const points = slur.d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  const coords = []; for (let i = 0; i + 1 < points.length; i += 2) coords.push([points[i], points[i + 1]]);
  const end = coords.reduce((a, b) => b[0] > a[0] ? b : a);
  assert.ok(end[0] > backing.x, 'the word reaches back over the arc\'s end');
  assert.ok(backing.y + backing.height <= end[1], 'and sits above it');
});

test('a sung note held across a four-beat group gets a white divider there, except in compound meters (Go Where I Send Thee mm. 42, 50 "door!")', () => {
  const eight = (numerator, denominator) => { const s = small([[[8, 62, 'door']]]); Object.assign(s.part.measures[0], { meter: { numerator, denominator }, duration: rational(2) }); return s; };
  const all = shapes(draw(eight(8, 4)));
  const dividers = all.filter(x => x.role === 'sustain-divider');
  assert.equal(dividers.length, 1);
  const dots = all.filter(x => isDot(x) && x.eventId === 'm1e1').sort((a, b) => a.x - b.x);
  assert.equal(dots.length, 8);
  assert.ok(Math.abs(dividers[0].x1 - (dots[3].x + dots[4].x) / 2) < 1e-6, 'between the fourth and fifth dots');
  assert.equal(dividers[0].color, '#ffffff');
  const compound = small([[[6, 62, 'door']]]);
  Object.assign(compound.part.measures[0], { meter: { numerator: 12, denominator: 8 }, duration: rational(3, 2) });
  compound.transcription.beatUnit = rational(1, 8);
  assert.equal(shapes(draw(compound)).filter(x => x.role === 'sustain-divider').length, 0, '12/8 groups its beats in threes: no four-beat dividers');
});

test('a tenuto draws a short line just above its note\'s capsule, centered over its dots, over any staccato and below a dynamic (Go Where I Send Thee m. 48 "don\'t")', () => {
  const s = small([[[2, 60, 'Why'], [2, 62, 'don\'t']], [[4, 62, 'a']]]);
  s.part.measures[0].events[1].tenuto = true;
  s.part.measures[0].directions = [{ kind: 'dynamic', onset: rational(1, 2), text: 'f' }];
  const plain = structuredClone(s);
  delete plain.part.measures[0].events[1].tenuto;
  const all = shapes(draw(s)), before = shapes(draw(plain));
  const mark = all.find(x => x.role === 'tenuto');
  const dots = all.filter(x => isDot(x) && x.eventId === 'm1e2');
  assert.equal(dots.length, 2);
  assert.ok(Math.abs(mark.x + mark.width / 2 - (dots[0].x + dots[1].x) / 2) < 1e-6, 'centered over the note\'s dots');
  assert.ok(mark.width > mark.height * 4, 'a horizontal line');
  const capsuleTop = dots[0].y - settings.capsuleHeight / 2;
  assert.ok(mark.y + mark.height < capsuleTop && mark.y > capsuleTop - 9, 'just above the capsule');
  const dotted = structuredClone(plain); dotted.part.measures[0].events[1].staccato = true;
  const staccato = shapes(draw(dotted)).find(x => x.role === 'staccato');
  assert.ok(Math.abs(mark.y + mark.height / 2 - staccato.y) < 1e-6, 'centered as high as a staccato dot');
  const fY = shapes => shapes.find(x => x.role === 'dynamic').y;
  assert.ok(fY(all) < fY(before) - 4, 'the dynamic rises above the tenuto');
  s.part.measures[0].events[1].staccato = true;
  const both = shapes(draw(s));
  assert.ok(both.find(x => x.role === 'tenuto').y + 1.8 < both.find(x => x.role === 'staccato').y - both.find(x => x.role === 'staccato').rx, 'a tenuto sits above a staccato dot');
  s.part.measures[1].events[0].tenuto = 'yes';
  assert.throws(() => draw(s), /tenuto must be a boolean/);
});

test('an unstress mark draws a small cup above its note, centered over its dots, above a tenuto and below a dynamic (Rutter Gloria m. 77 "tis.")', () => {
  const s = small([[[2, 57, 'ta', 'begin'], [2, 57, 'tis.', 'end']], [[4, 62, 'a']]]);
  s.part.measures[0].events[1].unstress = true;
  s.part.measures[0].directions = [{ kind: 'dynamic', onset: rational(1, 2), text: 'p' }];
  const plain = structuredClone(s);
  delete plain.part.measures[0].events[1].unstress;
  const all = shapes(draw(s)), before = shapes(draw(plain));
  const mark = all.find(x => x.role === 'unstress');
  const xs = mark.d.match(/-?[\d.]+/g).map(Number).filter((_, i) => i % 2 === 0);
  const ys = mark.d.match(/-?[\d.]+/g).map(Number).filter((_, i) => i % 2 === 1);
  const dots = all.filter(x => isDot(x) && x.eventId === 'm1e2');
  assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - (dots[0].x + dots.at(-1).x) / 2) < 0.05, 'centered over the note\'s dots');
  const capsuleTop = dots[0].y - settings.capsuleHeight / 2;
  assert.ok(Math.max(...ys) < capsuleTop && Math.max(...ys) > capsuleTop - 6, 'just above the capsule');
  assert.ok(ys[0] < ys[6], 'open at the top: its ends are higher than its middle');
  const fY = shapes => shapes.find(x => x.role === 'dynamic').y;
  assert.ok(fY(all) < fY(before) - 4, 'the dynamic rises above it');
  s.part.measures[0].events[1].tenuto = true;
  const both = shapes(draw(s)), tenuto = both.find(x => x.role === 'tenuto');
  const ys2 = both.find(x => x.role === 'unstress').d.match(/-?[\d.]+/g).map(Number).filter((_, i) => i % 2 === 1);
  assert.ok(Math.max(...ys2) < tenuto.y, 'the cup sits above a tenuto');
  s.part.measures[1].events[0].unstress = 'yes';
  assert.throws(() => draw(s), /unstress must be a boolean/);
});

test('a fall draws a wavy line descending beneath its capsule across the note, and its lyric moves down to clear it (Go Where I Send Thee m. 51 "I")', () => {
  const s = small([[[3, 62, 'I'], [1, 60, 'shall']]]);
  s.part.measures[0].events[0].fall = true;
  const plain = structuredClone(s); delete plain.part.measures[0].events[0].fall;
  const all = shapes(draw(s)), before = shapes(draw(plain));
  const fall = all.find(x => x.role === 'fall');
  const dots = all.filter(x => isDot(x) && x.eventId === 'm1e1').sort((a, b) => a.x - b.x);
  const points = fall.d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  const xs = points.filter((_, i) => i % 2 === 0), ys = points.filter((_, i) => i % 2 === 1);
  assert.ok(Math.min(...xs) <= dots[0].x && Math.max(...xs) >= dots.at(-1).x, 'spans the note from its first dot to its last');
  const capsuleBottom = dots[0].y + settings.capsuleHeight / 2;
  assert.ok(Math.min(...ys) > capsuleBottom, 'beneath the capsule');
  const leftY = ys[xs.indexOf(Math.min(...xs))], rightY = ys[xs.indexOf(Math.max(...xs))];
  assert.ok(rightY > leftY + 8, 'descending');
  const lyric = shapes => shapes.find(x => x.role === 'lyric' && x.text === 'I');
  assert.ok(lyric(all).y > lyric(before).y, 'the lyric moves down');
  assert.ok(lyric(all).y - settings.lyricSize / 2 > Math.max(...ys), 'and clears the wavy line');
  s.part.measures[0].events[1].fall = 'yes';
  assert.throws(() => draw(s), /fall must be a boolean/);
});
