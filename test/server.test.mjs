// The app's own small server: what it lists, forgets, shows and refuses.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { go, meet, proj, page, root, swap, W } from './kit.mjs';

process.env.MEET_TEAMMATE_DOWNLOADS = path.join(root, 'down');
fs.mkdirSync(process.env.MEET_TEAMMATE_DOWNLOADS);
const { serve } = await import('../app/lib/server.mjs');
const s = await serve({ hub: { tick: 100000 } });
test.after(() => { s.hub.close(); s.server.closeAllConnections(); s.server.close(); });
const base = new URL(s.url).origin;
const api = async (p, body) => { const r = await fetch(`${base}/api/${p}`, { method: body ? 'POST' : 'GET', headers: { 'x-teammate': s.token }, body: body && JSON.stringify(body) }); const v = await r.json(); if (!r.ok) throw new Error(v.error); return v; };
const file = (n, words) => { const f = path.join(process.env.MEET_TEAMMATE_DOWNLOADS, n); fs.writeFileSync(f, JSON.stringify({ format: 'meet-teammate/1', id: n, title: 'Weekly', startedAt: '2027-01-04T10:00:00Z', entries: [{ kind: 'speech', t: 0, speaker: 'Asha', text: words }], pictures: {} })); return f; };

test('two meetings with the same title are both listed, and an opened file goes off the list', async () => {
  const a = file('one.meeting.json', 'One.'); file('two.meeting.json', 'Two.');
  assert.equal((await api('state')).downloads.length, 2);
  const { id } = await api('open', { file: a }); const st = await api('state'); assert.deepEqual(st.downloads.map((d) => d.name), ['two']); assert.equal(st.meetings.length, 1);
  await api('remove', { id }); assert.equal(fs.existsSync(a), false, 'its file goes with it'); assert.equal(fs.existsSync(path.join(process.env.MEET_TEAMMATE_DOWNLOADS, 'two.meeting.json')), true); assert.equal((await api('state')).meetings.length, 0);
});
test('the address given to the browser works once', async () => {
  const t = s.ticket(); const ask = () => fetch(base + '/ticket', { method: 'POST', body: t }); const r = await ask(); assert.equal((await r.json()).key, s.token); assert.equal((await ask()).status, 401);
});
test('a build that was cut off shows as paused, and the list notices changes', async () => {
  const d = proj(page); const m = meet([swap('Old', 'New')]); await go(m, d); assert.equal((await api('state')).meetings.find((x) => x.id === m.id).stage, 'done');
  const run = m.run; run.state = 'running'; m.run = run; assert.equal((await api('state')).meetings.find((x) => x.id === m.id).stage, 'paused'); assert.equal((await api('meeting/' + m.id)).run.state, 'paused');
});
test('the saved review leaves the record out unless it’s asked for, and shows every changed line', async () => {
  const d = proj(page); const m = meet([swap('Old', 'New')]); await go(m, d);
  const get = async (x) => (await fetch(`${base}/api/report/${m.id}${x}`, { headers: { 'x-teammate': s.token } })).text();
  const short = await get(''); assert.ok(!short.includes('Everything that was said')); assert.match(short, /\+&lt;h1&gt;New/); assert.ok((await get('/whole')).includes('Everything that was said'));
});
test('a finished sample opens in an app of its own', async () => {
  const { url } = await api('example', {}); assert.notEqual(new URL(url).origin, base); const r = await fetch(new URL(url).origin + '/api/state', { headers: { 'x-teammate': new URL(url).hash.slice(1) } }); assert.equal((await r.json()).demo, true); assert.equal((await api('example', {})).url, url);
  (await import('../app/lib/proc.mjs')).stopAll();
});
test('an answer is read against the question on the page', async () => {
  const ask = (i, o) => ({ sure: false, question: 'Which button, the one at the top or the one in the footer?', options: ['The one at the top', 'The one in the footer'], suggest: 'The one in the footer', about: 'place', ...o });
  const row = (v, id) => [...v.review.open, ...v.review.left].find((i) => i.id === id);
  const d = proj(page); const m = meet([swap('Old', 'New', { locate: ask }), swap('Two', 'Second', { edit: (put, cwd, job) => (/answers_from_owner/.test(job.prompt) ? put('index.html', (s) => s.replace('Two', 'Second')) : { status: 'unclear', question: 'Should the browser tab title change too?', options: ['Yes', 'No'], suggest: '' }) })]);
  await go(m, d);
  const say = (item, reply) => api('answer', { id: m.id, item, answer: { do: 'build', reply } });
  for (const no of ['no', 'none of these', 'not needed', 'leave it out', '👎', 'abhi nahi']) { assert.equal(row(await say('D1', no), 'D1').label, 'You left it out', no); await api('answer', { id: m.id, item: 'D1', answer: null }); }
  await assert.rejects(say('D1', '?'), /few words|more than one/);
  await say('D1', 'the second one'); assert.equal(m.answers.D1.where, 'The one at the top', 'counted in the order on the page, the suggested one first');
  await say('D1', 'the footer'); assert.equal(m.answers.D1.where, 'The one in the footer'); assert.deepEqual(m.answers.D1.whereAsked.options, ['The one in the footer', 'The one at the top']);
  assert.ok(!W.remembered().places.length, 'neither a no nor a picked answer becomes a name for a place');
  // "No" to a side question keeps the change.
  const v = await say('D2', 'No'); assert.equal(row(v, 'D2').will, true); await go(m, d); assert.equal(m.run.items.D2.state, 'done');
  // The same words, when they mean the whole thing.
  const n = meet([swap('Old', 'New', { edit: () => ({ status: 'unclear', question: 'Should it be bold?', options: ['Yes', 'No'], suggest: '' }) })]); await go(n, d);
  assert.equal(row(await api('answer', { id: n.id, item: 'D1', answer: { do: 'build', reply: 'don’t build this' } }), 'D1').label, 'You left it out');
});
