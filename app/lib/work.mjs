// The four steps after a call: sort, answer, build, audit. Each step saves its result, so
// a closed laptop or a used-up plan limit never loses finished work.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ask as askEngine, available, choose, EngineError } from './engines.mjs';
import { answersOf, applyAnswers, applySecondLook, gate, plain, roots } from './gate.mjs';
import * as P from './prompts.mjs';
import { candidates, confirm, map, readProject } from './places.mjs';
import { addedLines, changed, closeCopy, git, guard, inspect, lend, openCopy, packagesTouched, removedLines, runCheck, seal, tidy } from './project.mjs';
import { build as buildTimeline, load } from './timeline.mjs';

export const home = () => process.env.MEET_TEAMMATE_HOME || path.join(os.homedir(), '.meet-teammate');
const readJson = (f, other = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return other; } };
function writeJson(f, v) {
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
  fs.writeFileSync(f + '.part', JSON.stringify(v, null, 1), { mode: 0o600 });
  fs.renameSync(f + '.part', f);
}
export const settings = () => ({ engine: 'claude', auditor: null, secondLook: true, terms: [], projects: [], models: {}, ...readJson(path.join(home(), 'settings.json'), {}) });

// Corrections the person made once, so that they never have to make them twice: names as
// captions show them, and what people here mean by "the pricing page". Kept on this computer.
export const remembered = () => ({ names: {}, places: [], ...readJson(path.join(home(), 'remembered.json'), {}) });
export function remember({ names = {}, place } = {}) {
  const r = remembered();
  for (const [k, v] of Object.entries(names)) if (k !== v) r.names[k] = v; else delete r.names[k];
  if (place && place.words && place.where) r.places = [...r.places.filter((p) => !(p.project === place.project && plain(p.words) === plain(place.words))), { ...place, at: new Date().toISOString().slice(0, 10) }].slice(-200);
  writeJson(path.join(home(), 'remembered.json'), r);
}
export function forget({ name, place } = {}) {
  const r = remembered();
  if (name !== undefined) delete r.names[name];
  if (place) r.places = r.places.filter((p) => !(p.project === place.project && p.words === place.words));
  writeJson(path.join(home(), 'remembered.json'), r);
}

// What each AI program last said about the plan's limit. Nothing is guessed.
export const limits = () => readJson(path.join(home(), 'limits.json'), {});
function noteLimit(id, v) { const all = limits(); if (v) all[id] = { ...v, at: Date.now() }; else delete all[id]; writeJson(path.join(home(), 'limits.json'), all); }

export const saveSettings = (s) => writeJson(path.join(home(), 'settings.json'), { ...settings(), ...s });

// The same call, with more in its record than before.
const old = (m, raw) => (readJson(m.file('meeting.json'), {}).startedAt || 1) === (raw && raw.startedAt || 2);

export class Meeting {
  constructor(id) { this.id = id; this.dir = path.join(home(), 'meetings', id); }
  file(name) { return path.join(this.dir, name); }
  get timeline() { return (this._tl = this._tl || buildTimeline(readJson(this.file('meeting.json')), this.names)); }
  // Corrected or joined speaker names: { 'as shown in Meet': 'real name' }
  get names() { const own = readJson(this.file('names.json')); return own || Object.fromEntries(Object.entries(remembered().names).filter(([k]) => (readJson(this.file('meeting.json'), {}).entries || []).some((e) => e && e.speaker === k))); }
  set names(v) {
    writeJson(this.file('names.json'), v);
    this._tl = null;
    if (!this.run) for (const f of ['sorted.json', 'answers.json', 'places.json']) fs.rmSync(this.file(f), { force: true }); // who agreed with whom may have changed
  }
  get places() { return readJson(this.file('places.json')); }
  set places(v) { writeJson(this.file('places.json'), v); }
  get sorted() { return readJson(this.file('sorted.json')); }
  get answers() { return readJson(this.file('answers.json'), {}); }
  set answers(v) { writeJson(this.file('answers.json'), v); }
  get run() { return readJson(this.file('run.json')); }
  set run(v) { writeJson(this.file('run.json'), v); }

  static open(file) {
    const raw = load(file);
    const tl = buildTimeline(raw);
    // Another meeting under the same name, such as next week's "Weekly.txt", is a new one.
    // What was built stays with the meeting it came from.
    let m = new Meeting(tl.id);
    const same = (x) => { const old = readJson(x.file('meeting.json')); return !old || JSON.stringify(old) === JSON.stringify(raw); };
    if (!same(m)) { const h = crypto.createHash('sha256').update(JSON.stringify(raw)).digest('hex').slice(0, 8); if (/\.json$/i.test(file) && !m.run && old(m, raw)) for (const f of ['sorted.json', 'answers.json', 'places.json']) fs.rmSync(m.file(f), { force: true }); else m = new Meeting(`${tl.id.slice(0, 80)}-${h}`); }
    writeJson(m.file('meeting.json'), raw);
    return m;
  }
  static list() {
    try { return fs.readdirSync(path.join(home(), 'meetings')).filter((d) => fs.existsSync(path.join(home(), 'meetings', d, 'meeting.json'))).map((d) => new Meeting(d)); } catch { return []; }
  }
  // Tokens used so far, step by step, as the AI program reported them.
  get used() { return readJson(this.file('used.json'), []); }
  spend(step, id, u) { writeJson(this.file('used.json'), [...this.used, { step, by: id, in: u.in || 0, cached: u.cached || 0, out: u.out || 0, known: !!u.known, at: new Date().toISOString() }].slice(-500)); }
  // Documents and diagrams made on request.
  get made() { return readJson(this.file('made.json'), []); }
  set made(v) { writeJson(this.file('made.json'), v); }
  shots() { return (this.run && this.run.shots) || []; }
  shotData(name) { try { return 'data:image/png;base64,' + fs.readFileSync(path.join(this.file('shots'), path.basename(name))).toString('base64'); } catch { return ''; } }
  remove() { fs.rmSync(this.dir, { recursive: true, force: true }); }

  pictures(into, only) {
    const out = [];
    for (const [id, p] of Object.entries(this.timeline.pictures)) if (!only || only.includes(id)) { const f = path.join(into, `${id}.${p.type === 'jpeg' ? 'jpg' : p.type}`); fs.writeFileSync(f, Buffer.from(p.base64, 'base64')); out.push(f); }
    return out;
  }
}

const temp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `teammate-${name}-`));
const nothing = () => {};

export const askFor = (...a) => ask(...a);
async function ask(m, id, step, job, wish) {
  try {
    return await askEngine(id, step, { ...job, used: (u) => { m.spend(step, id, u); noteLimit(id, u.near || null); } }, wish);
  } catch (e) {
    if (e.kind === 'limit') noteLimit(id, { ...(limits()[id] || {}), status: 'rejected' });
    throw e;
  }
}

export async function engines(wish = settings()) {
  const list = await available();
  return { list, use: choose(list, wish) };
}

