// Section state labels: an explicit <state-label> element directly below a
// heading becomes a designed badge on the heading row.
//
// The syntax is deliberately explicit rather than inferred from prose shape, so
// every malformed use is a *detectable* mistake. These tests care as much about
// the diagnostics as about the happy path — an unrecognised custom element
// renders as nothing at all in a browser, so silence is the worst failure mode.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMarkdownRenderer } from '../src/render.mjs';

const md = createMarkdownRenderer();

function render(src) {
  const env = {};
  const html = md.render(src, env);
  return { html, warnings: env.stateLabelWarnings || [] };
}

const STATES = ['rough-draft', 'in-progress', 'ready', 'verified', 'stale'];

test('each state renders a badge carrying its own state class', () => {
  for (const state of STATES) {
    const { html, warnings } = render(`## Section\n\n<state-label state="${state}" date="2026-08-17" />\n`);
    assert.match(html, new RegExp(`class="state-label state-${state}"`), state);
    assert.match(html, /<span class="state-label-date">2026-08-17<\/span>/);
    assert.deepEqual(warnings, [], `${state} should not warn`);
  }
});

test('each state has a default display text', () => {
  const expected = {
    'rough-draft': 'Rough draft',
    'in-progress': 'In progress',
    'ready': 'Ready for review',
    'verified': 'Verified',
    'stale': 'Stale',
  };
  for (const [state, text] of Object.entries(expected)) {
    const { html } = render(`## S\n\n<state-label state="${state}" />\n`);
    assert.match(html, new RegExp(`<span class="state-label-text">${text}</span>`), state);
  }
});

test('the label attribute overrides the default wording', () => {
  const { html } = render('## S\n\n<state-label state="in-progress" label="Rozpracováno" />\n');
  assert.match(html, /<span class="state-label-text">Rozpracováno<\/span>/);
});

test('the date renders verbatim, whatever its shape', () => {
  const { html, warnings } = render('## S\n\n<state-label state="verified" date="17 Aug 2026" />\n');
  assert.match(html, /<span class="state-label-date">17 Aug 2026<\/span>/);
  assert.deepEqual(warnings, []);
});

test('omitting the date omits the date span', () => {
  const { html } = render('## S\n\n<state-label state="rough-draft" />\n');
  assert.match(html, /class="state-label state-rough-draft"/);
  assert.doesNotMatch(html, /state-label-date/);
});

test('a bare open tag works as well as a self-closing one', () => {
  const { html, warnings } = render('## S\n\n<state-label state="stale" date="2026-08-17">\n');
  assert.match(html, /class="state-label state-stale"/);
  assert.deepEqual(warnings, []);
});

test('single-quoted attributes are accepted', () => {
  const { html, warnings } = render("## S\n\n<state-label state='ready' date='2026-08-17' />\n");
  assert.match(html, /class="state-label state-ready"/);
  assert.deepEqual(warnings, []);
});

test('the badge is emitted inside the heading, not as a sibling block', () => {
  const { html } = render('## 3. Architecture\n\n<state-label state="stale" date="2026-08-17" />\n\nBody.\n');
  assert.match(html, /<span class="state-label state-stale".*?<\/span><\/h2>/s);
  // The raw element must not survive into the output.
  assert.doesNotMatch(html, /<state-label/);
});

test('only the labelled heading is marked as a flex row', () => {
  const { html } = render('## Labelled\n\n<state-label state="verified" />\n\n## Plain\n\nBody.\n');
  assert.match(html, /<h2 id="labelled"[^>]*class="has-state-label"/);
  assert.match(html, /<h2 id="plain" tabindex="-1">/);
});

test('heading slugs are identical with and without a label', () => {
  const a = render('## 3. Architecture\n\n<state-label state="stale" />\n').html;
  const b = render('## 3. Architecture\n').html;
  const idOf = (html) => html.match(/id="([^"]+)"/)[1];
  assert.equal(idOf(a), idOf(b));
  assert.equal(idOf(a), '3-architecture');
});

test('every state carries a shape-distinct icon', () => {
  const seen = new Set();
  for (const state of STATES) {
    const { html } = render(`## S\n\n<state-label state="${state}" />\n`);
    const svg = html.match(/<svg class="state-label-icon".*?<\/svg>/s);
    assert.ok(svg, `${state} should render an inline SVG icon`);
    seen.add(svg[0]);
  }
  assert.equal(seen.size, 5, 'each state needs its own geometry, not just its own colour');
});

// ── Diagnostics ──────────────────────────────────────────────────────────────

test('an unknown state is reported and marked in the page', () => {
  const { html, warnings } = render('## S\n\n<state-label state="staale" date="2026-08-17" />\n');
  assert.match(html, /class="state-label state-error"/);
  assert.match(html, /staale/);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /unknown state.*staale/i);
  assert.equal(warnings[0].line, 3);
});

test('a missing state attribute is reported and marked in the page', () => {
  const { html, warnings } = render('## S\n\n<state-label date="2026-08-17" />\n');
  assert.match(html, /class="state-label state-error"/);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /missing.*state/i);
});

test('the paired form is reported and marked, since it parses as a paragraph', () => {
  const { html, warnings } = render('## S\n\n<state-label state="stale"></state-label>\n');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /one line|self-clos/i);
  // Must be visible in the page too — an unknown element renders as nothing,
  // so a console-only warning would leave a blank with no explanation.
  assert.match(html, /class="state-label state-error"/);
  assert.doesNotMatch(html, /<state-label/);
});

