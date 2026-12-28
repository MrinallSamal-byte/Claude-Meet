// The review page. It listens on this computer only and answers only to the page it opened.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { available, choose } from './engines.mjs';
import { inspect } from './project.mjs';
import { html, review, summary, teamText } from './report.mjs';
import * as W from './work.mjs';
import { clock } from './timeline.mjs';
import { gather, recall } from './recall.mjs';

const UI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png' };

function downloads() {
  const dir = process.env.MEET_TEAMMATE_DOWNLOADS || path.join(os.homedir(), 'Downloads');
  try {
    return fs.readdirSync(dir).filter((f) => /\.meeting( ?\(\d+\))?\.json$|\.meeting\.json$/i.test(f)).map((f) => { const file = path.join(dir, f); return { file, name: f.replace(/\.meeting.*$/i, ''), at: fs.statSync(file).mtimeMs }; }).sort((a, b) => b.at - a.at).slice(0, 30);
  } catch { return []; }
}

export async function serve({ port = 0, demo = null } = {}) {
  const token = crypto.randomBytes(24).toString('hex');
  let engines = [];
  const refresh = async () => (engines = demo ? [{ id: demo.id, name: demo.name, installed: true, signedIn: true, detail: '', risk: null }] : await available());
  await refresh();
  let job = null; // { meeting, step, say, error, abort }
  const uses = () => (demo ? { sort: demo.id, check: demo.id, build: demo.id, audit: demo.id } : choose(engines, W.settings()));

  function start(meeting, step, fn) {
    if (job && !job.done) throw Object.assign(new Error('Something is already running. Stop it first, or wait.'), { status: 409 });
    const abort = new AbortController();
    const mine = (job = { meeting: meeting.id, step, say: 'Starting', error: null, done: false, abort });
    return fn({ say: (s) => (mine.say = s), signal: abort.signal, use: uses(), wish: W.settings() })
      .catch((e) => { mine.error = { kind: e.kind || 'failed', message: e.message }; if (!e.kind) console.error(e); })
      .finally(() => { mine.done = true; });
  }

  const stage = (m) => { const s = m.sorted; const run = m.run; return !s ? 'new' : !run ? 'sorted' : run.state === 'built' && run.audit ? 'done' : run.state; };
  const view = (m) => {
    const tl = m.timeline;
    const s = m.sorted;
    return { id: m.id, title: tl.title, startedAt: tl.startedAt, people: tl.people, heard: tl.heard, names: m.names, told: tl.told, stage: stage(m), lines: tl.lines.map((l) => ({ ...l, at: (l.approx ? '~' : '') + clock(l.t) })), pictures: Object.keys(tl.pictures), sorted: s && { by: s.by, secondLook: s.secondLook, loose: s.loose, warned: s.warned, jobs: s.jobs || [] }, teamText: s && teamText(m), review: s && review(m), summary: s && summary(m), answers: m.answers, run: m.run && { ...m.run, folder: undefined, before: m.run.before && Object.fromEntries(Object.entries(m.run.before).map(([k, v]) => [k, { ok: v.ok, why: v.why, tail: v.ok ? '' : v.tail.slice(-3000) }])), items: undefined } };
  };

  const post = {
    open: ({ file }) => { if (typeof file !== 'string' || !/\.(json|txt|md)$/i.test(file)) throw new Error('Choose a meeting file.'); return { id: W.Meeting.open(file).id }; },
    upload: ({ name, text }) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teammate-in-'));
      const f = path.join(dir, path.basename(String(name)).replace(/[^\w .()-]/g, '_').slice(-80) || 'meeting.json');
      try { fs.writeFileSync(f, String(text)); return { id: W.Meeting.open(f).id }; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    },
    sort: ({ id }) => { const m = get(id); start(m, 'sort', (o) => W.sort(m, o)); return {}; },
    answer: ({ id, item, answer }) => {
      const m = get(id);
      const all = m.answers;
      if (!answer) delete all[item];
      else if (['build', 'skip'].includes(answer.do)) { const was = all[item] || {}; all[String(item).slice(0, 8)] = { do: answer.do, text: String(answer.text ?? was.text ?? '').slice(0, 1500), where: String(answer.where ?? was.where ?? '').slice(0, 600) }; }
      m.answers = all;
      return view(m);
    },
    names: ({ id, names }) => { const m = get(id); if (job && !job.done && job.meeting === m.id) throw new Error('Wait until the current step is done.'); m.names = Object.fromEntries(Object.entries(names || {}).filter(([k, v]) => m.timeline.heard.includes(k) && typeof v === 'string' && v.trim() && v.trim() !== k).map(([k, v]) => [k, v.trim().slice(0, 80)])); return {}; },
    project: async ({ folder }) => {
      const p = await inspect(String(folder || '').trim().replace(/^~(?=[\\/]|$)/, os.homedir()));
      if (p.ok) W.saveSettings({ projects: [p.root, ...W.settings().projects.filter((x) => x !== p.root)].slice(0, 8) });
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
    audit: ({ id }) => { const m = get(id); start(m, 'audit', (o) => W.audit(m, o)); return {}; },
    stop: () => { if (job && !job.done) job.abort.abort(); return {}; },
    remove: ({ id }) => { get(id).remove(); return {}; },
    settings: (s) => { const keep = {}; if (['claude', 'antigravity'].includes(s.engine)) keep.engine = s.engine; if (['claude', 'antigravity', null].includes(s.auditor)) keep.auditor = s.auditor; if (typeof s.secondLook === 'boolean') keep.secondLook = s.secondLook; if (Array.isArray(s.terms)) keep.terms = s.terms.map((d) => String(d).replace(/[\r\n<>]/g, ' ').trim().slice(0, 60)).filter(Boolean).slice(0, 80); W.saveSettings(keep); return {}; },
    recheck: async () => { await refresh(); return {}; },
  };
  const get = (id) => { const m = W.Meeting.list().find((x) => x.id === id); if (!m) throw Object.assign(new Error('This meeting isn’t here any more.'), { status: 404 }); return m; };

  const server = http.createServer(async (req, res) => {
    const send = (code, body, type = 'application/json; charset=utf-8', more = {}) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", ...more }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
    try {
      const host = String(req.headers.host || '');
      if (![`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`].includes(host)) return send(403, { error: 'Wrong address.' });
      const url = new URL(req.url, 'http://' + host);
      if (!url.pathname.startsWith('/api/')) {
        const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        if (!['index.html', 'app.css', 'app.js', 'icon.png'].includes(name)) return send(404, 'Not found', 'text/plain');
        return send(200, fs.readFileSync(path.join(UI, name)), TYPES[path.extname(name)]);
      }
      const given = Buffer.from(String(req.headers['x-teammate'] || ''));
      if (given.length !== token.length || !crypto.timingSafeEqual(given, Buffer.from(token))) return send(401, { error: 'Open the page from the app again.' });
      const [, , what, id, extra] = url.pathname.split('/').map(decodeURIComponent);
      if (req.method === 'GET') {
        if (what === 'state') return send(200, { demo: !!demo, engines, use: uses(), settings: W.settings(), job: job && { ...job, abort: undefined }, downloads: downloads(), meetings: W.Meeting.list().map((m) => { try { const tl = m.timeline; return { id: m.id, title: tl.title, startedAt: tl.startedAt, stage: stage(m), summary: m.sorted ? summary(m) : null }; } catch { return null; } }).filter(Boolean).sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)) });
        if (what === 'asking') { const g = gather(url.searchParams.get('q') || '', id); return send(200, { meetings: g.meetings, sent: g.parts.length, whole: g.whole, size: g.size }); }
        if (what === 'meeting') return send(200, view(get(id)));
        if (what === 'picture') { const p = get(id).timeline.pictures[extra]; return p ? send(200, Buffer.from(p.base64, 'base64'), 'image/' + p.type) : send(404, {}); }
        if (what === 'shot') { const f = path.join(get(id).file('shots'), path.basename(extra || '')); return /^\d+-(before|after)\.png$/.test(extra || '') && fs.existsSync(f) ? send(200, fs.readFileSync(f), 'image/png') : send(404, {}); }
        if (what === 'report') return send(200, html(get(id)), 'text/html; charset=utf-8');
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
  return { server, token, url: `http://127.0.0.1:${server.address().port}/#${token}` };
}
