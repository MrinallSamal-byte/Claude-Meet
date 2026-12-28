// The whole path after a call. Each case makes one thing go wrong.
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { all, available, both, calls, choose, ENGINES, html, project, review, root, setUp, state, summary, untouched, W } from './help.mjs';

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
