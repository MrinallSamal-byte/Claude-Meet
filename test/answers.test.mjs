// Answers given on the review page: each one stays beside its question, whatever comes later.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { go, meet, pack, proj, root, sh, state, swap, use, W, review } from './kit.mjs';
import { readReply } from '../app/lib/reply.mjs';

process.env.MEET_TEAMMATE_DOWNLOADS = path.join(root, 'down'); fs.mkdirSync(process.env.MEET_TEAMMATE_DOWNLOADS, { recursive: true });
const { serve } = await import('../app/lib/server.mjs');
const s = await serve({ hub: { tick: 100000 } }); test.after(() => { s.hub.close(); s.server.closeAllConnections(); s.server.close(); });
const api = async (p, body) => { const r = await fetch(`${new URL(s.url).origin}/api/${p}`, { method: 'POST', headers: { 'x-teammate': s.token }, body: JSON.stringify(body) }); const v = await r.json(); if (!r.ok) throw new Error(v.error); return v; };
const say = (m, reply) => api('answer', { id: m.id, item: 'D1', answer: { do: 'build', reply } });
const task = (job) => JSON.parse(/<<<TASK \w+\n([\s\S]*?)\nTASK/.exec(job.prompt)[1]);
const row = (m) => review(m).open.find((i) => i.id === 'D1');
const change = (m, more) => { const so = m.sorted; Object.assign(so.items[0], more); fs.writeFileSync(m.file('sorted.json'), JSON.stringify(so)); return m; };

