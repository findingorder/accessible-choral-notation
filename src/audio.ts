// Renders a MIDI file to MP3 with installed tools: FluidSynth (with a General
// MIDI soundfont) synthesizes WAV audio, and ffmpeg encodes it. Neither tool
// nor the soundfont is bundled; set ACN_SOUNDFONT to choose a soundfont.
import { execFile } from 'node:child_process';
import { access, rm } from 'node:fs/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
const soundfontCandidates = [
  '/usr/share/sounds/sf2/FluidR3_GM.sf2',
  '/usr/share/soundfonts/FluidR3_GM.sf2',
  '/usr/share/sounds/sf2/default-GM.sf2',
  '/usr/share/soundfonts/default.sf2',
  '/opt/homebrew/share/soundfonts/default.sf2',
  '/usr/local/share/soundfonts/default.sf2',
];

export async function findSoundfont(): Promise<string> {
  const candidates = process.env.ACN_SOUNDFONT ? [process.env.ACN_SOUNDFONT] : soundfontCandidates;
  for (const path of candidates) {
    try { await access(path); return path; } catch { /* try the next */ }
  }
  throw new Error(`No General MIDI soundfont found. Install one (e.g. the fluid-soundfont-gm package) or set ACN_SOUNDFONT. Looked in: ${candidates.join(', ')}`);
}

async function tool(name: string, args: string[]): Promise<void> {
  try {
    await run(name, args, { maxBuffer: 16 * 1024 * 1024 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error(`--audio needs ${name}, which is not installed.`);
    throw new Error(`${name} failed: ${(error as Error).message}`);
  }
}

/** Synthesize `midiPath` and write an MP3 to `mp3Path`. */
export async function renderMp3(midiPath: string, mp3Path: string): Promise<void> {
  const soundfont = await findSoundfont();
  const wav = mp3Path.replace(/\.mp3$/, '') + '.tmp.wav';
  try {
    // -n: no MIDI input driver, -i: not interactive, -g: gain (default 0.2 is quiet).
    await tool('fluidsynth', ['-ni', '-g', '0.8', '-r', '44100', '-F', wav, soundfont, midiPath]);
    await tool('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-codec:a', 'libmp3lame', '-q:a', '4', mp3Path]);
  } finally {
    await rm(wav, { force: true });
  }
}
