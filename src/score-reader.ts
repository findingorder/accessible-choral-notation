import { addTime, compareTime, cueMidi, equalTime, rational, type AcnScore, type CuePitch, type Rational } from './score.js';

function requireValue(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Invalid ACN score: ${message}`);
}
function fraction(value: unknown, label: string, positive = false): asserts value is Rational {
  const r = value as Rational | null;
  requireValue(r && Number.isSafeInteger(r.numerator) && Number.isSafeInteger(r.denominator) && r.denominator > 0 && (positive ? r.numerator > 0 : r.numerator >= 0), label);
}
/** Validate saved score data before any layout or output writes. */
export function parseScore(value: unknown): AcnScore {
  const score = value as AcnScore | null;
  requireValue(score && score.formatVersion === '0.1', 'expected formatVersion 0.1');
  requireValue(score.metadata && typeof score.metadata.copyright === 'string', 'metadata must contain a copyright string');
  requireValue(!('title' in score.metadata) && !('composer' in score.metadata), 'move metadata.title and metadata.composer to centerTitle and rightTitle in the companion .acn-layout.json file');
  requireValue(score.part && typeof score.part.name === 'string' && Array.isArray(score.part.measures) && score.part.measures.length > 0, 'part must have measures');
  requireValue(score.transcription, 'missing transcription settings');
  fraction(score.transcription.beatUnit, 'choose a positive transcription.beatUnit before rendering', true);
  requireValue(score.transcription.staffRange?.low === 48 && score.transcription.staffRange.high === 68, 'this first renderer supports the C3–G+4 tenor range');
  const ids = new Set<string>();
  let previousNumber = 0;
  const measureNumbers = new Set<number>();
  for (const m of score.part.measures) {
    requireValue(m && Number.isSafeInteger(m.number) && m.number > previousNumber, 'measure numbers must increase');
    requireValue(m.repeatOf === undefined || (Number.isSafeInteger(m.repeatOf) && measureNumbers.has(m.repeatOf)), `measure ${m.number} repeatOf must identify an earlier measure`);
    measureNumbers.add(m.number);
    requireValue(m.pickup === undefined || typeof m.pickup === 'boolean', `measure ${m.number}: pickup must be a boolean`);
    requireValue(!m.pickup || (m === score.part.measures[0] && m.duration && m.meter &&
      m.duration.numerator * m.meter.denominator < m.meter.numerator * m.duration.denominator), `measure ${m.number}: only the first measure can be a pickup, and it must be shorter than its meter`);
    previousNumber = m.number;
    requireValue(m.sourceNumber === undefined || (Number.isSafeInteger(m.sourceNumber) && m.sourceNumber > 0), `measure ${m.number} source number`);
    fraction(m.duration, `measure ${m.number} duration`, true);
    requireValue(m.meter && Number.isSafeInteger(m.meter.numerator) && m.meter.numerator > 0 && Number.isSafeInteger(m.meter.denominator) && m.meter.denominator > 0, `measure ${m.number} meter`);
    requireValue(Array.isArray(m.events) && m.events.length > 0, `measure ${m.number} events`);
    let cursor = rational(0);
    for (const e of m.events) {
      requireValue(e && ['note', 'rest'].includes(e.kind) && typeof e.id === 'string' && e.id && !ids.has(e.id), `measure ${m.number} event identity`);
      ids.add(e.id);
      requireValue(e.breathAfter === undefined || (e.kind === 'note' && (typeof e.breathAfter === 'boolean' || e.breathAfter === 'parenthesized')), `event ${e.id}: breathAfter must be a boolean or "parenthesized" on a sung note`);
      requireValue(e.fermata === undefined || typeof e.fermata === 'boolean' || e.fermata === 'short', `event ${e.id}: fermata must be a boolean or "short"`);
      requireValue(e.accent === undefined || (e.kind === 'note' && typeof e.accent === 'boolean'), `event ${e.id}: accent must be a boolean on a sung note`);
      requireValue(e.staccato === undefined || (e.kind === 'note' && typeof e.staccato === 'boolean'), `event ${e.id}: staccato must be a boolean on a sung note`);
      requireValue(e.tenuto === undefined || (e.kind === 'note' && typeof e.tenuto === 'boolean'), `event ${e.id}: tenuto must be a boolean on a sung note`);
      requireValue(e.unstress === undefined || (e.kind === 'note' && typeof e.unstress === 'boolean'), `event ${e.id}: unstress must be a boolean on a sung note`);
      requireValue(e.fall === undefined || (e.kind === 'note' && typeof e.fall === 'boolean'), `event ${e.id}: fall must be a boolean on a sung note`);
      fraction(e.onset, `event ${e.id} onset`);
      fraction(e.duration, `event ${e.id} duration`, true);
      requireValue(equalTime(e.onset, cursor), `event ${e.id} overlaps or leaves a gap`);
      cursor = addTime(cursor, e.duration);
      if (e.kind === 'note') requireValue(e.pitch && Number.isSafeInteger(e.pitch.midi) && e.pitch.midi >= 48 && e.pitch.midi <= 68, `event ${e.id} pitch is outside C3–G+4`);
      requireValue(Array.isArray(e.lyrics) && e.lyrics.length <= 1, `event ${e.id}: only one lyric verse is supported`);
      for (const lyric of e.lyrics) requireValue(lyric && typeof lyric.text === 'string' && !/[\r\n]/.test(lyric.text) && lyric.verse === 1 && ['single', 'begin', 'middle', 'end'].includes(lyric.syllabic), `event ${e.id} lyric`);
      if (e.kind === 'rest') requireValue(e.lyrics.length === 0, `rest ${e.id} cannot carry lyrics`);
      for (const lyric of e.lyrics) requireValue(Object.keys(lyric).every(key => ['verse', 'text', 'syllabic', 'raise'].includes(key)), `event ${e.id}: lyrics contain only verse, text, syllabic, and a user-requested raise; other presentation overrides belong in a score-wide .acn-layout.json file`);
      for (const lyric of e.lyrics) requireValue(lyric.raise === undefined || (typeof lyric.raise === 'number' && Number.isFinite(lyric.raise)), `event ${e.id} lyric raise must be a number of pitch spaces`);
    }
    requireValue(equalTime(cursor, m.duration), `measure ${m.number} events do not fill its duration`);
    requireValue(typeof m.startRepeat === 'boolean' && ['normal', 'end', 'double'].includes(m.endBarline), `measure ${m.number} barline`);
    requireValue(m.newSystem === undefined || typeof m.newSystem === 'boolean', `measure ${m.number} newSystem must be true or false`);
    requireValue(m.section === undefined || (typeof m.section === 'string' && m.section.trim() !== '' && !/[\r\n]/.test(m.section)), `measure ${m.number} section must be a one-line title`);
    requireValue(m.repeatCount === undefined || m.repeatCount === 2, 'only two-pass repeats are currently rendered');
    requireValue(Array.isArray(m.directions), `measure ${m.number} directions`);
    for (const d of m.directions) {
      requireValue(d && ['rehearsal', 'tempo', 'expression', 'dynamic'].includes(d.kind) && typeof d.text === 'string', `measure ${m.number} direction`);
      if (d.metronome !== undefined) {
        requireValue(d.kind === 'tempo' && d.metronome && Number.isFinite(d.metronome.bpm) && d.metronome.bpm > 0, 'invalid metronome tempo');
        fraction(d.metronome.unit, 'metronome unit', true);
      }
      fraction(d.onset, 'direction onset');
      requireValue(compareTime(d.onset, m.duration) <= 0, 'direction outside its measure');
    }
  }
  requireValue(Array.isArray(score.part.spans), 'missing spans');
  const events = score.part.measures.flatMap(m => m.events);
  for (const span of score.part.spans) {
    requireValue(span && ['tie', 'slur', 'connector'].includes(span.kind) && ids.has(span.from) && ids.has(span.to), 'invalid span endpoint');
    const from = events.findIndex(e => e.id === span.from), to = events.findIndex(e => e.id === span.to);
    // A connector may lead from a sung note to a rest (user, Rutter Gloria Finale m. 168).
    requireValue(from < to && events[from].kind === 'note' && (events[to].kind === 'note' || span.kind === 'connector'), 'span must connect notes in forward order');
    if (span.kind === 'connector') requireValue(to === from + 1, 'connector must join consecutive notes');
    if (span.kind === 'tie') requireValue(to === from + 1 && events[from].pitch!.midi === events[to].pitch!.midi, 'tie must connect consecutive notes at the same pitch');
  }
  requireValue(Array.isArray(score.repeatEndings), 'missing repeatEndings');
  for (const ending of score.repeatEndings) {
    requireValue(ending && Array.isArray(ending.numbers) && ending.numbers.every(n => Number.isInteger(n) && n > 0) && typeof ending.text === 'string', 'invalid repeat ending');
    for (const position of [ending.from, ending.to]) {
      requireValue(position, 'repeat ending position');
      const measure = score.part.measures.find(m => m.number === position.measure);
      requireValue(measure, 'repeat ending measure does not exist');
      fraction(position.onset, 'repeat ending onset');
      requireValue(compareTime(position.onset, measure.duration) <= 0, 'repeat ending outside measure');
    }
    requireValue(ending.from.measure < ending.to.measure || (ending.from.measure === ending.to.measure && compareTime(ending.from.onset, ending.to.onset) < 0), 'repeat ending must move forward');
  }
  if (score.part.hairpins !== undefined) {
    requireValue(Array.isArray(score.part.hairpins), 'hairpins must be an array');
    const absolute = (position: { measure: number; onset: Rational }): Rational => {
      requireValue(position, 'hairpin position');
      const index = score.part.measures.findIndex(m => m.number === position.measure);
      requireValue(index >= 0, 'hairpin measure does not exist');
      fraction(position.onset, 'hairpin onset');
      requireValue(compareTime(position.onset, score.part.measures[index].duration) <= 0, 'hairpin outside its measure');
      return score.part.measures.slice(0, index).reduce((time, m) => addTime(time, m.duration), position.onset);
    };
    for (const h of score.part.hairpins) {
      requireValue(h && ['crescendo', 'diminuendo'].includes(h.kind), 'invalid hairpin kind');
      requireValue(compareTime(absolute(h.from), absolute(h.to)) < 0, 'hairpin must have positive duration');
      requireValue(h.text === undefined || (typeof h.text === 'string' && h.text.trim() !== ''), 'hairpin text must be a non-empty string');
    }
  }
  if (score.part.cues !== undefined) {
    requireValue(Array.isArray(score.part.cues), 'cues must be an array');
    const shown = new Set<number>();
    // Traditional note values the cue engraver draws: plain and single-dotted
    // whole through sixteenth (as whole-note fractions).
    const values = new Set(['1/1', '1/2', '1/4', '1/8', '1/16', '3/2', '3/4', '3/8', '3/16']);
    for (const cue of score.part.cues) {
      requireValue(cue && typeof cue.name === 'string' && ['treble', 'bass'].includes(cue.clef) && Array.isArray(cue.measures) && cue.measures.length > 0 && Array.isArray(cue.spans), 'cue must have a name, a treble or bass clef, measures, and spans');
      const cueIds = new Map<string, { kind: string; midi: number[]; index: number }>();
      let previous = 0;
      for (const cm of cue.measures) {
        const measure = score.part.measures.find(m => m.number === cm?.measure);
        requireValue(measure && cm.measure > previous, `cue ${cue.name}: measures must exist and increase`);
        requireValue(!shown.has(cm.measure), `measure ${cm.measure} has more than one cue`);
        shown.add(cm.measure);
        previous = cm.measure;
        requireValue(Number.isInteger(cm.keySignature) && Math.abs(cm.keySignature) <= 7, `cue measure ${cm.measure} key signature`);
        requireValue(Array.isArray(cm.events) && cm.events.length > 0, `cue measure ${cm.measure} events`);
        let cursor = rational(0);
        for (const e of cm.events) {
          requireValue(e && ['note', 'rest'].includes(e.kind) && typeof e.id === 'string' && e.id && !ids.has(e.id) && !cueIds.has(e.id), `cue measure ${cm.measure} event identity`);
          fraction(e.onset, `cue event ${e.id} onset`);
          fraction(e.duration, `cue event ${e.id} duration`, true);
          requireValue(equalTime(e.onset, cursor), `cue event ${e.id} overlaps or leaves a gap`);
          cursor = addTime(cursor, e.duration);
          const fill = equalTime(e.onset, rational(0)) && equalTime(e.duration, measure.duration) && e.kind === 'rest';
          requireValue(fill || values.has(`${e.duration.numerator}/${e.duration.denominator}`), `cue event ${e.id}: unsupported note value`);
          const validPitch = (q: CuePitch | undefined): boolean => !!q && typeof q.step === 'string' && 'CDEFGAB'.includes(q.step) && q.step.length === 1 && [-1, 0, 1].includes(q.alter) && Number.isInteger(q.octave);
          if (e.kind === 'note') requireValue(validPitch(e.pitch), `cue event ${e.id} pitch`);
          if (e.chord !== undefined) {
            // Chord notes share the event's rhythm; each staff position appears once.
            requireValue(e.kind === 'note' && Array.isArray(e.chord) && e.chord.length > 0 && e.chord.every(validPitch), `cue event ${e.id} chord`);
            const places = [e.pitch!, ...e.chord].map(q => `${q.step}${q.octave}`);
            requireValue(new Set(places).size === places.length, `cue event ${e.id} chord repeats a staff position`);
          }
          requireValue(Array.isArray(e.lyrics) && e.lyrics.length <= 1 && (e.kind === 'note' || e.lyrics.length === 0), `cue event ${e.id} lyrics`);
          for (const lyric of e.lyrics) requireValue(lyric && typeof lyric.text === 'string' && lyric.verse === 1 && ['single', 'begin', 'middle', 'end'].includes(lyric.syllabic), `cue event ${e.id} lyric`);
          cueIds.set(e.id, { kind: e.kind, midi: e.kind === 'note' ? [e.pitch!, ...(e.chord ?? [])].map(cueMidi) : [], index: cueIds.size });
        }
        requireValue(equalTime(cursor, measure.duration), `cue measure ${cm.measure} events do not fill its duration`);
      }
      for (const id of cueIds.keys()) ids.add(id);
      for (const span of cue.spans) {
        const from = cueIds.get(span?.from), to = cueIds.get(span?.to);
        requireValue(span && ['tie', 'slur'].includes(span.kind) && from && to && from.index < to.index && from.kind === 'note' && to.kind === 'note', `cue ${cue.name}: invalid span`);
        if (span.kind === 'tie') requireValue(to.index === from.index + 1 && from.midi.some(m => to.midi.includes(m)), `cue ${cue.name}: tie must connect consecutive notes sharing a pitch`);
      }
    }
  }
  if (score.part.additionalVoices !== undefined) {
    requireValue(Array.isArray(score.part.additionalVoices), 'additionalVoices must be an array');
    const voices = new Set([score.part.voice]);
    for (const voice of score.part.additionalVoices) {
      requireValue(voice && Number.isSafeInteger(voice.voice) && voice.voice > 0 && !voices.has(voice.voice) && typeof voice.name === 'string', 'additional voice identity');
      voices.add(voice.voice);
      parseScore({ ...score, part: { ...score.part, ...voice, hairpins: voice.hairpins, additionalVoices: undefined } });
      requireValue(voice.measures.length === score.part.measures.length, 'voices must share the same measures');
      for (const [i, m] of voice.measures.entries()) {
        const primary = score.part.measures[i];
        requireValue(m.number === primary.number && equalTime(m.duration, primary.duration) &&
          m.meter.numerator === primary.meter.numerator && m.meter.denominator === primary.meter.denominator,
          'voices must share measure numbers, durations, and meters');
        for (const e of m.events) {
          requireValue(!ids.has(e.id), 'event IDs must be unique across voices');
          ids.add(e.id);
        }
      }
    }
  }
  return score;
}
