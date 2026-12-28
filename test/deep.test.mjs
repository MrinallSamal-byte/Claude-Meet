// The parts of building and merging that go wrong in lived-in projects.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { auditor, G, go, html, meet, ok, online, P, pack, page, proj, sh, state, swap, use, W, why } from './kit.mjs';

const at = (d, f, what) => sh(d, 'show', `main:${f}`).includes(what);

test('merged, undone and merged again really brings the change back, and that can be undone too', async () => {
  const d = proj(page); const o = online(d); const m = meet([swap('Old', 'New')]);
  await go(m, d); ok(m); await G.merge(m); await G.undoMerge(m);
  assert.ok(!at(o.far, 'index.html', 'New'));
  ok(m); await G.merge(m);
  assert.ok(at(o.far, 'index.html', 'New'));
  await G.undoMerge(m);
  assert.ok(!at(o.far, 'index.html', 'New'));
});
test('undone, adjusted and merged again holds both the change and the adjustment', async () => {
  const d = proj(page); const o = online(d); const m = meet([swap('Old', 'New', { adjust: (put) => put('b.txt', (s) => s + 'adjusted\n') })]);
  await go(m, d); ok(m); await G.merge(m); await G.undoMerge(m); await W.adjust(m, 'D1', 'also in b', { use }); ok(m); await G.merge(m);
  assert.ok(at(o.far, 'index.html', 'New') && at(o.far, 'b.txt', 'adjusted'));
  o.push('c.txt', 'c');
  await G.undoMerge(m);
  assert.ok(!at(o.far, 'index.html', 'New') && !at(o.far, 'b.txt', 'adjusted') && at(o.far, 'c.txt', 'c'));
});
test('a question answered after the merge goes on a branch of its own and can be merged', async () => {
  const d = proj(page); const o = online(d); const m = meet([swap('Old', 'New'), swap('Two', 'Zwei', { status: 'conflict' })]);
  await go(m, d); ok(m); await G.merge(m);
  m.answers = { D2: { do: 'build', text: 'Zwei' } };
  assert.deepEqual(await go(m, d), { D1: 'merged', D2: 'done' });
  assert.match(m.run.branch, /-v2$/);
  ok(m); const r = await G.merge(m);
  assert.equal(r.changes, 1);
  assert.ok(at(o.far, 'index.html', 'New') && at(o.far, 'index.html', 'Zwei'));
});
test('a branch changed by hand is taken as it is now, after a fresh review', async () => {
  const d = proj(page); const m = meet([swap('Old', 'New')]);
  await go(m, d);
  sh(d, 'switch', '-q', m.run.branch); fs.writeFileSync(path.join(d, 'b.txt'), 'by hand\n'); sh(d, 'commit', '-qam', 'by hand');
  assert.match(await why(W.adjust(m, 'D1', 'x', { use })), /changed outside this app/);
  assert.throws(() => ok(m), /changed outside this app/);
  sh(d, 'switch', '-q', 'main');
  await W.adopt(m, { use }); ok(m); await G.merge(m);
  assert.ok(at(d, 'b.txt', 'by hand') && at(d, 'index.html', 'New'));
});
test('the meeting branch open in the project folder is never changed underneath', async () => {
  const d = proj(page); const m = meet([swap('Old', 'New', { adjust: (put) => put('b.txt', () => 'x') })]);
  await go(m, d); sh(d, 'switch', '-q', m.run.branch);
  assert.match(await why(W.adjust(m, 'D1', 'x', { use })), /^open: .*git switch main/);
  assert.equal(sh(d, 'status', '--porcelain'), '');
});
test('main open in a second folder is brought along there', async () => {
  const d = proj(page); online(d); const m = meet([swap('Old', 'New')]);
  await go(m, d); sh(d, 'switch', '-qc', 'feature'); sh(d, 'worktree', 'add', '-q', d + '-main', 'main');
  ok(m); await G.merge(m);
  assert.equal(sh(d + '-main', 'status', '--porcelain'), '');
  assert.match(fs.readFileSync(d + '-main/index.html', 'utf8'), /New/);
});
test('nothing moves under a rebase', async () => {
  const d = proj(page); const m = meet([swap('Old', 'New')]);
  fs.writeFileSync(d + '/b.txt', 'x\n'); sh(d, 'commit', '-qam', 'two'); await go(m, d);
  execFileSync('git', ['-c', 'sequence.editor=perl -pi -e s/^pick/edit/', 'rebase', '-i', 'HEAD~1'], { cwd: d, stdio: 'pipe' });
  ok(m); assert.match(await why(G.merge(m)), /^dirty: .*middle of a rebase/);
  sh(d, 'commit', '--amend', '-qm', 'two amended'); sh(d, 'rebase', '--continue');
  assert.equal(sh(d, 'branch', '--show-current'), 'main');
});
test('a merge never puts unsaved work aside by itself', async () => {
  const d = proj(page); sh(d, 'config', 'merge.autoStash', 'true'); const m = meet([swap('Old', 'New')]);
  await go(m, d); ok(m); fs.writeFileSync(d + '/index.html', page['index.html'].replace('Old', 'My draft'));
  assert.match(await why(G.merge(m)), /^dirty/);
  assert.match(fs.readFileSync(d + '/index.html', 'utf8'), /My draft/);
  assert.equal(sh(d, 'stash', 'list'), '');
});
test('a copy on a drive that isn’t plugged in is not forgotten', async () => {
  const d = proj(page); sh(d, 'worktree', 'add', '-q', '-b', 'usb', d + '-usb'); fs.renameSync(d + '-usb', d + '-away');
  await go(meet([swap('Old', 'New')]), d); fs.renameSync(d + '-away', d + '-usb');
  assert.match(sh(d + '-usb', 'status'), /On branch usb/);
});
test('a branch that was never sent online is merged on this computer', async () => {
  const d = proj(page); online(d); sh(d, 'switch', '-qc', 'feature/x'); const m = meet([swap('Old', 'New')]);
  await go(m, d); ok(m); const r = await G.merge(m);
  assert.equal(r.remote, null); assert.equal(r.into, 'feature/x');
});
test('a project off any branch, without commits or on a meeting branch says what to do', async () => {
  const d = proj(page); const m = meet([swap('Old', 'New')]); await go(m, d);
  sh(d, 'switch', '-q', m.run.branch); assert.match((await P.inspect(d)).why, /git switch main/);
  sh(d, 'checkout', '-q', '--detach'); assert.match((await P.inspect(d)).why, /isn’t on a branch/);
  assert.match((await P.inspect(proj(page, { commit: false }))).why, /no commits/);
  sh(d, 'switch', '-q', 'main'); assert.ok((await P.inspect(`"${path.join(d, 'index.html')}"`)).ok);
});
test('a branch called “meeting” is no obstacle', async () => {
  const d = proj(page); sh(d, 'branch', 'meeting'); const m = meet([swap('Old', 'New')]);
  assert.deepEqual(await go(m, d), { D1: 'done' }); assert.match(m.run.branch, /^meeting-\d{4}/);
});
test('ignored files written along the way reach neither the next change nor the branch', async () => {
  const d = proj({ ...page, '.gitignore': '.env*\n' }); let seen = null;
  const m = meet([swap('Old', 'New', { edit: (put) => { put('index.html', (s) => s.replace('Old', 'New')); put('.env.local', () => 'KEY=1\n'); } }), swap('Two', 'Zwei', { edit: (put, cwd) => { seen = fs.existsSync(cwd + '/.env.local'); put('index.html', (s) => s.replace('Two', 'Zwei')); } })]);
  await go(m, d); assert.equal(seen, false); assert.deepEqual(m.run.items.D1.files, ['index.html']);
});
test('taking a test out of a file, or switching one off, is held back', async () => {
  const t = "const t = require('node:test');\nt('price', () => {});\nt('other', () => {});\n";
  const run = async (file, change) => { const d = proj({ ...page, [file]: t }); const m = meet([swap('Old', 'New', { edit: (put) => { put('index.html', (s) => s.replace('Old', 'New')); put(file, change); } })]); await go(m, d); return m.run.items.D1; };
  assert.match((await run('a.test.js', (s) => s.replace(/t\('price'.*\n/, ''))).why[0], /took a test out/);
  assert.match((await run('my shop.test.js', (s) => s.replace("t('price'", "test.skip('price'"))).why.join(), /switched off a test/);
});
test('a script the project’s own tools run waits for a look, and goes ahead when allowed', async () => {
  const d = proj({ ...page, 'package.json': pack('node t.js'), 't.js': '' }); const m = meet([swap('Old', 'New', { edit: (put) => { put('index.html', (s) => s.replace('Old', 'New')); put('t.js', () => '// new\n'); } })]);
  await go(m, d); assert.equal(m.run.items.D1.state, 'held'); assert.equal(m.run.items.D1.ask, true); assert.match(m.run.items.D1.patch, /\/\/ new/);
  m.answers = { D1: { do: 'build', anyway: true } }; assert.deepEqual(await go(m, d), { D1: 'done' });
});
test('a test that fails now and then isn’t blamed on the change', async () => {
  const c = proj({ x: '' }) + '-count'; const d = proj({ ...page, 'package.json': pack('node t.js'), 't.js': `const fs=require('fs');const f=${JSON.stringify(c)};const n=(fs.existsSync(f)?+fs.readFileSync(f):0)+1;fs.writeFileSync(f,''+n);process.exit([1,3].includes(n)?0:1)` });
  assert.deepEqual(await go(meet([swap('Old', 'New')]), d), { D1: 'done' });
});
test('a repair that takes the change back doesn’t stop the others', async () => {
  const d = proj({ ...page, 'package.json': pack('node t.js'), 't.js': "process.exit(require('fs').readFileSync('index.html','utf8').includes('Old')?0:1)" });
  const m = meet([swap('Old', 'New', { repair: (put) => put('index.html', (s) => s.replace('New', 'Old')) }), swap('Two', 'Zwei')]);
  assert.deepEqual(await go(m, d), { D1: 'broke', D2: 'done' });
});
test('parts of a project with packages of their own are tested with them', async () => {
  const d = proj({ ...page, '.gitignore': 'node_modules\n', 'package.json': pack('cd client && node t.js'), 'client/t.js': "require('dep')", 'client/package.json': '{}' });
  fs.mkdirSync(d + '/client/node_modules/dep', { recursive: true }); fs.writeFileSync(d + '/client/node_modules/dep/index.js', '');
  const m = meet([swap('Old', 'New')]); await go(m, d); assert.equal(m.run.before.test.ok, true);
});
test('a subfolder is a choice too, and its tests run there', async () => {
  const d = proj({ 'frontend/package.json': pack('node t.js'), 'frontend/t.js': '', 'frontend/index.html': page['index.html'], 'backend/app.py': '' });
  const i = await P.inspect(d + '/frontend'); assert.equal(i.root, fs.realpathSync(d)); assert.deepEqual(i.checks.map((c) => c.dir), ['frontend']);
});
test('a server the tests leave behind is stopped', async () => {
  const d = proj({ ...page, 'left.js': 'setInterval(() => {}, 1000)', 't.sh': 'node left.js &\necho passed\n' });
  const r = await P.runCheck(d, 'sh t.sh', { timeout: 8000 }); assert.equal(r.ok, true); assert.match(r.tail, /passed/);
  const left = () => execFileSync('ps', ['-eo', 'args'], { encoding: 'utf8' }).split('\n').some((l) => l.trim() === 'node left.js');
  for (let i = 0; i < 30 && left(); i++) await new Promise((x) => setTimeout(x, 100));
  assert.ok(!left());
});
test('when a colleague’s new version fails the tests nothing is merged', async () => {
  const d = proj({ ...page, 'package.json': pack('node t.js'), 't.js': '' }); const o = online(d); const m = meet([swap('Old', 'New')]);
  await go(m, d); ok(m); o.push('t.js', "require('newdep')"); assert.match(await why(G.merge(m)), /^tests/); assert.ok(!at(o.far, 'index.html', 'New'));
});
test('deleted files and lines are named in the review', async () => {
  auditor.say = (a) => ({ items: a.built.map((i) => ({ id: i.id, verdict: 'done', added_line: '', note: '' })), left_out: [], extras: [{ file: 'src/pay.js', added_line: '', note: 'The payment check was deleted.' }, { file: 'made-up.js', added_line: 'nope', note: 'x' }] });
  try {
    const d = proj({ ...page, 'src/pay.js': 'check();\ncharge();\n' }); const m = meet([swap('Old', 'New', { edit: (put, cwd) => { put('index.html', (s) => s.replace('Old', 'New')); put('src/pay.js', (s) => s.replace('check();\n', '')); fs.rmSync(cwd + '/b.txt'); } })]);
    await go(m, d); assert.equal(m.run.audit.clean, false); assert.match(m.run.audit.items.D1.notes.join(), /deleted the file b\.txt/); assert.deepEqual(m.run.audit.extras.map((x) => x.file), ['src/pay.js']); assert.match(html(m), /payment check/);
  } finally { auditor.say = null; }
});
test('commit messages carry no names and no quotes from the meeting', async () => {
  const d = proj(page); const m = meet([swap('Old', 'New')]); await go(m, d);
  const t = sh(d, 'log', '-1', '--format=%B', m.run.branch); assert.ok(!/Asha|do it/.test(t)); assert.match(t, /at 0:01/);
});
test('the answer to “which value” is about the value, not the place', async () => {
  const d = proj(page); const m = meet([swap('Old', 'New', { locate: (i) => (i.answer ? {} : { sure: false, about: 'how', question: 'New or Newer?', options: ['New', 'Newer'] }) })]);
  await go(m, d); assert.deepEqual([m.run.items.D1.state, m.run.items.D1.how], ['question', true]);
  m.answers = { D1: { do: 'build', text: 'New' } }; assert.deepEqual(await go(m, d), { D1: 'done' });
});
test('a second meeting under the same file name is a new meeting', async () => {
  const dir = proj({ x: '' }); const f = path.join(dir, 'Weekly.txt');
  fs.writeFileSync(f, 'Asha: One.\nRavi: Yes.\n'); const a = W.Meeting.open(f);
  fs.writeFileSync(f, 'Asha: Two.\nRavi: Yes.\n'); const b = W.Meeting.open(f);
  assert.notEqual(a.id, b.id); assert.equal(W.Meeting.open(f).id, b.id); assert.equal(new W.Meeting(a.id).timeline.lines[0].text, 'One.');
});
test('starting again on the latest main after a conflict', async () => {
  const d = proj(page); const o = online(d); const m = meet([swap('Old', 'New', { places: [['index.html', 'Old']] })]); await go(m, d); ok(m);
  o.push('index.html', page['index.html'].replace('<h1>Old', '<h1 class="big">Old'));
  assert.match(await why(G.merge(m)), /^conflict/);
  const tip = await G.latest(m); await W.build(m, d, { use, fresh: tip }); await W.audit(m, { use }); ok(m); await G.merge(m);
  assert.ok(at(o.far, 'index.html', '<h1 class="big">New'));
});
test('lines that begin with dashes stay part of the change', () => {
  const x = 'diff --git a/x.sql b/x.sql\n--- a/x.sql\n+++ b/x.sql\n@@ -1,2 +1,2 @@\n--- old comment\n-drop\n+++ x\n+new\n';
  assert.deepEqual([P.removedLines(x).map((l) => l.file + l.text), P.addedLines(x).map((l) => l.file + l.text)], [['x.sql-- old comment', 'x.sqldrop'], ['x.sql++ x', 'x.sqlnew']]);
});
