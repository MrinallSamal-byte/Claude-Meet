// One AI program kept open during a call, so that an answer to a surprise question doesn't
// have to wait for a program to start. It has no tools: it can only answer in words.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EngineError, ENGINES } from './engines.mjs';
import { cleanEnv, target } from './proc.mjs';

const START = {
  claude: (system) => ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--model', 'haiku', '--tools', '', '--restricted', '--strict-mcp-config', '--no-session-persistence', '--disable-slash-commands', '--permission-mode', 'dontAsk', '--permission-prompts', 'none', '--system-prompt', system],
  antigravity: () => ['--input-format', 'stream-json', '--output-format', 'stream-json', '--mode', 'default', '--sandbox', '--print-timeout', '10800s'],
};
const LINE = {
  claude: (text) => ({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } }),
  antigravity: (text) => ({ event: 'user', message: { content: text } }),
};
// What one line of the program's answer means.
export function read(e) {
  if (e.type === 'stream_event') { const d = e.event && e.event.type === 'content_block_delta' && e.event.delta; return d && d.type === 'text_delta' ? { text: d.text } : null; }
  if (e.event === 'step_update' && typeof e.text_delta === 'string') return { text: e.text_delta };
  if (e.type === 'result' || e.event === 'result') { const bad = e.is_error || (e.status && e.status !== 'SUCCESS'); return { end: true, whole: e.result || e.response || '', error: bad ? String((e.error && (e.error.message || e.error)) || e.result || 'failed') : null, usage: e.usage || e.stats || null }; }
  return null;
}

export class Talk {
  constructor(id, system, { used } = {}) { this.id = id; this.system = system; this.used = used || (() => {}); this.turns = 0; this.now = null; }
  open() {
    if (this.child) return;
    const e = ENGINES[this.id];
    if (!e || !START[this.id] || !e.file()) throw new EngineError('missing', 'No AI program is ready.');
    if (e.unsafe && e.unsafe()) throw new EngineError('unsafe', e.unsafe());
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teammate-talk-'));
    const at = target(e.file());
    const c = (this.child = spawn(at.file, [...at.args, ...START[this.id](this.system)], { cwd: this.dir, env: cleanEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }));
    let rest = '';
    let err = '';
    c.stdin.on('error', () => {});
    c.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-2000); });
    c.stdout.setEncoding('utf8').on('data', (d) => {
      const lines = (rest + d).split('\n'); rest = lines.pop();
      for (const l of lines) { let m; try { m = read(JSON.parse(l)); } catch { continue; } const n = this.now; if (!m || !n) continue; if (m.text) { n.got += m.text; n.onText(m.text); } if (m.end) { this.now = null; this.used(m.usage); if (m.error) n.no(this.fail(m.error)); else { if (!n.got && m.whole) n.onText(m.whole); n.ok(n.got || m.whole); } } }
    });
    const over = () => { if (this.child !== c) return; this.child = null; fs.rmSync(this.dir, { recursive: true, force: true }); if (this.now) { const n = this.now; this.now = null; n.no(this.fail(err || 'closed')); } };
    c.on('error', over); c.on('close', over);
  }
  fail(text) { return new EngineError(/limit|quota|exhausted|429/i.test(text) ? 'limit' : /sign|auth|login|401/i.test(text) ? 'signin' : 'failed', String(text).slice(0, 200)); }
  // Gives the text piece by piece. One question at a time.
  ask(text, onText = () => {}, { timeout = 20000 } = {}) {
    if (this.now) return Promise.reject(new EngineError('busy', 'Still answering.'));
    clearTimeout(this.next);
    try { this.open(); } catch (e) { return Promise.reject(e); }
    this.turns++;
    if (this.turns >= 6) this.next = setTimeout(() => { if (!this.now) this.fresh(); }, timeout + 1000).unref(); // a long talk costs more with every turn
    return new Promise((ok, no) => {
      const t = setTimeout(() => { if (this.now === n) { this.now = null; this.close(); no(new EngineError('time', 'It took too long.')); } }, timeout);
      const n = (this.now = { got: '', onText, ok: (v) => { clearTimeout(t); ok(v); }, no: (e) => { clearTimeout(t); no(e); } });
      const pre = this.id === 'claude' ? '' : this.system + '\n\n';
      this.child.stdin.write(JSON.stringify(LINE[this.id](pre + text)) + '\n');
    });
  }
  hush() { if (this.now) { const n = this.now; this.now = null; n.ok(n.got); this.fresh(); } }
  // A new one is started right away, so that the next question doesn't wait for it.
  fresh() { this.close(); try { this.open(); } catch {} }
  close() { clearTimeout(this.next); const c = this.child; this.child = null; this.turns = 0; if (c) { try { c.stdin.end(); } catch {} c.kill(); fs.rm(this.dir, { recursive: true, force: true }, () => {}); } }
}