// Decisions from earlier meetings of the same people, so that something postponed last week
// and settled today is recognised, and a clash with an older decision is noticed.
export function olderDecisions(m) {
  const tl = m.timeline;
  const name = plain(tl.title).replace(/\d+/g, '');
  const out = [];
  for (const o of Meeting.list()) {
    if (o.id === m.id || !o.sorted) continue;
    let t2;
    try { t2 = o.timeline; } catch { continue; }
    if (!tl.startedAt || !t2.startedAt || t2.startedAt >= tl.startedAt) continue;
    const same = t2.people.filter((p) => tl.people.includes(p)).length;
    if (same < 2 && plain(t2.title).replace(/\d+/g, '') !== name) continue;
    for (const d of plan(o)) if (d.status !== 'skipped') out.push({ id: `${out.length + 1}`, title: d.title, status: d.status === 'conflict' ? 'open' : d.status, change: d.change, meeting: t2.title, date: t2.startedAt.slice(0, 10) });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-120).map((d, i) => ({ ...d, id: 'E' + (i + 1) }));
}

export async function sort(m, { say = nothing, signal, use, wish = settings() } = {}) {
  const tl = m.timeline;
  if (!tl.lines.some((l) => l.text && l.id)) throw new EngineError('empty', 'This meeting has no words in it.');
  use = use || (await engines(wish)).use;
  const older = olderDecisions(m);
  wish = { ...wish, older };
  const dir = temp('sort');
  try {
    const pics = m.pictures(dir);
    say('Reading the meeting from start to end');
    const first = await ask(m, use.sort, 'sort', { prompt: P.sortPrompt(tl, pics.length > 0, wish.terms, older), schema: P.TOPICS, cwd: dir, look: pics.length > 0, signal }, wish);
    let result = gate(tl, first, wish);
    let second = 'off';
    if (wish.secondLook !== false && result.items.length) {
      say('Taking a second look for changed minds');
      try {
        const look = await ask(m, use.check, 'check', { prompt: P.checkPrompt(tl, result.items), schema: P.CHECKS, cwd: dir, look: pics.length > 0, signal }, wish);
        result = applySecondLook(result, tl, look);
        second = 'done';
      } catch (e) { if (e.kind === 'stopped') throw e; second = e.message; }
    }
    const value = { ...result, by: use.sort, secondLook: second, at: new Date().toISOString() };
    if (m.run) fs.renameSync(m.file('run.json'), m.file(`run-${Date.now()}.json`)); // it belonged to the older list
    writeJson(m.file('sorted.json'), value);
    m.answers = {};
    fs.rmSync(m.file('places.json'), { force: true });
    return value;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

export const plan = (m) => applyAnswers(m.sorted ? m.sorted.items : [], m.answers);
const inWords = (x) => (x.question ? `Asked “${x.question}”: ${x.answer}` : x.answer);
// Tells whether anything new was said. n counts the times the same answer was given again.
export const told = (i) => [...answersOf(i).map((x) => x.answer), i.n ? '#' + i.n : ''].filter(Boolean).join('\n');
// Was something answered since the last build that lets this one be tried again?
export const answeredSince = (i, r) => !!r && ['question', 'held', 'broke'].includes(r.state) && (!!i.twice && !!r.twice || !!i.anyway && !!r.ask || !!i.again && i.again !== r.again || told(i) !== (r.answer || '') || (i.whereAnswer || '') !== (r.whereAnswer || ''));

// What the developer in the meeting would do first: find the page, the element and the files
// for every agreed change. Nothing is edited here.
export async function locate(m, projectDir, { say = nothing, signal, use, wish = settings(), only, base, on } = {}) {
  const project = await inspect(projectDir);
  if (base || on) project.head = base || on;
  if (!project.ok) throw new EngineError('project', project.why);
  use = use || (await engines(wish)).use;
  const items = plan(m).filter((i) => i.status === 'finalized' && (!only || only.includes(i.id)));
  // on: a branch that already holds changes. What was found for the others still holds.
  const old = m.places && m.places.root === project.root && (on || m.places.head === project.head) ? m.places : { root: project.root, sub: project.sub, project: project.name, head: project.head, items: {} };
  const todo = items.filter((i) => !old.items[i.id] || old.items[i.id].change !== i.change || (i.whereAnswer || '') !== (old.items[i.id].whereAnswer || '') || ((!!old.items[i.id].question || !!i.n) && told(i) !== (old.items[i.id].answer || '')) || (!!on && old.items[i.id].at !== on));
  if (!todo.length) { m.places = old; return old; }
  const at = path.join(home(), 'work', m.id, 'read');
  const pics = temp('screens');
  try {
    say('Reading the project');
    await closeCopy(project.root, at);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    await git(project.root, ['worktree', 'add', '--force', '--detach', at, project.head]);
    const site = await readProject(at);
    const known = remembered().places.filter((p) => p.project === project.root);
    const nick = (i) => known.find((k) => [i.place.page, i.place.words].some((w) => w && plain(w) === plain(k.words)));
    const guesses = Object.fromEntries(todo.map((i) => { const k = nick(i); return [i.id, candidates(site, k ? { ...i, place: { ...i.place, page: k.where } } : i)]; }));
    const hints = Object.fromEntries(todo.map((i) => [i.id, { pages: guesses[i.id].pages, places: guesses[i.id].list.slice(0, 5).map((c) => ({ file: c.file, line: c.line, code: c.text, why: c.why.join(', '), also_on: c.shows_on.length > 1 ? c.shows_on.slice(0, 8) : undefined, styles: c.styles.length ? c.styles.map((x) => `${x.file}:${x.line} ${x.text}`) : undefined })) }]));
    const files = m.pictures(pics);
    say(`Finding the place for ${todo.length === 1 ? 'one change' : todo.length + ' changes'}`);
    const answer = await ask(m, use.build, 'locate', { prompt: P.locatePrompt(todo.map((i) => ({ ...i, change: `${i.change}${i.whereAnswer ? ` (${i.whereAsked ? `Asked “${i.whereAsked.question}”${(i.whereAsked.options || []).length ? ` with the choices ${i.whereAsked.options.map((o) => `“${o}”`).join(', ')}` : ''}, the` : 'The'} owner says where: ${i.whereAnswer})` : ''}${answersOf(i).map((x) => ` (${x.question ? `Asked “${x.question}”, the` : 'The'} owner decided: ${x.answer})`).join('')}`, pictures: files.filter((f) => i.screens.includes(path.parse(f).name)) })), map(site), hints, known, plan(m).filter((i) => i.status === 'conflict').map((i) => ({ id: i.id, question: i.question, about: i.title }))), schema: P.LOCATE, cwd: at, folders: files.length ? [pics] : [], look: true, signal, about: { items: todo, guesses } }, wish);
    if ((await changed(at)).length) throw new EngineError('failed', 'The project was changed while only looking for places. That copy was thrown away.');
    for (const i of todo) old.items[i.id] = { ...judge(site, i, guesses[i.id], (answer.items || []).find((x) => x && x.id === i.id)), twin: await twin(project, i, m.run ? [m.run.branch, ...(m.run.past || [])] : []), change: i.change, whereAnswer: i.whereAnswer, answer: told(i), at: project.head };
    old.routes = site.routes.length;
    m.places = old;
    return old;
  } finally { await closeCopy(project.root, at); fs.rmSync(pics, { recursive: true, force: true }); }
}

// Someone may have made the same change on another branch of this project already.
async function twin(project, item, mine_) {
  const list = (await git(project.root, ['for-each-ref', '--no-merged', project.head, '--sort=-committerdate', '--count=20', '--format=%(refname:short)', 'refs/heads'], { soft: true })).out.split('\n').filter((b) => b && !mine_.includes(b));
  const values = item.values.map((v) => v.value).filter((v) => tight(v).length > 2);
  const mine = roots(item.title);
  for (const branch of list) {
    const d = await git(project.root, ['diff', '--no-color', '--no-ext-diff', '--no-renames', `${project.head}...${branch}`], { soft: true });
    if (d.code !== 0 || d.out.length > 3e6) continue;
    const added = addedLines(d.out);
    if (values.length && values.every((v) => holdsValue(added, v))) { const l = added.find((x) => holdsValue([x], values[0])); return { branch, file: l.file, line: l.text.trim().slice(0, 200) }; }
    if (values.length || mine.length < 2) continue;
    const said = (await git(project.root, ['log', '-n', '60', '--format=%s', `${project.head}..${branch}`], { soft: true })).out.split('\n');
    const s = said.find((x) => { const w = roots(x); return mine.every((r) => w.includes(r)); });
    if (s) return { branch, commit: s.slice(0, 160) };
  }
  return null;
}

// The AI's place counts only when the code bears it out and the plain search doesn't point
// clearly somewhere else.
export function judge(site, item, guess, said) {
  const out = { pages: guess.pages, places: [], how: '', about: 'place', question: '', options: [], suggest: '', suggestWhy: '', after: [], elsewhere: [] };
  const name = (c) => `${c.file}, line ${c.line}${c.shows_on.length ? ` (${c.shows_on.length > 3 ? c.shows_on.length + ' pages' : c.shows_on.join(', ')})` : ''}`;
  const ask = (q, options = []) => { if (!out.question) { out.question = q; out.options = options.slice(0, 6); } };
  if (said) {
    out.how = oneLine(said.how || '', 400);
    out.after = [...new Set((Array.isArray(said.after) ? said.after : []).filter((x) => /^D\d+$/.test(x) && x !== item.id))].slice(0, 10);
    out.places = (Array.isArray(said.places) ? said.places : []).slice(0, 20).map((p) => confirm(site, p)).filter(Boolean);
    // The page the change is on is where the found line shows, not where the search first looked.
    const on = [...new Set(out.places.flatMap((p) => p.shows_on))];
    if (on.length) { const both = out.pages.filter((p) => on.includes(p)); out.pages = both.length ? both : on.slice(0, 12); }
    const a = said.already && said.already.done ? confirm(site, { file: said.already.file, line_text: said.already.line_text, what: 'already there' }) : null;
    if (a && item.values.every((v) => holdsValue([{ text: a.text }, ...a.around.map((text) => ({ text }))], v.value))) { out.already = { file: a.file, line: a.line, text: a.text }; if (!out.places.length) out.places = [a]; return out; }
    if (said.about === 'how') out.about = 'how';
    if (!said.sure) ask(oneLine(said.question || `Where does this belong: ${item.change}`, 400), (Array.isArray(said.options) ? said.options : []).map((o) => oneLine(o, 160)));
    if (out.options.includes(oneLine(said.suggest || '', 160))) { out.suggest = oneLine(said.suggest, 160); out.suggestWhy = oneLine(said.suggest_why || '', 240); }
  }
  if (!out.places.length) ask(guess.list.length ? 'The exact place wasn’t found. Is it one of these?' : 'The place for this wasn’t found in the project. Where is it?', guess.list.slice(0, 5).map(name));
  const top = guess.list[0];
  if (out.places.length && guess.sure && top && !item.whereAnswer) {
    const looks = /\b(colou?r|size|font|spac\w*|padding|margin|bold|bigger|smaller|larger|wid\w*|height|round\w*|align\w*|shadow|background|green|blue|red|dark|light)\b/i.test(item.change);
    const styling = (f) => /\.(css|scss|sass|less|styl)$|tailwind\.config|theme|tokens|colou?rs?\.\w+$/i.test(f);
    const same = (p) => p.file === top.file || (looks && styling(p.file)) || top.used.some((u) => u.file === p.file) || top.styles.some((s) => s.file === p.file) || (site.imports.get(top.file) || new Set()).has(p.file) || (site.imports.get(p.file) || new Set()).has(top.file);
    if (!out.places.some(same)) ask('Two ways of looking found different places. Which one is it?', [name(out.places[0]), name({ ...top })]);
  }
  // The same words elsewhere are worth showing, even when the place is clear.
  out.elsewhere = guess.list.filter((c) => c.why.some((w) => /^shows/.test(w)) && !out.places.some((p) => p.file === c.file && Math.abs(p.line - c.line) < 6)).slice(0, 5).map((c) => ({ file: c.file, line: c.line, text: c.text, shows_on: c.shows_on }));
  // A picked place, or the same answer given twice, settles it. Words the finder still can't place don't.
  const placed = item.whereAnswer && (item.n || !item.whereAsked || (item.whereAsked.options || []).includes(item.whereAnswer));
  // An answer counts for the question it was given to, also when that is worded anew, not for another.
  const words = new Set(roots(out.question)); const near = (q) => { const r = roots(q); return r.length && r.filter((x) => words.has(x)).length / Math.min(r.length, words.size || 1) >= 0.6; };
  const settled = out.about === 'how' && (item.n || answersOf(item).some((x) => !x.question || near(x.question)));
  if ((placed || settled) && out.places.length) { out.question = ''; out.options = []; out.suggest = ''; }
  return out;
}

const slug = (v) => plain(v).normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'meeting';
const oneLine = (v, n) => { const s = String(v).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };

// A new folder for every piece of work, so that a program left over from an earlier one
// can't reach it.
async function desk(m, root, name) {
  const base = path.join(home(), 'work', m.id);
  try { for (const d of fs.readdirSync(base)) if (/^b-/.test(d)) { for (const x of fs.readdirSync(path.join(base, d))) await closeCopy(root, path.join(base, d, x)); fs.rmSync(path.join(base, d), { recursive: true, force: true }); } } catch {}
  return path.join(base, 'b-' + Date.now().toString(36), name);
}
// Builds every finalized item, one commit each. Call it again to go on after a limit.
// fresh: start over on a new branch from this commit, for example after a conflict.
export async function build(m, projectDir, { say = nothing, signal, use, wish = settings(), fresh = null } = {}) {
  const project = await inspect(projectDir);
  if (!project.ok) throw new EngineError('project', project.why);
  if (fresh) project.head = fresh;
  use = use || (await engines(wish)).use;
  let run = m.run;
  const some = run && run.root === project.root && Object.values(run.items).some((i) => i.state === 'done');
  if (!some && !plan(m).some((i) => i.status === 'finalized')) throw new EngineError('empty', 'Nothing was finalized, so there’s nothing to build.');
  const agreed = new Set(plan(m).filter((i) => i.status === 'finalized').map((i) => i.id)); // what was left out holds nothing up
  const open = new Set(plan(m).filter((i) => i.status === 'conflict').map((i) => i.id));
  // Go on where a limit or a stop left off, or add newly answered items to the same branch.
  const tip = run ? await git(project.root, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + run.branch], { soft: true }) : null;
  const over = run && run.merged && !run.merged.undone; // that branch has done its work
  const resume = !fresh && !over && run && run.root === project.root && tip.code === 0 && (run.state !== 'built' || run.head === tip.out.trim());
  // An answer given after a build belongs on top of what's there, so the place is looked up there.
  const wanted = plan(m).filter((i) => i.status === 'finalized');
  if (resume && run.state === 'built') { const next = wanted.filter((i) => !run.items[i.id] || answeredSince(i, run.items[i.id])); if (next.length) await locate(m, project.root, { say, signal, use, wish, on: run.head, only: next.map((i) => i.id) }); }
  const places = resume && run.state === 'built' && m.places ? m.places : await locate(m, project.root, { say, signal, use, wish, base: fresh || (resume && run.fresh ? run.base : null) });
  // What was said about a change after an earlier build still counts when it's built anew.
  const wishes = (id) => (run && run.root === project.root && run.items[id] && run.items[id].adjusts) || (run && run.wishes && run.wishes[id]) || undefined;
  const items = inOrder(wanted.map((i) => ({ ...i, where: places.items[i.id], wishes: wishes(i.id) })));
  // The reply only makes sense beside the question it answers.
  if (run) for (const i of items) { const r = run.items[i.id]; if (!i.asked && !i.more && r && r.question && answeredSince(i, r)) i.asked = { question: r.question, options: r.options }; }
  if (resume) for (const i of items) { const r = run.items[i.id]; if (r && ['question', 'held', 'broke', 'held-up'].includes(r.state) && (r.state === 'held-up' || answeredSince(i, r))) delete run.items[i.id]; }
  if (!resume) {
    const date = (m.timeline.startedAt || new Date().toISOString()).slice(0, 10);
    // A branch that is itself called "meeting" leaves no room for "meeting/…".
    const taken = (await git(project.root, ['rev-parse', '--verify', '--quiet', 'refs/heads/meeting'], { soft: true })).code === 0;
    let branch = `meeting${taken ? '-' : '/'}${date}-${slug(m.timeline.title)}`;
    for (let n = 2; (await git(project.root, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + branch], { soft: true })).code === 0; n++) branch = branch.replace(/(?:~\d+|-v\d+)?$/, '-v' + n);
    const before = {};
    const here = run && run.root === project.root;
    // What reached main stays there, and what was taken out stays out.
    if (here) for (const [id, r] of Object.entries(run.items)) {
      if (r.state === 'merged') before[id] = r;
      else if (r.state === 'undone') before[id] = { ...r, elsewhere: true };
      else if (over && r.state === 'done') before[id] = { ...r, state: 'merged', into: run.merged.into, by: run.merged.commit };
      else if (over && !fresh && r.state === 'already') before[id] = r;
    }
    const byHand = here && !over && tip.code === 0 && (run.byHand || tip.out.trim() !== run.head) ? run.branch : undefined;
    const carried = here ? { merges: [...(over ? [{ ...run.merged, branch: run.branch }] : []), ...(run.merges || [])], wishes: Object.fromEntries(items.filter((i) => i.wishes).map((i) => [i.id, i.wishes])), byHandOn: byHand || run.byHandOn } : {};
    run = { past: run ? [run.branch, ...(run.past || [])].slice(0, 20) : [], root: project.root, project: project.name, sub: project.sub || '', ...carried, fresh: !!fresh, base: project.head, baseBranch: fresh && here ? run.baseBranch : project.branch, branch, by: use.build, checks: project.checks, before: null, items: before, state: 'running', startedAt: new Date().toISOString(), folder: { unsaved: await git(project.root, ['status', '--porcelain']) } };
  }
  run.state = 'running';
  run.stopped = null;
  run.audit = null;
  run.shots = null;
  m.run = run;
  const at = await desk(m, project.root, project.name);
  const pics = temp('screens');
  const save = () => { m.run = run; };
  try {
    say('Making a separate copy of the project');
    await openCopy(project.root, at, run.branch, run.base).catch((e) => { throw e.kind ? new EngineError(e.kind, e.message) : e; });
    // A test that had begun to fail by itself gets a new chance every time.
    const late = run.before ? run.checks.filter((c) => run.before[c.name] && run.before[c.name].later) : run.checks;
    if (!run.before || late.length) {
      const was = run.before;
      run.before = { ...was };
      for (const c of late) {
        say(`Checking the project before any change: ${c.name}`);
        run.before[c.name] = await runCheck(at, c.cmd, { signal, at: c.dir });
        if (run.before[c.name].why === 'stopped') { run.before = was; throw new EngineError('stopped', 'Stopped.'); }
      }
      await undo(at); // whatever the checks wrote
      save();
    }
    for (const [n, item] of items.entries()) {
      const done = run.items[item.id];
      if (done && done.state !== 'waiting') continue;
      run.items[item.id] = { state: 'waiting' };
      if (item.where && item.where.question) { run.items[item.id] = { state: 'question', place: item.where.about !== 'how', how: item.where.about === 'how', question: item.where.question, options: item.where.options, suggest: item.where.suggest, suggestWhy: item.where.suggestWhy, answer: told(item), whereAnswer: item.whereAnswer, again: item.again }; save(); continue; }
      // What builds on something still open waits with it, untouched.
      const on = ((item.where && item.where.after) || []).filter((id) => open.has(id) || (agreed.has(id) && run.items[id] && !['done', 'already', 'merged', 'waiting', 'undone'].includes(run.items[id].state)));
      if (on.length) { run.items[item.id] = { state: 'held-up', on, answer: told(item), whereAnswer: item.whereAnswer, again: item.again }; save(); continue; }
      if (item.where && item.where.already) { const a = item.where.already; run.items[item.id] = { state: 'already', summary: `It’s already in the code: ${a.file}, line ${a.line}.`, answer: told(item), whereAnswer: item.whereAnswer, again: item.again }; save(); continue; }
      if (item.where && item.where.twin && !item.twice) { const t = item.where.twin; run.items[item.id] = { state: 'question', twice: true, question: `A change like this is already on your branch ${t.branch}${t.file ? ` (${t.file})` : `: “${t.commit}”`}. Build it here too?`, options: ['Build it here too'], answer: told(item), whereAnswer: item.whereAnswer, again: item.again }; save(); continue; }
      say(`Change ${n + 1} of ${items.length}: ${item.title}`);
      run.items[item.id] = { ...(await one(m, item, project, run, at, m.pictures(pics, item.screens), use.build, { say, signal, wish })), answer: told(item), whereAnswer: item.whereAnswer, again: item.again };
      if (item.wishes && run.items[item.id].state === 'done') run.items[item.id].adjusts = item.wishes;
      save();
    }
    run.state = 'built';
    run.head = await git(at, ['rev-parse', 'HEAD']);
  } catch (e) {
    run.state = 'paused';
    run.stopped = { kind: e.kind || 'failed', message: e.message };
    await undo(at).catch(() => {});
    save();
    throw e;
  } finally {
    save();
    await closeCopy(project.root, at);
    fs.rmSync(pics, { recursive: true, force: true });
  }
  return run;
}

