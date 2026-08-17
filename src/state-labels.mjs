// Section state labels — a markdown-it plugin.
//
// An explicit element directly below a heading is lifted onto the heading row
// as a badge:
//
//   ## 3. Architecture
//
//   <state-label state="stale" date="2026-08-17" />
//
// The syntax is explicit rather than inferred from the shape of a paragraph, so
// intent is never in doubt and every malformed use can be *reported* instead of
// silently ignored. That matters more than usual here: a browser renders an
// unrecognised custom element as nothing at all, so a typo would otherwise
// produce a blank space and no clue.
//
// Detection runs on the token stream, which is what keeps a fenced ```markdown
// example of the syntax from being consumed by the syntax — a fence is a
// `fence` token, never an `html_block`.

// State → default display text. `label="…"` overrides it, so a document can use
// its own wording, or another language, without losing the state semantics.
const STATES = {
  'rough-draft': 'Rough draft',
  'in-progress': 'In progress',
  'ready': 'Ready for review',
  'verified': 'Verified',
  'stale': 'Stale',
};

// Reading order for the summary: roughest work first, most-decayed last.
const ORDER = ['rough-draft', 'in-progress', 'ready', 'verified', 'stale'];

// One 16px glyph per state, distinguished by *shape* and not only by colour —
// Ready and Verified are both green, so a ring and a check are what actually
// tell them apart. Knockout marks are painted white over a filled body, so they
// read correctly on any page background.
const ICONS = {
  'rough-draft': '<circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-dasharray="2 2.4" stroke-linecap="round"/>',
  'in-progress': '<circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="8" cy="8" r="2.4" fill="currentColor"/>',
  'ready': '<circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="2.2"/>',
  'verified': '<circle cx="8" cy="8" r="7.2" fill="currentColor"/><path d="M4.6 8.3l2.2 2.2 4.6-4.7" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  'stale': '<path d="M7.1 2.2a1.05 1.05 0 0 1 1.8 0l5.9 10.6a1.05 1.05 0 0 1-.9 1.6H2.1a1.05 1.05 0 0 1-.9-1.6z" fill="currentColor"/><path d="M8 6.3v3.3" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><circle cx="8" cy="11.9" r="1" fill="#fff"/>',
  'error': '<circle cx="8" cy="8" r="7.2" fill="currentColor"/><path d="M5.4 5.4l5.2 5.2M10.6 5.4l-5.2 5.2" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>',
};

