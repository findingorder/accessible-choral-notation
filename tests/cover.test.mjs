import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultLayout, parseLayout } from '../dist/settings.js';
import { loadLayout } from '../dist/layout-settings.js';
import { flourishHref, layoutCover, parseMarkup } from '../dist/cover.js';
import { createTextMeasurer } from '../dist/text-metrics.js';

const measure = createTextMeasurer();
const cover = {
  color: '#92278F', title: 'Magnificat',
  credits: [{ role: 'Composed by', name: 'M^r. Howells' }],
  imprint: '*Dallas.* Edited and Printed by *M^r P. Russell*\nin an Avenue',
  dedication: 'For the Tenors of the Choir of *A Church*\nThis year of our Lord *MMXXIII* on the Thursday\nin the Twenty-Fourth Week after Pentecost',
};
const render = (overrides = {}) => layoutCover(parseLayout(JSON.parse(JSON.stringify({ cover: { ...cover, ...overrides } }))), measure);
const text = (scene, role) => scene.shapes.filter(s => s.role === role);

test('cover settings merge with defaults and reject malformed values', async () => {
  const shared = JSON.parse(await readFile('default-layout.json', 'utf8'));
  assert.equal(parseLayout(shared).cover.genre, 'Anthem');
  const parsed = parseLayout({ cover: { title: 'X' } });
  assert.equal(parsed.cover.article, defaultLayout.cover.article, 'omitted cover fields keep defaults');
  assert.equal(parseLayout({}).cover.title, '', 'no cover unless a title is set');
  for (const bad of [{ color: 'red' }, { color: '#12345' }, { credits: [{ role: 'By' }] }, { credits: 'Rutter' },
    { credits: [{ role: 'a', name: 'b', extra: 1 }] }, { typo: '' }, { title: 'two\nlines' }, { edition: 3 }]) {
    assert.throws(() => parseLayout({ cover: bad }), undefined, JSON.stringify(bad));
  }
  assert.throws(() => parseLayout({ cover: [] }));
});

test('a score layout cover overlays the shared cover defaults field by field', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'acn-cover-'));
  try {
    const score = join(dir, 'piece.acn.json');
    await writeFile(join(dir, 'piece.acn-layout.json'), JSON.stringify({ leftTitle: '', centerTitle: '', rightTitle: '', centerSubtitle: '', cover: { title: 'Piece', color: '#E48312' } }));
    const settings = await loadLayout(undefined, score);
    assert.equal(settings.cover.title, 'Piece');
    assert.equal(settings.cover.color, '#E48312');
    assert.equal(settings.cover.genre, 'Anthem', 'genre still comes from default-layout.json');
    assert.match(settings.cover.edition, /Abridged Edition/);
    assert.match(settings.cover.otherParts, /diverse and sundry/, 'the other-parts line is a separate default');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the "other parts" edition line appears only when the score includes portions of other parts', () => {
  const settings = parseLayout({ cover: { ...cover, edition: 'An *Abridged Edition* showing the *Tenor Part*', otherParts: 'with diverse and sundry portions of other parts' } });
  assert.ok(!JSON.stringify(layoutCover(settings, measure)).includes('diverse'), 'omitted by default');
  assert.ok(JSON.stringify(layoutCover(settings, measure, true)).includes('diverse'), 'shown when other parts are present');
  assert.ok(JSON.stringify(layoutCover(settings, measure)).includes('Abridged'), 'the edition line itself remains');
});

test('the flourish is recolored by rewriting its palette', () => {
  const png = Buffer.from(flourishHref('#92278F').split(',')[1], 'base64');
  assert.equal(png[24], 8, '8-bit palette image');
  assert.equal(png[25], 3, 'indexed color');
  const plte = png.indexOf('PLTE');
  const length = png.readUInt32BE(plte - 4);
  for (let i = 0; i < length; i += 3) assert.deepEqual([...png.subarray(plte + 4 + i, plte + 7 + i)], [0x92, 0x27, 0x8f]);
});

test('markup switches fonts with *...* and raises ^letters', () => {
  const runs = parseMarkup('*Dallas.* by *M^r P.*', { font: 'script', size: 10 }, { font: 'roman', size: 5 });
  assert.deepEqual(runs.map(r => [r.text, r.font, !!r.sup]), [['Dallas.', 'roman', false], [' by ', 'script', false], ['M', 'roman', false], ['r', 'roman', true], [' P.', 'roman', false]]);
});

test('cover lays out title, flourish, genre, credits, and script paragraphs in one color', () => {
  const scene = render();
  assert.equal(text(scene, 'cover-title').map(s => s.text).join(''), 'MAGNIFICAT', 'small-caps title');
  assert.equal(text(scene, 'cover-genre').map(s => s.text).join(''), 'Anthem');
  assert.equal(text(scene, 'cover-article').map(s => s.text).join(''), 'AN');
  assert.equal(text(scene, 'cover-credit-role').map(s => s.text).join(''), 'Composed by');
  assert.equal(scene.shapes.filter(s => s.kind === 'image' && s.role === 'cover-flourish').length, 1);
  for (const s of scene.shapes.filter(s => s.kind === 'text')) assert.equal(s.fill, '#92278F');
  assert.equal(new Set(text(scene, 'cover-text').filter(s => s.fontFamily.startsWith('Palace')).map(s => Math.round(s.y + s.size * 0.35))).size, 5, 'five script lines');
  assert.match(scene.description, /Magnificat.*Anthem in score.*Composed by Mr\. Howells/);
  // The superscript r sits above the line with the abbreviation's period under it.
  const name = text(scene, 'cover-credit-name');
  const r = name.find(s => s.text === 'r'), dot = name.find(s => s.text === '.'), m = name.find(s => s.text === 'M');
  assert.ok(r.y + r.size * 0.35 < m.y + m.size * 0.35 - 5, 'r is raised');
  assert.ok(Math.abs((dot.x + measure('.', dot.size, dot.fontFamily) / 2) - (r.x + measure('r', r.size, r.fontFamily) / 2)) < 0.5, 'period centered under r');
  // Each title glyph stays on the page.
  for (const s of scene.shapes.filter(s => s.kind === 'text')) assert.ok(s.x >= 0 && s.x < scene.width && s.y > 0 && s.y < scene.height);
});

test('long titles wrap to balanced lines; two credits sit side by side; long text lifts the upper cover', () => {
  const long = render({ title: 'Tomorrow Shall Be My Dancing Day' });
  const lines = new Set(text(long, 'cover-title').map(s => Math.round(s.y + s.size * 0.35)));
  assert.equal(lines.size, 2);
  const two = render({ credits: [{ role: 'Composed by', name: 'M^r. Sosa' }, { role: 'Arranged by', name: 'M^r. Henderson' }] });
  const roles = text(two, 'cover-credit-role');
  assert.equal(new Set(roles.map(s => Math.round(s.y + s.size * 0.35))).size, 1, 'roles share a baseline');
  const sosa = roles.filter(s => roles.indexOf(s) < 'Composed by'.length), henderson = roles.filter(s => roles.indexOf(s) >= 'Composed by'.length);
  assert.ok(Math.max(...sosa.map(s => s.x)) < Math.min(...henderson.map(s => s.x)));
  const flourishY = scene => scene.shapes.find(s => s.role === 'cover-flourish').y;
  const tall = render({ edition: 'A *Transposed Edition* featuring the *Tenor Part*\nline two\nline three\nline four\nline five' });
  assert.ok(flourishY(tall) < flourishY(render()), 'longer lower text raises the upper cover');
  assert.ok(Math.max(...text(tall, 'cover-text').map(s => s.y)) < tall.height - 48);
});