const ideas = (said) => { const options = (Array.isArray(said.options) ? said.options : []).map((o) => oneLine(o, 160)).filter(Boolean).slice(0, 5); const s = oneLine(said.suggest || '', 160); return { options, suggest: options.includes(s) ? s : '', suggestWhy: options.includes(s) ? oneLine(said.suggest_why || '', 240) : '' }; };

// Changes that others build on come first.
function inOrder(items) {
  const out = [];
  const add = (i, path) => { if (out.includes(i) || path.includes(i.id)) return; for (const id of (i.where && i.where.after) || []) { const d = items.find((x) => x.id === id); if (d) add(d, [...path, i.id]); } if (!out.includes(i)) out.push(i); };
  for (const i of items) add(i, []);
  return out;
}

async function undo(at) {
  await git(at, ['reset', '--hard']);
  await tidy(at);
}
// Puts back what the checks wrote, and keeps the staged change.
async function settle(at) {
  await git(at, ['checkout', '--', '.'], { soft: true });
  await tidy(at);
}

async function one(m, item, project, run, at, pics, engine, { say, signal, wish }) {
  const folders = pics.length ? [path.dirname(pics[0])] : [];
  const head = await git(at, ['rev-parse', 'HEAD']);
  const sealed = seal(at);
  let packs = [];
  const go = async (prompt) => { const from = Date.now(); const v = await ask(m, engine, 'build', { prompt, schema: P.BUILT, cwd: at, folders, edit: true, signal, about: item }, wish); packs = packagesTouched(at, from); return v; };
  const inside = async () => { await undo(at); await lend(run.root, at, true); return { state: 'held', why: [`It changed an installed package (${packs.join(', ')}) instead of the project, so the change was thrown away.`] }; };
  const moved = async () => (await git(at, ['rev-parse', 'HEAD'])) !== head || (await git(at, ['branch', '--show-current'])) !== run.branch;
  const away = async () => { if (!sealed()) return true; return moved(); };
  let said = await go(P.buildPrompt(item, project, pics));
  if (await away()) { await git(at, ['checkout', '-f', run.branch], { soft: true }); await git(at, ['reset', '--hard', head]); return { state: 'held', why: ['It used Git by itself, so the change was thrown away.'] }; }
  if (packs.length) return inside();
  let g = await guard(at);
  if (said.status === 'unclear') { await undo(at); return { state: 'question', question: oneLine(said.question || said.summary || 'What exactly should change?', 400), ...ideas(said) }; }
  if (!g.files.length) return said.status === 'already' ? { state: 'already', summary: oneLine(said.summary, 400) } : { state: 'question', question: 'Nothing in the project was changed for this. ' + oneLine(said.summary || '', 300) };
  if (g.why.length) { await undo(at); return { state: 'held', why: g.why, patch: g.diff.slice(0, 200000) }; }
  const asks = () => g.ask.length > 0 && !item.anyway;
  const allow = async () => { await undo(at); return { state: 'held', ask: true, why: [`It changed ${g.ask.join(' and ')}, which runs as part of the project’s own tools. Look at it before it runs.`], patch: g.diff.slice(0, 200000) }; };
  if (asks()) return allow();

  const test = async () => {
    const out = {};
    for (const c of run.checks) {
      say(`${item.title}: running ${c.name}`);
      const was = run.before[c.name];
      if (was && was.why === 'time') { out[c.name] = { ok: false, skipped: true, seconds: 0, tail: '' }; continue; } // it never came to an end
      out[c.name] = await runCheck(at, c.cmd, { signal, at: c.dir });
      // Some tests fail now and then. One more run before anything is blamed on the change.
      if (!out[c.name].ok && !out[c.name].why && was && was.ok) { await settle(at); out[c.name] = await runCheck(at, c.cmd, { signal, at: c.dir }); }
      if (out[c.name].why === 'stopped') throw new EngineError('stopped', 'Stopped.');
    }
    return out;
  };
  const broke = (r) => run.checks.map((c) => c.name).filter((n) => !r[n].ok && run.before[n].ok);
  // Does it fail without this change too? Packages get updated between a build and a later answer.
  const already = async (names) => {
    const tree = await git(at, ['write-tree']);
    for (const n of names) {
      const c = run.checks.find((x) => x.name === n);
      await git(at, ['reset', '--hard']);
      say(`${item.title}: running ${n} without the change, to compare`);
      let r = await runCheck(at, c.cmd, { signal, at: c.dir });
      // Once may be bad luck, and would let a broken change through. Twice isn't.
      if (!r.ok && !r.why) { await undo(at); r = await runCheck(at, c.cmd, { signal, at: c.dir }); }
      if (r.why === 'stopped') throw new EngineError('stopped', 'Stopped.');
      if (!r.ok && !r.why) { run.before[n] = { ...run.before[n], ok: false, tail: r.tail, later: true }; }
      await undo(at);
    }
    await git(at, ['read-tree', '-u', '--reset', tree]);
  };
  // Checks may write files of their own, so the change itself is staged first and only that is kept.
  let after = await test();
  await settle(at);
  let bad = broke(after);
  if (bad.length) { await already(bad); bad = broke(after); }
  let repaired = false;
  if (bad.length) {
    say(`${item.title}: ${bad[0]} failed, trying one repair`);
    said = await go(P.repairPrompt(item, after[bad[0]].tail));
    if (await away()) { await git(at, ['checkout', '-f', run.branch], { soft: true }); await git(at, ['reset', '--hard', head]); return { state: 'held', why: ['It used Git by itself, so the change was thrown away.'] }; }
    if (packs.length) return inside();
    g = await guard(at);
    if (g.why.length) { await undo(at); return { state: 'held', why: g.why, patch: g.diff.slice(0, 200000) }; }
    if (asks()) return allow();
    if (said.status === 'unclear' || !g.files.length) { const tail = after[bad[0]].tail; await undo(at); return said.status === 'unclear' && said.question ? { state: 'question', question: oneLine(said.question, 400), ...ideas(said) } : { state: 'broke', failed: bad, tail: tail.slice(-3000), patch: '', checks: {} }; }
    after = await test();
    await settle(at);
    bad = broke(after);
    repaired = !bad.length;
  }
  const checks = Object.fromEntries(Object.entries(after).map(([k, v]) => [k, { ok: v.ok, seconds: v.seconds, before: run.before[k].ok }]));
  if (bad.length) { const tail = after[bad[0]].tail; await undo(at); return { state: 'broke', failed: bad, tail: tail.slice(-3000), patch: g.diff.slice(0, 200000), checks }; }
  // Commits travel to where others can read them, so they carry no names and no quotes.
  const first = item.quotes[0] || item.agreement[0];
  const day = (m.timeline.startedAt || '').slice(0, 10);
  const body = item.adjust ? oneLine(`Adjusted afterwards: ${item.adjust}`, 400) : [item.change !== item.title ? item.change : '', answersOf(item).length ? oneLine(`Decided afterwards: ${answersOf(item).map(inWords).join('. ')}`, 400) : '', first ? `Talked about in the meeting${day ? ` on ${day}` : ''}, at ${first.at}.` : ''].filter(Boolean).join('\n\n');
  await git(at, ['commit', '--no-verify', '--quiet', '-m', oneLine((item.adjust ? 'Adjust: ' : '') + item.title, 68), '-m', body]);
  await tidy(at);
  return { state: 'done', commit: await git(at, ['rev-parse', 'HEAD']), files: g.files.map((f) => f.file), gone: g.files.filter((f) => f.how === 'D').map((f) => f.file), lines: g.diff.slice(0, 60000), summary: oneLine(said.summary, 400), affects: oneLine(said.affects || '', 300), repaired, checks };
}


