// The four steps after a call: sort, answer, build, audit. Each step saves its result, so
// a closed laptop or a used-up plan limit never loses finished work.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ask, available, choose, EngineError } from './engines.mjs';
import { applyAnswers, applySecondLook, gate, plain } from './gate.mjs';
import * as P from './prompts.mjs';
import { candidates, confirm, map, readProject } from './places.mjs';
import { addedLines, changed, closeCopy, git, guard, inspect, openCopy, removedLines, runCheck, tidy } from './project.mjs';
import { build as buildTimeline, load } from './timeline.mjs';

export const home = () => process.env.MEET_TEAMMATE_HOME || path.join(os.homedir(), '.meet-teammate');
const readJson = (f, other = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return other; } };
function writeJson(f, v) {
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
  fs.writeFileSync(f + '.part', JSON.stringify(v, null, 1), { mode: 0o600 });
  fs.renameSync(f + '.part', f);
}
export const settings = () => ({ engine: 'claude', auditor: null, secondLook: true, terms: [], projects: [], models: {}, ...readJson(path.join(home(), 'settings.json'), {}) });
export const saveSettings = (s) => writeJson(path.join(home(), 'settings.json'), { ...settings(), ...s });

export class Meeting {
  constructor(id) { this.id = id; this.dir = path.join(home(), 'meetings', id); }
  file(name) { return path.join(this.dir, name); }
  get timeline() { return (this._tl = this._tl || buildTimeline(readJson(this.file('meeting.json')), this.names)); }
  // Corrected or joined speaker names: { 'as shown in Meet': 'real name' }
  get names() { return readJson(this.file('names.json'), {}); }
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
    const m = new Meeting(tl.id);
    const old = readJson(m.file('meeting.json'));
    if (old && JSON.stringify(old) !== JSON.stringify(raw)) for (const f of ['sorted.json', 'answers.json', 'places.json']) fs.rmSync(m.file(f), { force: true }); // the notes changed: sort again
    writeJson(m.file('meeting.json'), raw);
    return m;
  }
  static list() {
    try { return fs.readdirSync(path.join(home(), 'meetings')).filter((d) => fs.existsSync(path.join(home(), 'meetings', d, 'meeting.json'))).map((d) => new Meeting(d)); } catch { return []; }
  }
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
    const first = await ask(use.sort, 'sort', { prompt: P.sortPrompt(tl, pics.length > 0, wish.terms, older), schema: P.TOPICS, cwd: dir, look: pics.length > 0, signal }, wish);
    let result = gate(tl, first, wish);
    let second = 'off';
    if (wish.secondLook !== false && result.items.length) {
      say('Taking a second look for changed minds');
      try {
        const look = await ask(use.check, 'check', { prompt: P.checkPrompt(tl, result.items), schema: P.CHECKS, cwd: dir, look: pics.length > 0, signal }, wish);
        result = applySecondLook(result, tl, look);
        second = 'done';
      } catch (e) { if (e.kind === 'stopped') throw e; second = e.message; }
    }
    const value = { ...result, by: use.sort, secondLook: second, at: new Date().toISOString() };
    writeJson(m.file('sorted.json'), value);
    m.answers = {};
    fs.rmSync(m.file('places.json'), { force: true });
    return value;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

export const plan = (m) => applyAnswers(m.sorted ? m.sorted.items : [], m.answers);

