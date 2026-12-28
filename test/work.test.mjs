// The whole path after a call, with real Git, real builds and tests, and stand-ins for the
// two AI programs. Each case makes one thing go wrong.
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-work-'));
process.env.MEET_TEAMMATE_HOME = path.join(root, 'app');
process.env.MEET_TEAMMATE_CLAUDE = path.join(here, 'fake', 'claude.mjs');
process.env.MEET_TEAMMATE_AGY = path.join(here, 'fake', 'agy.mjs');
process.env.MEET_TEAMMATE_FAKE = path.join(here, 'fake', 'scenario.mjs');
process.env.ANTHROPIC_API_KEY = 'must-not-be-passed-on';
process.env.GITHUB_TOKEN = 'must-not-be-passed-on';
const W = await import('../app/lib/work.mjs');
const { review, summary, html } = await import('../app/lib/report.mjs');
const { available, choose, ENGINES } = await import('../app/lib/engines.mjs');
test.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

let count = 0;
function project(change = () => {}) {
  const dir = path.join(root, 'project ' + ++count); // a space in the path, as people have
  fs.cpSync(path.join(here, '../app/samples/bakery'), dir, { recursive: true });
  fs.renameSync(path.join(dir, 'gitignore.txt'), path.join(dir, '.gitignore'));
  change(dir);
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('init', '-q', '-b', 'main'); git('config', 'user.name', 'Jay'); git('config', 'user.email', 'jay@example.com'); git('config', 'core.autocrlf', 'false');
  git('add', '-A'); git('commit', '-qm', 'start');
  return { dir, git };
}
function setUp(which) {
  process.env.MEET_TEAMMATE_FAKE_CASE = which;
  process.env.MEET_TEAMMATE_FAKE_DIR = fs.mkdtempSync(path.join(root, 'calls-'));
  const raw = JSON.parse(fs.readFileSync(path.join(here, '../app/samples/bakery.meeting.json'), 'utf8'));
  raw.id = 'case-' + count + '-' + (which || 'good');
  const f = path.join(root, raw.id + '.meeting.json');
  fs.writeFileSync(f, JSON.stringify(raw));
  return W.Meeting.open(f);
}
const calls = () => JSON.parse(fs.readFileSync(path.join(process.env.MEET_TEAMMATE_FAKE_DIR, 'calls.json'), 'utf8'));
const both = { sort: 'claude', check: 'antigravity', build: 'claude', audit: 'antigravity' };
async function all(which, change, use = both) {
  const p = project(change);
  const m = setUp(which);
  await W.sort(m, { use });
  await W.build(m, p.dir, { use });
  await W.audit(m, { use });
  return { ...p, m, run: m.run, rows: review(m), sum: summary(m) };
}
const state = (run, id) => run.items[id].state;
const untouched = (r) => { assert.equal(r.git('rev-parse', 'main'), r.run.base); assert.equal(r.git('branch', '--show-current'), 'main'); assert.equal(r.git('worktree', 'list').split('\n').length, 1); };

