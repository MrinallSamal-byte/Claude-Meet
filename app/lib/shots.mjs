// Pictures of the changed pages, before and after, taken with the Chrome that is already on
// this computer. The project is started twice from separate copies, without any private
// settings, and both are stopped again right after.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { cleanEnv, find, run, target, watch } from './proc.mjs';
import { closeCopy, git, openCopy } from './project.mjs';
import { home, plan } from './work.mjs';

export function chrome() {
  if (process.env.MEET_TEAMMATE_CHROME) return process.env.MEET_TEAMMATE_CHROME;
  const win = ['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].map((k) => process.env[k]).filter(Boolean).flatMap((d) => [path.join(d, 'Google/Chrome/Application/chrome.exe'), path.join(d, 'Microsoft/Edge/Application/msedge.exe')]);
  const mac = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', path.join(os.homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'];
  for (const f of process.platform === 'win32' ? win : process.platform === 'darwin' ? mac : []) if (fs.existsSync(f)) return f;
  return ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'].map(find).find(Boolean) || null;
}

const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// How to show this project: its own start command, a built folder, or plain files.
export function starter(dir) {
  const own = json(path.join(dir, '.meet-teammate.json')) || {};
  if (typeof own.start === 'string' && own.start.trim()) return { kind: 'own', cmd: own.start.trim() };
  const pkg = json(path.join(dir, 'package.json')) || {};
  const s = pkg.scripts || {};
  const all = { ...pkg.dependencies, ...pkg.devDependencies };
  const pm = fs.existsSync(path.join(dir, 'pnpm-lock.yaml')) ? 'pnpm' : fs.existsSync(path.join(dir, 'yarn.lock')) ? 'yarn' : 'npm';
  const name = s.dev ? 'dev' : s.start ? 'start' : null;
  if (name && /\bnext\b/.test(s[name])) return { kind: 'next', cmd: `${pm} run ${name} -- -p {port}`.replace('yarn run', 'yarn').replace(/(pnpm|yarn)(.*) -- /, '$1$2 ') };
  if (name && (/\bvite\b|\bastro\b/.test(s[name]) || (all.vite && /vite/.test(s[name])))) return { kind: 'vite', cmd: `${pm} run ${name} -- --port {port} --host 127.0.0.1`.replace(/(pnpm|yarn)(.*) -- /, '$1$2 ') };
  if (name) return { kind: 'other', cmd: `${pm} run ${name}` };
  if (s.build) return { kind: 'built', cmd: `${pm} run build` };
  if (['index.html', 'public/index.html', 'src/index.html'].some((f) => fs.existsSync(path.join(dir, f)))) return { kind: 'files' };
  return null;
}

const TYPES = { html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', woff2: 'font/woff2' };
function serveFiles(root) {
  const base = fs.realpathSync(root);
  const server = http.createServer((req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
    for (const f of [p, p + '.html', p + '/index.html']) {
      const file = path.join(base, f);
      try { if (file.startsWith(base) && fs.realpathSync(file).startsWith(base) && fs.statSync(file).isFile()) { res.writeHead(200, { 'content-type': TYPES[path.extname(file).slice(1)] || 'application/octet-stream' }); return res.end(fs.readFileSync(file)); } } catch {}
    }
    res.writeHead(404); res.end('Not found');
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ port: server.address().port, stop: () => server.close() })));
}

const reach = (port, p) => new Promise((ok) => { const r = http.get({ host: '127.0.0.1', port, path: p, timeout: 20000 }, (res) => { res.resume(); ok(res.statusCode); }); r.on('error', () => ok(0)); r.on('timeout', () => { r.destroy(); ok(0); }); });

