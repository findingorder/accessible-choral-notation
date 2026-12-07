import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { defaultLayout, parseLayout } from '../dist/settings.js';

test('layout file is valid, omitted settings use defaults, and invalid settings are rejected', async () => {
  parseLayout(JSON.parse(await readFile('default-layout.json', 'utf8')));
  assert.deepEqual(parseLayout({}), defaultLayout);
  assert.equal(defaultLayout.noteColorMode, 'monochrome');
  for (const mode of ['monochrome', 'pitch-based']) assert.equal(parseLayout({ noteColorMode: mode }).noteColorMode, mode);
  for (const mode of ['standard', 'monochrome', 'pitch-based']) assert.equal(parseLayout({ lineColorMode: mode }).lineColorMode, mode);
  for (const value of [null, [], { systems: 1.5 }, { systems: 0 }, { width: 100 },
    { systems: 20 }, { systemStep: 10 }, { serifFont: '' }, { typo: 1 }, { pages: 0 }, { pages: 1.5 }, { pitchIndexPages: 'never' }, { musicMeasuresPerSystem: 0 }, { musicMeasuresPerSystem: 2.5 }, { musicMeasuresPerSystem: 'five' }, { lineColorMode: 'invalid' }, { lineColorMode: 1 }, { noteColorMode: 'standard' }, { noteColorMode: 1 }, { noteColorMode: null }]) {
    assert.throws(() => parseLayout(value));
  }
});

test('CLI reads custom layout, preserves output on bad JSON, and overwrites both outputs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'acn-layout-'));
  try {
    const config = join(dir, 'custom layout.json');
    const output = join(dir, 'blank.svg');
    const svg = join(dir, 'blank-page-1.svg');
    const pdf = join(dir, 'blank.pdf');
    const run = (short = false) => spawnSync(process.execPath, ['dist/cli.js', ...(short ? ['-b', '-g', '-l', config, '-o', output] : ['--blank', '--svg', '--layout', config, '--output', output])], { encoding: 'utf8' });
    await writeFile(config, JSON.stringify({ systems: 2, measuresPerSystem: 3, serifFont: 'Georgia, serif', measureNumberGap: 8 }));
    assert.equal(run().status, 0);
    assert.ok(!(await readdir(dir)).includes('blank.svg'));
    const result = await readFile(svg, 'utf8');
    assert.equal(run(true).status, 0);
    assert.equal(await readFile(svg, 'utf8'), result);
    assert.match(result, /font-family="Georgia, serif"/);
    assert.match(result, />4<\/text>/);
    assert.doesNotMatch(result, />5<\/text>/);
    assert.equal((result.match(/<line /g) ?? []).length, 31);
    await writeFile(config, '{bad json');
    const invalid = run();
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /Cannot load layout/);
    assert.equal(await readFile(svg, 'utf8'), result);
    await writeFile(config, '{}');
    await writeFile(svg, 'stale');
    await writeFile(pdf, 'stale');
    assert.equal(run().status, 0);
    assert.match(await readFile(svg, 'utf8'), /<svg/);
    assert.equal((await readFile(pdf)).subarray(0, 5).toString(), '%PDF-');
    assert.ok(!(await readdir(dir)).some(name => name.endsWith('.png')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

 test('CLI requires named options and supports help aliases', () => {
  for (const flag of ['--help', '-h']) {
    const result = spawnSync(process.execPath, ['dist/cli.js', flag], { encoding: 'utf8' });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /--blank/);
  }
  for (const args of [[], ['blank'], ['--blank', 'output.svg'], ['--unknown'], ['--layout']]) {
    const result = spawnSync(process.execPath, ['dist/cli.js', ...args], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.ok(result.stderr.trim());
  }
});

test('multiple-page CLI writes the configured pages with odd-page indexes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'acn-pages-'));
  try {
    const config = join(dir, 'layout.json');
    await writeFile(config, JSON.stringify({ pages: 4, pitchIndexPages: 'odd' }));
    const result = spawnSync(process.execPath, ['dist/cli.js', '-b', '-g', '-l', config, '-o', join(dir, 'score.svg')], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const pdf = await readFile(join(dir, 'score.pdf'), 'latin1');
    assert.ok(pdf.startsWith('%PDF-'));
    assert.match(pdf, /\/Count 4\b/);
    assert.match(pdf, /\/MediaBox \[0 0 612 792\]/);
    assert.doesNotMatch(pdf, /\/Subtype \/Image\b/);
    for (let page = 1; page <= 4; page++) {
      const base = join(dir, `score-page-${page}`);
      const svg = await readFile(base + '.svg', 'utf8');
      assert.equal(svg.includes('>Middle C</text>'), page % 2 === 1);
      assert.ok(svg.includes(`>${(page - 1) * 20 + 1}</text>`));
      assert.ok(!(await readdir(dir)).some(name => name.endsWith('.png')));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('without --svg, rendering keeps only the PDF and removes that output base\'s stale page SVGs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'acn-nosvg-'));
  try {
    const config = join(dir, 'layout.json');
    await writeFile(config, JSON.stringify({ pages: 2 }));
    for (const name of ['score-page-1.svg', 'score-page-7.svg', 'score-cover.svg', 'score-page-x.svg', 'other-page-1.svg', 'score.svg.bak']) await writeFile(join(dir, name), 'stale');
    const result = spawnSync(process.execPath, ['dist/cli.js', '-b', '-l', config, '-o', join(dir, 'score.svg')], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal((await readFile(join(dir, 'score.pdf'))).subarray(0, 5).toString(), '%PDF-');
    assert.deepEqual((await readdir(dir)).sort(), ['layout.json', 'other-page-1.svg', 'score-page-x.svg', 'score.pdf', 'score.svg.bak'], 'only this base\'s page/cover SVGs are removed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('scale lays music out on an enlarged page that prints at the real size', async () => {
  const { parseLayout, musicPageLayout } = await import('../dist/settings.js');
  const { renderSvg } = await import('../dist/svg.js');
  const { layoutBlankPage } = await import('../dist/layout.js');
  const p = parseLayout({ scale: 0.8, systems: 6, systemStep: 190 });
  const page = musicPageLayout(p);
  assert.equal(page.width, 1020);
  assert.equal(page.height, 1320);
  const unscaled = parseLayout({});
  assert.equal(musicPageLayout(unscaled), unscaled, 'scale 1 leaves the page unchanged');
  const svg = renderSvg(layoutBlankPage(page, 1), '', p);
  assert.match(svg, /width="8.5in" height="11in" viewBox="0 0 1020 1320"/);
  assert.throws(() => parseLayout({ systems: 6, systemStep: 190 }), /do not fit vertically/, 'unscaled, six staves do not fit');
  assert.throws(() => parseLayout({ scale: 0 }), /positive/);
  assert.throws(() => parseLayout({ scale: 3 }), /at most 2/);
});