test('everything goes well, with both programs sharing the work', async () => {
  const r = await all('');
  assert.deepEqual(['D1', 'D2', 'D3', 'D4'].map((d) => state(r.run, d)), ['done', 'done', 'done', 'done']);
  assert.equal(r.sum.look, 0, JSON.stringify(r.run.audit));
  assert.equal(r.run.audit.clean, true);
  assert.equal(r.run.audit.reviewer, 'antigravity');
  untouched(r);
  assert.equal(r.git('status', '--porcelain'), '');
  const log = r.git('log', '--format=%an|%ae|%cn|%b', 'main..' + r.run.branch);
  assert.equal(log.split('\n').filter((l) => /^Jay\|jay@example.com\|Jay/.test(l)).length, 4);
  assert.doesNotMatch(log, /claude|anthropic|gemini|antigravity|co-authored|generated/i);
  const c = calls();
  assert.ok(c.filter((x) => x.kind === 'claude' && x.step === 'build').every((x) => x.tools === 'Read,Edit,Write,Glob,Grep' && x.mode === 'acceptEdits'));
  assert.ok(c.every((x) => !x.cwd.startsWith(fs.realpathSync(r.dir))), 'no AI program ran in the person’s own folder');
  assert.match(html(r.m), /Every change matches a decision/);
  // The branch really holds the changes.
  r.git('switch', '-q', r.run.branch);
  assert.match(fs.readFileSync(path.join(r.dir, 'src/content.json'), 'utf8'), /Baked before sunrise/);
});
test('works with only one program', async () => {
  for (const id of ['claude', 'antigravity']) {
    const r = await all('', undefined, { sort: id, check: id, build: id, audit: id });
    assert.equal(r.run.audit.clean, true, id + JSON.stringify(r.run.audit));
  }
});
test('a second look that finds a doubt turns an agreed item into a question', async () => {
  project();
  const m = setUp('second-look');
  const s = await W.sort(m, { use: both });
  assert.equal(s.items[1].status, 'conflict');
  assert.match(s.items[1].holds[0].why, /did not sound sure/);
  assert.equal(s.items[5].status, 'conflict', 'a deferred item can only become a question, never agreed');
  assert.ok(s.loose.some((l) => l.title === 'Phone orders'));
});
test('a plan limit in the middle keeps finished work and goes on later', async () => {
  const p = project();
  const m = setUp('limit');
  await W.sort(m, { use: both });
  await assert.rejects(W.build(m, p.dir, { use: both }), (e) => e.kind === 'limit');
  assert.equal(m.run.state, 'paused');
  assert.equal(state(m.run, 'D1'), 'done');
  assert.equal(p.git('worktree', 'list').split('\n').length, 1);
  const branch = m.run.branch;
  process.env.MEET_TEAMMATE_FAKE_CASE = '';
  await W.build(m, p.dir, { use: both });
  assert.equal(m.run.branch, branch);
  assert.equal((await W.audit(m, { use: both })).clean, true);
  assert.equal(calls().filter((c) => c.step === 'build' && /headline/.test(c.task)).length, 1, 'finished work isn’t done twice');
});
test('a limit during the audit can be tried again', async () => {
  const p = project();
  const m = setUp('audit-limit');
  await W.sort(m, { use: both }); await W.build(m, p.dir, { use: both });
  const a = await W.audit(m, { use: both });
  assert.equal(a.reviewError.kind, 'limit'); assert.equal(a.clean, false); assert.equal(summary(m).good, 0, 'nothing is ticked without a review');
  assert.equal((await W.audit(m, { use: both })).clean, true);
});
test('an expired sign-in says so', async () => {
  const m = setUp('signin');
  await assert.rejects(W.sort(m, { use: both }), (e) => e.kind === 'signin');
  assert.equal(m.sorted, null);
});
test('an answer that isn’t an answer says so', async () => {
  await assert.rejects(W.sort(setUp('garbage'), { use: both }), (e) => e.kind === 'failed');
});
test('stopping stops at once', async () => {
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 700);
  const t0 = Date.now();
  await assert.rejects(W.sort(setUp('hang'), { use: both, signal: stop.signal }), (e) => e.kind === 'stopped');
  assert.ok(Date.now() - t0 < 6000);
});
test('a change that breaks the tests is repaired once', async () => {
  const r = await all('repair');
  assert.equal(state(r.run, 'D2'), 'done'); assert.equal(r.run.items.D2.repaired, true); assert.equal(r.run.audit.clean, true);
});
test('a change that stays broken is kept off the branch, the rest goes on', async () => {
  const r = await all('broken');
  assert.equal(state(r.run, 'D2'), 'broke'); assert.deepEqual(r.run.items.D2.failed, ['test']);
  assert.equal(state(r.run, 'D3'), 'done');
  assert.doesNotMatch(r.git('show', r.run.branch + ':src/prices.mjs'), /279/);
  assert.ok(r.rows.open.some((i) => i.id === 'D2' && i.kind === 'broke'));
});
test('a test that already failed before is not blamed on a change', async () => {
  const r = await all('', (d) => fs.appendFileSync(path.join(d, 'test/site.test.mjs'), "test('was red already', () => assert.equal(1, 2));\n"));
  assert.equal(r.run.before.test.ok, false); assert.equal(state(r.run, 'D1'), 'done');
});
for (const [which, id, says] of [['edits-package', 'D1', /scripts or packages/], ['workflow', 'D1', /automation/], ['skips-test', 'D2', /switched off a test/], ['deletes-test', 'D2', /deleted the test/], ['uses-git', 'D1', /used Git by itself/], ...(process.platform === 'win32' ? [] : [['link', 'D1', /added a link/]])]) {
  test('held back: ' + which, async () => {
    const r = await all(which);
    assert.equal(state(r.run, id), 'held'); assert.match(r.run.items[id].why.join(' '), says);
    assert.equal(state(r.run, 'D3'), 'done'); untouched(r);
    assert.equal(r.git('rev-list', '--count', 'main..' + r.run.branch), '3');
  });
}
test('“done” without a change is not believed', async () => {
  const r = await all('lies');
  assert.equal(state(r.run, 'D1'), 'question');
});
test('an unclear task leaves no half-done edits behind', async () => {
  const r = await all('unclear');
  assert.equal(state(r.run, 'D1'), 'question'); assert.match(r.run.items.D1.question, /Which headline/);
  assert.doesNotMatch(r.git('diff', 'main', r.run.branch), /half done/);
});
test('audit catches the older version in the code', async () => {
  const r = await all('old-version');
  assert.equal(r.run.audit.items.D1.ok, false); assert.match(r.run.audit.items.D1.notes.join(' '), /isn’t in the changed code/); assert.match(r.run.audit.items.D1.notes.join(' '), /older version/);
});
test('audit catches a postponed item that slipped in, even when the reviewer misses it', async () => {
  const r = await all('extra');
  assert.equal(r.run.audit.left.D5.ok, false); assert.equal(r.run.audit.clean, false);
});
test('audit doesn’t accept proof that isn’t in the code', async () => {
  const r = await all('audit-lies');
  assert.ok(Object.values(r.run.audit.items).every((i) => !i.ok));
});
test('an unclear place becomes a question, and the answer is used', async () => {
  const r = await all('asks-where');
  assert.equal(state(r.run, 'D3'), 'question');
  const row = r.rows.open.find((i) => i.id === 'D3');
  assert.equal(row.kind, 'where'); assert.deepEqual(row.options, ['Top', 'Footer']);
  assert.equal(calls().filter((c) => c.step === 'build' && /order button/.test(c.task)).length, 0, 'no code is touched before the answer');
  r.m.answers = { D3: { do: 'build', where: 'Top' } };
  await W.build(r.m, r.dir, { use: both });
  assert.equal(state(r.m.run, 'D3'), 'done');
});
test('a place that isn’t in the project is not believed', async () => {
  const r = await all('invents-place');
  assert.equal(state(r.run, 'D3'), 'question'); assert.match(r.run.items.D3.question, /wasn’t found/);
});
test('a place that the code search contradicts becomes a question', async () => {
  const r = await all('wrong-place');
  assert.equal(state(r.run, 'D1'), 'question'); assert.match(r.run.items.D1.question, /different places/); assert.match(r.run.items.D1.options.join(' '), /content\.json/);
});
test('audit catches a right change in the wrong place', async () => {
  const r = await all('lands-elsewhere');
  assert.equal(r.run.audit.items.D1.ok, false); assert.match(r.run.audit.items.D1.notes.join(' '), /not in src\/content\.json/);
});
test('answers after the first build go on the same branch', async () => {
  const r = await all('');
  r.m.answers = { D10: { do: 'build', text: 'Change it to 8 km' }, D11: { do: 'skip' } };
  await W.build(r.m, r.dir, { use: both });
  const a = await W.audit(r.m, { use: both });
  assert.equal(r.m.run.branch, r.run.branch); assert.equal(state(r.m.run, 'D10'), 'done'); assert.equal(a.left.D11.ok, true);
  assert.equal(r.git('rev-list', '--count', 'main..' + r.run.branch), '5');
});
test('a second build never overwrites an older branch', async () => {
  const r = await all('');
  const m = setUp('again');
  await W.sort(m, { use: both }); await W.build(m, r.dir, { use: both });
  assert.notEqual(m.run.branch, r.run.branch);
});
test('uncommitted work in the person’s folder is left alone', async () => {
  const p = project();
  fs.appendFileSync(path.join(p.dir, 'README.md'), 'my notes\n'); fs.writeFileSync(path.join(p.dir, 'new.txt'), 'x');
  const before = p.git('status', '--porcelain');
  const m = setUp('');
  await W.sort(m, { use: both }); await W.build(m, p.dir, { use: both });
  assert.equal(p.git('status', '--porcelain'), before);
  assert.doesNotMatch(p.git('diff', '--name-only', 'main', m.run.branch), /README|new\.txt/);
});
test('installed packages are copied, never linked or committed', async () => {
  const p = project();
  fs.mkdirSync(path.join(p.dir, 'node_modules/thing'), { recursive: true }); fs.writeFileSync(path.join(p.dir, 'node_modules/thing/index.js'), '1');
  const m = setUp('');
  await W.sort(m, { use: both }); await W.build(m, p.dir, { use: both });
  assert.doesNotMatch(p.git('ls-tree', '-r', '--name-only', m.run.branch), /node_modules/);
  assert.ok(fs.existsSync(path.join(p.dir, 'node_modules/thing/index.js')));
});
test('clear words when the folder can’t be used', async () => {
  const m = setUp('');
  await W.sort(m, { use: both });
  const none = path.join(root, 'empty'); fs.mkdirSync(none);
  await assert.rejects(W.build(m, none, { use: both }), /isn’t a Git project/);
  await assert.rejects(W.build(m, path.join(root, 'nowhere'), { use: both }), /doesn’t exist/);
});
test('choosing programs: one builds, the other checks; unsafe or signed-out ones are not used', async () => {
  const list = await available();
  assert.deepEqual(choose(list, {}), { sort: 'claude', build: 'claude', check: 'antigravity', audit: 'antigravity' });
  assert.equal(choose([{ id: 'claude', installed: true, signedIn: false }, { id: 'antigravity', installed: true, signedIn: null }], {}).build, 'antigravity');
  assert.equal(choose([{ id: 'antigravity', installed: true, signedIn: null, risk: 'x' }], {}).build, null);
  const home = fs.mkdtempSync(path.join(root, 'home-'));
  const set = (v) => { fs.mkdirSync(path.join(home, '.gemini/antigravity-cli'), { recursive: true }); fs.writeFileSync(path.join(home, '.gemini/antigravity-cli/settings.json'), JSON.stringify(v)); return ENGINES.antigravity.unsafe(home); };
  assert.match(set({ toolPermission: 'always-proceed' }), /without asking/);
  assert.match(set({ permissions: { allow: ['command(*)'] } }), /command\(\*\)/);
  assert.equal(set({ permissions: { allow: ['command(git status)'] } }), null);
});
