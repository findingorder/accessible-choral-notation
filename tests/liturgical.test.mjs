import test from 'node:test';
import assert from 'node:assert/strict';
import { easter, expandDateTokens, liturgicalDate, romanNumeral } from '../dist/liturgical.js';
import { parseLayout } from '../dist/settings.js';

const phrase = iso => { const [y, m, d] = iso.split('-').map(Number); return liturgicalDate(y, m, d).replace('\n', ' / '); };

test('dates on the example covers are reproduced from their save dates', () => {
  for (const [iso, expected] of [
    ['2023-11-16', 'on the Thursday / in the Twenty-Fourth Week after Pentecost'], // Magnificat
    ['2023-11-21', 'on the Tuesday / in the Twenty-Fifth Week after Pentecost'],  // Tomorrow Shall Be My Dancing Day
    ['2023-11-28', 'on the Tuesday / in the Last Week after Pentecost'],          // El Cielo Canta Alegría
    ['2023-09-09', 'on the Saturday / in the Fourteenth Week after Pentecost'],   // Bainton
    ['2024-02-06', 'on the Tuesday / in the Fifth Week after Epiphany'],          // Byrd
    ['2025-02-10', 'on the Monday / in the Fifth Week after Epiphany'],           // Wayfaring Stranger
    ['2025-02-20', 'on the Thursday / in the Sixth Week after Epiphany'],         // With a Voice of Singing
    ['2025-03-10', 'on the Monday / in the First Week of Lent'],                  // Antiphon
    ['2023-02-22', 'on the first day of Lent'],                                   // Messiah (Ash Wednesday)
  ]) assert.equal(phrase(iso), expected, iso);
});

test('provisional names for other seasons, Sundays, and feasts', () => {
  for (const [iso, expected] of [
    ['2026-11-21', 'on the Saturday / in the Twenty-Fifth Week after Pentecost'],
    ['2026-11-22', 'on the Last Sunday after Pentecost'],
    ['2026-11-29', 'on the First Sunday of Advent'],
    ['2026-12-17', 'on the Thursday / in the Third Week of Advent'],
    ['2026-12-24', 'on Christmas Eve'], ['2026-12-25', 'on Christmas Day'], ['2026-12-31', 'on the Seventh Day of Christmas'], ['2027-01-05', 'on the Twelfth Day of Christmas'],
    ['2026-01-06', 'on the Feast of the Epiphany'], ['2026-01-08', 'on the Thursday after Epiphany'], ['2026-02-15', 'on the Last Sunday after Epiphany'],
    ['2026-02-19', 'on the Thursday after Ash Wednesday'], ['2026-03-29', 'on Palm Sunday'], ['2026-04-02', 'on Maundy Thursday'], ['2026-04-03', 'on Good Friday'],
    ['2026-04-05', 'on Easter Day'], ['2026-04-07', 'on the Tuesday in Easter Week'], ['2026-04-14', 'on the Tuesday / in the Second Week of Easter'],
    ['2026-05-14', 'on Ascension Day'], ['2026-05-24', 'on the Day of Pentecost'], ['2026-05-31', 'on Trinity Sunday'], ['2026-06-02', 'on the Tuesday / in the First Week after Pentecost'],
  ]) assert.equal(phrase(iso), expected, iso);
  assert.deepEqual([2024, 2025, 2026, 2038].map(y => new Date(easter(y)).toISOString().slice(0, 10)), ['2024-03-31', '2025-04-20', '2026-04-05', '2038-04-25']);
});

test('cover text expands {year} in Roman numerals and {date} for "today" or a fixed date', () => {
  assert.equal(romanNumeral(2026), 'MMXXVI');
  assert.equal(expandDateTokens('Lord *{year}* {date}', '2023-11-16'), 'Lord *MMXXIII* on the Thursday\nin the Twenty-Fourth Week after Pentecost');
  assert.equal(expandDateTokens('{year} {date}', 'today', new Date(2026, 10, 21)), 'MMXXVI on the Saturday\nin the Twenty-Fifth Week after Pentecost');
  assert.equal(parseLayout({}).cover.date, 'today');
  assert.equal(parseLayout({ cover: { date: '2024-02-29' } }).cover.date, '2024-02-29');
  for (const bad of ['2023-02-29', '2023-13-01', 'yesterday', 20231116]) assert.throws(() => parseLayout({ cover: { date: bad } }), undefined, String(bad));
});
