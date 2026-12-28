// What a person does with the result: keep, undo, adjust, and what is remembered.
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { all, both, calls, html, project, review, root, setUp, state, summary, teamText, W } from './help.mjs';

const { make, svg, markdown } = await import('../app/lib/made.mjs');
const show = (r, f) => r.git('show', `${r.m.run.branch}:${f}`);

test('undo takes one change off, keeps the rest, and can be put back without any AI', async () => {
  const r = await all('');
  const before = calls().length;
  await W.takeOut(r.m, 'D3');
  assert.equal(state(r.m.run, 'D3'), 'undone');
  assert.match(show(r, 'src/style.css'), /#2255cc/); assert.match(show(r, 'src/content.json'), /Baked before sunrise/);
  assert.equal(r.m.run.audit.clean, true, JSON.stringify(r.m.run.audit));
  const row = review(r.m).left.find((i) => i.id === 'D3'); assert.equal(row.undone, true); assert.equal(row.ok, true);
  await W.bringBack(r.m, 'D3');
  assert.match(show(r, 'src/style.css'), /#1A7F5A/); assert.equal(r.m.run.audit.items.D3.ok, true); assert.equal(calls().length, before, 'no AI was used');
  assert.equal((await W.audit(r.m, { use: both })).clean, true, JSON.stringify(r.m.run.audit));
  assert.equal(r.git('worktree', 'list').split('\n').length, 1);
});
test('a change another one needs can’t be undone alone', async () => {
  const r = await all('');
  // The test for the price was updated together with the price, so undoing both is fine.
  await W.takeOut(r.m, 'D2'); assert.match(show(r, 'src/prices.mjs'), /249/);
  await W.bringBack(r.m, 'D2');
  await W.adjust(r.m, 'D3', 'make it a bit darker', { use: both });
  await W.takeOut(r.m, 'D3'); assert.match(show(r, 'src/style.css'), /#2255cc/, 'both of its commits are undone');
});
test('adjust goes through tests and audit, and a bad one changes nothing', async () => {
  const r = await all('');
  await W.adjust(r.m, 'D3', 'make it a bit darker', { use: both });
  assert.match(show(r, 'src/style.css'), /#0F5C40/);
  const run = r.m.run;
  assert.equal(run.items.D3.commits.length, 2); assert.equal(run.audit.clean, true, JSON.stringify(run.audit));
  assert.equal(calls().filter((c) => c.step === 'audit').length, 2);
  const row = review(r.m).built.find((i) => i.id === 'D3'); assert.deepEqual(row.adjusts, ['make it a bit darker']); assert.match(row.affects, /darker on hover/);
  const head = run.head;
  await assert.rejects(W.adjust(r.m, 'D2', 'break it', { use: both }), /broke test/);
  assert.equal(r.git('rev-parse', run.branch), head); assert.equal(r.m.run.items.D2.state, 'done');
  await assert.rejects(W.adjust(r.m, 'D2', 'hmm', { use: both }), /What do you mean/);
  assert.equal(r.git('rev-parse', run.branch), head);
});
test('a branch someone else moved is left alone', async () => {
  const r = await all('');
  r.git('switch', '-q', r.run.branch); fs.writeFileSync(path.join(r.dir, 'mine.txt'), 'x'); r.git('add', '-A'); r.git('commit', '-qm', 'mine'); r.git('switch', '-q', 'main');
  await assert.rejects(W.takeOut(r.m, 'D3'), /changed outside this app/);
});
test('keep is remembered', async () => {
  const r = await all(''); W.keep(r.m, 'D1'); assert.equal(review(r.m).built.find((i) => i.id === 'D1').kept, true); assert.equal(summary(r.m).kept, 1);
  assert.throws(() => W.keep(r.m, 'D5'), /isn’t on the branch/);
});
test('a change that is already in the code isn’t made again', async () => {
  const r = await all('already', (d) => { for (const [f, a, b] of [['src/prices.mjs', 'sourdough: 249', 'sourdough: 279'], ['test/site.test.mjs', '₹249', '₹279']]) fs.writeFileSync(path.join(d, f), fs.readFileSync(path.join(d, f), 'utf8').replace(a, b)); });
  assert.equal(state(r.run, 'D2'), 'already'); assert.match(r.run.items.D2.summary, /src\/prices\.mjs, line 1/);
  assert.equal(calls().filter((c) => c.step === 'build' && /sourdough/.test(c.task)).length, 0);
});
test('“already there” isn’t believed when the code says otherwise', async () => {
  const r = await all('says-already');
  assert.notEqual(state(r.run, 'D2'), 'already');
});
test('a change that waits on another branch becomes a question first', async () => {
  const p = project();
  p.git('switch', '-qc', 'green-button'); fs.writeFileSync(path.join(p.dir, 'src/style.css'), fs.readFileSync(path.join(p.dir, 'src/style.css'), 'utf8').replace('#2255cc', '#1a7f5a')); p.git('commit', '-qam', 'Green'); p.git('switch', '-q', 'main');
  const m = setUp('');
  await W.sort(m, { use: both }); await W.locate(m, p.dir, { use: both });
  const row = review(m).open.find((i) => i.id === 'D3'); assert.equal(row.kind, 'twice'); assert.match(row.question, /green-button/);
  await W.build(m, p.dir, { use: both });
  assert.equal(state(m.run, 'D3'), 'question'); assert.equal(state(m.run, 'D1'), 'done');
  m.answers = { D3: { do: 'build', text: '', anyway: true } };
  await W.build(m, p.dir, { use: both }); assert.equal(state(m.run, 'D3'), 'done');
});
test('corrected names come back in the next meeting, and can be removed', async () => {
  const m = setUp(''); W.remember({ names: { [m.timeline.heard[0]]: 'Asha Rao-Nair' } });
  const next = setUp('next'); assert.ok(next.timeline.people.includes('Asha Rao-Nair'));
  W.forget({ name: m.timeline.heard[0] }); assert.ok(!setUp('third').timeline.people.includes('Asha Rao-Nair'));
});
test('what a page nickname means is told to the place finder', async () => {
  const p = project(); const m = setUp('');
  await W.sort(m, { use: both });
  W.remember({ place: { project: fs.realpathSync(p.dir), words: 'the blue button here', where: 'the order button on the home page' } });
  const place = W.remembered().places; assert.equal(place.length, 1);
  await W.locate(m, p.dir, { use: both }); assert.ok(calls().some((c) => c.step === 'locate' && c.nicknames)); W.forget({ place: place[0] }); assert.equal(W.remembered().places.length, 0);
});
test('documents and diagrams rest only on words that were said', async () => {
  const m = setUp('');
  const d = await make(m, { want: 'prices' }, { use: both });
  assert.equal(d.parts[0].points.length, 1); assert.equal(d.dropped, 1); assert.match(markdown(d), /279/); assert.doesNotMatch(markdown(d), /Cakes/);
  const g = await make(m, { kind: 'diagram' }, { use: both });
  assert.equal(g.steps.length, 2); assert.equal(g.arrows.length, 1, 'an arrow to a step nobody spoke of goes too'); assert.match(svg(g), /^<svg/);
  assert.equal(m.made.length, 2); assert.match(html(m), /The scooter/);
});
test('use is added up, and a warning near the limit is kept', async () => {
  const m = setUp('near-limit'); await W.sort(m, { use: both });
  assert.equal(m.used[0].in, 1000); assert.equal(m.used[0].cached, 500); assert.equal(m.used[1].known, false); assert.equal(W.limits().claude.status, 'allowed_warning'); assert.equal(W.limits().claude.share, 0.91);
});
test('jobs that need no code, with a name only when it was said, and the text for the team', async () => {
  const m = setUp(''); await W.sort(m, { use: both });
  assert.equal(m.sorted.jobs.length, 1); assert.equal(m.sorted.jobs[0].who, 'Asha');
  const t = teamText(m); assert.match(t, /Will change\n- Change the home page headline/); assert.match(t, /Later\n- Free delivery above 999/); assert.match(t, /Other jobs\n- Check the numbers with the accountant \(Asha\)/);
});
test('a decision from an earlier meeting is picked up or flagged', async () => {
  fs.rmSync(path.join(root, 'app/meetings'), { recursive: true, force: true });
  const one = setUp('', (raw) => { raw.id = 'week-1'; raw.startedAt = '2026-12-14T10:00:00.000Z'; }); await W.sort(one, { use: both });
  const two = setUp('', (raw) => { raw.id = 'week-2'; raw.startedAt = '2026-12-21T10:00:00.000Z'; });
  const old = W.olderDecisions(two); assert.ok(old.length >= 10); assert.ok(old.every((o) => o.date === '2026-12-14'));
  const { gate } = await import('../app/lib/gate.mjs'); const { topics } = await import('../app/samples/recorded.mjs');
  const t = structuredClone(topics); t[4].status = 'finalized'; t[1].change = 'Change the sourdough loaf price to ₹289.';
  const g = gate(two.timeline, { topics: t }, { older: old });
  assert.equal(g.items[4].before.how, 'picks_up'); assert.equal(g.items[1].before.how, 'changes'); assert.equal(g.items[0].before, undefined);
  assert.equal(W.olderDecisions(one).length, 0, 'a later meeting is never an older decision');
});
test('a doubt that only shows in the code becomes one question with a suggestion, and the answer is used', async () => {
  const r = await all('looks');
  const row = review(r.m).open.find((i) => i.id === 'D1');
  assert.equal(row.question, 'How big should the headline be?'); assert.equal(row.suggest, 'Keep its size'); assert.match(row.suggestWhy, /Nobody spoke/);
  assert.match(show(r, 'src/content.json'), /Welcome to our bakery/); assert.equal(state(r.m.run, 'D2'), 'done', 'clear ones go ahead');
  r.m.answers = { D1: { do: 'build', text: 'Make it bigger' } };
  await W.build(r.m, r.dir, { use: both }); assert.equal(state(r.m.run, 'D1'), 'done');
});
test('what builds on an open question waits with it, untouched', async () => {
  const r = await all('depends');
  assert.equal(state(r.m.run, 'D3'), 'held-up'); assert.equal(state(r.m.run, 'D4'), 'held-up', 'also when the doubt comes up while building'); assert.equal(state(r.m.run, 'D2'), 'done');
  assert.deepEqual(review(r.m).open.find((i) => i.id === 'D3').on, ['Delivery distance']);
  assert.match(show(r, 'src/style.css'), /#2255cc/);
  process.env.MEET_TEAMMATE_FAKE_CASE = ''; r.m.answers = { D10: { do: 'build', text: 'Change it to 8 km' }, D1: { do: 'build', text: 'The big text' } };
  await W.build(r.m, r.dir, { use: both });
  assert.equal(state(r.m.run, 'D10'), 'done'); assert.equal(state(r.m.run, 'D3'), 'done');
});