// What the developer in the meeting would do first: find the page, the element and the files
// for every agreed change. Nothing is edited here.
export async function locate(m, projectDir, { say = nothing, signal, use, wish = settings(), only } = {}) {
  const project = await inspect(projectDir);
  if (!project.ok) throw new EngineError('project', project.why);
  use = use || (await engines(wish)).use;
  const items = plan(m).filter((i) => i.status === 'finalized' && (!only || only.includes(i.id)));
  const old = m.places && m.places.root === project.root && m.places.head === project.head ? m.places : { root: project.root, project: project.name, head: project.head, items: {} };
  const todo = items.filter((i) => !old.items[i.id] || old.items[i.id].change !== i.change || (i.whereAnswer || '') !== (old.items[i.id].whereAnswer || ''));
  if (!todo.length) { m.places = old; return old; }
  const at = path.join(home(), 'work', m.id, 'read');
  const pics = temp('screens');
  try {
    say('Reading the project');
    await closeCopy(project.root, at);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    await git(project.root, ['worktree', 'add', '--force', '--detach', at, project.head]);
    const site = await readProject(at);
    const guesses = Object.fromEntries(todo.map((i) => [i.id, candidates(site, i)]));
    const hints = Object.fromEntries(todo.map((i) => [i.id, { pages: guesses[i.id].pages, places: guesses[i.id].list.slice(0, 5).map((c) => ({ file: c.file, line: c.line, code: c.text, why: c.why.join(', '), also_on: c.shows_on.length > 1 ? c.shows_on.slice(0, 8) : undefined, styles: c.styles.length ? c.styles.map((x) => `${x.file}:${x.line} ${x.text}`) : undefined })) }]));
    const files = m.pictures(pics);
    say(`Finding the place for ${todo.length === 1 ? 'one change' : todo.length + ' changes'}`);
    const answer = await ask(use.build, 'locate', { prompt: P.locatePrompt(todo.map((i) => ({ ...i, change: i.whereAnswer ? `${i.change} (The owner says where: ${i.whereAnswer})` : i.change, pictures: files.filter((f) => i.screens.includes(path.parse(f).name)) })), map(site), hints), schema: P.LOCATE, cwd: at, folders: files.length ? [pics] : [], look: true, signal, about: { items: todo, guesses } }, wish);
    if ((await changed(at)).length) throw new EngineError('failed', 'The project was changed while only looking for places. That copy was thrown away.');
    for (const i of todo) old.items[i.id] = { ...judge(site, i, guesses[i.id], (answer.items || []).find((x) => x && x.id === i.id)), change: i.change, whereAnswer: i.whereAnswer };
    m.places = old;
    return old;
  } finally { await closeCopy(project.root, at); fs.rmSync(pics, { recursive: true, force: true }); }
}