// Keep, undo or adjust one change after the build. Undoing takes only that change off the
// branch, by a new commit, so nothing is lost. Adjusting goes through the same tests and audit.
async function onBranch(m, fn) {
  const run = m.run;
  if (!run || run.state !== 'built') throw new EngineError('order', 'Build the changes first.');
  const tip = (await git(run.root, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + run.branch], { soft: true })).out.trim();
  if (tip !== run.head) throw new EngineError('moved', `The branch ${run.branch} was changed outside this app.`);
  const at = await desk(m, run.root, run.project);
  try { await openCopy(run.root, at, run.branch, run.base).catch((e) => { throw e.kind ? new EngineError(e.kind, e.message) : e; }); return await fn(run, at); } finally { await closeCopy(run.root, at); }
}

export function keep(m, id, yes = true) {
  const run = m.run;
  if (!run || !run.items[id] || run.items[id].state !== 'done') throw new EngineError('order', 'This change isn’t on the branch.');
  run.items[id].kept = !!yes;
  m.run = run;
}

export async function takeOut(m, id, { say = nothing, signal } = {}) {
  await onBranch(m, async (run, at) => {
    const it = run.items[id];
    const item = plan(m).find((i) => i.id === id);
    if (!it || it.state !== 'done' || !item) throw new EngineError('order', 'This change isn’t on the branch.');
    say(`Taking out: ${item.title}`);
    for (const c of commitsOf(it).reverse()) {
      const r = await git(at, ['revert', '--no-commit', c], { soft: true });
      if (r.code !== 0) { await git(at, ['revert', '--quit'], { soft: true }); await undo(at); const later = plan(m).filter((i) => i.id !== id && run.items[i.id] && run.items[i.id].state === 'done' && run.items[i.id].files.some((f) => it.files.includes(f))).map((i) => `“${i.title}”`); throw new EngineError('tied', `${later.length ? later.slice(0, 3).join(' and ') : 'Another change'} was made on top of this one, so it can’t be taken out alone. Undo that first, or adjust this one.`); }
    }
    for (const c of run.checks) {
      if (run.before && !run.before[c.name].ok) continue;
      say(`Running ${c.name} without it`);
      let r = await runCheck(at, c.cmd, { signal, at: c.dir });
      await settle(at);
      if (!r.ok && !r.why) { r = await runCheck(at, c.cmd, { signal, at: c.dir }); await settle(at); }
      if (!r.ok) { await undo(at); throw new EngineError(r.why === 'stopped' ? 'stopped' : 'tied', r.why === 'stopped' ? 'Stopped.' : `Without this change ${c.name} fails, because another change needs it. It’s still on the branch.`); }
    }
    await git(at, ['commit', '--no-verify', '--quiet', '--allow-empty', '-m', oneLine('Take out: ' + item.title, 68), '-m', 'Undone on the review page.']);
    const head = await git(at, ['rev-parse', 'HEAD']);
    run.items[id] = { ...it, state: 'undone', undoneBy: head, kept: false, audited: run.audit && run.audit.items[id] };
    run.extra = [...(run.extra || []), ...commitsOf(it), head];
    run.head = head;
    run.shots = null;
    // The rest of the audit still holds. This one is now something that must not be there.
    if (run.audit) {
      delete run.audit.items[id];
      const now = addedLines(await git(run.root, ['diff', '--no-color', '--no-ext-diff', '--no-renames', run.base, head]));
      const left = item.values.filter((v) => tight(v.value).length > 2 && holdsValue(now, v.value) && !plan(m).some((o) => o.id !== id && run.items[o.id] && run.items[o.id].state === 'done' && o.values.some((x) => tight(x.value).includes(tight(v.value)))));
      run.audit.left[id] = { ok: !left.length, notes: left.map((v) => `“${v.value}” is still in the new code.`) };
      run.audit.clean = tidyUp(run.audit);
    }
    m.run = run;
  });
}

