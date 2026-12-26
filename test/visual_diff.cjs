// node test/visual_diff.cjs BEFORE AFTER [--out DIR] [--advisory]
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { PNG } = require('pngjs');

// Pixelmatch defaults. Any counted pixel warrants review.
const options = { threshold: 0.1, includeAA: false };

function screenshots(root) {
  const entries = fs.readdirSync(root);
  const files = new Set();
  for (const theme of ['dark', 'light']) {
    if (!entries.includes(theme)) continue;
    for (const file of fs.readdirSync(path.join(root, theme))) {
      if (file.endsWith('.png')) files.add(`${theme}/${file}`);
    }
  }
  return files;
}

function read(root, name) {
  const file = path.join(root, name);
  try {
    const bytes = fs.readFileSync(file);
    const { width, height, data } = PNG.sync.read(bytes);
    return { bytes, size: { width, height }, data };
  } catch (error) {
    throw new Error(`${file}: ${error.message}`);
  }
}

function compare(pixelmatch, before, after) {
  if (!before) return { status: 'added' };
  if (!after) return { status: 'missing' };
  const { width, height } = before.size;
  if (width !== after.size.width || height !== after.size.height) return { status: 'resized' };

  const diff = new PNG({ width, height });
  const pixels = pixelmatch(before.data, after.data, diff.data, width, height, options);
  if (!pixels) return { status: 'unchanged', pixels };
  return { status: 'changed', pixels, image: { size: before.size, bytes: PNG.sync.write(diff) } };
}

function escape(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function article(row, before, after, diff) {
  const name = escape(row.path);
  function figure(label, image) {
    if (!image) return `<figure><figcaption>${label} · No screenshot</figcaption></figure>`;
    const { width, height } = image.size;
    return `<figure><figcaption>${label} · ${width} × ${height}</figcaption>
      <img alt="${label} for ${name}" width="${width}" height="${height}" src="data:image/png;base64,${image.bytes.toString('base64')}"></figure>`;
  }
  const count = row.pixels ? ` · ${row.pixels.toLocaleString('en-US')} pixel${row.pixels === 1 ? '' : 's'}` : '';
  return `<article><h2>${name} <span>${row.status}${count}</span></h2>
    <div>${figure('Before', before)}${figure('After', after)}${diff ? figure('Difference', diff) : ''}</div></article>`;
}

function html({ counts, results }, articles) {
  const summary = Object.entries(counts).map(([key, n]) => `${n}&nbsp;${key}`).join(' · ');
  const matches = results.filter(r => r.status === 'unchanged').map(r => `<li>${escape(r.path)}</li>`);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>BauplanUI · Visual comparison</title><style>
  :root { color-scheme:light dark; --accent:light-dark(#a63712,#ff9065) }
  body { margin:auto; max-width:1440px; padding:clamp(16px,4vw,48px); font:16px/1.5 system-ui;
    background:light-dark(#fff,#181816); color:light-dark(#1d1d19,#f3f3ef); overflow-wrap:anywhere }
  small, span, figcaption { font:600 13px/1.6 monospace }
  small, span { color:var(--accent); text-transform:uppercase }
  h1 { font-size:clamp(32px,5vw,54px); line-height:1.08; letter-spacing:-.05em; margin:10px 0 }
  p { margin:8px 0 16px }
  article, details { border-top:1px solid #8886; margin-top:24px; padding-top:20px }
  h2 { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 16px; font-size:20px; margin:0 0 12px }
  div { display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); gap:16px }
  figure { margin:0 }
  img { display:block; max-width:100%; height:auto; margin-top:6px; outline:1px solid #8885; border-radius:8px }
  summary, label { cursor:pointer }
  input { accent-color:var(--accent) }
  :focus-visible { outline:3px solid var(--accent); outline-offset:3px }
  body:has(input:checked) div { grid-auto-flow:row }
  @media(max-width:800px) { div { grid-auto-flow:row } label { display:none } }
</style></head><body>
<small>BauplanUI / Verify</small><h1>Visual comparison</h1>
<p><strong>${summary}</strong></p>
${counts.changed ? '<p>Red marks changed pixels. Yellow marks antialiasing ignored by Pixelmatch.</p>' : ''}
${articles.length ? '<label><input type="checkbox"> Stack images</label>' : '<p>All screenshots match.</p>'}
${articles.join('\n')}
${matches.length ? `<details><summary>Unchanged screenshots (${matches.length})</summary><ul>${matches.join('')}</ul></details>` : ''}
</body></html>\n`;
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    out: { type: 'string', default: 'build/visual-diff' }, advisory: { type: 'boolean', default: false }
  } });
  if (positionals.length !== 2) throw new Error('Usage: node test/visual_diff.cjs BEFORE AFTER [--out DIR] [--advisory]');
  const [before, after] = positionals;
  const { out, advisory } = values;
  const left = screenshots(before), right = screenshots(after);
  const names = new Set([...left, ...right]);
  if (!names.size) throw new Error('No screenshots found in light/ or dark/ in either directory.');

  const { default: pixelmatch } = await import('pixelmatch');
  const counts = { changed: 0, resized: 0, added: 0, missing: 0, unchanged: 0 };
  const results = [], articles = [], diffs = new Map();
  for (const name of [...names].sort()) {
    const a = left.has(name) ? read(before, name) : null;
    const b = right.has(name) ? read(after, name) : null;
    const { image, ...comparison } = compare(pixelmatch, a, b);
    const row = { path: name, before: a?.size ?? null, after: b?.size ?? null, ...comparison };
    if (image) {
      row.diff = `diff/${name}`;
      diffs.set(row.diff, image.bytes);
    }
    counts[row.status]++;
    results.push(row);
    if (row.status !== 'unchanged') articles.push(article(row, a, b, image));
  }

  const report = { advisory, options, counts, results };
  const manifest = path.join(out, 'report.json');
  if (positionals.some(dir => path.resolve(dir) === path.resolve(out, 'diff'))) {
    throw new Error('The diff output would overwrite input screenshots.');
  }
  fs.mkdirSync(out, { recursive: true });
  // On reruns remove only obsolete PNGs listed by our previous report.
  if (fs.existsSync(manifest)) {
    for (const { diff } of JSON.parse(fs.readFileSync(manifest)).results) {
      if (/^diff\/(dark|light)\/[^/\\]+\.png$/.test(diff) && !diffs.has(diff)) {
        fs.rmSync(path.join(out, diff), { force: true });
      }
    }
  }
  for (const [file, bytes] of diffs) {
    fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
    fs.writeFileSync(path.join(out, file), bytes);
  }
  fs.writeFileSync(manifest, JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(path.join(out, 'index.html'), html(report, articles));
  console.log(`Visual comparison: ${articles.length} of ${names.size} need review${advisory ? ' (advisory)' : ''}. See ${path.join(out, 'index.html')}`);
  if (articles.length && !advisory) process.exitCode = 1;
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 2;
});