// The AI's place counts only when the code bears it out and the plain search doesn't point
// clearly somewhere else.
export function judge(site, item, guess, said) {
  const out = { pages: guess.pages, places: [], how: '', question: '', options: [], elsewhere: [] };
  const name = (c) => `${c.file}, line ${c.line}${c.shows_on.length ? ` (${c.shows_on.length > 3 ? c.shows_on.length + ' pages' : c.shows_on.join(', ')})` : ''}`;
  const ask = (q, options = []) => { if (!out.question) { out.question = q; out.options = options.slice(0, 6); } };
  if (said) {
    out.how = oneLine(said.how || '', 400);
    out.places = (Array.isArray(said.places) ? said.places : []).slice(0, 20).map((p) => confirm(site, p)).filter(Boolean);
    if (!said.sure) ask(oneLine(said.question || `Where does this belong: ${item.change}`, 400), (Array.isArray(said.options) ? said.options : []).map((o) => oneLine(o, 160)));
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
  if (item.whereAnswer && out.places.length) { out.question = ''; out.options = []; }
  return out;
}

const slug = (v) => plain(v).normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'meeting';
const oneLine = (v, n) => { const s = String(v).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };

// Builds every finalized item, one commit each. Call it again to go on after a limit.
export async function build(m, projectDir, { say = nothing, signal, use, wish = settings() } = {}) {
  const project = await inspect(projectDir);
  if (!project.ok) throw new EngineError('project', project.why);
  use = use || (await engines(wish)).use;
  let run = m.run;
  if (!plan(m).some((i) => i.status === 'finalized')) throw new EngineError('empty', 'Nothing was finalized, so there’s nothing to build.');
  const places = await locate(m, project.root, { say, signal, use, wish });
  const items = plan(m).filter((i) => i.status === 'finalized').map((i) => ({ ...i, where: places.items[i.id] }));
  // Go on where a limit or a stop left off, or add newly answered items to the same branch.
  const tip = run ? await git(project.root, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + run.branch], { soft: true }) : null;
  const resume = run && run.root === project.root && tip.code === 0 && (run.state !== 'built' || run.head === tip.out.trim());
  if (resume) for (const i of items) { const r = run.items[i.id]; if (r && ['question', 'held', 'broke'].includes(r.state) && ((i.answer || '') !== (r.answer || '') || (i.whereAnswer || '') !== (r.whereAnswer || ''))) delete run.items[i.id]; }
  if (!resume) {
    const date = (m.timeline.startedAt || new Date().toISOString()).slice(0, 10);
    let branch = `meeting/${date}-${slug(m.timeline.title)}`;
    for (let n = 2; (await git(project.root, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + branch], { soft: true })).code === 0; n++) branch = branch.replace(/(?:~\d+|-v\d+)?$/, '-v' + n);
    run = { root: project.root, project: project.name, base: project.head, baseBranch: project.branch, branch, by: use.build, checks: project.checks, before: null, items: {}, state: 'running', startedAt: new Date().toISOString(), folder: { unsaved: await git(project.root, ['status', '--porcelain']) } };
  }
  run.state = 'running';
  run.stopped = null;
  run.audit = null;
  run.shots = null;
  m.run = run;
  const at = path.join(home(), 'work', m.id, project.name);
  const pics = temp('screens');
  const save = () => { m.run = run; };
  try {
    say('Making a separate copy of the project');
    await closeCopy(project.root, at);
    await openCopy(project.root, at, run.branch, run.base);
    if (!run.before) {
      run.before = {};
      for (const c of run.checks) {
        say(`Checking the project before any change: ${c.name}`);
        run.before[c.name] = await runCheck(at, c.cmd, { signal });
        if (run.before[c.name].why === 'stopped') { run.before = null; throw new EngineError('stopped', 'Stopped.'); }
      }
      await undo(at); // whatever the checks wrote
      save();
    }
    for (const [n, item] of items.entries()) {
      const done = run.items[item.id];
      if (done && done.state !== 'waiting') continue;
      run.items[item.id] = { state: 'waiting' };
      if (item.where && item.where.question) { run.items[item.id] = { state: 'question', place: true, question: item.where.question, options: item.where.options, answer: item.answer, whereAnswer: item.whereAnswer }; save(); continue; }
      say(`Change ${n + 1} of ${items.length}: ${item.title}`);
      run.items[item.id] = { ...(await one(item, project, run, at, m.pictures(pics, item.screens), use.build, { say, signal, wish })), answer: item.answer, whereAnswer: item.whereAnswer };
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

async function undo(at) {
  await git(at, ['reset', '--hard']);
  await tidy(at);
}
// Puts back what the checks wrote, and keeps the staged change.
async function settle(at) {
  await git(at, ['checkout', '--', '.'], { soft: true });
  await tidy(at);
}

async function one(item, project, run, at, pics, engine, { say, signal, wish }) {
  const folders = pics.length ? [path.dirname(pics[0])] : [];
  const head = await git(at, ['rev-parse', 'HEAD']);
  const go = (prompt) => ask(engine, 'build', { prompt, schema: P.BUILT, cwd: at, folders, edit: true, signal, about: item }, wish);
  const moved = async () => (await git(at, ['rev-parse', 'HEAD'])) !== head || (await git(at, ['branch', '--show-current'])) !== run.branch;
  let said = await go(P.buildPrompt(item, project, pics));
  if (await moved()) { await git(at, ['checkout', '-f', run.branch], { soft: true }); await git(at, ['reset', '--hard', head]); return { state: 'held', why: ['It used Git by itself, so the change was thrown away.'] }; }
  let g = await guard(at);
  if (said.status === 'unclear') { await undo(at); return { state: 'question', question: oneLine(said.question || said.summary || 'What exactly should change?', 400) }; }
  if (!g.files.length) return said.status === 'already' ? { state: 'already', summary: oneLine(said.summary, 400) } : { state: 'question', question: 'Nothing in the project was changed for this. ' + oneLine(said.summary || '', 300) };
  if (g.why.length) { await undo(at); return { state: 'held', why: g.why, patch: g.diff.slice(0, 200000) }; }

  const test = async () => {
    const out = {};
    for (const c of run.checks) {
      say(`${item.title}: running ${c.name}`);
      out[c.name] = await runCheck(at, c.cmd, { signal });
      if (out[c.name].why === 'stopped') throw new EngineError('stopped', 'Stopped.');
    }
    return out;
  };
  const broke = (r) => run.checks.map((c) => c.name).filter((n) => !r[n].ok && run.before[n].ok);
  // Checks may write files of their own, so the change itself is staged first and only that is kept.
  let after = await test();
  await settle(at);
  let bad = broke(after);
  let repaired = false;
  if (bad.length) {
    say(`${item.title}: ${bad[0]} failed, trying one repair`);
    said = await go(P.repairPrompt(item, after[bad[0]].tail));
    if (await moved()) { await git(at, ['checkout', '-f', run.branch], { soft: true }); await git(at, ['reset', '--hard', head]); return { state: 'held', why: ['It used Git by itself, so the change was thrown away.'] }; }
    g = await guard(at);
    if (g.why.length) { await undo(at); return { state: 'held', why: g.why, patch: g.diff.slice(0, 200000) }; }
    after = await test();
    await settle(at);
    bad = broke(after);
    repaired = !bad.length;
  }
  const checks = Object.fromEntries(Object.entries(after).map(([k, v]) => [k, { ok: v.ok, seconds: v.seconds, before: run.before[k].ok }]));
  if (bad.length) { const tail = after[bad[0]].tail; await undo(at); return { state: 'broke', failed: bad, tail: tail.slice(-3000), patch: g.diff.slice(0, 200000), checks }; }
  const first = item.quotes[0] || item.agreement[0];
  const body = [item.change !== item.title ? item.change : '', first ? `${item.answered ? 'Talked about' : 'Agreed'} in the meeting at ${first.at}: ${first.speaker}, “${oneLine(first.quote, 160)}”` : '', item.answered ? 'Decided on the review page.' : ''].filter(Boolean).join('\n\n');
  await git(at, ['commit', '--no-verify', '--quiet', '-m', oneLine(item.title, 68), '-m', body]);
  await tidy(at);
  return { state: 'done', commit: await git(at, ['rev-parse', 'HEAD']), files: g.files.map((f) => f.file), summary: oneLine(said.summary, 400), repaired, checks };
}

const tight = (v) => plain(v).replace(/&#8377;|&#x20b9;|\\u20b9/gi, '₹').replace(/[\s,'"]/g, '');
const holdsValue = (lines, value) => {
  const v = tight(value);
  // A price is often kept as a bare number, with the currency sign somewhere else.
  const bare = /^[₹$€£]?\d[\d.]*[₹$€£%]?$/.test(v) ? new RegExp(`(?<![\\d.])${v.replace(/[₹$€£%]/g, '').replace(/\./g, '\\.')}(?!\\d|\\.\\d)`) : null;
  return !!v && lines.some((l) => (bare ? bare.test(tight(l.text)) : tight(l.text).includes(v)));
};

// Checks the finished branch against the decisions, twice: with plain code here, and with a
// fresh AI run that never sees what the builder said about its own work.
export async function audit(m, { say = nothing, signal, use, wish = settings() } = {}) {
  const run = m.run;
  if (!run || run.state !== 'built') throw new EngineError('order', 'Build the changes first.');
  use = use || (await engines(wish)).use;
  const places = m.places;
  const all = plan(m).map((i) => ({ ...i, where: places && places.items[i.id] }));
  const built = all.filter((i) => run.items[i.id] && run.items[i.id].state === 'done');
  const left = all.filter((i) => ['deferred', 'rejected', 'brainstorm', 'conflict', 'skipped'].includes(i.status) || (i.status === 'finalized' && run.items[i.id] && !['done', 'already'].includes(run.items[i.id].state)));
  const root = run.root;
  const diff = await git(root, ['diff', '--no-color', '--no-ext-diff', '--no-renames', run.base, run.head]);
  const added = addedLines(diff);
  const removed = removedLines(diff);
  const facts = { items: {}, left: {}, branch: [] };

  say('Comparing the code with the decision list');
  for (const item of built) {
    const d = await git(root, ['diff', '--no-color', '--no-ext-diff', '--no-renames', run.items[item.id].commit + '^', run.items[item.id].commit]);
    const mine = addedLines(d);
    const problems = [];
    if (!mine.length && !removedLines(d).length) problems.push('Its commit is empty.');
    const current = added.filter((l) => l.text.trim());
    for (const v of item.values) if (!holdsValue(mine, v.value) && !holdsValue(current, v.value)) problems.push(`“${v.value}” isn’t in the changed code.`);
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
  const known = built.map((i) => run.items[i.id].commit);
  if (commits.some((c) => !known.includes(c))) facts.branch.push('The branch holds a commit that belongs to no decision.');
  if (known.some((c) => !commits.includes(c))) facts.branch.push('A commit for a decision is missing from the branch.');
  const now = await git(root, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + run.baseBranch], { soft: true });
  if (now.code === 0 && now.out.trim() !== run.base) facts.branch.push(`${run.baseBranch} has moved since the build began. This app doesn’t move it, so someone committed or pulled.`);

  let review = null;
  let reviewError = null;
  if (built.length || diff) {
    const at = path.join(home(), 'work', m.id, 'audit');
    try {
      say('Asking a fresh reviewer to compare them too');
      await closeCopy(root, at);
      fs.mkdirSync(path.dirname(at), { recursive: true });
      await git(root, ['worktree', 'add', '--force', '--detach', at, run.head]);
      const shown = diff.length > 400000 ? diff.slice(0, 400000) + '\n[the rest of the diff was too long to show]' : diff;
      if (shown !== diff) facts.branch.push('The change is very large, so the reviewer saw only the first part of it.');
      review = await ask(use.audit, 'audit', { prompt: P.auditPrompt(built, left, shown), schema: P.AUDIT, cwd: at, look: true, signal, about: { built, left, added } }, wish);
      if ((await changed(at)).length) facts.branch.push('The reviewer changed files in its own copy. That copy was thrown away.');
    } catch (e) { if (e.kind === 'stopped') throw e; reviewError = { kind: e.kind || 'failed', message: e.message }; } finally { await closeCopy(root, at); }
  }
  const said = (list, id) => (review && Array.isArray(review[list]) ? review[list].find((x) => x && x.id === id) : null);
  const real = (line) => { const v = plain(line); return v.length > 1 && added.some((l) => plain(l.text).includes(v) || (v.includes(plain(l.text)) && plain(l.text).length > 6)); };

  const out = { items: {}, left: {}, extras: [], branch: facts.branch, reviewer: use.audit, builder: run.by, reviewError, at: new Date().toISOString() };
  for (const item of built) {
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
  for (const x of (review && Array.isArray(review.extras) ? review.extras : []).slice(0, 20)) if (x && real(x.added_line)) out.extras.push({ file: x.file, line: String(x.added_line).trim().slice(0, 300), note: oneLine(x.note, 300) });
  out.clean = !reviewError && !out.branch.length && !out.extras.length && Object.values(out.items).every((i) => i.ok) && Object.values(out.left).every((i) => i.ok);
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
