// Questions about past meetings.
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { root, W } from './help.mjs';

const { plug } = await import('../app/lib/engines.mjs');
const { gather, recall } = await import('../app/lib/recall.mjs');
let say = null;
let asked = null;
plug({ id: 'stand-in', name: 'Stand-in', models: {}, ask: async (job) => { asked = job; return say(job.about); } });
const use = { sort: 'stand-in' };
const add = (id, day, lines) => { const f = path.join(root, id + '.json'); fs.writeFileSync(f, JSON.stringify({ format: 'meet-teammate/1', id, title: 'Weekly', startedAt: `2026-12-${day}T10:00:00.000Z`, pictures: {}, entries: lines.map(([speaker, text], i) => ({ kind: 'speech', t: i * 5000, speaker, text })) })); return W.Meeting.open(f); };

test('no meetings yet', async () => { await assert.rejects(recall('price?', { use }), /no meetings/); });
test('answers with real words, newest last, and drops invented ones', async () => {
  add('a', '01', [['Asha', 'The price stays at 249.'], ['Ravi', 'Fine.']]); add('b', '08', [['Asha', 'We go up to 279 from January.'], ['Ravi', 'Yes, 279.']]);
  say = () => ({ found: true, answer: '279 from January.', quotes: [{ meeting: 'M2', line: 'S1', quote: 'We go up to 279 from January.' }, { meeting: 'M2', line: 'S1', quote: 'And 299 in May.' }], replaced: [{ meeting: 'M1', line: 'S1', quote: 'The price stays at 249.' }] });
  const r = await recall('What is the price?', { use });
  assert.equal(r.found, true); assert.equal(r.quotes.length, 1); assert.equal(r.quotes[0].meeting, 'b'); assert.equal(r.replaced.length, 1);
  assert.ok(asked.prompt.indexOf('stays at 249') < asked.prompt.indexOf('up to 279'));
});
test('an answer with no real words behind it is not given', async () => {
  say = () => ({ found: true, answer: 'They chose blue.', quotes: [{ meeting: 'M1', line: 'S1', quote: 'We chose blue.' }], replaced: [] });
  const r = await recall('Which colour?', { use }); assert.equal(r.found, false); assert.doesNotMatch(r.answer, /blue/);
});
test('a long history is cut to the parts near the question', () => {
  const many = Array.from({ length: 5200 }, (_, i) => ['Ravi', `This is line number ${i} about nothing much in particular today.`]);
  many[4100] = ['Asha', 'The parking permit costs 40 a month.'];
  add('long', '09', many);
  const g = gather('How much is the parking permit?'); assert.equal(g.whole, false); assert.ok(g.size < 330000);
  assert.ok(g.parts.some((p) => p.text.includes('permit costs 40')));
});
