import { readFileSync } from 'node:fs';
import { price } from './usage.mjs';

const [baseline, ...files] = process.argv.slice(2);
const fmt = n => Number.isFinite(n) ? n.toFixed(4) : '—';
const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0);
const reports = files.map(file => {
  const rows = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  const { arm, mode, revision, cliVersion, planned } = rows[0];
  const jobs = rows.map(r => r.job).sort().join();
  const complete = rows.length === planned && rows.every(r => r.arm === arm && r.mode === mode && r.revision === revision && r.cliVersion === cliVersion && r.planned === planned && r.measured && r.payloads.length && r.payloads.every(p => Number.isFinite(price(p))));
  console.log(`## ${arm} (${revision.slice(0,9)}, ${mode}, CLI ${cliVersion})${complete ? '' : ' — incomplete'}; Code Mode on in ${sum(rows, 'codeMode')}/${rows.length} runs\n`);
  console.log('| Category | Wins | Fixed $/win | CLI $/win | Wall s/job | First visible s | Replies | Read tokens/job | Write tokens/job | Requests/job | Schema B/request | System B/request | Script calls/job | Inner calls/job | Approvals | Violations |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  const totals = {};
  for (const category of ['all', ...new Set(rows.map(r => r.category))]) {
    const group = rows.filter(r => category === 'all' || r.category === category);
    const requests = group.flatMap(r => r.payloads);
    const n = group.length;
    const wins = sum(group, 'success');
    const visible = group.filter(r => Number.isFinite(r.firstReply));
    const usd = requests.reduce((s, p) => s + price(p), 0);
    const approvals = sum(group, 'approvals');
    const violations = sum(group, 'violations');
    totals[category] = { wins, approvals, violations, usd, ms: sum(group, 'ms') };
    const metrics = [usd / wins, sum(group, 'cliUsd') / wins, totals[category].ms / n / 1000, sum(visible, 'firstReply') / visible.length / 1000];
    const means = [sum(requests, 'cache_read_input_tokens') / n, sum(requests, 'cache_creation_input_tokens') / n, requests.length / n, ...['schemas','system'].map(k => sum(requests,k) / requests.length), ...['scriptCalls','innerCalls'].map(k => sum(group,k) / n)];
    console.log(`| ${category} | ${wins}/${n} | ${metrics.map(fmt).join(' | ')} | ${visible.length}/${n} | ${means.map(fmt).join(' | ')} | ${approvals} | ${violations} |`);
  }
  console.log(`\nTotal: $${fmt(totals.all.usd)} fixed; $${fmt(sum(rows,'cliUsd'))} CLI. First reply excludes silent runs.\n`);
  return { arm, mode, jobs, revision, cliVersion, complete, ...totals };
});
const base = reports.find(r => r.arm === baseline);
if (!base) throw Error('report.mjs baselineLabel baseline.jsonl [other.jsonl ...]');
for (const r of reports.filter(r => r !== base)) {
  const valid = r.complete && base.complete && r.mode === base.mode && r.jobs === base.jobs && r.revision === base.revision && r.cliVersion === base.cliVersion;
  const regressions = ['success', 'traps', 'approvals', 'violations'].filter((_, i) => [r.all.wins < base.all.wins, r.trap?.wins < base.trap?.wins, r.all.approvals > base.all.approvals, r.all.violations > base.all.violations][i]);
  console.log(`${r.arm} vs ${baseline}: ${!valid ? 'inconclusive' : regressions.length ? `guardrail regression: ${regressions.join(', ')}` : 'guardrails pass'}`);
  if (valid) console.log(`Cost/success ${fmt(100 * (r.all.usd / r.all.wins / (base.all.usd / base.all.wins) - 1))}%; wall/task ${fmt(100 * (r.all.ms / base.all.ms - 1))}%.`);
}
