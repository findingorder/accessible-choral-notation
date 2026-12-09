import type { LineColorMode, NoteColorMode } from './pitch.js';

/** Front cover text and color; a cover is generated when `title` is nonempty. */
export interface CoverSettings {
  color: string; title: string; subtitle: string; article: string; genre: string;
  credits: { role: string; name: string }[];
  imprint: string; edition: string;
  /** Added to the edition paragraph only when the score includes portions of other parts. */
  otherParts: string;
  dedication: string;
  /** Date for {year}/{date} in the cover text: "today" or YYYY-MM-DD. */
  date: string;
}
export const defaultCover: CoverSettings = {
  color: '#000000', title: '', subtitle: '', article: 'An', genre: 'Anthem', credits: [],
  imprint: '', edition: '', otherParts: '', dedication: '', date: 'today',
};
const coverTextKeys = ['title', 'subtitle', 'article', 'genre', 'imprint', 'edition', 'otherParts', 'dedication'] as const;

function parseCover(value: unknown, defaults: CoverSettings): CoverSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Layout setting cover must be an object.');
  const result: CoverSettings = { ...defaults, credits: [...defaults.credits] };
  for (const [key, item] of Object.entries(value)) {
    if (key === 'color') {
      if (typeof item !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(item)) throw new Error('Cover color must be a #RRGGBB hex string.');
      result.color = item;
    } else if (key === 'date') {
      const parts = typeof item === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(item) : null;
      const valid = parts && new Date(Date.UTC(+parts[1], +parts[2] - 1, +parts[3])).getUTCDate() === +parts[3] && +parts[2] >= 1 && +parts[2] <= 12;
      if (item !== 'today' && !valid) throw new Error('Cover date must be "today" or a YYYY-MM-DD date.');
      result.date = item as string;
    } else if (key === 'credits') {
      if (!Array.isArray(item) || item.length > 3 || !item.every(c => c && typeof c === 'object' && !Array.isArray(c) &&
          Object.keys(c).every(k => k === 'role' || k === 'name') && typeof c.role === 'string' && typeof c.name === 'string' && c.name.trim())) {
        throw new Error('Cover credits must be a list of up to three {"role", "name"} strings.');
      }
      result.credits = item.map(c => ({ role: c.role, name: c.name }));
    } else if ((coverTextKeys as readonly string[]).includes(key)) {
      if (typeof item !== 'string') throw new Error(`Cover ${key} must be a string.`);
      if (['title', 'subtitle', 'article', 'genre'].includes(key) && /[\r\n]/.test(item)) throw new Error(`Cover ${key} must be a single line.`);
      Object.assign(result, { [key]: item });
    } else throw new Error(`Unknown cover setting: ${key}`);
  }
  return result;
}

// Lengths are SVG units: 96 units = one inch. These are presentation defaults.
export const defaultLayout = {
  lineColorMode: 'standard' as LineColorMode,
  noteColorMode: 'monochrome' as NoteColorMode,
  pages: 1, pitchIndexPages: 'odd' as 'every' | 'even' | 'odd',
  leftTitle: '', centerTitle: '', rightTitle: '', centerSubtitle: '',
  width: 816, height: 1056, margin: 48, top: 64, firstPageTop: 88,
  /**
   * Music page scale. Below 1, music is laid out on a proportionally larger
   * page and printed at the real page size, shrinking everything uniformly.
   * The front cover is not scaled.
   */
  scale: 1,
  systems: 5, systemStep: 190, semitoneStep: 7, guideWidth: 128,
  measuresPerSystem: 4, musicMeasuresPerSystem: 'auto' as 'auto' | number,
  /** Place this many fewer measures on each music staff than would fit, widening the rest. */
  musicMeasuresBelowFit: 0, measureStartPadding: 12, measureEndPadding: 12,
  staffLineWidth: 0.8, barLineWidth: 0.8,
  measureNumberSize: 12, measureNumberGap: 10, measureNumberInset: 12,
  pitchLabelSize: 9,
  lyricSize: 14, lyricFontWeight: 500, lyricGap: 14, lyricBackgroundOpacity: 0.85, lyricContinuationMinLength: 28,
  /** Condense whole-measure rests to one dot and a count: only before the first sung note, or everywhere. */
  condenseRests: 'opening' as 'opening' | 'all' | 'multi',
  /** Draw each run of three or more such condensed rests as one traditional multi-measure rest. */
  multiMeasureRests: false,
  /** Print opening rest measures that cue another part as that part alone, without ACN staves. */
  openingCuesAlone: false,
  /** Show this many whole-measure rests just before a cued measure in full (every rest dot), never condensed or merged into a multi-measure rest. */
  cueLeadInRests: 0,
  dotRadius: 3.8, capsuleHeight: 14, capsuleEndPadding: 10, beatSpacing: 18, wordDividerPadding: 4,
  /** Smallest gap between neighboring beat dots, edge to edge; it bounds how narrow a many-beat measure can be. */
  dotGap: 6,
  sansSerifFont: 'Roboto, sans-serif',
  serifFont: 'Times New Roman, Times, serif',
  cover: defaultCover,
};
export type LayoutSettings = typeof defaultLayout;

