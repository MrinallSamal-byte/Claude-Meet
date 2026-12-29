// The review page. It listens on this computer only and answers only to the page it opened.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { available, choose } from './engines.mjs';
import { gitReady, inspect } from './project.mjs';
import { watch } from './proc.mjs';
import { spawn } from 'node:child_process';
import { html, review, summary, teamText } from './report.mjs';
import { inOrder, readReply } from './reply.mjs';
import * as W from './work.mjs';
import { clock, story } from './timeline.mjs';
import { gather, recall } from './recall.mjs';
import { Hub } from './hub.mjs';
import { change, joins, putJoin, removeJoin } from './joins.mjs';
import { head, latest, lastMerge, mark, merge, publishes, request, undoMerge } from './merge.mjs';
import { make, markdown, svg, unmake } from './made.mjs';

const UI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png' };

// Files that were opened once don't show up as new again.
const openedFile = () => path.join(W.home(), 'opened.json');
const openedOnes = () => { try { return JSON.parse(fs.readFileSync(openedFile(), 'utf8')); } catch { return {}; } };
function noteOpened(file, id) { const all = openedOnes(); all[file] = { at: fs.statSync(file).mtimeMs, id }; fs.mkdirSync(W.home(), { recursive: true, mode: 0o700 }); fs.writeFileSync(openedFile(), JSON.stringify(Object.fromEntries(Object.entries(all).slice(-500))), { mode: 0o600 }); }

function downloads() {
  const dir = process.env.MEET_TEAMMATE_DOWNLOADS || path.join(os.homedir(), 'Downloads');
  try {
    const had = openedOnes();
    return fs.readdirSync(dir).filter((f) => /\.meeting( ?\(\d+\))?\.json$|\.meeting\.json$/i.test(f)).map((f) => { const file = path.join(dir, f); return { file, name: f.replace(/\.meeting.*$/i, ''), at: fs.statSync(file).mtimeMs }; }).filter((d) => !(had[d.file] && had[d.file].at === d.at)).sort((a, b) => b.at - a.at).slice(0, 30);
  } catch { return []; }
}