async function start(dir, signal) {
  const how = starter(dir);
  if (!how) return { error: 'This project has no start command, so its pages can’t be shown.' };
  if (how.kind === 'files' || how.kind === 'built') {
    if (how.kind === 'built') { const [c, ...a] = how.cmd.split(' '); const at = target(find(c) || c); const r = await run(at.file, [...at.args, ...a], { cwd: dir, timeout: 300000, signal, group: true, env: cleanEnv({ CI: '1' }) }); if (r.code !== 0) return { error: 'The project’s build didn’t finish, so there’s nothing to show.' }; }
    const root = ['dist', 'out', 'build', '_site', 'public', 'src', ''].map((d) => path.join(dir, d)).find((d) => fs.existsSync(path.join(d, 'index.html')));
    return root ? serveFiles(root) : { error: 'No page was found to show.' };
  }
  const port = await freePort();
  const parts = how.cmd.replaceAll('{port}', String(port)).split(/\s+/);
  const at = target(find(parts[0]) || parts[0]);
  const child = watch(spawn(at.file, [...at.args, ...parts.slice(1)], { cwd: dir, env: cleanEnv({ PORT: String(port), HOST: '127.0.0.1', BROWSER: 'none', NEXT_TELEMETRY_DISABLED: '1' }), stdio: 'ignore', windowsHide: true, detached: process.platform !== 'win32' }), true);
  let dead = false;
  child.on('exit', () => { dead = true; });
  child.on('error', () => { dead = true; });
  const stop = () => { try { process.platform === 'win32' ? spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }) : process.kill(-child.pid, 'SIGKILL'); } catch {} };
  for (let i = 0; i < 90 && !dead && !(signal && signal.aborted); i++) { if (await reach(port, '/')) return { port, stop }; await new Promise((r) => setTimeout(r, 1000)); }
  stop();
  return { error: 'The project didn’t start on its own. It may need private settings, such as a database, that this app never uses.' };
}

// Drives Chrome through its own pipe, so nothing on the computer or the network can reach it.
async function camera(signal) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'teammate-chrome-'));
  const at = target(chrome());
  const child = spawn(at.file, [...at.args, '--headless=new', '--remote-debugging-pipe', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--force-prefers-reduced-motion', `--user-data-dir=${profile}`, '--window-size=1280,900', ...(process.env.MEET_TEAMMATE_CHROME_ARGS || '').split(' ').filter(Boolean), 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
  let n = 0;
  let rest = '';
  const waiting = new Map();
  const seen = new Set();
  const over = (why) => { for (const w of waiting.values()) w.no(new Error(why)); waiting.clear(); };
  child.on('error', () => over('Chrome didn’t start.'));
  child.on('exit', () => over('Chrome closed early.'));
  child.stdio[3].on('error', () => {});
  child.stdio[4].on('data', (d) => {
    const parts = (rest + d).split('\0');
    rest = parts.pop();
    for (const x of parts) {
      const o = JSON.parse(x);
      if (o.id && waiting.has(o.id)) { const w = waiting.get(o.id); waiting.delete(o.id); o.error ? w.no(new Error(o.error.message)) : w.ok(o.result); } else if (o.method) seen.add(`${o.sessionId}:${o.method}`);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    const id = ++n;
    const t = setTimeout(() => { if (waiting.delete(id)) no(new Error('Chrome took too long.')); }, 30000);
    waiting.set(id, { ok: (r) => { clearTimeout(t); ok(r); }, no: (e) => { clearTimeout(t); no(e); } });
    child.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
  });
  const close = async () => {
    await Promise.race([send('Browser.close').catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
    try { process.platform === 'win32' ? child.kill() : process.kill(-child.pid, 'SIGKILL'); } catch {}
    await new Promise((r) => setTimeout(r, 200));
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 });
  };
  const take = async (url, file) => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    try {
      await send('Page.enable', {}, sessionId);
      await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
      seen.clear();
      const r = await send('Page.navigate', { url }, sessionId);
      if (r.errorText) throw new Error('The page didn’t open.');
      for (let i = 0; i < 60 && !seen.has(`${sessionId}:Page.loadEventFired`) && !(signal && signal.aborted); i++) await new Promise((k) => setTimeout(k, 250));
      await new Promise((k) => setTimeout(k, 1200));
      const { cssContentSize: c } = await send('Page.getLayoutMetrics', {}, sessionId);
      const clip = { x: 0, y: 0, width: 1280, height: Math.min(Math.max(900, Math.ceil(c.height)), 4000), scale: 1 };
      const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip }, sessionId);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
    } finally { await send('Target.closeTarget', { targetId }).catch(() => {}); }
  };
  return { take, close };
}