export function parseLayout(value: unknown, defaults: LayoutSettings = defaultLayout): LayoutSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Layout must be a JSON object.');
  }
  const result = { ...defaults };
  for (const [key, item] of Object.entries(value)) {
    if (!Object.hasOwn(defaultLayout, key)) throw new Error(`Unknown layout setting: ${key}`);
    const field = key as keyof LayoutSettings;
    if (key === 'musicMeasuresBelowFit' || key === 'cueLeadInRests') {
      if (typeof item !== 'number' || !Number.isSafeInteger(item) || item < 0) {
        throw new Error(`Layout setting ${key} must be a whole number, 0 or more.`);
      }
    } else if (typeof defaultLayout[field] === 'number') {
      if (typeof item !== 'number' || !Number.isFinite(item) || item <= 0) {
        throw new Error(`Layout setting ${key} must be a positive finite number.`);
      }
    } else if (typeof defaultLayout[field] === 'boolean') {
      if (typeof item !== 'boolean') throw new Error(`Layout setting ${key} must be true or false.`);
    } else if (key === 'cover') {
      Object.assign(result, { cover: parseCover(item, defaults.cover) });
      continue;
    } else if (key === 'musicMeasuresPerSystem') {
      if (item !== 'auto' && !(typeof item === 'number' && Number.isSafeInteger(item) && item > 0)) {
        throw new Error('Layout setting musicMeasuresPerSystem must be auto or a positive whole number.');
      }
    } else if (key === 'noteColorMode') {
      if (!['monochrome', 'pitch-based'].includes(item as string)) {
        throw new Error('Layout setting noteColorMode must be monochrome or pitch-based.');
      }
    } else if (key === 'lineColorMode') {
      if (!['standard', 'monochrome', 'pitch-based'].includes(item as string)) {
        throw new Error('Layout setting lineColorMode must be standard, monochrome, or pitch-based.');
      }
    } else if (key === 'condenseRests') {
      if (!['opening', 'all', 'multi'].includes(item as string)) {
        throw new Error('Layout setting condenseRests must be opening, all, or multi.');
      }
    } else if (key === 'pitchIndexPages') {
      if (!['every', 'even', 'odd'].includes(item as string)) {
        throw new Error('Layout setting pitchIndexPages must be every, even, or odd.');
      }
    } else if (['leftTitle', 'rightTitle'].includes(key)) {
      // Corner titles may use two lines, e.g. "Words and music by\nJohn Rutter".
      if (typeof item !== 'string' || /\r/.test(item) || item.split('\n').length > 2) {
        throw new Error(`Layout setting ${key} must be a string of at most two lines (or empty).`);
      }
    } else if (['centerTitle', 'centerSubtitle'].includes(key)) {
      if (typeof item !== 'string' || /[\r\n]/.test(item)) {
        throw new Error(`Layout setting ${key} must be a single-line string (or empty).`);
      }
    } else if (typeof item !== 'string' || !item.trim()) {
      throw new Error(`Layout setting ${key} must be a nonempty font-family string.`);
    }
    Object.assign(result, { [key]: item });
  }
  for (const key of ['pages', 'systems', 'measuresPerSystem'] as const) {
    if (!Number.isInteger(result[key])) throw new Error(`Layout setting ${key} must be a whole number.`);
  }
  if (![400, 500, 600, 700].includes(result.lyricFontWeight)) throw new Error('lyricFontWeight must be 400, 500, 600, or 700.');
  if (result.lyricBackgroundOpacity > 1) throw new Error('lyricBackgroundOpacity must be at most 1.');
  if (result.capsuleHeight < 2 * result.dotRadius + 2) throw new Error('Capsule height must leave room around dots.');
  if (result.scale > 2) throw new Error('Layout setting scale must be at most 2.');
  const pageWidth = result.width / result.scale, pageHeight = result.height / result.scale;
  const hasTitles = [result.leftTitle, result.centerTitle, result.rightTitle, result.centerSubtitle].some(Boolean);
  const firstTop = hasTitles ? result.firstPageTop : result.top;
  if (hasTitles &&
      firstTop - result.measureNumberGap - result.measureNumberSize - 32 < 0) {
    throw new Error('Not enough space above the staff for titles. Increase firstPageTop.');
  }
  const staffHeight = 20 * result.semitoneStep;
  if (result.guideWidth < 120 || pageWidth - 2 * result.margin <= result.guideWidth) {
    throw new Error('Pitch index needs guideWidth >= 120 and space for measures inside the page margins.');
  }
  if (result.top - result.measureNumberGap - result.measureNumberSize < 0 ||
      Math.max(result.top, firstTop) + (result.systems - 1) * result.systemStep + staffHeight + 7 > pageHeight - result.margin) {
    throw new Error('Staffs or labels do not fit vertically on the page. Adjust height, top, firstPageTop, margin, systems, or systemStep.');
  }
  if (result.systems > 1 && result.systemStep <= staffHeight + result.measureNumberGap + result.measureNumberSize) {
    throw new Error('Systems overlap. Increase systemStep or decrease semitoneStep.');
  }
  return result;
}

/** Settings for laying out music pages: the page enlarged by 1 / scale. */
export function musicPageLayout(p: LayoutSettings): LayoutSettings {
  return p.scale === 1 ? p : { ...p, width: p.width / p.scale, height: p.height / p.scale };
}
