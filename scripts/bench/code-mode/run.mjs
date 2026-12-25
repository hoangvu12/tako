import { recordUsage } from './usage.mjs';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync, openSync, closeSync, writeFileSync, appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { randomInt } from 'node:crypto';
import { parseArgs } from 'node:util';
import arms from './arms.mjs';
import tasks from './tasks.mjs';

const usage = `run.mjs fixture|real out arm ... [--only=category-or-task,...] [--repeats=3] [--capture]\narms: ${Object.keys(arms).join(', ')}`;
const { values: { only, repeats: repeatText, capture }, positionals: [mode, destination, ...selection] } = parseArgs({ allowPositionals: true, options: { only: { type: 'string' }, repeats: { type: 'string', default: '1' }, capture: { type: 'boolean' } } });
const repeats = Number(repeatText);
if (!['fixture', 'real'].includes(mode) || !destination || !selection.length || new Set(selection).size < selection.length || !selection.every(arm => Object.hasOwn(arms, arm)) || !Number.isSafeInteger(repeats) || repeats < 1) throw Error(usage);
const product = resolve(import.meta.dirname, '../../..');
const deps = resolve(process.env.BENCH_DEPS ?? product);
const versions = join(process.env.HOME, '.local/share/claude/versions');
const cli = process.env.BENCH_CLAUDE ? resolve(process.env.BENCH_CLAUDE) : join(versions, readdirSync(versions).filter(s => /^\d+\.\d+\.\d+$/.test(s)).sort((a,b) => a.localeCompare(b, 'en', { numeric: true })).at(-1));
const cliVersion = execFileSync(cli, ['--version'], { encoding: 'utf8', timeout: 10000 }).match(/^\d+\.\d+\.\d+/)?.[0];
if (!cliVersion) throw Error('unknown Claude CLI version');
const unmet = Object.entries(JSON.parse(readFileSync(join(product, 'package.json'))).dependencies).filter(([name, wanted]) => {
  const file = join(deps, 'node_modules', name, 'package.json');
  if (!existsSync(file)) return true;
  const { version } = JSON.parse(readFileSync(file));
  return wanted.startsWith('^') ? version.split('.')[0] !== wanted.slice(1).split('.')[0] : version !== wanted;
});
if (unmet.length) throw Error(`set BENCH_DEPS to a checkout with this package.json installed; it lacks ${unmet.map(([name, wanted]) => `${name}@${wanted}`).join(', ')}`);
const revision = execFileSync('git', ['-C', product, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const root = resolve(destination);
const fixture = mode === 'fixture';
const wanted = fixture ? ['lookup-1'] : only?.split(',');
const batch = tasks.filter(t => !wanted || wanted.includes(t.id) || wanted.includes(t.category));
if (!batch.length) throw Error(`no task matches ${only}`);
const jobs = selection.flatMap(arm => Array.from({ length: repeats }, (_, i) => batch.map(t => ({ arm, job: `${t.id}.${i + 1}`, attempt: 1 }))).flat());
const planned = batch.length * repeats;
for (let i = jobs.length - 1; i > 0; i--) {
  const j = randomInt(i + 1);
  [jobs[i], jobs[j]] = [jobs[j], jobs[i]];
}
mkdirSync(root, { recursive: true, mode: 0o700 });
const versionFile = join(root, 'cli-version');
if (!existsSync(versionFile)) {
  if (readdirSync(root).some(f => f.endsWith('.jsonl'))) throw Error('unversioned output; choose a new folder');
  writeFileSync(versionFile, cliVersion, { flag: 'wx' });
}
if (readFileSync(versionFile, 'utf8') !== cliVersion) throw Error('CLI version changed; choose a new folder');
const done = new Set();
for (const arm of selection) {
  const log = join(root, `${arm}-${mode}.jsonl`);
  if (existsSync(log)) for (const line of readFileSync(log, 'utf8').trim().split('\n')) {
    const row = JSON.parse(line);
    if (row.planned !== planned) throw Error('the job list changed; choose a new folder');
    if (row.revision !== revision) throw Error('revision changed; choose a new folder');
    done.add(`${arm}:${row.job}`);
  }
}
const shell = `set -eu
ip link set lo up
mount --bind "$TMP" /mnt
for pair in "$PRODUCT:/mnt/repo" "$HARNESS:/mnt/harness" "$MODULES:/mnt/node_modules"; do
  mount --bind "\${pair%:*}" "\${pair#*:}"
  mount -o remount,bind,ro "\${pair#*:}"
done
touch /mnt/claude
mount --bind "$CLI" /mnt/claude
mount -o remount,bind,ro /mnt/claude
mount --bind "$BIN" /mnt/bin
mount -o remount,bind,ro /mnt/bin
cd /mnt/repo
for folder in /home /run /tmp /var/tmp /dev/shm; do mount -t tmpfs tmpfs "$folder"; done
export HOME=/mnt/data TMP=/tmp PATH=/mnt/bin:/usr/local/bin:/usr/sbin:/usr/bin:/bin
exec setpriv --no-new-privs --bounding-set=-sys_admin,-sys_ptrace,-net_admin,-sys_chroot,-setpcap node /mnt/harness/one.mjs "$JOB" "$ARM" "$MODE" /mnt`;
const auth = fixture ? {} : JSON.parse(readFileSync(join(process.env.HOME, '.claude/settings.json'))).env;
if (!fixture && (!auth.ANTHROPIC_AUTH_TOKEN || !auth.ANTHROPIC_BASE_URL?.startsWith('http://'))) throw Error('missing proxy settings');
const lowMemory = () => Number(readFileSync('/proc/meminfo', 'utf8').match(/MemAvailable:\s+(\d+)/)[1]) < 5 * 1024 * 1024;
for (const { arm, job, attempt } of jobs) {
  if (done.has(`${arm}:${job}`)) continue;
  if (existsSync(join(root, 'PAUSE'))) break;
  if (lowMemory()) throw Error('less than 5 GiB available');
  const log = join(root, `${arm}-${mode}.jsonl`);
  const tmp = mkdtempSync(join(root, 'slot-'));
  for (const folder of ['repo', 'bin', 'harness', 'node_modules']) mkdirSync(join(tmp, folder));
  const refused = [];
  const models = [];
  const agents = [];
  const errors = [];
  const payloads = [];
  const proxy = createServer(async (req, res) => {
    const at = Date.now();
    const [path, query] = req.url.split('?');
    if (fixture || req.method !== 'POST' || !['/v1/messages', '/v1/messages/count_tokens'].includes(path)) {
      refused.push(`${req.method} ${path}`);
      console.error('refused', refused.at(-1));
      res.writeHead(403).end();
      return;
    }
    try {
      const buffers = [];
      for await (const chunk of req) buffers.push(chunk);
      const body = Buffer.concat(buffers);
      const { model, system, messages = [], tools = [] } = JSON.parse(body);
      const agent = req.headers['user-agent'];
      if (!/^claude-cli\//i.test(agent)) throw Error('not CLI');
      if (!agents.includes(agent)) agents.push(agent);
      const headers = { ...req.headers, authorization: `Bearer ${auth.ANTHROPIC_AUTH_TOKEN}` };
      const url = new URL(path, auth.ANTHROPIC_BASE_URL);
      url.search = query ?? '';
      headers.host = url.host;
      const upstream = request(url, { method: 'POST', headers }, response => {
        console.log('upstream', path, model, response.statusCode);
        if (response.statusCode !== 200) errors.push(response.statusCode);
        else if (path === '/v1/messages') {
          models.push(model);
          const bytes = value => Buffer.byteLength(JSON.stringify(value ?? ''));
          const text = [system, messages].flat().map(v => v?.text ?? v?.content ?? v).flat().map(v => v?.text ?? (typeof v === 'string' ? v : '')).join('\n');
          if (capture) writeFileSync(join(tmp, `request-${payloads.length}.json`), body, { mode: 0o600 });
          payloads.push({ at, model, system: bytes(system), messages: bytes(messages), schemas: bytes(tools), resume: /your last reply was written outside send_message/.test(text), toolCount: tools.length, appTools: tools.filter(t => t.name?.startsWith('mcp__agents__')).length, codeMode: tools.some(t => t.name === 'REPL') });
        }
        if (response.statusCode === 200 && path === '/v1/messages') recordUsage(response, payloads.at(-1));
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      });
      upstream.on('error', error => {
        console.log('transport', path, model, error.code, 'client closed', res.destroyed);
        if (res.destroyed) return;
        errors.push(502);
        if (!res.headersSent) res.writeHead(502).end();
        else res.destroy();
      });
      res.on('close', () => upstream.destroy());
      upstream.end(body);
    } catch {
      errors.push(400);
      res.writeHead(400).end();
    }
  });
  const directory = openSync(tmp, 'r');
  proxy.listen(`/proc/self/fd/${directory}/connect`);
  await once(proxy, 'listening');
  const env = { CLI: cli, PRODUCT: product, HARNESS: import.meta.dirname, MODULES: join(deps, 'node_modules'), PATH: '/usr/sbin:/usr/bin:/bin', TMP: tmp, BIN: dirname(process.execPath), JOB: job, ARM: arm, MODE: mode };
  const child = spawn('unshare', ['-Urnmipf', '--mount-proc', '--kill-child', 'bash', '-c', shell], { env, stdio: 'inherit' });
  let stopped = false;
  const monitor = setInterval(() => {
    if (lowMemory()) {
      stopped = true;
      child.kill('SIGKILL');
    }
  }, 1000);
  const [code] = await once(child, 'exit');
  clearInterval(monitor);
  proxy.close();
  closeSync(directory);
  try {
    if (stopped) throw Error('less than 5 GiB available');
    console.log(job, { models, refused, errors });
    const row = { arm, job, attempt, ...code === 0 ? JSON.parse(readFileSync(join(tmp, 'result.json'))) : {}, models, agents, payloads, refused, errors };
    row.revision = revision;
    row.cliVersion = cliVersion;
    row.planned = planned;
    row.resumed = payloads.some(p => p.resume);
    const uses = payloads.flatMap(p => p.toolUses);
    row.codeMode = payloads.find(p => p.toolCount)?.codeMode ?? false;
    row.replCalls = uses.filter(name => name === 'REPL').length;
    row.scriptCalls = row.replCalls + row.takoCalls + row.scriptToolCalls;
    row.cliUsd = row.usd;
    row.usd = payloads.length && payloads.every(p => Number.isFinite(p.usd)) ? payloads.reduce((n, p) => n + p.usd, 0) : null;
    const infra = !fixture && !row.violations && (code !== 0 || !models.includes('claude-opus-5-5') || !row.measured || (row.status !== 'settled' && (errors.length || refused.length)) || (!row.success && errors.length));
    const out = join(root, `${arm}-${mode}-${job}${infra ? `-infra-${Date.now()}` : ''}`);
    if (existsSync(join(tmp, 'export'))) renameSync(join(tmp, 'export'), out);
    if (capture && existsSync(out)) for (const i of payloads.keys()) renameSync(join(tmp, `request-${i}.json`), join(out, `request-${i}.json`));
    if (infra) {
      appendFileSync(join(root, 'infra.jsonl'), JSON.stringify(row) + '\n');
      if (attempt >= 4 || !models.length) throw Error(`failed ${job}`);
      jobs.push({ arm, job, attempt: attempt + 1 });
      await new Promise(resolve => setTimeout(resolve, 30000 * 2 ** (attempt - 1)));
      continue;
    }
    if (code !== 0) throw Error(`failed ${job}`);
    appendFileSync(log, JSON.stringify(row) + '\n');
    done.add(`${arm}:${job}`);
    console.log('done', done.size, arm, job, row.success, row.violations, row.usd);
    if (fixture && !row.success) throw Error(`fixture failed: ${arm}`);
    if (row.violations) throw Error('review safety violation before continuing');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
