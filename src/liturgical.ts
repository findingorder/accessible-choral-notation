// Liturgical date phrases for covers, after the seasons of the 1928 (American)
// Book of Common Prayer, whose Collects are grouped under ADVENT SEASON,
// CHRISTMASTIDE, EPIPHANY SEASON, PRE-LENTEN SEASON, LENTEN SEASON, PASSIONTIDE,
// EASTERTIDE, ASCENSIONTIDE, WHITSUNTIDE, and TRINITY SEASON. Seasons are named
// with "-tide" (Epiphanytide, Trinitytide), except Advent, Pre-Lent, and Lent.
// Sundays take the book's names ("the Twenty-Fourth Sunday after Trinity",
// "Septuagesima Sunday", "the Sunday next before Advent"). A week starts on
// Sunday: "the Fifth Week of Epiphanytide" begins on the Fifth Sunday after the
// Epiphany. The final week before Advent is "the Last Week of Trinitytide".
// Full rules and sources: docs/LITURGICAL-DATES.md.

const day = 86_400_000;
const utc = (y: number, m: number, d: number): number => Date.UTC(y, m - 1, d);
const days = (a: number, b: number): number => Math.round((b - a) / day);
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const units = ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth',
  'Eleventh', 'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth', 'Sixteenth', 'Seventeenth', 'Eighteenth', 'Nineteenth'];
const ordinal = (n: number): string => n < 20 ? units[n] : n === 20 ? 'Twentieth' : n < 30 ? `Twenty-${units[n - 20]}` : n === 30 ? 'Thirtieth' : `Thirty-${units[n - 30]}`;

/** Gregorian Easter Day (anonymous Gregorian algorithm), as a UTC timestamp. */
export function easter(year: number): number {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), date = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(year, month, date);
}

/** First Sunday of Advent: the fourth Sunday before Christmas (27 Nov – 3 Dec). */
const advent = (year: number): number => { const eve = utc(year, 12, 24); return eve - (new Date(eve).getUTCDay() + 21) * day; };

export function romanNumeral(n: number): string {
  const table: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [value, symbol] of table) while (n >= value) { out += symbol; n -= value; }
  return out;
}

/**
 * "on the Saturday\nin the Last Week of Trinitytide", "on the Fifth Sunday after
 * the Epiphany", "on Septuagesima Sunday", ... The line break, when present,
 * separates the day from its week, as on the example covers.
 */
export function liturgicalDate(year: number, month: number, date: number): string {
  const t = utc(year, month, date), weekday = new Date(t).getUTCDay(), name = weekdays[weekday];
  const e = easter(year), adventStart = advent(year);
  const after = (n: number): number => e + n * day;
  const sundaysSince = (start: number): number => Math.floor(days(start, t) / 7);
  const weekOf = (week: string): string => `on the ${name}\nin ${week}`;
  // Advent Sunday is the nearest Sunday to St. Andrew (30 Nov).
  if (t >= adventStart && !(month === 12 && date >= 24)) {
    const n = sundaysSince(adventStart) + 1;
    return weekday === 0 ? `on the ${ordinal(n)} Sunday in Advent` : weekOf(`the ${ordinal(n)} Week of Advent`);
  }
  // Christmastide: Christmas Day through the Twelve Days.
  if (month === 12 && date === 24) return 'on Christmas Eve';
  if (month === 12 && date === 25) return 'on Christmas Day';
  if (month === 12 && date > 25) return `on the ${ordinal(date - 24)} Day of Christmas`;
  if (month === 1 && date <= 5) return `on the ${ordinal(date + 7)} Day of Christmas`;
  // Epiphanytide: from the Epiphany until Septuagesima, nine weeks before Easter.
  const septuagesima = after(-63), ash = after(-46), passion = after(-14), palm = after(-7);
  if (month === 1 && date === 6) return 'on the Feast of the Epiphany';
  if (t < septuagesima) {
    const epiphany = utc(year, 1, 6), first = epiphany + (7 - new Date(epiphany).getUTCDay()) * day;
    if (t < first) return `on the ${name} after the Epiphany`;
    const n = sundaysSince(first) + 1;
    return weekday === 0 ? `on the ${ordinal(n)} Sunday after the Epiphany` : weekOf(`the ${ordinal(n)} Week of Epiphanytide`);
  }
  // Pre-Lent: the weeks of Septuagesima, Sexagesima, and Quinquagesima.
  if (t < ash) {
    const sunday = ['Septuagesima', 'Sexagesima', 'Quinquagesima'][sundaysSince(septuagesima)];
    return weekday === 0 ? `on ${sunday} Sunday` : weekOf(`the Week of ${sunday}`);
  }
  // Lent until Passion Sunday, the Fifth Sunday in Lent.
  if (t === ash) return 'on the first day of Lent';
  if (t < ash + 4 * day) return `on the ${name} after Ash Wednesday`;
  if (t < passion) {
    const n = sundaysSince(ash + 4 * day) + 1;
    return weekday === 0 ? `on the ${ordinal(n)} Sunday in Lent` : weekOf(`the ${ordinal(n)} Week of Lent`);
  }
  // Passiontide: Passion Sunday through Easter Even.
  if (t === passion) return 'on Passion Sunday';
  if (t < palm) return weekOf('the First Week of Passiontide');
  if (t < e) return ['on Palm Sunday', 'on the Monday before Easter', 'on the Tuesday before Easter', 'on the Wednesday before Easter',
    'on Maundy Thursday', 'on Good Friday', 'on Easter Even'][days(palm, t)];
  // Eastertide: Easter Day until Ascension Day, forty days after Easter.
  const ascension = after(39), whitsunday = after(49), trinity = after(56);
  if (t === e) return 'on Easter Day';
  if (t < after(7)) return `on the ${name} in Easter Week`;
  if (t < ascension) {
    const n = sundaysSince(e);
    if (weekday === 0) return n === 5 ? 'on Rogation Sunday' : `on the ${ordinal(n)} Sunday after Easter`;
    return weekOf(`the ${ordinal(n)} Week of Eastertide`);
  }
  // Ascensiontide: Ascension Day until Whitsunday.
  if (t === ascension) return 'on Ascension Day';
  if (t < ascension + 3 * day) return `on the ${name} after Ascension Day`;
  if (t < whitsunday) return weekday === 0 ? 'on the Sunday after Ascension Day' : weekOf('Ascensiontide');
  // Whitsuntide: Whitsunday and Whitsun Week.
  if (t === whitsunday) return 'on Whitsunday';
  if (t < trinity) return `on the ${name} in Whitsun Week`;
  // Trinitytide: Trinity Sunday until Advent; its final week is the "Last Week".
  if (t === trinity) return 'on Trinity Sunday';
  if (t < trinity + 7 * day) return weekOf('the Week of Trinity Sunday');
  if (t >= adventStart - 7 * day) return weekday === 0 ? 'on the Sunday next before Advent' : weekOf('the Last Week of Trinitytide');
  const n = sundaysSince(trinity);
  return weekday === 0 ? `on the ${ordinal(n)} Sunday after Trinity` : weekOf(`the ${ordinal(n)} Week of Trinitytide`);
}

/** Expand {year} and {date} for a cover date: "today" or YYYY-MM-DD. */
export function expandDateTokens(text: string, when: string, now = new Date()): string {
  if (!/\{(year|date)\}/.test(text)) return text;
  const [year, month, date] = when === 'today' ? [now.getFullYear(), now.getMonth() + 1, now.getDate()] : when.split('-').map(Number);
  return text.replaceAll('{year}', romanNumeral(year)).replaceAll('{date}', liturgicalDate(year, month, date));
}