test('attributes split over several lines are reported and marked', () => {
  const { html, warnings } = render('## S\n\n<state-label\n  state="stale"\n  date="2026-08-17" />\n');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /one line|self-clos/i);
  assert.match(html, /class="state-label state-error"/);
  assert.doesNotMatch(html, /<state-label\n/);
});

test('marking a stray element leaves the surrounding prose intact', () => {
  const { html } = render('## S\n\nUse <state-label state="stale"> here.\n');
  assert.match(html, /Use /);
  assert.match(html, / here\./);
  assert.match(html, /class="state-label state-error"/);
});

test('a label that does not follow a heading is reported and marked', () => {
  const { html, warnings } = render('## S\n\nIntro prose.\n\n<state-label state="stale" />\n');
  assert.match(html, /class="state-label state-error"/);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /follow a heading/i);
});

test('a label inside a fenced code block is left alone and does not warn', () => {
  const src = [
    '# Docs', '',
    '```markdown',
    '## 1. Overview', '',
    '<state-label state="verified" date="2026-08-17" />',
    '```', '',
  ].join('\n');
  const { html, warnings } = render(src);
  assert.doesNotMatch(html, /class="state-label/);
  assert.deepEqual(warnings, []);
  // The example survives verbatim as code. Decode first: highlight.js splits the
  // tag across nested spans, so the raw HTML is not contiguous.
  const code = html.match(/<pre><code[^>]*>([\s\S]*?)<\/code><\/pre>/)[1];
  const text = code.replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  assert.match(text, /<state-label state="verified" date="2026-08-17" \/>/);
});

test('a document with no labels renders byte-identically to a stock renderer', async () => {
  const { default: MarkdownIt } = await import('markdown-it');
  const src = [
    '# Title', '',
    '## One', '',
    'Body text with **bold** and `code`.', '',
    '### Two', '',
    '- a', '- b', '',
  ].join('\n');
  const plain = new MarkdownIt({ html: true, linkify: true, typographer: true })
    .disable('replacements')
    .render(src);
  const { html, warnings } = render(src);
  const strip = (h) => h
    .replace(/ id="[^"]*"/g, '')
    .replace(/ tabindex="-1"/g, '')
    .replace(/<a class="anchor"[^>]*>#<\/a> /g, '');
  assert.equal(strip(html), strip(plain));
  assert.doesNotMatch(html, /state-label|state-summary|has-state-label/);
  assert.deepEqual(warnings, []);
});

// ── Document-level summary ───────────────────────────────────────────────────

const DOC = [
  '# Solution', '',
  'Intro paragraph.', '',
  '## 1. Overview', '',
  '<state-label state="verified" date="2026-08-17" />', '',
  'Overview body.', '',
  '## 2. Environments', '',
  '<state-label state="stale" date="2026-08-17" />', '',
  '## 3. Architecture', '',
  '<state-label state="stale" date="2026-08-17" />', '',
  '## 4. Operations', '',
  '<state-label state="rough-draft" date="—" />', '',
].join('\n');

test('the summary tallies each state once, in canonical order', () => {
  const { html } = render(DOC);
  const items = [...html.matchAll(/state-summary-item state-([a-z-]+)"[^>]*>.*?<span class="state-summary-count">(\d+)<\/span>\s*([^<]+)</gs)]
    .map(m => [m[1], m[2], m[3].trim()]);
  assert.deepEqual(items, [
    ['rough-draft', '1', 'Rough draft'],
    ['verified', '1', 'Verified'],
    ['stale', '2', 'Stale'],
  ]);
});

test('the summary sits directly after the document h1', () => {
  assert.match(render(DOC).html, /<\/h1>\s*<div class="state-summary"/);
});

test('the summary leads the document when there is no h1', () => {
  const { html } = render('## Only section\n\n<state-label state="in-progress" />\n');
  assert.match(html, /^<div class="state-summary"/);
});

test('a quoted h1 does not capture the summary', () => {
  const { html } = render('> # Quoted title\n\n## Section\n\n<state-label state="stale" />\n');
  assert.doesNotMatch(html, /<blockquote>[\s\S]*state-summary[\s\S]*<\/blockquote>/);
  assert.match(html, /^<div class="state-summary"/);
});

test('a document with no labels gets no summary', () => {
  assert.doesNotMatch(render('# Title\n\n## Section\n\nBody.\n').html, /state-summary/);
});

test('the summary uses the custom wording when one is given', () => {
  const { html } = render('# T\n\n## A\n\n<state-label state="in-progress" label="Rozpracováno" />\n');
  assert.match(html, /state-summary-count">1<\/span> Rozpracováno</);
});

test('an errored label is not counted in the summary', () => {
  const { html } = render('# T\n\n## A\n\n<state-label state="bogus" />\n\n## B\n\n<state-label state="stale" />\n');
  const items = [...html.matchAll(/state-summary-item state-([a-z-]+)"/g)].map(m => m[1]);
  assert.deepEqual(items, ['stale']);
});

// ── Warning reporter ─────────────────────────────────────────────────────────

test('warnings are reported with file and line, and are silent when clean', async () => {
  const { reportStateLabelWarnings } = await import('../src/state-labels.mjs');

  const env = {};
  md.render('## S\n\n<state-label state="nope" />\n', env);
  const lines = [];
  const count = reportStateLabelWarnings(env, 'solution.md', (m) => lines.push(m));
  assert.equal(count, 1);
  assert.match(lines[0], /^solution\.md:3 /);
  assert.match(lines[0], /unknown state "nope"/);

  const clean = {};
  md.render('## S\n\n<state-label state="stale" />\n', clean);
  const quiet = [];
  assert.equal(reportStateLabelWarnings(clean, 'solution.md', (m) => quiet.push(m)), 0);
  assert.deepEqual(quiet, []);
});
