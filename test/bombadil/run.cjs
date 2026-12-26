// Advisory Bombadil exploration of the disposable Rails fixture and the built docs.
// BOMBADIL=/path/to/bombadil node test/bombadil/run.cjs [--time 20s] [forms declarative docs]
// Exits 0 when no property failed, 2 on a violation and 1 when the run itself broke.
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const readline = require('node:readline');
const { parseArgs } = require('node:util');

const VERSION = '0.9.0';
const SHA256 = {
  'linux-x64': '8c5d4a2963a2856931f3251630c5627b8b5e84cd1c5f02f0198f6db23c00b7a4',
  'linux-arm64': '8e3203b60dd072436373b087e6d6da889460052a0b173ef75400a051bfbd8ba7',
  'darwin-arm64': '032a89982290e4170f04ef723b8773d452eae7b18e00eeb7c7befb3a1209a837'
};
const root = path.resolve(__dirname, '../..');
const output = path.join(root, 'build/bombadil');
const site = path.join(root, 'build/site');
const TARGETS = {
  forms: { start: startRails, spec: 'forms.ts', path: '/projects/1/edit', size: [390, 844] },
  declarative: { start: startRails, spec: 'forms.ts', path: '/projects/1/edit?declarative=1&theme=dark', size: [1024, 768] },
  docs: { start: startDocs, spec: 'docs.ts', path: '/index.html', size: [390, 844] }
};
let explorer;
let interrupted = 0;

function signal(child, name) {
  try { process.kill(-child.pid, name); } catch (error) { if (error.code !== 'ESRCH') throw error; }
}

// Each child leads its own process group, so Chrome and Puma go down with it.
function launch(command, args, options) {
  const child = spawn(command, args, { cwd: root, detached: true, ...options });
  const closed = new Promise(resolve => {
    child.once('error', error => resolve({ error }));
    child.once('close', (code, name) => resolve({ code, signal: name }));
  });
  return { child, closed };
}

async function within(promise, milliseconds, message) {
  let timer;
  const expired = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), milliseconds); });
  try { return await Promise.race([promise, expired]); } finally { clearTimeout(timer); }
}

async function startRails(name) {
  const log = fs.openSync(path.join(output, `${name}.server.log`), 'w');
  const { child, closed } = launch('bundle', ['exec', 'ruby', 'test/rails/server.rb'], { stdio: ['pipe', 'pipe', log] });
  fs.closeSync(log);
  const stop = async () => {
    child.stdin.end(); // The fixture deletes its temporary database when stdin closes.
    await within(closed, 10_000, 'Rails did not stop').catch(() => { signal(child, 'SIGKILL'); return closed; });
  };
  try {
    const announced = new Promise(resolve => {
      let text = '';
      child.stdout.on('data', data => {
        const url = (text += data).match(/^(http:\/\/127\.0\.0\.1:\d+)\n/m);
        if (url) resolve(url[1]);
      });
    });
    const exited = closed.then(() => { throw new Error(`Rails exited early, see ${name}.server.log`); });
    return { url: await within(Promise.race([announced, exited]), 60_000, 'Rails did not announce its URL'), stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

async function startDocs() {
  if (!fs.existsSync(path.join(site, 'index.html'))) throw new Error('build/site is missing: run ruby bin/build && ruby site/build.rb');
  const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
    '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain' };
  const server = http.createServer((request, response) => {
    let file;
    try { file = path.join(site, decodeURIComponent(new URL(request.url, 'http://localhost').pathname)); } catch {}
    if (file?.endsWith(path.sep)) file += 'index.html';
    if (!file?.startsWith(site + path.sep)) return response.writeHead(404).end();
    fs.readFile(file, (error, body) => error ? response.writeHead(404).end()
      : response.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(body));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    stop: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); })
  };
}

function findBinary() {
  const candidates = process.env.BOMBADIL ? [path.resolve(process.env.BOMBADIL)]
    : (process.env.PATH ?? '').split(path.delimiter).map(dir => path.join(dir, 'bombadil'));
  const binary = candidates.find(file => fs.existsSync(file));
  if (!binary) throw new Error(`Bombadil ${VERSION} not found: set BOMBADIL to the executable`);
  const expected = SHA256[`${process.platform}-${process.arch}`];
  if (!expected) throw new Error(`Bombadil ${VERSION} has no pinned build for ${process.platform}-${process.arch}`);
  const actual = createHash('sha256').update(fs.readFileSync(binary)).digest('hex');
  if (actual !== expected) throw new Error(`${binary} is not the pinned Bombadil ${VERSION} (sha256 ${actual})`);
  return binary;
}

