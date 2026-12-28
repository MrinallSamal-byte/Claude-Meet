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