for (const pick of ['Yes', 'No']) test(`a price is chosen, then the builder asks one thing more: “${pick}” doesn’t undo the price`, async () => {
  const d = proj({ 'plans.html': '<p>Price soon</p>\n' }); const seen = [];
  const m = change(meet([{ title: 'Pass price', status: 'conflict', change: 'Omar wants 35 a month, Neha wants 29', values: ['35', '29'], places: [['plans.html', '<p>Price soon</p>']], edit: (put, c, job) => { const t = task(job); seen.push(t); if (!t.answers_from_owner.some((a) => /join button/.test(a.question))) return { status: 'unclear', question: 'Should the price also show on the join button?', options: ['Yes', 'No'], suggest: '' }; put('plans.html', (x) => x.replace('Price soon', '29 a month')); } }]), { question: '29 or 35 a month?', options: ['29 a month', '35 a month'] });
  await say(m, '29 a month'); await go(m, d); assert.match(row(m).question, /join button/); assert.equal(row(m).answer, '');
  await say(m, pick); assert.equal(row(m).will, true); assert.equal(row(m).given, pick); await go(m, d);
  assert.equal(state(m).D1, 'done'); assert.equal(seen.at(-1).task, 'Pass price: 29 a month'); assert.deepEqual(seen.at(-1).exact_values.map((v) => v.value), ['29']);
  assert.deepEqual(seen.at(-1).answers_from_owner.map((a) => [a.question, a.answer]), [['29 or 35 a month?', '29 a month'], ['Should the price also show on the join button?', pick]]);
  assert.equal(review(m).built[0].answer, 'Should the price also show on the join button? ' + pick); assert.match(sh(d, 'log', '-1', '--format=%b', m.run.branch), /29 a month[\s\S]*join button\?”: /);
});
for (const kind of ['held', 'broke']) test(`an answer in own words is still there after ${kind === 'held' ? '“Allow it”' : '“Try again”'}`, async () => {
  const seen = []; const file = kind === 'held' ? 'server.js' : 'limit.js'; let bad = kind === 'broke';
  const d = proj({ [file]: 'const max = 1;\n', 'package.json': kind === 'held' ? JSON.stringify({ scripts: { start: 'node server.js' } }) : pack('node -e "process.exit(require(\'fs\').existsSync(\'bad\')?1:0)"') });
  const m = change(meet([{ title: 'Booking limit', status: 'conflict', change: 'Asha said 4, Ben wanted more', values: ['4'], places: [[file, 'const max = 1;']], edit: (put, c, job) => { const t = task(job); seen.push(t); put(file, () => `const max = ${/7/.test(JSON.stringify([t.task, t.answers_from_owner])) ? 7 : 4};\n`); if (bad) put('bad', () => 'x'); }, repair: (put) => put(file, (x) => x + '\n') }]), { question: 'How many bookings?', options: kind === 'held' ? ['3 bookings', '5 bookings'] : [] });
  await say(m, 'make it 7 for members'); await go(m, d); assert.equal(state(m).D1, kind);
  assert.deepEqual(row(m).options, [], 'the choices of the meeting are answered'); assert.match(row(m).question, kind === 'held' ? /\w/ : /This broke/);
  bad = false; await say(m, kind === 'held' ? 'allow it' : 'try again'); assert.equal(row(m).will, true); await go(m, d);
  assert.equal(state(m).D1, 'done'); assert.match(sh(d, 'show', `${m.run.branch}:${file}`), /max = 7/); assert.match(seen.at(-1).task, /7 for members/);
});
test('“I’ll ask Priya” is no answer yet, and a place nobody understands is asked again', async () => {
  for (const w of 'I will ask Priya|check with the client first|pending|discuss next time|let me check with Tara|idk|ask me later|ask priya|need to confirm with my boss|poochh ke batata hu'.split('|')) assert.equal(readReply(w).kind, 'open', w);
  for (const w of 'ask for the phone number too|check the box by default|open in a new tab|show pending orders|think of a shorter one|the small one|confirm before deleting|check stock|open|think big|pending in orange|ask for email'.split('|')) assert.equal(readReply(w).kind, 'text', w);
  const d = proj({ 'cart.html': '<button>Pay now</button>\n', 'menu.html': '<button>Pay now</button>\n' });
  const m = meet([swap('Pay now', 'Place order', { places: [['cart.html', '<button>Pay now</button>']], locate: () => ({ sure: false, question: 'The cart or the menu?', options: ['The cart', 'The menu'], suggest: '', about: 'place' }), edit: (put) => put('cart.html', (x) => x.replace('Pay now', 'Place order')) })]);
  await go(m, d); await assert.rejects(say(m, 'I’ll ask Priya'), /stays open/); assert.equal(m.answers.D1, undefined);
  await say(m, 'Tara knows'); await go(m, d); assert.equal(state(m).D1, 'question'); assert.equal(row(m).given, 'Tara knows');
  await say(m, 'The cart'); await go(m, d); assert.equal(state(m).D1, 'done');
});
test('an earlier answer doesn’t settle another question about the same change', async () => {
  const d = proj({ 'plans.html': '<p>Price soon</p>\n' }); const how = (i, o) => ({ ...o, sure: false, about: 'how', question: 'Should the price include tax?', options: ['With tax', 'Without tax'], suggest: '' });
  const m = change(meet([{ title: 'Pass price', status: 'conflict', change: '35 or 29', values: ['35', '29'], places: [['plans.html', '<p>Price soon</p>']], locate: how, edit: (put) => put('plans.html', (x) => x.replace('Price soon', '29 a month')) }]), { question: '29 or 35 a month?', options: ['29 a month', '35 a month'] });
  await say(m, '29 a month'); await go(m, d); assert.equal(state(m).D1, 'question'); assert.match(row(m).question, /tax/);
  await say(m, 'With tax'); await go(m, d); assert.equal(state(m).D1, 'done');
});
test('“remove it” answers “remove or keep?”, and is a no elsewhere', () => {
  const o = { options: ['Remove the phone number', 'Keep the phone number'] };
  for (const w of ['remove', 'remove it', 'please remove it']) assert.equal(readReply(w, o).text, 'Remove the phone number', w);
  assert.equal(readReply('remove it', { options: ['Blue', 'Green'] }).kind, 'no'); assert.equal(readReply('remove it', { question: 'Should the old banner be removed too?' }).kind, 'text');
});
test('left out and put back: the answers are still there', async () => {
  const m = change(meet([{ title: 'Pass price', status: 'conflict', change: '35 or 29', values: ['35', '29'], places: [['a.html', 'x']], edit: () => {} }]), { question: '29 or 35 a month?', options: ['29 a month', '35 a month'] });
  await say(m, '29 a month'); await api('answer', { id: m.id, item: 'D1', answer: { do: 'skip' } }); assert.equal(review(m).left[0].label, 'You left it out');
  await api('answer', { id: m.id, item: 'D1', answer: null }); assert.equal(m.answers.D1.text, '29 a month'); await api('answer', { id: m.id, item: 'D1', answer: null }); assert.equal(m.answers.D1, undefined);
});
test('after an adjustment the reviewer still knows the answers, and a second adjustment knows the first', async () => {
  const d = proj({ 'plans.html': '<p>Price soon</p>\n' }); const seen = [];
  const m = change(meet([{ title: 'Pass price', status: 'conflict', change: '35 or 29', values: ['35', '29'], places: [['plans.html', '<p>Price soon</p>']], edit: (put) => put('plans.html', (x) => x.replace('Price soon', '29 a month')), adjust: (put, c, job) => { const t = task(job); seen.push(t); put('plans.html', (x) => x.replace(/<p>(.*)<\/p>/, `<p>$1, ${t.owner_wants_adjusted}</p>`)); } }]), { question: '29 or 35 a month?', options: ['29 a month', '35 a month'] });
  await say(m, '29 a month'); await go(m, d); await W.adjust(m, 'D1', 'say 49', { use }); await W.adjust(m, 'D1', 'make it bold', { use });
  assert.deepEqual(seen.at(-1).owner_adjusted_later, ['say 49']); assert.equal(seen.at(-1).answers_from_owner[0].answer, '29 a month');
});
