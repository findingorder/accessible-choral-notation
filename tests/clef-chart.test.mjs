import test from 'node:test';
import assert from 'node:assert/strict';
import { appendClefChart, clefChartShapes, footerLines, panelHeight } from '../dist/clef-chart.js';
import { parseLayout } from '../dist/settings.js';
import { createTextMeasurer } from '../dist/text-metrics.js';

const measure = createTextMeasurer();
const settings = parseLayout({});
const page = (pageNumber, bottom) => ({ width: settings.width, height: settings.height, fontFamily: 'Roboto', pageNumber, hasPitchIndex: false, title: 'T',
  shapes: [{ kind: 'line', x1: 48, y1: bottom, x2: 768, y2: bottom, color: '#000000', width: 1 }] });
const roles = shapes => new Set(shapes.map(s => s.role));

test('the notice always carries the current year', () => {
  assert.match(footerLines(2031)[0], /Copyright © 2031 Finding Order Software LLC/);
  const shapes = clefChartShapes(settings, measure, 400, 1, new Date().getFullYear());
  assert.ok(shapes.some(s => s.role === 'copyright' && s.text.includes(`© ${new Date().getFullYear()}`)));
  for (const role of ['clef-chart-title', 'clef-chart-clef', 'cc-badge', 'acn-logotype', 'acorn-logo']) assert.ok(roles(shapes).has(role), role);
  assert.equal(shapes.filter(s => s.role === 'clef-chart-clef').length, 3, 'treble, bass, and tenor clefs');
});

test('the chart follows the score\'s line and note colors', () => {
  const colored = clefChartShapes(parseLayout({ noteColorMode: 'pitch-based', lineColorMode: 'monochrome' }), measure, 400, 1, 2026);
  assert.ok(colored.some(s => s.kind === 'ellipse' && s.fill === '#7F00FF'), 'pitch-colored index');
  assert.ok(!colored.some(s => s.role === 'clef-chart-line' && ['#e53935', '#4589cf'].includes(s.color)), 'no red/blue lines in monochrome');
  const standard = clefChartShapes(settings, measure, 400, 1, 2026);
  assert.ok(standard.some(s => s.role === 'clef-chart-line' && s.color === '#e53935'), 'red E lines in standard mode');
});

test('placed at the foot of the last page when it fits, else on a new even page after an odd last page', () => {
  const roomy = appendClefChart([page(1, 100), page(2, 300)], settings, measure, 2026);
  assert.equal(roomy.length, 2);
  const placed = roomy[1].shapes.filter(s => s.role === 'copyright');
  assert.ok(placed.length && Math.max(...placed.map(s => s.y)) < settings.height - settings.margin);
  const title = roomy[1].shapes.find(s => s.role === 'clef-chart-title');
  assert.ok(title.y > 300, 'below the music');

  const fullOdd = appendClefChart([page(1, 950)], settings, measure, 2026);
  assert.equal(fullOdd.length, 2, 'blank even page receives the chart');
  assert.equal(fullOdd[1].pageNumber, 2);
  assert.ok(fullOdd[1].shapes.some(s => s.role === 'page-number' && s.text === '2'));
  assert.ok(fullOdd[1].shapes.some(s => s.role === 'clef-chart-title'));

  const fullEven = appendClefChart([page(1, 100), page(2, 950)], settings, measure, 2026);
  assert.equal(fullEven.length, 2);
  assert.ok(!fullEven[1].shapes.some(s => s.role === 'clef-chart-title'), 'no room and no blank page: omitted');

  const tight = settings.height - settings.margin - 36 - panelHeight(0.8);
  const shrunk = appendClefChart([page(1, tight)], settings, measure, 2026)[0];
  assert.ok(shrunk.shapes.some(s => s.role === 'clef-chart-title'), 'the stave may shrink to fit');
});

test('with a front cover, the panel fills an unnumbered back cover that follows an even page', () => {
  const even = appendClefChart([page(1, 100), page(2, 300)], settings, measure, 2026, true);
  assert.equal(even.length, 3);
  assert.ok(!even[1].shapes.some(s => s.role === 'clef-chart-title'), 'not on the last music page');
  const back = even[2];
  assert.ok(back.shapes.some(s => s.role === 'clef-chart-title') && back.shapes.some(s => s.role === 'copyright'));
  assert.ok(!back.shapes.some(s => s.role === 'page-number'), 'back cover is unnumbered');
  assert.match(back.description, /Back cover/);
  const odd = appendClefChart([page(1, 100)], settings, measure, 2026, true);
  assert.equal(odd.length, 3, 'a blank page keeps the back cover after an even page');
  assert.equal(odd[1].shapes.length, 0);
});
