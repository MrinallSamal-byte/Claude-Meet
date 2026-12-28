// Merging into main on the person's word, with a real Git remote in a folder.
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { all, both, html, root, setUp, W } from './help.mjs';

const { mark, merge, mergedOnes, request, undoMerge, waiting } = await import('../app/lib/merge.mjs');
let n = 0;
async function ready({ remote = true, change, checked = true } = {}) {
  const r = await all('', change);
  r.sh = (dir, ...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
  if (remote) {
    r.far = path.join(root, `far-${++n}.git`);
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', r.far]);
    r.git('remote', 'add', 'origin', r.far); r.git('push', '-q', '-u', 'origin', 'main');
    r.other = path.join(root, `other-${n}`); // a colleague
    execFileSync('git', ['clone', '-q', r.far, r.other], { stdio: 'pipe' });
    r.sh(r.other, 'config', 'user.name', 'Ravi'); r.sh(r.other, 'config', 'user.email', 'ravi@example.com');
    r.push = (file, fn) => { const f = path.join(r.other, file); fs.writeFileSync(f, fn(fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '')); r.sh(r.other, 'add', '-A'); r.sh(r.other, 'commit', '-qm', 'Ravi: ' + file); r.sh(r.other, 'push', '-q'); };
    r.online = () => r.sh(r.far, 'rev-parse', 'main');
  }
  if (checked) mark(r.m, r.m.run.head);
  return r;
}
const kind = (k) => (e) => { assert.equal(e.kind, k, e.message); return true; };

test('merges the latest main, tests it, sends it and moves the local main along', async () => {
  const r = await ready();
  r.push('README.md', (s) => s + '\nRavi was here.\n');
  const d = await merge(r.m);
  assert.equal(r.online(), d.commit); assert.equal(r.git('rev-parse', 'main'), d.commit); assert.equal(d.changes, 4);
  assert.match(fs.readFileSync(path.join(r.dir, 'README.md'), 'utf8'), /Ravi was here/); assert.match(fs.readFileSync(path.join(r.dir, 'src/content.json'), 'utf8'), /Baked before sunrise/);
  assert.equal(r.git('log', '-1', '--format=%an|%cn'), 'Jay|Jay'); assert.doesNotMatch(r.git('log', '--format=%B%an%cn'), /claude|gemini|antigravity/i);
  assert.equal((await merge(r.m)).already, true, 'the same message twice merges once'); assert.equal(r.online(), d.commit);
  assert.equal(r.git('worktree', 'list').split('\n').length, 1); assert.ok(!waiting().some((m) => m.id === r.m.id)); assert.equal(mergedOnes()[0].id, r.m.id);
  await undoMerge(r.m); assert.match(r.git('show', 'main:src/content.json'), /Welcome to our bakery/); assert.match(r.git('show', 'main:README.md'), /Ravi was here/);
  assert.equal(r.online(), r.git('rev-parse', 'main')); await assert.rejects(undoMerge(r.m), kind('order')); await assert.rejects(merge(r.m), kind('unchecked'));
});
test('nothing without the mark, and an old mark doesn’t count', async () => {
  const r = await ready({ checked: false }); const was = r.online();
  await assert.rejects(merge(r.m), kind('unchecked'));
  assert.throws(() => mark(r.m, r.m.run.base), kind('stale'));
  mark(r.m, r.m.run.head); await W.adjust(r.m, 'D3', 'make it a bit darker', { use: both });
  await assert.rejects(merge(r.m), kind('stale'));
  mark(r.m, r.m.run.head); r.git('switch', '-q', r.m.run.branch); fs.writeFileSync(path.join(r.dir, 'x.txt'), 'x'); r.git('add', '-A'); r.git('commit', '-qm', 'by hand'); r.git('switch', '-q', 'main');
  await assert.rejects(merge(r.m), kind('stale')); assert.equal(r.online(), was);
});
test('a conflict is told, never guessed', async () => {
  const r = await ready(); r.push('src/content.json', (s) => s.replace('Welcome to our bakery', 'Bread with a view')); const was = r.online();
  await assert.rejects(merge(r.m), (e) => kind('conflict')(e) && e.message.includes('src/content.json')); assert.equal(r.online(), was); assert.equal(r.git('worktree', 'list').split('\n').length, 1);
});
test('a test that fails together with the latest main stops it', async () => {
  const r = await ready(); r.push('test/more.test.mjs', () => "import test from 'node:test';import assert from 'node:assert';import {prices} from '../src/prices.mjs';test('price',()=>assert.equal(prices.sourdough,249));"); const was = r.online();
  await assert.rejects(merge(r.m), kind('tests')); assert.equal(r.online(), was); assert.equal(r.m.run.merged, undefined);
});
test('a protected main offers a request instead', async () => {
  const r = await ready(); const hook = path.join(r.far, 'hooks/pre-receive');
  fs.writeFileSync(hook, '#!/bin/sh\nwhile read a b ref; do if [ "$ref" = refs/heads/main ]; then echo "GH006: Protected branch update failed for refs/heads/main."; exit 1; fi; done\n', { mode: 0o755 });
  const was = r.online(); await assert.rejects(merge(r.m), kind('protected')); assert.equal(r.online(), was); assert.equal(r.git('rev-parse', 'main'), was);
  const q = await request(r.m); assert.equal(q.opened, false); assert.equal(r.sh(r.far, 'rev-parse', r.m.run.branch), r.m.run.head);
});
test('no connection before or while sending changes nothing', async () => {
  const r = await ready(); const was = r.online();
  r.git('remote', 'set-url', 'origin', path.join(root, 'gone.git')); await assert.rejects(merge(r.m), kind('network'));
  r.git('remote', 'set-url', 'origin', r.far); r.git('remote', 'set-url', '--push', 'origin', path.join(root, 'gone.git')); await assert.rejects(merge(r.m), kind('network'));
  assert.equal(r.online(), was); assert.equal(r.git('rev-parse', 'main'), was);
  r.git('config', '--unset', 'remote.origin.pushurl'); assert.ok((await merge(r.m)).commit);
});
test('finds out that it already arrived when the answer got lost', async () => {
  const r = await ready(); const d = await merge(r.m);
  const run = r.m.run; delete run.merged; r.m.run = run; // as if the app had been closed right then
  const again = await merge(r.m); assert.equal(again.already, true); assert.equal(r.online(), d.commit);
});
test('someone pushes at the same moment: it starts over once with the new version', async () => {
  const r = await ready(); let first = true;
  const d = await merge(r.m, { say: (s) => { if (/^Running/.test(s) && first) { first = false; r.push('late.txt', () => 'late'); } } });
  assert.equal(r.online(), d.commit); assert.equal(r.git('show', 'main:late.txt'), 'late');
});
test('no online copy: the local main moves, and unsaved work is never overwritten', async () => {
  const r = await ready({ remote: false }); fs.writeFileSync(path.join(r.dir, 'src/content.json'), '{"mine":1}');
  await assert.rejects(merge(r.m), kind('dirty')); assert.equal(fs.readFileSync(path.join(r.dir, 'src/content.json'), 'utf8'), '{"mine":1}');
  r.git('checkout', '-q', '--', '.'); const d = await merge(r.m); assert.equal(d.remote, null); assert.equal(r.git('rev-parse', 'main'), d.commit);
});
test('unsaved work with an online copy: main goes online, the folder stays as it is', async () => {
  const r = await ready(); fs.writeFileSync(path.join(r.dir, 'src/content.json'), '{"mine":1}');
  const d = await merge(r.m); assert.equal(d.behind, true); assert.equal(r.online(), d.commit); assert.equal(fs.readFileSync(path.join(r.dir, 'src/content.json'), 'utf8'), '{"mine":1}');
});
test('commits of the person that aren’t online yet don’t go out by surprise', async () => {
  const r = await ready({ checked: false }); // the branch was built on a commit that never left
  const other = await ready({ remote: true, checked: false });
  fs.writeFileSync(path.join(other.dir, 'private.txt'), 'x'); other.git('add', '-A'); other.git('commit', '-qm', 'not sent'); other.git('branch', '-qD', other.m.run.branch);
  const m = setUp('unsent'); await W.sort(m, { use: both }); await W.build(m, other.dir, { use: both }); await W.audit(m, { use: both }); mark(m, m.run.head);
  await assert.rejects(merge(m), kind('unpushed')); assert.ok(r);
});
test('says first when merging would publish the site', async () => {
  const r = await ready({ change: (d) => fs.writeFileSync(path.join(d, 'vercel.json'), '{}') }); const was = r.online();
  await assert.rejects(merge(r.m), (e) => kind('publish')(e) && /Vercel/.test(e.message)); assert.equal(r.online(), was);
  assert.ok((await merge(r.m, { publishOk: true })).commit); W.saveSettings({ publishes: { [r.m.run.root]: false } }); assert.ok((await undoMerge(r.m)).undone);
});
test('later work on top of it can’t be undone away', async () => {
  const r = await ready(); await merge(r.m); r.sh(r.other, 'pull', '-q'); r.push('src/content.json', (s) => s.replace('Baked before sunrise', 'Baked well before sunrise')); const was = r.online();
  await assert.rejects(undoMerge(r.m), kind('depends')); assert.equal(r.online(), was);
});
test('the project’s own hooks run and can say no', { skip: process.platform === 'win32' }, async () => {
  const r = await ready(); fs.mkdirSync(path.join(r.dir, '.git/hooks'), { recursive: true }); fs.writeFileSync(path.join(r.dir, '.git/hooks/pre-push'), '#!/bin/sh\necho "pre-push: not on Fridays" >&2\nexit 1\n', { mode: 0o755 });
  const was = r.online(); await assert.rejects(merge(r.m), kind('hook')); assert.equal(r.online(), was); assert.ok(html(r.m));
});
