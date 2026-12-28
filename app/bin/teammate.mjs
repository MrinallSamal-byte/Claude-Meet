#!/usr/bin/env node
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (Number(process.versions.node.split('.')[0]) < 20) { console.error('Meet Teammate needs Node.js 20 or newer. Get it from nodejs.org.'); process.exit(1); }
const here = path.dirname(fileURLToPath(import.meta.url));
const samples = path.join(here, '..', 'samples');
const given = process.argv.slice(2);
const [cmd, ...rest] = !given.length || (given[0].startsWith('--') && given[0] !== '--help') ? ['open', ...given] : given;
const flag = (n) => { const i = rest.indexOf('--' + n); return i < 0 ? null : rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[i + 1] : true; };
const say = (t) => console.log(t);

function show(url) {
  if (flag('no-browser')) return;
  const [file, ...args] = process.platform === 'darwin' ? ['open', url] : process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler', url] : ['xdg-open', url];
  try { spawn(file, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch {}
}

function sampleProject(where) {
  fs.cpSync(path.join(samples, 'bakery'), where, { recursive: true });
  fs.renameSync(path.join(where, 'gitignore.txt'), path.join(where, '.gitignore'));
  const git = (...a) => execFileSync('git', a, { cwd: where, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Sample');
  git('config', 'user.email', 'sample@example.com');
  git('config', 'commit.gpgsign', 'false');
  git('add', '-A');
  git('commit', '-qm', 'Bakery site');
  return where;
}

// The address of the app when it's open already.
async function running(mark, port) {
  try {
    const { url } = JSON.parse(fs.readFileSync(mark, 'utf8'));
    const u = new URL(url);
    if (u.hostname !== '127.0.0.1' || Number(u.port) !== port) return null;
    const r = await fetch(u.origin + '/api/state', { headers: { 'x-teammate': u.hash.slice(1) }, signal: AbortSignal.timeout(4000) });
    return r.ok ? url : null;
  } catch { return null; }
}

async function open(demo) {
  let engine = null;
  if (demo) {
    const { plug } = await import('../lib/engines.mjs');
    ({ engine } = await import('../samples/recorded.mjs'));
    plug(engine);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-teammate-demo-'));
    process.env.MEET_TEAMMATE_HOME = path.join(dir, 'app');
    process.env.MEET_TEAMMATE_DOWNLOADS = path.join(dir, 'none');
    const project = sampleProject(path.join(dir, 'bakery'));
    const { Meeting, saveSettings } = await import('../lib/work.mjs');
    saveSettings({ projects: [project] });
    Meeting.open(path.join(samples, 'bakery.meeting.json'));
    process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  }
  const { serve } = await import('../lib/server.mjs');
  const { home, settings, saveSettings } = await import('../lib/work.mjs');
  const mark = path.join(home(), 'open.json');
  // The app keeps its port, because the teammate's Chrome profile is paired with it.
  const wish = Number(flag('port')) || (demo ? 0 : settings().port || 0);
  let s;
  try { s = await serve({ port: wish, demo: engine }); } catch (e) {
    if (e.code !== 'EADDRINUSE' || flag('port')) throw e.code === 'EADDRINUSE' ? new Error('This port is in use by another program.') : e;
    const url = await running(mark, wish);
    if (url) {
      say('Meet Teammate is already open.');
      const u = new URL(url);
      const r = await fetch(u.origin + '/api/ticket', { method: 'POST', headers: { 'x-teammate': u.hash.slice(1) }, body: '{}' });
      return show(`${u.origin}/#${(await r.json()).ticket}`);
    }
    s = await serve({ port: 0, demo: engine });
    if (settings().seatProfile) say('Another program uses the app’s usual port. Pair the teammate’s Chrome profile again with the new code in Settings.');
  }
  if (!demo) {
    if (!flag('port')) saveSettings({ port: s.server.address().port });
    fs.writeFileSync(mark, JSON.stringify({ url: s.url }), { mode: 0o600 });
    process.on('exit', () => { try { if (JSON.parse(fs.readFileSync(mark, 'utf8')).url === s.url) fs.rmSync(mark); } catch {} });
  }
  say(`Meet Teammate is open at ${s.url}\nKeep this window open while you use it. Press Ctrl+C to close it.`);
  show(`${new URL(s.url).origin}/#${s.ticket()}`);
  // Closing the app also ends whatever it started: AI programs, tests, a browser for pictures.
  const { stopAll } = await import('../lib/proc.mjs');
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { stopAll(); process.exit(0); });
  process.on('exit', stopAll);
  // One slip in one request must not end a call that's under way.
  process.on('uncaughtException', (e) => console.error(`Something went wrong, and the app goes on: ${e.message}`));
}

const commands = {
  open: () => open(false),
  demo: () => open(true),

  async doctor() {
    const { available, choose } = await import('../lib/engines.mjs');
    const { settings } = await import('../lib/work.mjs');
    const { find } = await import('../lib/proc.mjs');
    const list = await available();
    say(`Node.js ${process.versions.node}: ready`);
    say(find('git') ? 'Git: ready' : 'Git: not found. Install it from git-scm.com.');
    for (const e of list) say(`${e.name}: ${!e.installed ? 'not installed' : e.risk ? 'not safe to use. ' + e.risk : e.signedIn === false ? 'installed, not signed in. ' + e.signIn : e.signedIn ? 'ready' : 'installed. Whether it’s signed in shows on the first use'}`);
    const { chrome } = await import('../lib/shots.mjs');
    const { voice, quit } = await import('../lib/voice.mjs');
    say(chrome() ? 'Chrome: ready' : 'Chrome: not found. The before and after pictures and joining by itself need it.');
    say(`Voice: ${voice().name}`); quit();
    const u = choose(list, settings());
    say(u.build ? `${u.build} will build, ${u.audit} will check.` : 'Install and sign in to one of the two AI programs to go on.');
  },

  // The natural voice is a download, so it's only fetched when asked for.
  async voice() {
    const { install, speak, voice, quit } = await import('../lib/voice.mjs');
    if (rest[0] === 'natural') return install(say);
    const wav = await speak('Hi, I’m your teammate. This is how I sound in your calls.');
    const out = path.join(os.tmpdir(), 'teammate-voice.wav'); fs.writeFileSync(out, wav);
    say(`Using ${voice().name}. A sample is in ${out}`); quit(); show(out);
  },

  // Sorts sample meetings with known right answers, using the person's own AI program.
  async score() {
    const { score } = await import('../lib/score.mjs');
    process.exitCode = await score({ say, only: flag('engine'), quick: !!flag('quick') });
  },

  // Everything in one go: builds what was finalized, leaves every question open.
  async run() {
    const file = rest.find((a) => !a.startsWith('--') && a !== flag('project'));
    const { Meeting, sort, build, audit, pictures, engines } = await import('../lib/work.mjs');
    const { html, summary } = await import('../lib/report.mjs');
    if (!file) throw new Error('Name the meeting file: teammate run "meeting.json" --project folder');
    const m = Meeting.open(file);
    const { use } = await engines();
    if (!use.sort) throw new Error('No AI program is ready. Run “teammate doctor”.');
    const o = { say, use };
    if (!m.sorted) await sort(m, o);
    if (summary(m).open) say('Some topics need you. They are left alone.');
    await build(m, flag('project') || process.cwd(), o);
    await audit(m, o);
    await pictures(m, o);
    const s = summary(m);
    const out = path.join(process.cwd(), path.basename(file).replace(/\.(meeting\.json|json|txt|md)$/i, '') + ' review.html');
    fs.writeFileSync(out, html(m));
    say(`${s.built} built, ${s.look} to look at, ${s.open} for you to decide, ${s.left} left out.\nBranch: ${m.run.branch}\nReview: ${out}`);
  },

  help() {
    say(`teammate            open the review page
teammate demo       try it with a sample meeting, no AI and no sign-in
teammate doctor     see what is ready on this computer
teammate voice      hear its voice
teammate voice natural    get a more natural one, about 400 MB
teammate score      test your AI program on sample meetings with known answers
teammate run FILE --project FOLDER    do everything in one go`);
  },
};
const fn = Object.hasOwn(commands, cmd) ? commands[cmd] : commands.help;
Promise.resolve(fn()).catch((e) => { console.error(e.message); process.exit(1); });
