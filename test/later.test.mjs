// What happens after the first build: later answers, newer branches, taken out and put back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { applyAnswers } from '../app/lib/gate.mjs';
import { G, W, auditor, does, go, meet, ok, online, pack, page, proj, review, sh, state, swap, use, why } from './kit.mjs';

const row = (m, id) => { const v = review(m); return [...v.open, ...v.built, ...v.left].find((i) => i.id === id); };
const show = (d, ref, f = 'index.html') => sh(d, 'show', `${ref}:${f}`);
const said = (m, id, a) => { m.answers = { ...m.answers, [id]: { do: 'build', text: '', ...a } }; };
const paragraph = (more = {}) => swap('Two', 'Second', more);

test('an answer given after a build is counted, and the next build uses it', async () => {
  let asked = 0;
  let seen = '';
  const d = proj({ ...page, 'package.json': pack('exit 0'), 'jest.config.js': 'module.exports={}\n' });
  const m = meet([swap('Old', 'New'), paragraph({ edit: (put, cwd, job) => { if (!asked++) return { status: 'unclear', question: 'Bold too?', options: ['Bold', 'As agreed'], suggest: 'As agreed' }; seen = job.prompt; put('index.html', (s) => s.replace('Two', 'Second')); } }), { title: 'Test tool', places: [['jest.config.js', 'module.exports={}']], edit: (put) => put('jest.config.js', () => 'module.exports={a:1}\n') }]);
  assert.deepEqual(await go(m, d), { D1: 'done', D2: 'question', D3: 'held' });
  assert.ok(!row(m, 'D2').will && !row(m, 'D3').will);
  said(m, 'D2', { text: 'As agreed' });
  said(m, 'D3', { anyway: true });
  assert.ok(row(m, 'D2').will, 'the answer counts'); assert.ok(row(m, 'D3').will, 'allowing it counts');
  assert.deepEqual(await go(m, d), { D1: 'done', D2: 'done', D3: 'done' });
  assert.match(seen, /Bold too\?/); assert.match(seen, /As agreed/);
});
test('an answer that repeats the task is still an answer', () => {
  const item = { id: 'D1', title: 'Price', change: 'Show the price as ₹120 in bold', sorted: 'finalized', status: 'finalized', values: [], options: [], quotes: [], holds: [], earlier: [], agreement: [], question: '' };
  for (const text of ['yes', 'in bold', 'Show the price as ₹120 in bold']) assert.equal(applyAnswers([item], { D1: { do: 'build', text } })[0].said, text);
});
test('typed refusals leave a thing out, and a bare yes doesn’t choose between two', () => {
  const item = { id: 'D1', title: 'Limit', change: '499 or 699', sorted: 'conflict', status: 'conflict', question: 'Which one?', values: [], options: ['499', '699'], quotes: [], holds: [], earlier: [], agreement: [] };
  const how = (text) => applyAnswers([item], { D1: { do: 'build', text } })[0];
  for (const no of ['no', 'No, leave it', 'not yet', 'later', 'don’t build this', 'nahi', 'abhi nahi', 'मत करो', 'Keep it as it is', 'no thanks']) assert.equal(how(no).status, 'skipped', no);
  for (const yes of ['yes', 'ok', 'haan', '👍']) assert.equal(how(yes).status, 'conflict', yes);
  assert.match(how('the second one').change, /699/); assert.match(how('1').change, /499/);
  for (const text of ['No border, 499', 'not 499 but 599', 'leave 20 pixels', 'don’t show it on phones']) assert.equal(how(text).status, 'finalized', text);
});
test('what was taken out stays out on a newer branch, and earlier adjustments are passed on', async () => {
  const d = proj({ ...page, 'package.json': pack('exit 0') });
  const far = online(d);
  let told = '';
  const m = meet([swap('Old', 'New', { adjust: (put) => put('index.html', (s) => s.replace('New', 'Newer')) }), paragraph()]);
  await go(m, d);
  await W.takeOut(m, 'D2');
  await W.adjust(m, 'D1', 'say Newer', { use });
  far.push('index.html', page['index.html'].replace('Old', 'Ravi'));
  ok(m);
  assert.match(await why(G.merge(m)), /^conflict/);
  Object.assign(does.D1, { places: [['index.html', '<h1>Ravi</h1>']], edit: (put, cwd, job) => { told = job.prompt; put('index.html', (s) => s.replace('Ravi', 'Newer')); } });
  await W.build(m, d, { use, fresh: await G.latest(m) });
  await W.audit(m, { use });
  assert.deepEqual(state(m), { D2: 'undone', D1: 'done' });
  assert.match(told, /say Newer/);
  assert.match(show(d, m.run.branch), /Two/);
  assert.deepEqual(m.run.items.D1.adjusts, ['say Newer']);
  // Put back: its old branch is gone from here, so it's built again.
  await W.bringBack(m, 'D2', { use });
  assert.equal(state(m).D2, 'done'); assert.match(show(d, m.run.branch), /Second/);
});
test('hand-made commits left on an older branch are named', async () => {
  const d = proj({ ...page, 'package.json': pack('exit 0') });
  const m = meet([swap('Old', 'New')]);
  await go(m, d);
  const first = m.run.branch;
  sh(d, 'switch', '-q', first); fs.writeFileSync(path.join(d, 'b.txt'), 'mine\n'); sh(d, 'commit', '-qam', 'mine'); sh(d, 'switch', '-q', 'main');
  await W.adopt(m, { use });
  await W.build(m, d, { use, fresh: sh(d, 'rev-parse', 'main') });
  assert.equal(m.run.byHandOn, first);
});
test('put back after a merge reaches main on a new branch, and either merge can be undone', async () => {
  const d = proj({ ...page, 'package.json': pack('exit 0') });
  const m = meet([swap('Old', 'New'), paragraph()]);
  await go(m, d);
  await W.takeOut(m, 'D2');
  ok(m); await G.merge(m);
  assert.match(show(d, 'main'), /New/); assert.match(show(d, 'main'), /Two/);
  await W.bringBack(m, 'D2', { use });
  assert.deepEqual(state(m), { D1: 'merged', D2: 'done' });
  assert.equal(G.lastMerge(m.run).into, 'main', 'the first merge isn’t forgotten');
  ok(m); await G.merge(m);
  assert.match(show(d, 'main'), /Second/);
  await G.undoMerge(m); assert.match(show(d, 'main'), /Two/); assert.match(show(d, 'main'), /New/);
  await G.undoMerge(m); assert.match(show(d, 'main'), /Old/);
  assert.equal(state(m).D1, 'undone');
  assert.match(await why(G.undoMerge(m)), /^order/);
});
test('a later answer looks for its place where the earlier changes already are', async () => {
  let at = '';
  const d = proj({ ...page, 'package.json': pack('exit 0') });
  const m = meet([swap('Old', 'New'), { ...paragraph({ status: 'conflict' }), locate: (i, job) => { at = fs.readFileSync(path.join(job.cwd, 'index.html'), 'utf8'); return {}; } }]);
  await go(m, d);
  said(m, 'D2', { text: 'Second' });
  await go(m, d);
  assert.match(at, /New/);
  assert.equal(state(m).D2, 'done');
});
test('tests that began to fail on their own aren’t blamed on the change', async () => {
  const d = proj({ ...page, 'package.json': pack(`node -e "process.exit(require('fs').existsSync(process.env.HOME+'/broken-now')?1:0)"`) });
  const flag = path.join(process.env.HOME, 'broken-now');
  const m = meet([swap('Old', 'New'), paragraph({ status: 'conflict' })]);
  try {
    await go(m, d);
    said(m, 'D2', { text: 'Second' });
    fs.writeFileSync(flag, '');
    const s = await go(m, d);
    assert.equal(s.D2, 'done');
    assert.ok(Object.values(m.run.before)[0].later);
  } finally { fs.rmSync(flag, { force: true }); }
});
test('the project’s hooks run in the copy even when their folder is only whole at home', async () => {
  const d = proj({ ...page, 'package.json': pack('exit 0'), '.gitignore': '.husky/_\n', '.husky/pre-merge-commit': '#!/bin/sh\n. "$(dirname "$0")/_/husky.sh"\n' });
  fs.chmodSync(path.join(d, '.husky/pre-merge-commit'), 0o755); sh(d, 'commit', '-qam', 'x');
  const flag = path.join(d, '..', 'hook-ran');
  fs.mkdirSync(path.join(d, '.husky/_')); fs.writeFileSync(path.join(d, '.husky/_/husky.sh'), `echo yes > "${flag}"\n`);
  sh(d, 'config', 'core.hooksPath', '.husky');
  const m = meet([swap('Old', 'New')]);
  await go(m, d); ok(m);
  await G.merge(m);
  assert.match(show(d, 'main'), /New/); assert.ok(fs.existsSync(flag));
});
test('changes that reached main as one squashed commit are recognised', async () => {
  const d = proj({ ...page, 'package.json': pack('exit 0') });
  const far = online(d);
  const m = meet([swap('Old', 'New')]);
  await go(m, d); ok(m);
  far.push('index.html', page['index.html'].replace('Old', 'New'));
  const r = await G.merge(m);
  assert.ok(r.already && r.found);
});
test('stopping before the reviewer has seen an adjustment takes the tick away', async () => {
  const d = proj({ ...page, 'package.json': pack('exit 0') });
  const m = meet([swap('Old', 'New', { adjust: (put) => put('index.html', (s) => s.replace('New', 'Newer')) })]);
  await go(m, d); assert.equal(row(m, 'D1').ok, true);
  auditor.say = () => { const e = new Error('Stopped.'); e.kind = 'stopped'; throw e; };
  try { await W.adjust(m, 'D1', 'say Newer', { use }); } catch {} finally { auditor.say = null; }
  assert.equal(row(m, 'D1').ok, null); assert.ok(row(m, 'D1').unseen);
});