export async function shoot(m, { say = () => {}, signal } = {}) {
  const run_ = m.run;
  const places = (m.places && m.places.items) || {};
  const pages = new Map();
  for (const i of plan(m)) {
    if (!run_.items[i.id] || run_.items[i.id].state !== 'done' || !places[i.id]) continue;
    const w = places[i.id];
    const shown = w.pages.length ? w.pages : [...new Set(w.places.flatMap((p) => p.shows_on))].slice(0, 2);
    for (const p of shown.slice(0, 2)) {
      let page = p;
      if (/[[:*]/.test(p)) { const a = String((i.place && i.place.address) || '').replace(/^[a-z]+:\/\//i, '').replace(/^[^/]*/, '').replace(/[?#].*$/, ''); page = a.split('/').length === p.split('/').length ? a : null; }
      if (page) pages.set(page, [...(pages.get(page) || []), i.id]);
    }
  }
  if (!pages.size) return [];
  const list = [...pages.keys()].slice(0, 6);
  const fail = (error) => list.map((page) => ({ page, items: pages.get(page), error }));
  if (!chrome()) return fail('Chrome wasn’t found on this computer, so no pictures were taken.');
  const dir = m.file('shots');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const out = list.map((page) => ({ page, items: pages.get(page) }));
  for (const [side, ref] of [['before', run_.base], ['after', run_.head]]) {
    if (signal && signal.aborted) return out;
    say(`Taking pictures ${side === 'before' ? 'of the pages as they were' : 'of the changed pages'}`);
    const at = path.join(home(), 'work', m.id, 'show-' + side);
    let site = null;
    let cam = null;
    try {
      await closeCopy(run_.root, at);
      fs.mkdirSync(path.dirname(at), { recursive: true });
      await openCopy(run_.root, at, null, ref);
      site = await start(at, signal);
      if (site.error) return fail(site.error);
      cam = await camera(signal);
      for (const [n, o] of out.entries()) {
        if (o.error) continue;
        // The page's own address, then its file's name. The front page stands in only when the
        // project has no other.
        const names = pages.get(o.page).flatMap((id) => places[id].places.map((x) => x.file)).filter((f) => /\.html?$/i.test(f)).flatMap((f) => { const q = f.split('/'); return q.map((_, k) => '/' + q.slice(k).join('/')); });
        let p = null;
        for (const t of [o.page, o.page.replace(/\/$/, '') + '.html', ...names, ...((m.places.routes || 1) < 2 ? ['/'] : [])]) { const c = await reach(site.port, encodeURI(t)); if (c && c < 400) { p = encodeURI(t); break; } }
        if (!p) { o.error = 'This page couldn’t be opened on its own.'; continue; }
        const file = path.join(dir, `${n + 1}-${side}.png`);
        await cam.take(`http://127.0.0.1:${site.port}${p}`, file).then(() => { o[side] = path.basename(file); }, (e) => { o.error = 'No picture: ' + e.message; });
      }
    } catch (e) { return fail('The pictures couldn’t be taken: ' + e.message); } finally { if (cam) await cam.close(); if (site && site.stop) site.stop(); await closeCopy(run_.root, at); }
  }
  const sum = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, f))).digest('hex');
  for (const o of out) if (o.before && o.after) o.same = sum(o.before) === sum(o.after);
  return out;
}
