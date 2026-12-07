import { embeddedFontCss } from './font-assets.js';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { layoutBlankPage } from './layout.js';
import { ensureScoreLayout, loadLayout } from './layout-settings.js';
import { musicPageLayout } from './settings.js';
import { parseScore } from './score-reader.js';
import { layoutMusic } from './music-layout.js';
import { createTextMeasurer } from './text-metrics.js';
import { renderSvg } from './svg.js';
import { renderPdf, type PdfPage } from './pdf.js';
import { layoutCover } from './cover.js';
import { appendClefChart } from './clef-chart.js';
import { scoreToMidi } from './midi.js';
import { renderMp3 } from './audio.js';
import { readMuseScore, importMuseScore, importMuseScoreTitles } from './musescore.js';
import { parseTime, compareTime, rational } from './score.js';

try {
  const { values } = parseArgs({
    options: {
      blank: { type: 'boolean', short: 'b' },
      input: { type: 'string', short: 'i' },
      render: { type: 'string', short: 'r' },
      part: { type: 'string', short: 'p' },
      voice: { type: 'string', short: 'v' },
      beat: { type: 'string', short: 'u' },
      inspect: { type: 'boolean', short: 's' },
      layout: { type: 'string', short: 'l' },
      output: { type: 'string', short: 'o' },
      svg: { type: 'boolean', short: 'g' },
      midi: { type: 'boolean', short: 'm' },
      audio: { type: 'boolean', short: 'a' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: false,
  });
  if ([values.blank, values.input, values.render].filter(Boolean).length > 1) throw new Error('--blank, --input, and --render cannot be combined.');
  if ((values.midi || values.audio) && !values.render) throw new Error('--midi and --audio require --render.');
  if (values.help) {
    console.log(`Usage: npm start -- --blank [--layout overrides.json] [--output output.svg]
       npm start -- --render score.acn.json [--layout score.acn-layout.json]

  --blank,  -b         Generate blank tenor pages
  --input,  -i <file>  Import native MuseScore 3 .mscz/.mscx
  --render, -r <file>  Render saved .acn.json to SVG pages and a vector PDF
  --part,   -p <name>  Select part by name or listed ID
  --voice,  -v <n>     Select an individual voice (one-based)
  --beat,   -u <n/d>   Source duration of one ACN beat, e.g. 1/4
  --inspect,-s        List source parts without writing files
  --layout, -l <file>  Partial overrides for "default-layout.json"
  --output, -o <file>  Output base: .svg for rendering, .acn.json for import
  --svg,    -g         Also keep the per-page SVG files (removed by default)
  --midi,   -m         With --render, also write a MIDI file for listening (.mid)
  --audio,  -a         With --render, also write an MP3 (needs FluidSynth, a GM soundfont, and ffmpeg)
  --help,   -h         Show this help

Rendering writes a single multipage PDF named after the output base. When the score layout sets cover.title, the PDF begins with a front cover, which is also written on its own as -cover.pdf. With --svg, one SVG per page is also kept (-page-1.svg, -page-2.svg, etc., and -cover.svg); otherwise any such SVGs for that output base are deleted once the PDF is written. With --midi or --audio, the notes are also written for listening, on a choir "Aah" sound, starting at the first measure with a sung note. Generated files are overwritten on each run.`);
  } else if (values.input) {
    if (values.blank) throw new Error('--blank and --input cannot be combined.');
    const native = await readMuseScore(values.input);
    if (values.inspect) {
      if (values.part || values.voice || values.output || values.beat !== undefined) throw new Error('--inspect lists all parts; do not combine it with --part, --voice, --beat, or --output.');
      console.log(JSON.stringify({ source: native.source, parts: native.parts }, null, 2));
    } else {
      if (!values.part) throw new Error(`Specify --part (-p). Available parts: ${native.parts.map(p => `${p.id}: ${p.name}`).join(', ')}`);
      const selected = native.parts.find(p => p.id === values.part || p.name.toLowerCase() === values.part!.toLowerCase());
      if (selected && selected.voices.length > 1 && values.voice === undefined) throw new Error(`Select --voice (-v) for ${selected.name}: ${selected.voices.join(', ')}`);
      if (values.voice && !/^[1-4]$/.test(values.voice)) throw new Error('--voice must be a number from 1 to 4.');
      const score = importMuseScore(native, values.part, Number(values.voice ?? '1'));
      if (values.beat !== undefined) {
        const beatUnit = parseTime(values.beat);
        if (compareTime(beatUnit, rational(0)) <= 0) throw new Error('--beat must be a positive whole-note fraction.');
        score.transcription.beatUnit = beatUnit;
        score.importNotes = score.importNotes.filter(note => note !== 'ACN beat unit is unset pending a transcriber choice.');
      }
      const stem = basename(values.input, extname(values.input)).replace(/[^a-zA-Z0-9_-]+/g, '-');
      const output = resolve(values.output ?? `output/${stem}-part-${score.part.id}.acn.json`);
      if (!output.endsWith('.acn.json')) throw new Error('Import output must end in .acn.json');
      await mkdir(dirname(output), { recursive: true });
      const layoutPath = await ensureScoreLayout(output, importMuseScoreTitles(native, score.part.name));
      await writeFile(output, JSON.stringify(score, null, 2) + '\n', 'utf8');
      console.log(`Imported ${score.part.name}, voice ${score.part.voice}: ${score.part.measures.length} measures.\nWrote ${output}\nLayout: ${layoutPath}\n${score.transcription.beatUnit ? `ACN beat unit: ${score.transcription.beatUnit.numerator}/${score.transcription.beatUnit.denominator} of a whole note.` : 'ACN beat unit is unset.'} Render with --render ${JSON.stringify(output)}.`);
    }
  } else {
    if (values.part || values.voice || values.inspect || values.beat !== undefined) throw new Error('--part, --voice, --beat, and --inspect require --input.');
    if (!values.blank && !values.render) throw new Error('Specify --blank (-b), --input (-i), or --render (-r). Use --help (-h) for usage.');
    if (values.render && !values.render.endsWith('.acn.json')) throw new Error('Render input must end in .acn.json');
    const score = values.render ? parseScore(JSON.parse(await readFile(values.render, 'utf8'))) : undefined;
    const output = resolve(values.output ?? (values.render ? values.render.slice(0, -9) + '.svg' : 'output/blank-tenor.svg'));
    if (!output.endsWith('.svg')) throw new Error('Output path must end in .svg');
    const settings = await loadLayout(values.layout, values.render);
    // Music ends with the clef-comparison chart and copyright notice, when there is room.
    // With a front cover, it fills the back cover instead.
    // Music pages are laid out on a page enlarged by 1 / scale, then printed at the real size.
    const pageSettings = musicPageLayout(settings);
    const scenes = score ? appendClefChart(layoutMusic(score, pageSettings, createTextMeasurer()), pageSettings, createTextMeasurer(), undefined, !!settings.cover.title.trim()) :
      Array.from({ length: settings.pages }, (_, i) => layoutBlankPage(pageSettings, i + 1));
    await mkdir(dirname(output), { recursive: true });
    const pdfPages: PdfPage[] = [];
    for (let pageNumber = 1; pageNumber <= scenes.length; pageNumber++) {
      const pageOutput = output.slice(0, -4) + `-page-${pageNumber}.svg`;
      const svg = renderSvg(scenes[pageNumber - 1], embeddedFontCss(scenes[pageNumber - 1]), settings);
      pdfPages.push({ svg, width: settings.width, height: settings.height });
      if (values.svg) {
        await writeFile(pageOutput, svg, 'utf8');
        console.log(`Wrote ${pageOutput}`);
      }
    }
    // The front cover precedes the music in the full PDF (page 1 of the music
    // is then a left-hand page). It is also written on its own, e.g. for card stock.
    if (score && settings.cover.title.trim()) {
      // The cover's otherParts line appears when the score shows portions of
      // other parts as cues.
      const cover = layoutCover(settings, createTextMeasurer(), !!score.part.cues?.length);
      const coverSvg = renderSvg(cover, embeddedFontCss(cover));
      const coverPage = { svg: coverSvg, width: settings.width, height: settings.height };
      const coverBase = output.slice(0, -4) + '-cover';
      if (values.svg) {
        await writeFile(coverBase + '.svg', coverSvg, 'utf8');
        console.log(`Wrote ${coverBase}.svg`);
      }
      await writeFile(coverBase + '.pdf', await renderPdf([coverPage]));
      console.log(`Wrote ${coverBase}.pdf`);
      pdfPages.unshift(coverPage);
    }
    // Listening files: MIDI, and optionally an MP3 synthesized from it.
    if (score && (values.midi || values.audio)) {
      const midiOutput = output.slice(0, -4) + '.mid';
      await writeFile(midiOutput, scoreToMidi(score));
      console.log(`Wrote ${midiOutput}`);
      if (values.audio) {
        const mp3Output = output.slice(0, -4) + '.mp3';
        await renderMp3(midiOutput, mp3Output);
        console.log(`Wrote ${mp3Output}`);
      }
    }
    const pdfOutput = output.slice(0, -4) + '.pdf';
    await writeFile(pdfOutput, await renderPdf(pdfPages));
    console.log(`Wrote ${pdfOutput}${pdfPages.length > scenes.length ? ' (cover + music)' : ''}`);
    // The PDF is composed from in-memory SVG; remove page SVGs for this output
    // base (including stale ones from earlier runs) unless asked to keep them.
    if (!values.svg) {
      const stem = basename(output, '.svg');
      for (const name of await readdir(dirname(output))) {
        const suffix = name.startsWith(stem + '-') && name.endsWith('.svg') ? name.slice(stem.length + 1, -4) : '';
        if (/^(page-\d+|cover)$/.test(suffix)) {
          await rm(resolve(dirname(output), name));
          console.log(`Removed ${resolve(dirname(output), name)}`);
        }
      }
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