// Puts back what was taken out, exactly as it was, with no AI needed. When its branch is
// already in main, or it was taken out of an older branch, it has to be built again.
export async function bringBack(m, id, { say = nothing, ...o } = {}) {
  const was = m.run;
  if (was && was.items[id] && was.items[id].state === 'undone' && (was.items[id].elsewhere || (was.merged && !was.merged.undone))) {
    const gone = was.items[id];
    const { adjusts } = gone;
    delete was.items[id];
    if (adjusts) was.wishes = { ...was.wishes, [id]: adjusts };
    m.run = was;
    // Its code may still be under this branch though main has lost it since. Building here would
    // find it "already there" and bring main nothing, so that starts from main as it is now.
    const old = commitsOf(gone).filter(Boolean);
    const under = old.length > 0 && (await git(was.root, ['merge-base', '--is-ancestor', old.at(-1), was.base], { soft: true })).code === 0;
    const fresh = under || (was.merged && !was.merged.undone) ? await (await import('./merge.mjs')).latest(m, { say, signal: o.signal }) : null;
    await build(m, was.sub ? path.join(was.root, was.sub) : was.root, { say, ...o, fresh });
    return audit(m, { say, ...o });
  }
  await onBranch(m, async (run, at) => {
    const it = run.items[id];
    if (!it || it.state !== 'undone') throw new EngineError('order', 'This change wasn’t taken out.');
    say('Putting it back');
    const r = await git(at, ['revert', '--no-commit', it.undoneBy], { soft: true });
    if (r.code !== 0) { await undo(at); throw new EngineError('tied', 'The same lines were changed since, so it can’t be put back by itself.'); }
    await git(at, ['commit', '--no-verify', '--quiet', '--allow-empty', '-m', oneLine('Put back: ' + (plan(m).find((i) => i.id === id) || {}).title, 68), '-m', 'Decided on the review page.']);
    const head = await git(at, ['rev-parse', 'HEAD']);
    const { audited, undoneBy, ...rest } = it;
    run.items[id] = { ...rest, state: 'done' };
    run.extra = [...(run.extra || []), head];
    run.head = head;
    run.shots = null;
    if (run.audit) { delete run.audit.left[id]; run.audit.items[id] = audited || { ok: false, notes: ['Not reviewed yet.'], line: null }; run.audit.clean = tidyUp(run.audit); }
    m.run = run;
  });
}

