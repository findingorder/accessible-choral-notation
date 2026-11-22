// Liturgical date phrases for covers, after the 1979 Book of Common Prayer
// seasons as the user's covers express them. A liturgical week starts on Sunday:
// "the Fifth Week after Epiphany" is the week beginning on the Fifth Sunday after
// Epiphany. Confirmed by the example covers: weeks after Epiphany and Pentecost,
// "Last Week after Pentecost", "First Week of Lent", "first day of Lent".
// Other seasons and feast names are provisional.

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
 * "on the Saturday\nin the Twenty-Fifth Week after Pentecost", "on the Fifth
 * Sunday after Epiphany", "on the first day of Lent", ... The line break, when
 * present, separates the day from its week, as on the example covers.
 */
export function liturgicalDate(year: number, month: number, date: number): string {
  const t = utc(year, month, date), weekday = new Date(t).getUTCDay(), name = weekdays[weekday];
  const e = easter(year), ash = e - 46 * day, pentecost = e + 49 * day, adventStart = advent(year);
  const inWeek = (week: string): string => weekday === 0 ? `on the ${week.replace(/Week/, 'Sunday')}` : `on the ${name}\nin the ${week}`;
  const sundaysSince = (start: number): number => Math.floor(days(start, t) / 7);
  // Christmas through Epiphany: the Twelve Days, then Epiphany itself.
  if (month === 12 && date === 24) return 'on Christmas Eve';
  if (month === 12 && date === 25) return 'on Christmas Day';
  if (month === 12 && date > 25) return `on the ${ordinal(date - 24)} Day of Christmas`;
  if (month === 1 && date <= 5) return `on the ${ordinal(date + 7)} Day of Christmas`;
  if (month === 1 && date === 6) return 'on the Feast of the Epiphany';
  if (t >= adventStart) return inWeek(`${ordinal(sundaysSince(adventStart) + 1)} Week of Advent`);
  if (t < ash) {
    // Weeks after Epiphany count from the first Sunday after 6 January.
    const epiphany = utc(year, 1, 6), first = epiphany + (7 - new Date(epiphany).getUTCDay()) * day;
    if (t < first) return `on the ${name} after Epiphany`;
    // The week before Ash Wednesday (always a Wednesday) is the "Last Week".
    return inWeek(t >= ash - 3 * day ? 'Last Week after Epiphany' : `${ordinal(sundaysSince(first) + 1)} Week after Epiphany`);
  }
  if (t === ash) return 'on the first day of Lent';
  const palm = e - 7 * day;
  if (t < ash + 4 * day) return `on the ${name} after Ash Wednesday`;
  if (t < palm) return inWeek(`${ordinal(sundaysSince(ash + 4 * day) + 1)} Week of Lent`);
  if (t < e) return ['on Palm Sunday', 'on the Monday in Holy Week', 'on the Tuesday in Holy Week', 'on the Wednesday in Holy Week', 'on Maundy Thursday', 'on Good Friday', 'on Holy Saturday'][days(palm, t)];
  if (t === e) return 'on Easter Day';
  if (t === e + 39 * day) return 'on Ascension Day';
  if (t < e + 7 * day) return `on the ${name} in Easter Week`;
  if (t < pentecost) return inWeek(`${ordinal(sundaysSince(e) + 1)} Week of Easter`);
  if (t === pentecost) return 'on the Day of Pentecost';
  if (t < pentecost + 7 * day) return `on the ${name} in the Week of Pentecost`;
  if (t === pentecost + 7 * day) return 'on Trinity Sunday';
  // Season after Pentecost; its final week, before Advent, is the "Last Week".
  if (t >= adventStart - 7 * day) return inWeek('Last Week after Pentecost');
  return inWeek(`${ordinal(sundaysSince(pentecost))} Week after Pentecost`);
}

/** Expand {year} and {date} for a cover date: "today" or YYYY-MM-DD. */
export function expandDateTokens(text: string, when: string, now = new Date()): string {
  if (!/\{(year|date)\}/.test(text)) return text;
  const [year, month, date] = when === 'today' ? [now.getFullYear(), now.getMonth() + 1, now.getDate()] : when.split('-').map(Number);
  return text.replaceAll('{year}', romanNumeral(year)).replaceAll('{date}', liturgicalDate(year, month, date));
}
