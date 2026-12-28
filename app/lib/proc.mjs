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
  if (!WIN) dirs.push(path.join(process.env.HOME || '', '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin');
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

export function run(file, args, { cwd, input, env, timeout = 600000, max = 40e6, signal, group } = {}) {
  return new Promise((resolve) => {
    const child = spawn(file, args, { cwd, env: env || cleanEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], detached: !WIN && !!group });
    let out = '';
    let err = '';
    let why = null;
    const kill = (reason) => {
      why = why || reason;
      try { if (!WIN && group) process.kill(-child.pid, 'SIGTERM'); else if (WIN) spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }); else child.kill('SIGTERM'); } catch {}
      setTimeout(() => { try { if (!WIN && group) process.kill(-child.pid, 'SIGKILL'); else child.kill('SIGKILL'); } catch {} }, 4000).unref();
    };
    const timer = setTimeout(() => kill('time'), timeout);
    const stop = () => kill('stopped');
    if (signal) signal.aborted ? stop() : signal.addEventListener('abort', stop, { once: true });
    child.stdout.setEncoding('utf8').on('data', (d) => { out += d; if (out.length > max) kill('size'); });
    child.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-200000); });
    child.stdin.on('error', () => {});
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out, err: err + e.message, why: 'start' }); });
    child.on('close', (code) => { clearTimeout(timer); if (signal) signal.removeEventListener('abort', stop); resolve({ code, out, err, why }); });
    child.stdin.end(input || '');
  });
}
