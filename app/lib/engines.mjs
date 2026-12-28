// The two AI programs this app can use. Both are the makers' own, unchanged programs,
// started on this computer under the person's own sign-in. This app never sees or asks for
// a sign-in. Everything specific to one program is in this file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanEnv, find, run, target } from './proc.mjs';

export class EngineError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}

const LIMIT = /usage limit|session limit|weekly limit|hit your .{0,20}limit|rate.?limit|quota|resource.?exhausted|too many requests|\b429\b|out of credits/i;
const SIGNIN = /not signed in|isn't signed in|not logged in|please run \/login|authentication (?:required|error|failed)|unauthenticated|invalid.{0,20}(?:credential|token)|token.{0,20}expired|oauth|\b401\b/i;

function fail(name, r, text) {
  const said = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (r.why === 'stopped') return new EngineError('stopped', 'Stopped.');
  if (r.why === 'time') return new EngineError('time', `${name} took too long and was stopped.`);
  if (r.why === 'start') return new EngineError('missing', `${name} couldn’t be started.`);
  if (LIMIT.test(said)) return new EngineError('limit', `${name} reached your plan’s limit. ${said}`);
  if (SIGNIN.test(said)) return new EngineError('signin', `${name} isn’t signed in.`);
  return new EngineError('failed', `${name} didn’t finish. ${said || 'It gave no reason.'}`);
}

