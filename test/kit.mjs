// Small made-up projects with real Git and a stand-in AI whose edits each test writes itself.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-deep-'));
process.env.MEET_TEAMMATE_HOME = path.join(root, 'app');
export const W = await import('../app/lib/work.mjs');
export const G = await import('../app/lib/merge.mjs');
export const P = await import('../app/lib/project.mjs');
export const { review, summary, html } = await import('../app/lib/report.mjs');
const { plug } = await import('../app/lib/engines.mjs');
test.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

export const does = {};
export const log = [];
export const auditor = { say: null };
const put = (cwd) => (f, fn) => { const p = path.join(cwd, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, fn(fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')); };
plug({ id: 'stand-in', name: 'Stand-in', models: {}, async ask(job) {
  log.push(job.step + (job.about && job.about.id ? ':' + job.about.id : ''));
  if (job.step === 'locate') return { items: job.about.items.map((i) => ({ id: i.id, sure: true, places: (does[i.id].places || []).map(([file, line_text]) => ({ file, line_text, what: 'x' })), how: '', question: '', options: [], after: does[i.id].after || [], ...(does[i.id].locate ? does[i.id].locate(i, job) : {}) })) };
  if (job.step === 'build') { const b = does[job.about.id]; const f = job.about.adjust ? b.adjust : /CHECK OUTPUT/.test(job.prompt) ? b.repair : b.edit; return (f && (await f(put(job.cwd), job.cwd, job))) || { status: 'done', summary: 'ok', affects: '', question: '', options: [] }; }
  return (auditor.say && auditor.say(job.about)) || { items: job.about.built.map((i) => ({ id: i.id, verdict: 'done', file: '', added_line: '', note: '' })), left_out: job.about.left.map((i) => ({ id: i.id, verdict: 'absent' })), extras: [] };
} });
export const use = { sort: 'stand-in', check: 'stand-in', build: 'stand-in', audit: 'stand-in' };
export const sh = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
let n = 0;
export function proj(files, { name = 'p' + ++n, commit = true } = {}) {
  const d = path.join(root, name);
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }
  sh(d, 'init', '-q', '-b', 'main'); sh(d, 'config', 'user.name', 'Jay'); sh(d, 'config', 'user.email', 'jay@example.com'); sh(d, 'config', 'core.autocrlf', 'false');
  if (commit) { sh(d, 'add', '-A'); sh(d, 'commit', '-qm', 'start'); }
  return d;
}
// An online copy, and a colleague who works on it from another computer.
export function online(d) {
  const far = d + '-far.git';
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', far]);
  sh(d, 'remote', 'add', 'origin', far); sh(d, 'push', '-q', '-u', 'origin', 'main');
  const o = d + '-other';
  execFileSync('git', ['clone', '-q', far, o], { stdio: 'pipe' });
  sh(o, 'config', 'user.name', 'Ravi'); sh(o, 'config', 'user.email', 'ravi@example.com');
  return { far, o, push(f, t) { sh(o, 'pull', '-q'); fs.mkdirSync(path.dirname(path.join(o, f)), { recursive: true }); fs.writeFileSync(path.join(o, f), t); sh(o, 'add', '-A'); sh(o, 'commit', '-qm', 'Ravi ' + f); sh(o, 'push', '-q'); } };
}
export function meet(items, title = 'Weekly') {
  const id = 'm' + ++n;
  const f = path.join(root, id + '.json');
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(here, '../app/samples/bakery.meeting.json'), 'utf8')), id, title }));
  const m = W.Meeting.open(f);
  const list = items.map((i, k) => { does['D' + (k + 1)] = i; const status = i.status || 'finalized'; return { id: 'D' + (k + 1), title: i.title || 'T' + k, status, sorted: status, change: i.change || i.title || 'c', values: (i.values || []).map((value) => ({ name: 'v', value })), earlier: [], quotes: [{ at: '0:01', t: 1, line: 'S1', speaker: 'Asha', quote: 'do it' }], agreement: [], doubts: [], holds: [], screens: [], place: { words: i.words || '', page: '', part: '', visible: i.visible || [], address: '' }, options: [], question: status === 'conflict' ? 'Which one?' : '', reason: '' }; });
  fs.writeFileSync(m.file('sorted.json'), JSON.stringify({ items: list, jobs: [], loose: [] }));
  return m;
}
export const swap = (a, b, more = {}) => ({ title: 'Headline ' + b, visible: [a], values: [b], places: [['index.html', a === 'Two' ? `<p>${a}</p>` : `<h1>${a}</h1>`]], edit: (put) => put('index.html', (s) => s.replace(a, b)), ...more });
export const page = { 'index.html': '<html>\n<h1>Old</h1>\n<p>Two</p>\n</html>\n', 'b.txt': 'one\n' };
export const pack = (cmd, more = {}) => JSON.stringify({ scripts: { test: cmd }, ...more });
export const state = (m) => Object.fromEntries(Object.entries(m.run.items).map(([k, v]) => [k, v.state]));
export const go = async (m, d) => { await W.build(m, d, { use }); await W.audit(m, { use }); return state(m); };
export const ok = (m) => G.mark(m, m.run.head);
export const why = async (p) => { try { await p; return 'ok'; } catch (e) { return `${e.kind || 'NO KIND'}: ${e.message}`; } };
