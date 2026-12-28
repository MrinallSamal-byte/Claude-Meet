// Places, answers, branches and the person's own folder.
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { all, available, both, calls, choose, ENGINES, html, project, review, root, setUp, state, summary, untouched, W } from './help.mjs';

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