export async function adjust(m, id, text, { say = nothing, signal, use, wish = settings() } = {}) {
  const want = String(text || '').trim().slice(0, 600);
  if (!want) throw new EngineError('empty', 'Say what should be different.');
  use = use || (await engines(wish)).use;
  const pics = temp('screens');
  try {
    await onBranch(m, async (run, at) => {
      const it = run.items[id];
      const base = plan(m).find((i) => i.id === id);
      if (!it || it.state !== 'done' || !base) throw new EngineError('order', 'This change isn’t on the branch.');
      const project = { ...(await inspect(run.root)), checks: run.checks };
      const item = { ...base, adjust: want, wishes: it.adjusts, where: m.places && m.places.items[id] };
      say(`Adjusting: ${base.title}`);
      const r = await one(m, item, project, run, at, m.pictures(pics, base.screens), use.build, { say, signal, wish });
      if (r.state !== 'done') throw new EngineError('adjust', r.state === 'broke' ? `That broke ${r.failed.join(' and ')}, so the change stays as it was.` : r.state === 'held' ? `That was held back, so the change stays as it was. ${r.why.join(' ')}` : r.state === 'already' ? 'It already is like that.' : r.question);
      const from = run.head;
      run.items[id] = { ...it, commit: r.commit, commits: [...commitsOf(it), r.commit], files: [...new Set([...it.files, ...r.files])], summary: r.summary, affects: r.affects || it.affects, lines: `${it.lines || ''}\n${r.lines}`.slice(0, 90000), gone: [...new Set([...(it.gone || []), ...r.gone])], adjusts: [...(it.adjusts || []), want], checks: r.checks, kept: false };
      run.head = r.commit;
      run.shots = null;
      run.adjusted = { id, from };
      // Until the reviewer has seen it, the old tick doesn't count.
      if (run.audit) { run.audit.items[id] = { ok: false, notes: ['Not reviewed yet.'], line: null }; run.audit.clean = false; }
      m.run = run;
    });
  } finally { fs.rmSync(pics, { recursive: true, force: true }); }
  return audit(m, { say, signal, use, wish, only: id });
}