// A run that never saved or never got a 422 has not tested much. Say so.
async function countSubmissions(binary, trace) {
  const { child, closed } = launch(binary, ['trace', trace, '--json'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const seen = new Map();
  let states = 0;
  for await (const line of readline.createInterface({ input: child.stdout })) {
    const { metadata } = JSON.parse(line);
    if (!metadata) continue; // The last line says why the run ended.
    states++;
    const { snapshots } = metadata;
    for (const { at, status, reloaded } of snapshots.find(({ name }) => name === 'submissions')?.value ?? []) seen.set(`${at} ${reloaded}`, reloaded ? 'reloaded' : status);
  }
  await closed;
  const statuses = [...seen.values()];
  const count = test => statuses.filter(test).length;
  return { states, saved: count(status => status < 300), rejected: count(status => status === 422),
    reloaded: count(status => status === 'reloaded') };
}

async function explore(binary, name, time) {
  const target = TARGETS[name];
  const trace = path.join(output, `${name}.bin`);
  const server = await target.start(name);
  const log = fs.createWriteStream(path.join(output, `${name}.log`));
  try {
    // Instrumenting inline scripts re-serializes the page, which drops a textarea's leading newline.
    const args = ['browser', 'test', '--headless', '--instrument-javascript', 'files', '--exit-on-violation', '--time-limit', `${time}s`,
      '--width', target.size[0], '--height', target.size[1], '--output-path', trace, '--output-path-overwrite',
      ...(process.env.BOMBADIL_NO_SANDBOX ? ['--no-sandbox'] : []),
      server.url + target.path, path.join(__dirname, target.spec)].map(String);
    const { child, closed } = launch(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    explorer = child;
    let text = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', data => { text += data; log.write(data); });
    }
    const result = await within(closed, (time + 60) * 1000, 'Bombadil did not stop')
      .catch(async error => { signal(child, 'SIGKILL'); await closed; return { error }; });
    explorer = undefined;
    signal(child, 'SIGKILL'); // Chrome must not outlive the explorer.
    const violations = [...text.matchAll(/^(\w+) was violated:/gm)].map(match => match[1]);
    const status = result.code === 0 ? 'passed' : result.code === 2 ? 'violated' : 'broken';
    if (status !== 'passed') console.error(text.split('\n').filter(line => !/^\d\d:\d\d\.\d{3} /.test(line)).join('\n').trim());
    const { states, ...submissions } = fs.existsSync(trace) ? await countSubmissions(binary, trace) : {};
    return { target: name, status, violations, states, ...(target.start === startRails && submissions), trace: path.relative(root, trace),
      ...(result.error && { error: result.error.message }) };
  } finally {
    await new Promise(resolve => log.end(resolve));
    await server.stop();
  }
}

(async () => {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { time: { type: 'string', default: '20s' } } });
  const time = Number(values.time.match(/^([1-9]\d*)s?$/)?.[1]);
  if (!time) throw new Error('--time takes whole seconds, such as 20s');
  const names = positionals.length ? positionals : Object.keys(TARGETS);
  const unknown = names.filter(name => !Object.hasOwn(TARGETS, name));
  if (unknown.length) throw new Error(`Unknown target ${unknown.join(', ')}: use ${Object.keys(TARGETS).join(', ')}`);
  const binary = findBinary();
  fs.rmSync(output, { recursive: true, force: true });
  fs.mkdirSync(output, { recursive: true });
  const results = [];
  for (const name of names) {
    if (interrupted) break;
    const result = await explore(binary, name, time)
      .catch(error => ({ target: name, status: 'broken', violations: [], error: error.message }));
    results.push(result);
    console.log(`${name}: ${[result.status, ...result.violations, result.error].filter(Boolean).join(' ')}` +
      (result.states ? `, ${result.states} states` : '') +
      ('saved' in result ? `, ${result.saved} saved, ${result.rejected} rejected, ${result.reloaded} reloaded` : ''));
  }
  fs.writeFileSync(path.join(output, 'summary.json'),
    JSON.stringify({ bombadil: VERSION, advisory: true, seconds: time, results }, null, 2) + '\n');
  process.exitCode = interrupted ? 128 + interrupted : results.some(({ status }) => status === 'broken') ? 1
    : results.some(({ status }) => status === 'violated') ? 2 : 0;
})().catch(error => { console.error(error.message); process.exitCode = 1; });

// Stop exploring and let the usual cleanup run. The fixture also exits if this process dies.
for (const [name, number] of Object.entries({ SIGINT: 2, SIGTERM: 15 })) {
  process.on(name, () => {
    interrupted = number;
    const child = explorer;
    if (!child) return;
    child.kill('SIGINT');
    setTimeout(() => signal(child, 'SIGKILL'), 10_000).unref();
  });
}
