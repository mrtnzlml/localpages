// TOC sidebar behaviour, exercised in a real browser.
//
// toc.js runs in the page, so asserting on it needs a DOM. Rather than add a
// DOM-shim dependency to a project that keeps its stack deliberately short —
// and rather than assert against a stub, which would only prove the stub works
// — these tests render a real page and run headless Chrome over it with
// --dump-dom, which executes the inlined scripts and prints the resulting DOM.
//
// Chrome is not a project dependency: when it isn't installed these tests skip
// and the rest of the suite is unaffected.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createMarkdownRenderer } from '../src/render.mjs';
import { renderPage } from '../src/page.mjs';

const CHROME = process.env.CHROME_BIN
  || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const skip = fs.existsSync(CHROME) ? false : `headless Chrome not found at ${CHROME}`;

const SRC = [
  '# Solution', '',
  '## 3. Architecture', '',
  '<state-label state="stale" date="2026-08-17" />', '',
  'Body.', '',
  '## 4. Operations', '',
  'No label here.', '',
].join('\n');

// Render a page, run it through Chrome, return the post-JavaScript DOM.
function domFor(markdown) {
  const md = createMarkdownRenderer();
  const html = renderPage(md.render(markdown), { title: 't', currentFile: 't.md', docs: [] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'localpages-toc-'));
  const file = path.join(dir, 'page.html');
  fs.writeFileSync(file, html);
  try {
    return execFileSync(CHROME, [
      '--headless', '--disable-gpu', '--no-sandbox',
      '--dump-dom', '--virtual-time-budget=3000',
      `file://${file}`,
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function tocAnchors(dom) {
  const nav = dom.match(/<nav class="toc">(.*?)<\/nav>/s);
  assert.ok(nav, 'expected a rendered .toc sidebar');
  return [...nav[1].matchAll(/<a\b([^>]*)>(.*?)<\/a>/gs)]
    .map(([, attrs, inner]) => ({ attrs, inner }));
}

test('a TOC entry shows only the heading text, never the badge text', { skip }, () => {
  const anchors = tocAnchors(domFor(SRC));
  const arch = anchors.find(a => a.attrs.includes('#3-architecture'));
  assert.ok(arch, 'expected an entry for the labelled section');
  // Text nodes only — this is what the reader sees in the sidebar.
  const text = arch.inner.replace(/<[^>]*>/g, '').trim();
  assert.equal(text, '3. Architecture');
  assert.doesNotMatch(text, /Stale|2026-08-17/);
});

test('a labelled section gets a state dot in the TOC', { skip }, () => {
  const anchors = tocAnchors(domFor(SRC));
  const arch = anchors.find(a => a.attrs.includes('#3-architecture'));
  assert.match(arch.inner, /<span class="toc-state-dot state-stale"><\/span>/);
});

test('an unlabelled section gets no dot', { skip }, () => {
  const anchors = tocAnchors(domFor(SRC));
  const ops = anchors.find(a => a.attrs.includes('#4-operations'));
  assert.ok(ops, 'expected an entry for the unlabelled section');
  assert.doesNotMatch(ops.inner, /toc-state-dot/);
});

test('the badge itself survives into the rendered heading', { skip }, () => {
  const dom = domFor(SRC);
  assert.match(dom, /<h2 id="3-architecture"[^>]*class="has-state-label"/);
  assert.match(dom, /<span class="state-label state-stale" data-state="stale">/);
});