// Somebody worked on the branch by hand, for example to settle a conflict. It's taken as it
// is now, and reviewed again.
export async function adopt(m, o = {}) {
  const run = m.run;
  if (!run || run.state !== 'built') throw new EngineError('order', 'Build the changes first.');
  const tip = (await git(run.root, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + run.branch], { soft: true })).out.trim();
  if (!tip) throw new EngineError('moved', `The branch ${run.branch} isn’t there any more.`);
  const more = (await git(run.root, ['rev-list', `${run.head}..${tip}`], { soft: true })).out.split('\n').filter(Boolean);
  Object.assign(run, { head: tip, checked: null, shots: null, extra: [...(run.extra || []), ...more], byHand: true, audit: null });
  m.run = run;
  return audit(m, o);
}

const commitsOf = (r) => [...(r.commits || [r.commit])];
const tidyUp = (a) => !a.reviewError && !a.branch.length && !a.extras.length && Object.values(a.items).every((i) => i.ok) && Object.values(a.left).every((i) => i.ok);

const tight = (v) => plain(v).replace(/&#8377;|&#x20b9;|\\u20b9/gi, '₹').replace(/[\s,'"]/g, '');
const holdsValue = (lines, value) => {
  const v = tight(value);
  // A price is often kept as a bare number, with the currency sign somewhere else.
  const bare = /^[₹$€£]?\d[\d.]*[₹$€£%]?$/.test(v) ? new RegExp(`(?<![\\d.])${v.replace(/[₹$€£%]/g, '').replace(/\./g, '\\.')}(?!\\d|\\.\\d)`) : null;
  return !!v && lines.some((l) => (bare ? bare.test(tight(l.text)) : tight(l.text).includes(v)));
};

// Checks the finished branch against the decisions, twice: with plain code here, and with a
// fresh AI run that never sees what the builder said about its own work.
export async function audit(m, { say = nothing, signal, use, wish = settings(), only = null } = {}) {
  const run = m.run;
  if (only && !(run && run.audit)) only = null;
  if (!run || run.state !== 'built') throw new EngineError('order', 'Build the changes first.');
  use = use || (await engines(wish)).use;
  const places = m.places;
  const all = plan(m).map((i) => ({ ...i, where: places && places.items[i.id], adjusts: [...answersOf(i).map(inWords), ...((run && run.items[i.id] && run.items[i.id].adjusts) || [])] })).map((i) => (i.adjusts.length ? i : { ...i, adjusts: undefined }));
  const built = all.filter((i) => run.items[i.id] && run.items[i.id].state === 'done');
  const left = all.filter((i) => ['deferred', 'rejected', 'brainstorm', 'conflict', 'skipped'].includes(i.status) || (i.status === 'finalized' && run.items[i.id] && !['done', 'already', 'merged'].includes(run.items[i.id].state)));
  const root = run.root;
  const diff = await git(root, ['diff', '--no-color', '--no-ext-diff', '--no-renames', run.base, run.head]);
  const added = addedLines(diff);
  const removed = removedLines(diff);
  const facts = { items: {}, left: {}, branch: [] };
  const asked = only ? built.filter((i) => i.id === only) : built;

  say('Comparing the code with the decision list');
  for (const item of built) {
    const d = (await Promise.all(commitsOf(run.items[item.id]).map((c) => git(root, ['diff', '--no-color', '--no-ext-diff', '--no-renames', c + '^', c])))).join('\n');
    const mine = addedLines(d);
    const problems = [];
    const mineGone = removedLines(d);
    if (!mine.length && !mineGone.length) problems.push('Its commit is empty.');
    for (const f of run.items[item.id].gone || []) problems.push(`It deleted the file ${f}.`);
    const current = added.filter((l) => l.text.trim());
    if (!item.adjusts) for (const v of item.values) if (!holdsValue(mine, v.value) && !holdsValue(current, v.value)) problems.push(`“${v.value}” isn’t in the changed code.`);
    for (const e of item.earlier) if (e.value && !item.values.some((v) => tight(v.value).includes(tight(e.value))) && tight(e.value).length > 1 && holdsValue(mine, e.value) && !removed.some((r) => tight(r.text).includes(tight(e.value)))) problems.push(`The older version “${e.value}” is in the new code.`);
    // Right change, wrong place is still wrong.
    const files = run.items[item.id].files;
    const spots = item.where ? item.where.places : [];
    if (spots.length && !spots.some((p) => files.includes(p.file))) problems.push(`It landed in ${files.join(', ')}, not in ${[...new Set(spots.map((p) => p.file))].join(' or ')}.`);
    for (const e of item.where ? item.where.elsewhere : []) if (!spots.some((p) => p.file === e.file) && files.includes(e.file) && removedLines(d).some((r) => r.file === e.file && r.text.trim().startsWith(e.text.slice(0, 80)))) problems.push(`It also changed the same words in ${e.file}, which nobody asked for.`);
    facts.items[item.id] = problems;
  }
  for (const item of left) {
    const agreed = built.flatMap((b) => b.values.map((v) => tight(v.value)));
    const slipped = item.values.filter((v) => tight(v.value).length > 2 && !agreed.some((a) => a.includes(tight(v.value))) && holdsValue(added, v.value) && !removed.some((r) => tight(r.text).includes(tight(v.value))));
    facts.left[item.id] = slipped.map((v) => `“${v.value}” is in the new code.`);
  }
  // Nothing outside the branch may have moved.
  const commits = (await git(root, ['rev-list', '--reverse', `${run.base}..${run.branch}`])).split('\n').filter(Boolean);
  const known = built.flatMap((i) => commitsOf(run.items[i.id]));
  if (commits.some((c) => !known.includes(c) && !(run.extra || []).includes(c))) facts.branch.push('The branch holds a commit that belongs to no decision.');
  if (known.some((c) => !commits.includes(c))) facts.branch.push('A commit for a decision is missing from the branch.');
  const now = await git(root, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + run.baseBranch], { soft: true });
  const ours = run.merged && [run.merged.commit, run.merged.undone && run.merged.undone.commit].includes(now.out.trim());
  if (now.code === 0 && now.out.trim() !== run.base && !ours && !run.byHand && !run.fresh && (await git(root, ['merge-base', '--is-ancestor', run.base, now.out.trim()], { soft: true })).code !== 0) facts.branch.push(`${run.baseBranch} was changed since the build began, and no longer holds the version this branch was built on.`);

  let review = null;
  let reviewError = null;
  if (asked.length || (!only && diff)) {
    const at = path.join(home(), 'work', m.id, 'audit');
    try {
      say('Asking a fresh reviewer to compare them too');
      await closeCopy(root, at);
      fs.mkdirSync(path.dirname(at), { recursive: true });
      await git(root, ['worktree', 'add', '--force', '--detach', at, run.head]);
      const seen = only ? await git(root, ['diff', '--no-color', '--no-ext-diff', '--no-renames', run.base, run.head, '--', ...run.items[only].files]) : diff;
      const shown = seen.length > 400000 ? seen.slice(0, 400000) + '\n[the rest of the diff was too long to show]' : seen;
      if (shown !== seen) facts.branch.push('The change is very large, so the reviewer saw only the first part of it.');
      review = await ask(m, use.audit, 'audit', { prompt: P.auditPrompt(asked, left, shown), schema: P.AUDIT, cwd: at, look: true, signal, about: { built: asked, left, added } }, wish);
      if ((await changed(at)).length) facts.branch.push('The reviewer changed files in its own copy. That copy was thrown away.');
    } catch (e) { if (e.kind === 'stopped') throw e; reviewError = { kind: e.kind || 'failed', message: e.message }; } finally { await closeCopy(root, at); }
  }
  const said = (list, id) => (review && Array.isArray(review[list]) ? review[list].find((x) => x && x.id === id) : null);
  const touched = new Set([...added, ...removed].map((l) => l.file));
  const realGone = (line) => { const v = plain(line); return v.length > 1 && removed.some((l) => plain(l.text).includes(v)); };
  const real = (line) => { const v = plain(line); return v.length > 1 && added.some((l) => plain(l.text).includes(v) || (v.includes(plain(l.text)) && plain(l.text).length > 6)); };

  const out = { items: {}, left: {}, extras: [], branch: facts.branch, reviewer: use.audit, builder: run.by, reviewError, at: new Date().toISOString() };
  for (const item of built) {
    if (only && item.id !== only && run.audit.items[item.id]) { out.items[item.id] = run.audit.items[item.id]; continue; }
    const r = said('items', item.id);
    const notes = [...facts.items[item.id]];
    if (r && r.verdict !== 'done') notes.push(`Reviewer: ${oneLine(r.note || r.verdict, 300)}`);
    // A removal has no added line to show, so only claims that point at one are tested.
    if (r && r.verdict === 'done' && r.added_line && !real(r.added_line)) notes.push('The reviewer’s proof isn’t in the changed code.');
    if (!r) notes.push(reviewError ? 'Not reviewed yet.' : 'The reviewer didn’t mention this one.');
    out.items[item.id] = { ok: !notes.length, notes, file: r && r.file, line: r && real(r.added_line) ? r.added_line.trim().slice(0, 300) : null };
  }
  for (const item of left) {
    const r = said('left_out', item.id);
    const notes = [...facts.left[item.id]];
    if (r && r.verdict === 'present') notes.push(real(r.added_line) ? `Reviewer: ${oneLine(r.note, 240)} (${r.file})` : `Reviewer thinks it slipped in: ${oneLine(r.note, 240)}`);
    out.left[item.id] = { ok: !notes.length && !!r, notes: notes.length ? notes : r ? [] : [reviewError ? 'Not reviewed yet.' : 'The reviewer didn’t mention this one.'] };
  }
  if (only) out.extras.push(...run.audit.extras.filter((x) => added.some((l) => l.text.includes(x.line))));
  for (const x of (review && Array.isArray(review.extras) ? review.extras : []).slice(0, 20)) if (x && (real(x.added_line) || realGone(x.added_line) || touched.has(x.file))) out.extras.push({ file: x.file, line: String(x.added_line || '').trim().slice(0, 300), removed: !real(x.added_line) && realGone(x.added_line), note: oneLine(x.note, 300) });
  out.clean = tidyUp(out);
  run.audit = out;
  m.run = run;
  return out;
}

// Pictures are a help for the eye. If they can't be taken, the review is still complete.
export async function pictures(m, o = {}) {
  const { shoot } = await import('./shots.mjs');
  const run = m.run;
  run.shots = await shoot(m, o).catch((e) => [{ page: '', items: [], error: e.message }]);
  m.run = run;
  return run.shots;
}