const TAG = 'state-label';
// The whole block must be one tag and nothing else. markdown-it only produces an
// html_block for a lone tag on a single line; the paired and multi-line forms
// land inside a paragraph instead, and are diagnosed separately.
const TAG_RE = new RegExp(`^<${TAG}(\\s[^>]*?)?\\s*/?>$`, 'i');
const ATTR_RE = /([a-zA-Z_:][-\w:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const ONE_LINE_HINT = `a <${TAG}> must be a single self-closing tag on its own line, e.g. <${TAG} state="stale" date="2026-08-17" />`;

function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function parseAttrs(raw) {
  const attrs = {};
  if (!raw) return attrs;
  ATTR_RE.lastIndex = 0;
  let m;
  while ((m = ATTR_RE.exec(raw)) !== null) {
    attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return attrs;
}

function renderIcon(state) {
  return `<svg class="state-label-icon" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">${ICONS[state]}</svg>`;
}

function renderBadge({ state, text, date }) {
  return `<span class="state-label state-${state}" data-state="${state}">`
    + renderIcon(state)
    + `<span class="state-label-text">${esc(text)}</span>`
    + (date ? `<span class="state-label-date">${esc(date)}</span>` : '')
    + '</span>';
}

// Errors are rendered *into the page*, not only logged. An unrecognised custom
// element is invisible in a browser, so a badge that says what went wrong is the
// difference between a fixable mistake and a mystery blank.
function renderErrorBadge(text) {
  return `<span class="state-label state-error" data-state="error">`
    + renderIcon('error')
    + `<span class="state-label-text">${esc(text)}</span>`
    + '</span>';
}

// A one-line tally of how the document's sections stand.
function renderSummary(tally) {
  const items = ORDER.filter(k => tally.has(k)).map((k) => {
    const { count, text } = tally.get(k);
    return `<span class="state-summary-item state-${k}">${renderIcon(k)}`
      + `<span class="state-summary-count">${count}</span> ${esc(text)}</span>`;
  }).join('');
  return `<div class="state-summary" aria-label="Section state summary">`
    + `<span class="state-summary-title">Section state</span>${items}</div>\n`;
}

// Directly below the document title, so the tally reads as a property of the
// document. Falls back to the very top when there is no <h1>. The level check
// keeps a quoted or nested `# Title` from capturing the summary.
function summaryInsertionPoint(tokens) {
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type === 'heading_open' && tokens[i].tag === 'h1' && tokens[i].level === 0) {
      return i + 3; // heading_open, inline, heading_close
    }
  }
  return 0;
}

const lineOf = (token) => (token && token.map ? token.map[0] + 1 : 0);

// The element landed inside a paragraph, which means it was written in the
// paired form or with its attributes wrapped across lines — neither of which
// markdown-it turns into an html_block. Swap the offending tag for an error
// badge and drop its closing partner, leaving any surrounding prose alone.
// Rewriting only these tokens is what keeps a `<state-label>` mentioned inside a
// code span untouched, since that is a code_inline token, not html_inline.
function markStrayElements(children, onFound) {
  for (const child of children) {
    if (child.type !== 'html_inline') continue;
    const content = child.content.toLowerCase();
    if (content.startsWith(`</${TAG}`)) {
      child.content = '';
      continue;
    }
    if (!content.startsWith(`<${TAG}`)) continue;
    onFound();
    child.content = renderErrorBadge(`state-label: write it as one self-closing tag on its own line`);
  }
}

// Print whatever the last render collected. Callers supply `emit` so the live
// server can route this through its own coloured logger while `--export` writes
// plainly to the console. Returns the number reported.
export function reportStateLabelWarnings(env, file, emit = console.warn) {
  const warnings = env && env.stateLabelWarnings;
  if (!warnings || !warnings.length) return 0;
  for (const w of warnings) emit(`${file}:${w.line} ${w.message}`);
  return warnings.length;
}

export default function stateLabels(md) {
  // Must run after markdown-it-anchor's `anchor` rule so heading ids are already
  // assigned — a badge then cannot influence a slug.
  md.core.ruler.push('state_labels', (state) => {
    const tokens = state.tokens;
    const env = state.env || {};
    const warn = (line, message) => {
      (env.stateLabelWarnings || (env.stateLabelWarnings = [])).push({ line, message });
    };
    const tally = new Map();

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];

      // The element ended up inside a paragraph, which means it was written in
      // the paired form or with attributes wrapped across lines. Checking the
      // html_inline children (rather than the raw text) keeps a `<state-label>`
      // mentioned inside a code span from being mistaken for a real one.
      if (token.type === 'inline') {
        if (token.children) markStrayElements(token.children, () => {
          warn(lineOf(tokens[i - 1]) || lineOf(token), ONE_LINE_HINT);
        });
        continue;
      }

      if (token.type !== 'html_block') continue;
      const content = token.content.trim();
      if (!content.toLowerCase().includes(`<${TAG}`)) continue;

      const match = TAG_RE.exec(content);
      if (!match) {
        warn(lineOf(token), ONE_LINE_HINT);
        continue;
      }

      const attrs = parseAttrs(match[1]);
      const line = lineOf(token);

      if (!attrs.state) {
        warn(line, `<${TAG}> is missing its required "state" attribute (one of: ${ORDER.join(', ')})`);
        token.content = renderErrorBadge(`state-label: missing "state" attribute`);
        continue;
      }
      if (!Object.prototype.hasOwnProperty.call(STATES, attrs.state)) {
        warn(line, `<${TAG}> has an unknown state "${attrs.state}" (expected one of: ${ORDER.join(', ')})`);
        token.content = renderErrorBadge(`state-label: unknown state "${attrs.state}"`);
        continue;
      }
      if (!tokens[i - 1] || tokens[i - 1].type !== 'heading_close') {
        warn(line, `<${TAG}> must directly follow a heading — it labels the section that heading opens`);
        token.content = renderErrorBadge('state-label: must directly follow a heading');
        continue;
      }

      const label = {
        state: attrs.state,
        text: attrs.label || STATES[attrs.state],
        date: attrs.date || '',
      };
      const headingClose = tokens[i - 1];
      const headingOpen = tokens[i - 3];
      headingClose.meta = { ...headingClose.meta, stateLabel: label };
      if (headingOpen && headingOpen.type === 'heading_open') {
        headingOpen.attrJoin('class', 'has-state-label');
      }
      tokens.splice(i, 1);
      i--; // re-examine the token that shifted into this slot

      const seen = tally.get(label.state);
      if (seen) seen.count += 1;
      else tally.set(label.state, { count: 1, text: label.text });
    }

    if (tally.size) {
      const summary = new state.Token('html_block', '', 0);
      summary.content = renderSummary(tally);
      tokens.splice(summaryInsertionPoint(tokens), 0, summary);
    }
  });

  const defaultHeadingClose = md.renderer.rules.heading_close
    || ((tokens, idx, opts, _env, self) => self.renderToken(tokens, idx, opts));
  md.renderer.rules.heading_close = (tokens, idx, options, env, self) => {
    const label = tokens[idx].meta && tokens[idx].meta.stateLabel;
    return (label ? renderBadge(label) : '')
      + defaultHeadingClose(tokens, idx, options, env, self);
  };
}