function parse(name, value, text) {
  if (value && typeof value === 'object') return value;
  const s = String(text || '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  try { const v = JSON.parse(s); if (v && typeof v === 'object') return v; } catch {}
  throw new EngineError('failed', `${name} answered in a form this app can’t read.`);
}

// job: { prompt, schema, cwd, folders, edit, look, model, timeout, signal }
//   edit: may change files in cwd.  look: may open files in cwd.  Neither ever gets a terminal.
const claude = {
  id: 'claude',
  name: 'Claude Code',
  models: { sort: 'haiku', check: 'sonnet', build: 'sonnet', audit: 'opus' },
  signIn: 'Open a terminal, type claude, and sign in with your Claude account.',
  install: 'https://code.claude.com/docs/en/setup',
  file: () => process.env.MEET_TEAMMATE_CLAUDE || find('claude'),
  args(job) {
    const tools = job.edit ? 'Read,Edit,Write,Glob,Grep' : job.look ? 'Read,Glob,Grep' : '';
    return ['-p', '--output-format', 'json', '--json-schema', JSON.stringify(job.schema), '--model', job.model, '--tools', tools, '--restricted', '--strict-mcp-config', '--no-session-persistence', '--disable-slash-commands', '--permission-mode', job.edit ? 'acceptEdits' : 'dontAsk', '--permission-prompts', 'none', ...(job.folders || []).flatMap((f) => ['--add-dir', f])];
  },
  async ask(job) {
    const at = target(this.file());
    const r = await run(at.file, [...at.args, ...this.args(job)], { cwd: job.cwd, input: job.prompt, env: cleanEnv({ CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY: '1' }), timeout: job.timeout, signal: job.signal, group: true });
    let env = null;
    try { env = JSON.parse(r.out); } catch { try { env = JSON.parse(r.out.trim().split('\n').pop()); } catch {} }
    if (!env || env.is_error || r.why) throw fail(this.name, r, env ? env.result : r.err || r.out);
    return parse(this.name, env.structured_output, env.result);
  },
  async status() {
    const at = target(this.file());
    const r = await run(at.file, [...at.args, 'auth', 'status'], { timeout: 20000, cwd: os.tmpdir() });
    try { const s = JSON.parse(r.out); return { signedIn: !!s.loggedIn, detail: [s.subscriptionType, s.authMethod].filter(Boolean).join(', ') }; } catch { return { signedIn: null }; }
  },
};

const antigravity = {
  id: 'antigravity',
  name: 'Antigravity',
  models: { sort: '', check: '', build: '', audit: '' }, // empty: whatever the plan offers first
  signIn: 'Open a terminal, type agy, and sign in with your Google account.',
  install: 'https://antigravity.google/docs/cli',
  file: () => process.env.MEET_TEAMMATE_AGY || find('agy'),
  // Its terminal can't be removed, so refuse to start when the person's own settings would
  // let it run commands without asking. Those settings are read, never changed.
  unsafe(home = os.homedir()) {
    let s;
    try { s = JSON.parse(fs.readFileSync(path.join(home, '.gemini', 'antigravity-cli', 'settings.json'), 'utf8').replace(/^\s*\/\/.*$/gm, '')); } catch { return null; }
    if (s.toolPermission === 'always-proceed') return 'Antigravity is set to run every command without asking (toolPermission: always-proceed).';
    const open = ((s.permissions && s.permissions.allow) || []).filter((r) => /^(command\((\*|regex:\.\*|(ba|z|)sh|node|python3?|npm|npx|curl|powershell)\)|command|mcp\(\*\)|write_file\((\*|\/)\))$/i.test(String(r).trim()));
    return open.length ? `Antigravity is allowed to run ${open.join(', ')} without asking.` : null;
  },
  args(job, schemaFile) {
    return ['--input-format', 'stream-json', '--output-format', 'stream-json', '--json-schema', schemaFile, '--mode', 'accept-edits', '--sandbox', '--print-timeout', Math.ceil((job.timeout || 600000) / 1000) + 's', ...(job.model ? ['--model', job.model] : []), ...(job.folders || []).flatMap((f) => ['--add-dir', f])];
  },
  async ask(job) {
    const risk = this.unsafe();
    if (risk) throw new EngineError('unsafe', risk + ' Change that in Antigravity’s settings, or use Claude Code.');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teammate-'));
    try {
      const schema = path.join(dir, 'answer.schema.json');
      fs.writeFileSync(schema, JSON.stringify(job.schema));
      const at = target(this.file());
      const input = JSON.stringify({ event: 'user', message: { content: job.prompt } }) + '\n';
      const r = await run(at.file, [...at.args, ...this.args(job, schema)], { cwd: job.cwd, input, timeout: (job.timeout || 600000) + 15000, signal: job.signal, group: true });
      let last = null;
      for (const line of r.out.split('\n')) { try { const e = JSON.parse(line); const env = e.result && typeof e.result === 'object' ? e.result : e; if (e.event === 'result' || e.type === 'result' || (env.status && env.response !== undefined)) last = env; } catch {} }
      if (!last || last.status !== 'SUCCESS' || r.why) throw fail(this.name, r, (last && last.error && (last.error.message || last.error)) || r.err || r.out.slice(-600));
      return parse(this.name, last.structured_output, last.response);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
  async status() {
    const risk = this.unsafe();
    return { signedIn: null, detail: risk || '' , risk };
  },
};

export const ENGINES = { claude, antigravity };
// The demo and the tests plug a stand-in in here. It is never offered as a real choice.
export const plug = (engine) => { ENGINES[engine.id] = engine; };

export async function available() {
  const out = [];
  for (const e of [claude, antigravity]) {
    const file = e.file();
    const s = file ? await e.status().catch(() => ({ signedIn: null })) : {};
    out.push({ id: e.id, name: e.name, installed: !!file, signedIn: file ? s.signedIn : false, detail: s.detail || '', risk: s.risk || null, signIn: e.signIn, install: e.install });
  }
  return out;
}

const usable = (e) => e.installed && e.signedIn !== false && !e.risk;

// One makes the changes, the other checks them when both are there: a reviewer that shares
// nothing with the builder, and two plans' limits instead of one.
export function choose(list, wish = {}) {
  const ok = list.filter(usable).map((e) => e.id);
  const first = ok.includes(wish.engine) ? wish.engine : ok[0] || null;
  const other = ok.find((id) => id !== first) || first;
  return { sort: first, build: first, check: other, audit: ok.includes(wish.auditor) ? wish.auditor : other };
}

export function ask(id, step, job, wish = {}) {
  const e = ENGINES[id];
  if (!e) return Promise.reject(new EngineError('missing', 'No AI program is ready. Install and sign in to Claude Code or Antigravity first.'));
  const model = (wish.models && wish.models[id] && wish.models[id][step]) ?? e.models[step];
  return e.ask({ step, timeout: step === 'build' ? 1200000 : 600000, ...job, model });
}
