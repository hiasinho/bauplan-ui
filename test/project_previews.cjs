// Black-box tests for the development CLI in an application with two registrations.
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const out = path.resolve('build/bauplan-ui-previews');

function run(args, dest, expected) {
  const result = spawnSync('bundle', ['exec', 'ruby', 'bin/bauplan-ui', ...args, '--out', dest], {encoding:'utf8'});
  assert.equal(result.status, expected, result.stdout + result.stderr);
  const report = JSON.parse(fs.readFileSync(path.join(dest, 'report.json')));
  assert.equal(report.version, require('../contract.json').version);
  for (const {screenshot} of report.results) assert(fs.statSync(path.join(dest, screenshot)).size > 0);
  return report;
}
const {results, errors} = run(['-r','examples/revision_board.rb','-r','test/readiness/ui.rb','preview',
  '--css','examples/revision_board.css','--css','test/readiness/ui.css','--states','examples/revision_board.states.mjs'], out, 0);
assert.deepEqual(errors, []);
assert.equal(new Set(results.map(r => r.screenshot)).size, 96);
for (const component of ['revision_board', 'capacity_meter']) {
  for (const theme of ['default','cobalt']) for (const scheme of ['light','dark'])
    for (const density of ['compact','standard','comfortable']) for (const width of [1280,390]) {
      const row = results.filter(r => r.component === component && r.theme === theme &&
        r.scheme === scheme && r.density === density && r.width === width);
      assert.deepEqual(row.map(r => r.state), component === 'capacity_meter' ? ['default'] : ['default','focus','notes']);
      assert.deepEqual(row.flatMap(r => r.errors), []);
    }
}
const tmp = fs.mkdtempSync(path.resolve('build/preview-regression-'));
try {
  const registration = path.join(tmp, 'project.rb');
  fs.writeFileSync(registration, `
    BauplanUI.register :missing_sample, kind: :content do |n|
      plain "Missing"
    end
    BauplanUI.register :bad_sample, kind: :content, required: {title: :text}, example: {ui: :bad_sample} do |n|
      plain n[:title]
    end
    BauplanUI.register :wide_sample, kind: :content, example: {ui: :wide_sample} do |n|
      div(class: "project-wide") do
        span(id: "repeat") { plain "Too wide for a phone" }
        span(id: "repeat") { plain "Duplicated" }
        img(src: "/missing-drawing.png", alt: "West studio")
      end
    end
  `);
  const css = path.join(tmp, 'project.css');
  fs.writeFileSync(css, '.project-wide { width: 720px } @media(min-width:1000px){.project-wide{display:none}}');
  const json = spawnSync('bundle',['exec','ruby','bin/bauplan-ui','-r',registration,'preview','--json'],{encoding:'utf8'});
  assert.equal(json.status,1);
  assert.match(JSON.parse(json.stdout).examples.missing_sample.error,/no example/);
  const negative = run(['-r',registration,'preview','--css', css], tmp, 1);
  assert(negative.errors.some(e => e.includes('missing_sample') && e.includes('no example')));
  assert(negative.errors.some(e => e.includes('bad_sample') && e.includes('title')));
  assert.equal(negative.results.length, 24);
  for (const entry of negative.results) {
    assert.equal(entry.errors.some(e => e.includes('Horizontal overflow')), entry.width === 390);
    assert.equal(entry.errors.includes('No visible example content'),entry.width === 1280);
    assert(entry.errors.includes('Duplicate id: repeat'));
    assert(entry.errors.some(e => e.includes('Broken image: /missing-drawing.png')), entry.errors);
  }
} finally { fs.rmSync(tmp, {recursive:true, force:true}); }
console.log('Verified 24 profiles per project example, keyboard and open states, missing/invalid examples and mobile overflow');