export async function serve({ port = 0, demo = null, hub: set = {} } = {}) {
  const token = crypto.randomBytes(24).toString('hex');
  const tickets = new Map();
  const ticket = () => { const t = 't' + crypto.randomBytes(16).toString('hex'); tickets.set(t, Date.now()); return t; };
  let engines = [];
  let git = true;
  const refresh = async () => { git = demo ? true : await gitReady(); await ready(); };
  const ready = async () => (engines = demo ? [{ id: demo.id, name: demo.name, installed: true, signedIn: true, detail: '', risk: null }] : await available());
  await refresh();
  let job = null; // { meeting, step, say, error, abort }
  const uses = () => (demo ? { sort: demo.id, check: demo.id, build: demo.id, audit: demo.id } : choose(engines, W.settings()));

  function start(meeting, step, fn) {
    if (job && !job.done) throw Object.assign(new Error('Something is already running. Stop it first, or wait.'), { status: 409 });
    const abort = new AbortController();
    const mine = (job = { meeting: meeting.id, step, say: 'Starting', error: null, done: false, abort });
    return fn({ say: (s) => (mine.say = s), signal: abort.signal, use: uses(), wish: W.settings() })
      .catch((e) => { mine.error = { kind: e.kind || 'failed', message: e.message, tail: e.tail ? String(e.tail).slice(-1500) : undefined }; if (!e.kind) console.error(e); })
      .finally(() => { mine.done = true; });
  }

  // The same one slot for work that starts by itself. It waits its turn and never throws.
  let turn = Promise.resolve();
  const jobs = {
    busy: () => !!(job && !job.done),
    run: (m, step, fn) => (turn = turn.then(async () => {
      while (job && !job.done) await new Promise((r) => setTimeout(r, 300));
      let error = null;
      await start(m, step, (o) => fn(o).catch((e) => { error = e; throw e; }));
      return error;
    })),
  };
  let example = null;
  const hub = demo ? null : new Hub({ jobs, uses, ...set });
  const tally = (m) => m.used.reduce((n, u) => ({ in: n.in + u.in, cached: n.cached + u.cached, out: n.out + u.out, unknown: n.unknown + (u.known ? 0 : 1), steps: n.steps + 1 }), { in: 0, cached: 0, out: 0, unknown: 0, steps: 0 });
  // A rough count for the first step, so that nobody is surprised by a long meeting.
  const guess = (m) => { const t = story(m.timeline, { brief: true }); const far = (t.match(/[^\u0000-\u02ff]/g) || []).length; return Math.round(((t.length - far) / 4 + far / 1.5) / 100 + 25) * 100; };
  const stage = (m) => { const s = m.sorted; const run = m.run; return !s ? 'new' : !run ? 'sorted' : run.state === 'built' && run.audit ? 'done' : run.state === 'running' && !(job && !job.done && job.meeting === m.id) ? 'paused' : run.state; };
  // The list is asked for often, so each meeting's line is worked out again only when one of
  // its files has changed.
  const lines = new Map();
  const line = (m) => {
    const sig = ['meeting.json', 'names.json', 'sorted.json', 'answers.json', 'places.json', 'run.json'].map((f) => { try { return fs.statSync(m.file(f)).mtimeMs; } catch { return 0; } }).join() + (job && !job.done && job.meeting === m.id);
    const had = lines.get(m.id);
    if (had && had.sig === sig) return had.value;
    let value = null;
    try { const tl = m.timeline; value = { id: m.id, title: tl.title, startedAt: tl.startedAt, stage: stage(m), summary: m.sorted ? summary(m) : null }; } catch {}
    lines.set(m.id, { sig, value });
    return value;
  };
  const view = (m) => {
    const tl = m.timeline;
    const s = m.sorted;
    return { id: m.id, title: tl.title, startedAt: tl.startedAt, people: tl.people, heard: tl.heard, names: m.names, told: tl.told, stage: stage(m), lines: tl.lines.map((l) => ({ ...l, at: (l.approx ? '~' : '') + clock(l.t) })), pictures: Object.keys(tl.pictures), sorted: s && { by: s.by, secondLook: s.secondLook, loose: s.loose, warned: s.warned, jobs: s.jobs || [], summary: s.summary || '', alone: !!s.alone }, used: tally(m), estimate: s ? null : guess(m), made: m.made.map((d) => ({ ...d, svg: d.kind === 'diagram' ? svg(d) : undefined, markdown: markdown(d) })), teamText: s && teamText(m), review: s && review(m), summary: s && summary(m), answers: m.answers, unsaid: m.timeline.unsaid || [], merged: m.run && lastMerge(m.run), publishes: m.run && m.run.state === 'built' ? (publishes(m.run.root, m.run.baseBranch) || {}).why || '' : '', places: m.places && { folder: path.join(m.places.root, m.places.sub || '') }, moved: !!(m.run && m.run.state === 'built' && fs.existsSync(m.run.root) && head(m.run) !== m.run.head), run: m.run && { ...m.run, state: stage(m) === 'paused' ? 'paused' : m.run.state, folder: path.join(m.run.root, m.run.sub || ''), before: m.run.before && Object.fromEntries(Object.entries(m.run.before).map(([k, v]) => [k, { ok: v.ok, why: v.why, later: v.later, tail: v.ok ? '' : String(v.tail || '').slice(-3000) }])), items: undefined } };
  };

  const need = () => { if (!hub) throw new Error('The demo doesn’t join calls.'); return hub; };
  const post = {
    join: (j) => { need(); return putJoin(j); },
    unjoin: ({ id }) => { need(); removeJoin(String(id)); return {}; },
    teammate: ({ id, name }) => { need(); const j = change(String(id), (x) => { x.people = [...new Set([...(x.people || []), String(name)])]; x.strangers = (x.strangers || []).filter((n) => n !== name); }); return { strangers: (j && j.strangers) || [] }; },
    joinnow: async ({ id }) => { const j = joins().find((x) => x.id === id); if (!j) throw new Error('This meeting isn’t saved any more.'); const before = need().last.length; await need().join(j); return { said: need().last.slice(before).map((x) => x.text).join(' ') }; },
    leavecall: async () => { await need().told({ text: 'leave' }); return {}; },
    newkey: () => { need().newKey(); return {}; },
    telegram: async ({ token, off, unpair }) => { const t = need().telegram; if (off) t.forget(); else if (unpair) t.unpair(); else await t.set(token); return {}; },
    checked: ({ id, commit }) => { free(id); const m = get(id); mark(m, String(commit)); return view(m); },
    merge: ({ id, publishOk }) => { const m = get(id); start(m, 'merge', (o) => merge(m, { ...o, publishOk: publishOk === true })); return {}; },
    unmerge: ({ id, publishOk }) => { const m = get(id); start(m, 'merge', (o) => undoMerge(m, { ...o, publishOk: publishOk === true })); return {}; },
    request: ({ id }) => { const m = get(id); start(m, 'merge', async (o) => { const mine = job; mine.request = await request(m, o); }); return {}; },
    open: ({ file }) => { if (typeof file !== 'string' || !/\.(json|txt|md)$/i.test(file)) throw new Error('Choose a meeting file.'); const m = W.Meeting.open(file); noteOpened(file, m.id); return { id: m.id }; },
    // A finished sample in an app of its own, with prepared answers, so nothing is sent anywhere.
    example: async () => {
      if (example && example.child.exitCode === null && example.child.signalCode === null) return { url: example.url };
      const child = watch(spawn(process.execPath, [path.join(UI, '..', 'bin', 'teammate.mjs'), 'demo', '--no-browser'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }));
      const url = await new Promise((ok, no) => { let t = ''; child.stdout.on('data', (d) => { const m = /http:\/\/127\.0\.0\.1:\d+\/#\w+/.exec((t += d)); if (m) ok(m[0]); }); child.on('exit', () => no(new Error('The sample couldn’t start.'))); setTimeout(() => no(new Error('The sample couldn’t start.')), 20000).unref(); });
      example = { child, url };
      return { url };
    },
    upload: ({ name, text }) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teammate-in-'));
      const f = path.join(dir, path.basename(String(name)).replace(/[^\w .()-]/g, '_').slice(-80) || 'meeting.json');
      try { fs.writeFileSync(f, String(text)); return { id: W.Meeting.open(f).id }; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    },
    sort: ({ id }) => { const m = get(id); start(m, 'sort', (o) => W.sort(m, o)); return {}; },
    answer: ({ id, item, answer }) => {
      free(id);
      const m = get(id);
      const all = m.answers;
      if (!answer) { const w = all[item]; if (w && w.do === 'skip' && w.was) all[item] = w.was; else delete all[item]; }
      else if (['build', 'skip'].includes(answer.do)) {
        const was = all[item] || {};
        const row = answer.reply !== undefined && review(m).open.find((x) => x.id === item);
        const got = row ? heard(row, String(answer.reply).slice(0, 1500)) : answer;
        const more = got.side ? [...(was.more || []).filter((x) => x.question !== got.side.question), got.side].slice(-12) : was.more;
        // The same answer once more to a question that came back still says: go on.
        const again = row && !row.will && got.do !== 'skip' && (got.side ? (was.more || []).some((x) => x.question === got.side.question && x.text === got.side.text) : row.kind === 'where' && got.where === was.where);
        const n = (was.n || 0) + (again ? 1 : 0);
        const asked = got.asked || (got.text === undefined || got.text === was.text ? was.asked : undefined); const whereAsked = got.whereAsked || (got.where === undefined ? was.whereAsked : undefined);
        all[String(item).slice(0, 8)] = got.do === 'skip' ? { do: 'skip', ...(was.do === 'build' ? { was } : was.was ? { was: was.was } : {}) } : { do: 'build', text: String(got.text ?? was.text ?? '').slice(0, 1500), where: String(got.where ?? was.where ?? '').slice(0, 600), ...(asked ? { asked } : {}), ...(whereAsked ? { whereAsked } : {}), ...(more && more.length ? { more } : {}), ...(n ? { n } : {}), ...(got.anyway || (was.anyway && !got.side && got.text === undefined && got.where === undefined) ? { anyway: true } : {}), ...(got.twice || was.twice ? { twice: true } : {}), ...(got.again || was.again ? { again: Number(got.again || was.again) } : {}) };
        // Their own name for a place is kept for later meetings, not a "no" or a picked answer.
        const named = got.do === 'build' && (got.named || (!row && answer.where && readReply(answer.where).kind === 'text' && String(answer.where)));
        const it = named && m.sorted && m.sorted.items.find((x) => x.id === item); const root = (m.places && m.places.root) || (m.run && m.run.root); const words = it && it.place && (it.place.words || it.place.page);
        if (root && words) W.remember({ place: { project: root, words, where: named.slice(0, 300) } });
      }
      m.answers = all;
      return view(m);
    },
    names: ({ id, names }) => { const m = get(id); free(id); m.names = Object.fromEntries(Object.entries(names || {}).filter(([k, v]) => m.timeline.heard.includes(k) && typeof v === 'string' && v.trim() && v.trim() !== k).map(([k, v]) => [k, v.trim().slice(0, 80)])); W.remember({ names: Object.fromEntries(Object.entries(names || {}).filter(([k, v]) => m.timeline.heard.includes(k) && typeof v === 'string' && v.trim()).map(([k, v]) => [k, v.trim().slice(0, 80)])) }); return {}; },
    forget: (b) => { W.forget({ name: typeof b.name === 'string' ? b.name : undefined, place: b.place && { project: String(b.place.project), words: String(b.place.words) } }); return {}; },
    keep: ({ id, item, yes }) => { free(id); const m = get(id); W.keep(m, String(item), yes !== false); return view(m); },
    undo: ({ id, item }) => { const m = get(id); start(m, 'undo', async (o) => { await W.takeOut(m, String(item), o); await W.pictures(m, o); }); return {}; },
    redo: ({ id, item }) => { const m = get(id); start(m, 'undo', async (o) => { await W.bringBack(m, String(item), o); await W.pictures(m, o); }); return {}; },
    adjust: ({ id, item, text }) => { const m = get(id); start(m, 'adjust', async (o) => { await W.adjust(m, String(item), text, o); await W.pictures(m, o); }); return {}; },
    make: ({ id, want, kind }) => { const m = get(id); start(m, 'make', (o) => make(m, { want, kind: kind === 'diagram' ? 'diagram' : 'document' }, o)); return {}; },
    unmake: ({ id, made }) => { unmake(get(id), String(made)); return {}; },
    project: async ({ folder }) => {
      const p = await inspect(String(folder || '').trim().replace(/^~(?=[\\/]|$)/, os.homedir()));
      if (p.ok) W.saveSettings({ projects: [p.folder, ...W.settings().projects.filter((x) => x !== p.folder)].slice(0, 8) });
      return p;
    },
    locate: ({ id, folder }) => { const m = get(id); start(m, 'locate', (o) => W.locate(m, folder, o)); return {}; },
    ask: ({ question, id }) => {
      const q = String(question || '').trim();
      if (!q) throw new Error('Type a question first.');
      start({ id: id || '' }, 'ask', async (o) => { o.say('Reading your meetings'); const mine = job; mine.answer = { question: q, ...(await recall(q, { ...o, only: id || undefined })) }; });
      return {};
    },
    build: ({ id, folder }) => { const m = get(id); start(m, 'build', async (o) => { await W.build(m, folder, o); await W.audit(m, o); await W.pictures(m, o); }); return {}; },
    adopt: ({ id }) => { const m = get(id); start(m, 'audit', async (o) => { await W.adopt(m, o); await W.pictures(m, o); }); return {}; },
    rebuild: ({ id }) => { const m = get(id); m.answers = Object.fromEntries(Object.entries(m.answers).map(([k, { anyway, ...a }]) => [k, a])); start(m, 'build', async (o) => { await W.build(m, path.join(m.run.root, m.run.sub || ''), { ...o, fresh: await latest(m, o) }); await W.audit(m, o); await W.pictures(m, o); }); return {}; },
    audit: ({ id }) => { const m = get(id); start(m, 'audit', (o) => W.audit(m, o)); return {}; },
    stop: () => { if (job && !job.done) job.abort.abort(); return {}; },
    remove: ({ id }) => {
      free(id); get(id).remove();
      // The file it came from, in Downloads, holds the same words, so it goes too.
      for (const [f, o] of Object.entries(openedOnes())) if (o.id === id && path.dirname(f) === (process.env.MEET_TEAMMATE_DOWNLOADS || path.join(os.homedir(), 'Downloads'))) { try { if (fs.statSync(f).mtimeMs === o.at) fs.rmSync(f); } catch {} }
      return {};
    },
    settings: (s) => { const keep = {}; if (['claude', 'antigravity'].includes(s.engine)) keep.engine = s.engine; if (['claude', 'antigravity', null].includes(s.auditor)) keep.auditor = s.auditor; if (typeof s.secondLook === 'boolean') keep.secondLook = s.secondLook; if (Array.isArray(s.terms)) keep.terms = s.terms.map((d) => String(d).replace(/[\r\n<>]/g, ' ').trim().slice(0, 60)).filter(Boolean).slice(0, 80); if (typeof s.helper === 'boolean') keep.helper = s.helper; if (typeof s.owner === 'string') keep.owner = s.owner.replace(/[\r\n<>]/g, ' ').trim().slice(0, 60); if (typeof s.seatProfile === 'string') keep.seatProfile = s.seatProfile.slice(0, 80); if (typeof s.voice === 'string') keep.voice = s.voice.slice(0, 80); if (s.publishes && typeof s.publishes === 'object') keep.publishes = Object.fromEntries(Object.entries(s.publishes).filter(([, v]) => typeof v === 'boolean').slice(0, 50)); W.saveSettings(keep); return {}; },
    ticket: () => ({ ticket: ticket() }),
    recheck: async () => { await refresh(); return {}; },
  };
  // What the person pressed or typed under a question, read against that very question.
  const heard = (row, raw) => {
    const r = readReply(raw, row);
    const asked = { question: row.question || row.change, options: inOrder(row.options, row.suggest) };
    const say = (m) => { throw new Error(m); };
    const side = (text) => ({ do: 'build', side: { question: String(asked.question).slice(0, 400), options: asked.options, text } });
    if (r.kind === 'open') say('It stays open until you know. Answer it then.');
    if ((row.kind === 'held' || row.kind === 'broke') && (r.kind === 'yes' || /^\W*(?:please |yes,? |ok,? )*(?:allow|try|retry|run|again|let it|keep it)\b.{0,20}$/i.test(raw))) return row.ask ? { do: 'build', anyway: true } : { do: 'build', again: Date.now() };
    if (r.kind === 'unclear') say(row.options.length > 1 ? 'That fits more than one answer. Press one of them, or say it in a few words.' : 'Say in a few words what should happen, or press a button.');
    // "No" to "the tab title too?" isn't "leave the change out".
    if (r.kind === 'no') return row.side && row.kind !== 'where' && !r.hard && (row.options.some((o) => /^(?:yes|no)\b/i.test(o)) || /^(?:should|shall|do|does|is|are|can|could|will|would)\b/i.test(asked.question)) ? side(/\p{L}/u.test(raw) ? raw : 'No') : { do: 'skip' };
    if (r.kind === 'yes' && !row.suggest && row.options.length > 1) say('Which one? Press one of the answers.');
    const text = r.kind === 'yes' ? row.suggest || (row.side ? 'Yes' : '') : r.text;
    if (row.kind === 'where') return r.kind === 'yes' && !row.suggest ? say('Where does it belong? Say it in a few words.') : { do: 'build', where: text, whereAsked: asked, named: r.kind === 'text' ? text : '' };
    return row.side ? side(text) : { do: 'build', text, asked: text ? asked : undefined };
  };
  const free = (id) => { if (job && !job.done && job.meeting === id) throw new Error('Wait until the current step is done.'); };
  const get = (id) => { const m = W.Meeting.list().find((x) => x.id === id); if (!m) throw Object.assign(new Error('This meeting isn’t here any more.'), { status: 404 }); return m; };

  const server = http.createServer(async (req, res) => {
    const send = (code, body, type = 'application/json; charset=utf-8', more = {}) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", ...more }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
    try {
      const host = String(req.headers.host || '');
      if (![`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`].includes(host)) return send(403, { error: 'Wrong address.' });
      const url = new URL(req.url, 'http://' + host);
      if (url.pathname.startsWith('/seat/')) {
        // The teammate's Chrome profile, known by its own key. It reaches nothing else.
        const k = Buffer.from(String(req.headers['x-teammate-seat'] || ''));
        const [, , what] = url.pathname.split('/');
        if (!hub || req.method !== 'POST' || !['hello', 'orders', 'events', 'meeting'].includes(what)) return send(404, {});
        if (k.length !== hub.key.length || !crypto.timingSafeEqual(k, Buffer.from(hub.key))) return send(401, {});
        const parts = [];
        let size = 0;
        for await (const c of req) { size += c.length; if (size > (what === 'meeting' ? 320e6 : 2e6)) return send(413, {}); parts.push(c); }
        return send(200, (await hub[what](JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'))) || {});
      }
      if (url.pathname === '/ticket' && req.method === 'POST') {
        // The address handed to the browser works once, so it's worth nothing to whoever reads it later.
        const parts = []; for await (const c of req) { if (parts.length > 4) break; parts.push(c); }
        const at = tickets.get(Buffer.concat(parts).toString('utf8').slice(0, 100)); tickets.clear();
        return at && Date.now() - at < 120000 ? send(200, { key: token }) : send(401, {});
      }
      if (!url.pathname.startsWith('/api/')) {
        const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        if (!['index.html', 'app.css', 'app.js', 'icon.png'].includes(name)) return send(404, 'Not found', 'text/plain');
        return send(200, fs.readFileSync(path.join(UI, name)), TYPES[path.extname(name)]);
      }
      const given = Buffer.from(String(req.headers['x-teammate'] || ''));
      if (given.length !== token.length || !crypto.timingSafeEqual(given, Buffer.from(token))) return send(401, { error: 'The app was started again since this page was opened. Use the page it opened then.' });
      const [, , what, id, extra] = url.pathname.split('/').map(decodeURIComponent);
      if (req.method === 'GET') {
        if (what === 'state') return send(200, { demo: !!demo, extension: path.join(UI, '..', '..', 'extension'), engines, use: uses(), settings: W.settings(), hub: hub && hub.view(), remembered: W.remembered(), limits: W.limits(), job: job && { ...job, abort: undefined }, downloads: downloads(), git, meetings: W.Meeting.list().map(line).filter(Boolean).sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)) });
        if (what === 'asking') { const g = gather(url.searchParams.get('q') || '', id); return send(200, { meetings: g.meetings, sent: g.parts.length, whole: g.whole, size: g.size }); }
        if (what === 'meeting') return send(200, view(get(id)));
        if (what === 'picture') { const p = get(id).timeline.pictures[extra]; return p ? send(200, Buffer.from(p.base64, 'base64'), 'image/' + p.type) : send(404, {}); }
        if (what === 'shot') { const f = path.join(get(id).file('shots'), path.basename(extra || '')); return /^\d+-(before|after)\.png$/.test(extra || '') && fs.existsSync(f) ? send(200, fs.readFileSync(f), 'image/png') : send(404, {}); }
        if (what === 'report') return send(200, html(get(id), { whole: extra === 'whole' }), 'text/html; charset=utf-8');
        return send(404, { error: 'Not found.' });
      }
      if (req.method !== 'POST' || !Object.hasOwn(post, what)) return send(404, { error: 'Not found.' });
      const chunks = [];
      let size = 0;
      for await (const c of req) { size += c.length; if (size > 320e6) return send(413, { error: 'This file is too large.' }); chunks.push(c); }
      return send(200, (await post[what](JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'))) || {});
    } catch (e) {
      if (!e.status && !e.kind && e.code === undefined && !(e instanceof SyntaxError) && process.env.MEET_TEAMMATE_DEBUG) console.error(e);
      send(e.status || 400, { error: e instanceof SyntaxError ? 'This file can’t be read as a meeting.' : e.message });
    }
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok); });
  if (hub) hub.port = server.address().port;
  return { server, token, hub, ticket, url: `http://127.0.0.1:${server.address().port}/#${token}` };
}
