// What must never get onto the branch, and what the audit has to notice.
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { all, available, both, calls, choose, ENGINES, html, project, review, root, setUp, state, summary, untouched, W } from './help.mjs';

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
