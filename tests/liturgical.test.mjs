import test from 'node:test';
import assert from 'node:assert/strict';
import { easter, expandDateTokens, liturgicalDate, romanNumeral } from '../dist/liturgical.js';
import { parseLayout } from '../dist/settings.js';

const phrase = iso => { const [y, m, d] = iso.split('-').map(Number); return liturgicalDate(y, m, d).replace('\n', ' / '); };

test('1928 Prayer Book seasons: -tide names, the book\'s Sunday names, and weeks starting on Sunday', () => {
  for (const [iso, expected] of [
    // Former example-cover dates, now in 1928 terms (the Nth Sunday after Trinity is the (N+1)th after Pentecost).
    ['2023-11-16', 'on the Thursday / in the Twenty-Third Week of Trinitytide'],
    ['2023-11-28', 'on the Tuesday / in the Last Week of Trinitytide'],
    ['2024-02-06', 'on the Tuesday / in the Week of Sexagesima'],         // Easter 2024: 31 March; Sexagesima 4 February
    ['2025-02-10', 'on the Monday / in the Fifth Week of Epiphanytide'],
    ['2025-03-10', 'on the Monday / in the First Week of Lent'],
    ['2023-02-22', 'on the first day of Lent'],
    // Trinitytide into Advent (Advent Sunday is the nearest Sunday to St. Andrew, 30 Nov).
    ['2026-11-21', 'on the Saturday / in the Twenty-Fourth Week of Trinitytide'],
    ['2026-11-22', 'on the Sunday next before Advent'],
    ['2026-11-28', 'on the Saturday / in the Last Week of Trinitytide'],
    ['2026-11-29', 'on the First Sunday in Advent'],
    ['2026-12-17', 'on the Thursday / in the Third Week of Advent'],
    // Christmastide and Epiphanytide.
    ['2026-12-24', 'on Christmas Eve'], ['2026-12-25', 'on Christmas Day'], ['2026-12-31', 'on the Seventh Day of Christmas'], ['2027-01-05', 'on the Twelfth Day of Christmas'],
    ['2026-01-06', 'on the Feast of the Epiphany'], ['2026-01-08', 'on the Thursday after the Epiphany'],
    ['2026-01-11', 'on the First Sunday after the Epiphany'], ['2026-01-20', 'on the Tuesday / in the Second Week of Epiphanytide'],
    // Pre-Lent, Lent, Passiontide (Easter 2026: 5 April).
    ['2026-02-01', 'on Septuagesima Sunday'], ['2026-02-10', 'on the Tuesday / in the Week of Sexagesima'], ['2026-02-15', 'on Quinquagesima Sunday'],
    ['2026-02-19', 'on the Thursday after Ash Wednesday'], ['2026-02-22', 'on the First Sunday in Lent'], ['2026-03-18', 'on the Wednesday / in the Fourth Week of Lent'],
    ['2026-03-22', 'on Passion Sunday'], ['2026-03-25', 'on the Wednesday / in the First Week of Passiontide'],
    ['2026-03-29', 'on Palm Sunday'], ['2026-03-30', 'on the Monday before Easter'], ['2026-04-02', 'on Maundy Thursday'], ['2026-04-03', 'on Good Friday'], ['2026-04-04', 'on Easter Even'],
    // Eastertide, Ascensiontide, Whitsuntide, Trinitytide.
    ['2026-04-05', 'on Easter Day'], ['2026-04-07', 'on the Tuesday in Easter Week'], ['2026-04-12', 'on the First Sunday after Easter'],
    ['2026-04-14', 'on the Tuesday / in the First Week of Eastertide'], ['2026-05-10', 'on Rogation Sunday'], ['2026-05-12', 'on the Tuesday / in the Fifth Week of Eastertide'],
    ['2026-05-14', 'on Ascension Day'], ['2026-05-16', 'on the Saturday after Ascension Day'], ['2026-05-17', 'on the Sunday after Ascension Day'], ['2026-05-19', 'on the Tuesday / in Ascensiontide'],
    ['2026-05-24', 'on Whitsunday'], ['2026-05-26', 'on the Tuesday in Whitsun Week'],
    ['2026-05-31', 'on Trinity Sunday'], ['2026-06-02', 'on the Tuesday / in the Week of Trinity Sunday'],
    ['2026-06-07', 'on the First Sunday after Trinity'], ['2026-06-09', 'on the Tuesday / in the First Week of Trinitytide'],
  ]) assert.equal(phrase(iso), expected, iso);
  assert.deepEqual([2024, 2025, 2026, 2038].map(y => new Date(easter(y)).toISOString().slice(0, 10)), ['2024-03-31', '2025-04-20', '2026-04-05', '2038-04-25']);
});

test('cover text expands {year} in Roman numerals and {date} for "today" or a fixed date', () => {
  assert.equal(romanNumeral(2026), 'MMXXVI');
  assert.equal(expandDateTokens('Lord *{year}* {date}', '2023-11-16'), 'Lord *MMXXIII* on the Thursday\nin the Twenty-Third Week of Trinitytide');
  assert.equal(expandDateTokens('{year} {date}', 'today', new Date(2026, 10, 21)), 'MMXXVI on the Saturday\nin the Twenty-Fourth Week of Trinitytide');
  assert.equal(parseLayout({}).cover.date, 'today');
  assert.equal(parseLayout({ cover: { date: '2024-02-29' } }).cover.date, '2024-02-29');
  for (const bad of ['2023-02-29', '2023-13-01', 'yesterday', 20231116]) assert.throws(() => parseLayout({ cover: { date: bad } }), undefined, String(bad));
});
