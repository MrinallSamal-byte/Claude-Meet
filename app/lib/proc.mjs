import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const WIN = process.platform === 'win32';

// Child programs get only what they need. Keys and tokens stay behind, so nothing can
// quietly be charged to a paid API key, and project code can't read them either.
const PASS = /^(PATH|PATHEXT|HOME|USER|USERNAME|LOGNAME|SHELL|LANG|LC_\w+|TERM|TMP|TEMP|TMPDIR|TZ|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES.*|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|XDG_\w+|CLAUDE_CONFIG_DIR|CLAUDE_CODE_GIT_BASH_PATH|HTTPS?_PROXY|NO_PROXY|SSL_CERT_(FILE|DIR)|NODE_EXTRA_CA_CERTS|MEET_TEAMMATE_\w+)$/i;
export function cleanEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (PASS.test(k)) env[k] = v;
  return { ...env, ...extra };
}

export function find(name) {
  const exts = WIN ? ['.exe', '.cmd', '.bat'] : [''];
  const dirs = (process.env.PATH || process.env.Path || '').split(path.delimiter);
  const e = process.env;
  // Something installed while the app was open isn't on its PATH yet.
  if (!WIN) dirs.push(path.join(e.HOME || '', '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin');
  else for (const [k, d] of [['USERPROFILE', '.local\\bin'], ['APPDATA', 'npm'], ['LOCALAPPDATA', 'Programs\\Git\\cmd'], ['PROGRAMFILES', 'Git\\cmd'], ['PROGRAMFILES', 'nodejs'], ['LOCALAPPDATA', 'Programs\\Antigravity\\bin']]) if (e[k]) dirs.push(path.join(e[k], d));
  for (const dir of dirs) for (const ext of exts) {
    if (!dir) continue;
    const file = path.join(dir, name + ext);
    try { if (fs.statSync(file).isFile()) return file; } catch {}
  }
  return null;
}

// Windows wraps npm programs in .cmd files, which need a shell that would mangle the
// prompt. Start the program behind the wrapper instead.
export function target(file) {
  if (/\.[cm]?js$/i.test(file)) return { file: process.execPath, args: [file] };
  if (!/\.(cmd|bat)$/i.test(file)) return { file, args: [] };
  const text = fs.readFileSync(file, 'utf8');
  const m = [...text.matchAll(/"%(?:~dp0|dp0%)\\?([^"%]+\.(?:exe|c?js|mjs))"/gi)].map((x) => x[1]).filter((x) => !/^node\.exe$/i.test(x)).pop();
  if (!m) throw new Error(`${path.basename(file)} can’t be started directly. Install its Windows version instead of the npm one.`);
  const inner = path.join(path.dirname(file), m);
  return /\.exe$/i.test(inner) ? { file: inner, args: [] } : { file: process.execPath, args: [inner] };
}

// Everything started here is stopped when the app closes, so nothing goes on using the plan.
const living = new Set();
const end = (child, sig, group) => { try { if (!WIN && group) process.kill(-child.pid, sig); else if (WIN) spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }); else child.kill(sig); } catch {} };
export const watch = (child, group) => { living.add([child, group]); child.on('close', () => { for (const x of living) if (x[0] === child) living.delete(x); }); return child; };
export function stopAll() { for (const [c, g] of living) end(c, 'SIGKILL', g); living.clear(); }

export function run(file, args, { cwd, input, env, timeout = 600000, max = 40e6, signal, group } = {}) {
  return new Promise((resolve) => {
    const child = watch(spawn(file, args, { cwd, env: env || cleanEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], detached: !WIN && !!group }), group);
    let out = '';
    let err = '';
    let why = null;
    const kill = (reason) => {
      why = why || reason;
      end(child, 'SIGTERM', group);
      if (!WIN) setTimeout(() => end(child, 'SIGKILL', group), 4000).unref();
    };
    const timer = setTimeout(() => kill('time'), timeout);
    const stop = () => kill('stopped');
    if (signal) signal.aborted ? stop() : signal.addEventListener('abort', stop, { once: true });
    child.stdout.setEncoding('utf8').on('data', (d) => { out += d; if (out.length > max) kill('size'); });
    child.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-200000); });
    child.stdin.on('error', () => {});
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out, err: err + e.message, why: 'start' }); });
    const finish = (code) => { clearTimeout(timer); if (signal) signal.removeEventListener('abort', stop); resolve({ code, out, err, why }); };
    // A server that a test left running would hold the output open for ever, and would be in
    // the way of the next run.
    if (group && !WIN) child.on('exit', (code) => setTimeout(() => { end(child, 'SIGKILL', group); setTimeout(() => finish(code), 1500).unref(); }, 200));
    child.on('close', finish);
    child.stdin.end(input || '');
  });
}
