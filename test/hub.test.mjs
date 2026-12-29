// Telegram, saved meetings and joining, with a stand-in for Telegram's servers and for the
// browser. The merge at the end is a real one, into a real Git remote in a folder.
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { all, both, root, setUp, W } from './help.mjs';

const TOKEN = '123456789:AAEabcdefghijklmnopqrstuvwxyz_12345';
const tg = { queue: [], sent: [], calls: [], id: 1, down: false, revoked: false };
const server = http.createServer(async (req, res) => {
  let s = ''; for await (const d of req) s += d;
  const [, bot, method] = req.url.split('/'); const body = JSON.parse(s || '{}');
  tg.calls.push(method);
  const send = (code, v) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
  if (tg.down) return req.socket.destroy();
  if (tg.revoked || bot !== 'bot' + TOKEN) return send(401, { ok: false });
  if (method === 'getMe') return send(200, { ok: true, result: { username: 'jays_teammate_bot' } });
  if (method === 'sendMessage') { tg.sent.push(body); return send(200, { ok: true, result: {} }); }
  for (let i = 0; i < 20; i++) { const r = tg.queue.filter((u) => u.update_id >= (body.offset || 0)); if (r.length) return send(200, { ok: true, result: r }); await new Promise((r) => setTimeout(r, 20)); }
  send(200, { ok: true, result: [] });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
process.env.MEET_TEAMMATE_TELEGRAM = `http://127.0.0.1:${server.address().port}`;
const { Hub } = await import('../app/lib/hub.mjs');
const J = await import('../app/lib/joins.mjs');
const { mark } = await import('../app/lib/merge.mjs');

let now = new Date(2026, 11, 28, 14, 0).getTime();
const opened = [];
const jobs = { busy: () => false, run: async (m, step, fn) => { try { await fn({ say: () => {}, use: both }); return null; } catch (e) { return e; } } };
const hub = new Hub({ jobs, uses: () => both, now: () => now, open: (p, l) => opened.push([p, l]), voice: async (t) => Buffer.from(t), think: async () => ({ raise: false }), talk: { ask: async (p, on) => on('It is on two pages.'), hush() {}, close() {} } });
clearInterval(hub.slow);
test.after(() => { hub.close(); server.closeAllConnections(); server.close(); });
const wait = async (fn, ms = 4000) => { for (let i = 0; i < ms / 20; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; };
const me = { chat: { id: 77, type: 'private' }, from: { id: 77 } };
const post = (text, o = {}) => tg.queue.push({ update_id: ++tg.id, message: { ...me, text, date: Math.floor(now / 1000), ...o } });
async function chat(text, o) { const n = tg.sent.length; post(text, o); assert.ok(await wait(() => tg.sent.length > n), 'no answer to ' + text); await new Promise((r) => setTimeout(r, 30)); return tg.sent.slice(n).map((x) => x.text).join('\n'); }
async function quiet(text, o) { const n = tg.sent.length; post(text, o); const id = tg.id; await wait(() => tg.calls.length && JSON.parse(fs.readFileSync(path.join(root, 'app/telegram.json'), 'utf8')).offset > id); assert.equal(tg.sent.length, n, 'answered: ' + text); }

test('the key is checked, kept private, and pairing needs the code', async () => {
  await assert.rejects(hub.telegram.set('hello'), /isn’t a bot key/); await assert.rejects(hub.telegram.set('123456789:AAEabcdefghijklmnopqrstuvwxyz_99999'), /doesn’t know this key/);
  await hub.telegram.set(TOKEN);
  assert.ok(!JSON.stringify(hub.view()).includes(TOKEN)); if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(root, 'app/telegram.json')).mode & 0o777, 0o600);
  await quiet('join now'); await quiet('/start 000000'); const { code } = hub.telegram.view(); assert.match(code, /^\d{6}$/);
  await quiet(`/start ${code}`, { chat: { id: -5, type: 'group' } }); assert.match(await chat(`/start ${code}`), /Paired/); assert.equal(hub.telegram.view().paired, true); assert.equal(hub.telegram.view().code, null);
});
test('strangers, groups and forwarded text do nothing', async () => {
  await quiet('join now', { chat: { id: 99, type: 'private' }, from: { id: 99 } }); await quiet('merge it', { chat: { id: 77, type: 'supergroup' } });
  assert.match(await chat('merge it', { forward_origin: { type: 'user' } }), /forwarded/); assert.match(await chat('what is love'), /didn’t understand/);
});
test('joining: by link, by name, at a time, unclear times, skipping', async () => {
  assert.match(await chat('join https://meet.google.com/abc-defg-hij at 5 pm'), /no account to join with/);
  W.saveSettings({ seatProfile: 'Profile 2', owner: 'Jay' });
  assert.match(await chat('join the bakery call https://meet.google.com/abc-defg-hij at 5 pm'), /I’ll join bakery today at 5:00 PM/);
  assert.match(await chat('join bakery at 6'), /6 AM or PM/); assert.match(await chat('pm'), /today at 6:00 PM/);
  assert.match(await chat('skip today'), /skip bakery today/); assert.equal(J.nextStart(J.joins()[0], now), null); assert.match(await chat('join bakery every weekday at 10:30 am'), /tomorrow at 10:30 AM next/);
  assert.match(await chat('join design now'), /don’t know a meeting called “design”/); assert.match(await chat('join bakery at 1 PM'), /passed already/); assert.match(await chat('join https://zoom.us/j/123 now'), /only join Google Meet links/); assert.equal(opened.length, 0);
  assert.match(await chat('list'), /• bakery, tomorrow at 10:30 AM/);
});
test('a correction keeps the day, “it” is the last one talked about, and questions stay open', async () => {
  const day = (n, hh) => new Date(2026, 11, n, hh).getTime();
  const j = J.putJoin({ name: 'Design review', link: 'meet.google.com/ddd-eeee-fff', profile: 'Profile 2' });
  await chat('join design review tomorrow at 5 pm'); assert.match(await chat('no, 6 PM'), /tomorrow at 6:00 PM/); assert.equal(J.joins().find((x) => x.id === j.id).once, day(29, 18));
  J.change(j.id, (x) => { x.once = null; }); await chat('join design review every friday at 5 pm'); assert.match(await chat('make it 4 pm'), /on Friday.*4:00 PM next/); const k = J.joins().find((x) => x.id === j.id); assert.deepEqual([k.time, k.days], ['16:00', [5]]);
  assert.match(await chat('skip it'), /skip Design review on Friday/); assert.match(await chat('no'), /after all/);
  await chat('join design review tomorrow at 5 pm'); await hub.tell('Standup is ready.'); assert.match(await chat('no'), /nothing to cancel/); assert.equal(J.joins().find((x) => x.id === j.id).once, day(29, 17), 'an old booking isn’t cancelled by a no to something else');
  let went = 0; hub.question('Should I? Send yes or no.', () => { went++; return hub.tell('Done.'); });
  assert.match(await chat('hmm what'), /didn’t understand/); await chat('yes'); await chat('yes pls'); assert.equal(went, 1);
  J.removeJoin(j.id);
});
test('old messages that arrive late start nothing', async () => {
  assert.match(await chat('join bakery now', { date: Math.floor(now / 1000) - 3600 }), /only reached me now/); assert.equal(opened.length, 0);
  assert.match(await chat('merge it', { date: Math.floor(now / 1000) - 3600 }), /only reached me now/);
});
let seat;
test('the whole call: joins once, is let in, listens, answers when asked, leaves', async () => {
  assert.match(await chat('join bakery now'), /On my way/); assert.deepEqual(opened, [['Profile 2', 'https://meet.google.com/abc-defg-hij']]);
  assert.match(await chat('join bakery now'), /already in bakery/);
  const none = hub.hello({ code: 'zzz-zzzz-zzz' }); assert.equal(none.plan.join, false, 'any other call is left alone');
  const h = hub.hello({ code: 'abc-defg-hij' }); seat = h.seat; assert.equal(h.plan.join, true); assert.match(h.plan.notice, /I’m an AI teammate, here for Jay/);
  let n = tg.sent.length; hub.events({ seat, status: 'asking' }); await wait(() => tg.sent.length > n); assert.match(tg.sent.at(-1).text, /at the door/);
  n = tg.sent.length; hub.events({ seat, status: 'joined' }); hub.events({ seat, status: 'listening', name: 'Nova (AI)' }); await wait(() => tg.sent.length > n); assert.match(tg.sent.at(-1).text, /I’m in bakery, and everyone was told/);
  assert.match(await chat('status'), /I’m in bakery/);
  hub.events({ seat, state: { hand: false, people: ['Asha Rao', 'Nova (AI)'] } });
  hub.events({ seat, words: [{ key: '1', speaker: 'Asha Rao', text: 'Nova, where is the order button?' }] }); now += 1000;
  const o = await hub.orders({ seat }); assert.equal(o.orders[0].do, 'say'); assert.equal(Buffer.from(o.orders[0].clips[0], 'base64').toString(), 'It is on two pages.');
  hub.events({ seat, spoke: { id: o.orders[0].id, what: 'started' } }); hub.events({ seat, spoke: { id: o.orders[0].id, what: 'ended' } }); await hub.orders({ seat });
  assert.match(await chat('leave'), /Leaving bakery/); assert.equal((await hub.orders({ seat })).orders.pop().do, 'leave');
});
test('after the call: sorted, built and told in one short line without details', async () => {
  const p = (await import('./help.mjs')).project(); J.change(J.joins()[0].id, (j) => { j.project = p.dir; j.team = true; j.build = true; }); Object.assign([...hub.seats.values()].at(-1).join, { project: p.dir, team: true, build: true });
  const m0 = setUp(''); const raw = JSON.parse(fs.readFileSync(m0.file('meeting.json'), 'utf8')); raw.id = 'from-the-seat'; raw.code = 'abc-defg-hij';
  const n = tg.sent.length; const r = await hub.meeting(raw); assert.equal(r.id, 'from-the-seat'); assert.ok(await wait(() => tg.sent.slice(n).some((x) => /ready to review/.test(x.text)), 60000));
  const t = tg.sent.at(-1).text; assert.match(t, /4 changes ready on a separate branch, 2 questions waiting for you/); assert.doesNotMatch(t, /sunrise|279|Asha/);
  const m = new W.Meeting('from-the-seat'); assert.deepEqual(JSON.parse(fs.readFileSync(m.file('meeting.json'), 'utf8')).ai, ['Nova (AI)']);
  assert.match(await chat('merge it'), /haven’t marked/); mark(m, m.run.head); fs.writeFileSync(path.join(p.dir, 'vercel.json'), '{}');
  const ask = await chat('merge it'); assert.match(ask, /4 changes[\s\S]*put the site online[\s\S]*yes or no/); assert.notEqual(m.run.merged && 1, 1);
  await chat('yes'); assert.ok(await wait(() => m.run.merged, 20000)); assert.equal(p.git('rev-parse', 'main'), m.run.merged.commit);
  assert.match(await chat('merge it'), /merged already|nothing to merge/i); assert.match(await chat('yes'), /nothing waiting for a yes/);
});
test('several branches: asks which, a number answers', async () => {
  const a = await all(''); const b = await all(''); for (const r of [a, b]) mark(r.m, r.m.run.head); const git = (r) => execFileSync('git', ['rev-parse', 'main'], { cwd: r.dir, encoding: 'utf8' }).trim();
  const q = await chat('merge it'); assert.match(q, /Which one\?\n1\. .*4 changes/); const was = [git(a), git(b)];
  await chat('1'); await wait(() => git(a) !== was[0] || git(b) !== was[1], 20000); assert.equal([git(a) !== was[0], git(b) !== was[1]].filter(Boolean).length, 1, 'only one was merged');
});
test('times that come while it is busy, asleep or shut out', async () => {
  J.saveJoins([]); const j = J.putJoin({ name: 'Weekly', link: 'meet.google.com/aaa-bbbb-ccc', profile: 'Profile 2', once: now + 60000 }); const k = J.putJoin({ name: 'Other', link: 'meet.google.com/ddd-eeee-fff', profile: 'Profile 2', once: now + 60000 });
  const said = async (re) => { assert.ok(await wait(() => tg.sent.some((x) => re.test(x.text))), String(re)); }; await said(/all checks passed/); hub.checked = now; now += 61000; const o = opened.length; hub.clockwork(); assert.equal(opened.length, o + 1); await said(/same time/); assert.ok(j && k);
  now += 95000; hub.clockwork(); await said(/isn’t answering/);
  J.change(j.id, (x) => { x.once = now + 60000; }); now += 5 * 3600000; hub.clockwork(); await said(/I missed Weekly/);
  for (const [what, says] of [['denied', /wasn’t let in/], ['signed-out', /isn’t signed in/], ['name', /\(AI\)/], ['check', /a person is there/], ['no-meeting', /doesn’t lead to a meeting/]]) { const n = tg.sent.length; await hub.join(J.joins()[0]); const h = hub.hello({ code: 'aaa-bbbb-ccc' }); hub.events({ seat: h.seat, status: what }); assert.ok(await wait(() => tg.sent.slice(n).some((x) => says.test(x.text))), what); assert.equal(hub.busy(), null); }
});
test('no connection for a while, then a revoked key', async () => {
  tg.down = true; await wait(() => hub.telegram.state === 'network'); assert.equal(hub.telegram.state, 'network'); tg.down = false; assert.ok(await wait(() => hub.telegram.state === 'on', 6000));
  tg.revoked = true; assert.ok(await wait(() => hub.telegram.state === 'key', 6000)); const n = tg.calls.length; await new Promise((r) => setTimeout(r, 300)); assert.ok(tg.calls.length <= n + 1, 'it stops asking');
});
test('the seat after a break: a dropped connection, an app started anew, a second window', async () => {
  const { Hub } = await import('../app/lib/hub.mjs'); const J2 = await import('../app/lib/joins.mjs');
  const mk = () => new Hub({ jobs: { run: async () => null, busy: () => false }, uses: () => ({ sort: 'claude' }), open: () => {}, think: async () => ({}), talk: { ask: async (p, on) => on('The header is shared by all pages. '), hush() {}, close() {} }, voice: async (t) => Buffer.from(t) });
  const j = J2.putJoin({ name: 'Break', link: 'https://meet.google.com/brk-aaaa-bbb', profile: 'Profile 2' }); const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  const h1 = mk(); await h1.join(j); const a = h1.hello({ code: j.code, tab: 1 }); h1.events({ seat: a.seat, status: 'listening', name: 'Nova (AI)' }); await nap(30);
  h1.events({ seat: a.seat, status: 'tab-closed' }); const b = h1.hello({ code: j.code, tab: 1, on: true, name: 'Nova (AI)' });
  h1.events({ seat: b.seat, words: [{ key: '1', speaker: 'Ravi', text: 'Nova, which file has the header?' }] }); await nap(1500);
  assert.ok(h1.seats.get(b.seat).orders.some((o) => o.do === 'say'), 'it answers after the break'); assert.equal(h1.view().now.status, 'listening');
  const c = h1.hello({ code: j.code, tab: 2 }); assert.equal(c.plan.join, false); assert.ok(h1.seats.get(b.seat).brain, 'the first window keeps its seat'); h1.close();
  const h2 = mk(); const d = h2.hello({ code: j.code, tab: 1, on: true, name: 'Nova (AI)' }); assert.equal(d.plan.join, true); await nap(30); assert.ok(h2.seats.get(d.seat).brain);
  await h2.told({ text: 'leave', sent: Date.now() }); assert.equal(h2.seats.get(d.seat).orders.at(-1).do, 'leave'); h2.close(); J2.removeJoin(j.id);
});
test('its own questions can be answered, a booking can be taken back, and a yes counts only for the last line', async () => {
  const { Hub } = await import('../app/lib/hub.mjs'); let t = new Date(2027, 0, 4, 14).getTime(); const went = []; const said = [];
  const h = new Hub({ jobs: { run: async () => null, busy: () => false }, uses: () => ({ sort: null }), open: (p, l) => went.push(l), now: () => t }); h.telegram.tell = async (x) => { said.push(x); return true; }; h.checked = t;
  J.saveJoins([]); const st = J.putJoin({ name: 'Standup', link: 'meet.google.com/aaa-bbbb-ccc', profile: 'Profile 2', days: [1, 2, 3, 4, 5], time: '17:00' }); J.putJoin({ name: 'Design review', link: 'meet.google.com/ddd-eeee-fff', profile: 'Profile 2' });
  try {
  const chat2 = async (text, sent = t) => { await h.told({ text, sent }); return said.at(-1); }; const design = () => J.joins().find((j) => j.name === 'Design review');
  await chat2('join design'); assert.match(await chat2('at 6'), /AM or PM/); assert.match(await chat2('pm'), /today at 6:00 PM/); assert.ok(design().once); assert.match(await chat2('cancel'), /won’t join/); assert.equal(design().once, null);
  assert.match(await chat2('skip tomorrow'), /skip Standup tomorrow/); assert.match(await chat2('cancel'), /after all/);
  assert.match(await chat2('skip tomorrow', t - 86400000), /skip Standup today/, 'sent yesterday, read today'); J.change(st.id, (x) => { x.skip = []; });
  let yes = 0; h.question('Put the site online?', () => { yes++; }); h.tell('Standup is ready to review.'); await chat2('ok'); assert.equal(yes, 0); assert.match(said.at(-1), /Put the site online/); await chat2('yes'); assert.equal(yes, 1);
  // Back to back: the second one waits until the first is over.
  J.change(design().id, (x) => { x.once = new Date(2027, 0, 4, 17, 5).getTime(); }); t = new Date(2027, 0, 4, 17, 0, 1).getTime(); h.clockwork(); assert.equal(went.length, 1); h.armed.met = true; t = new Date(2027, 0, 4, 17, 5, 1).getTime(); h.clockwork(); assert.equal(went.length, 1); assert.match(said.at(-1), /over within ten minutes/);
  t += 120000; h.armed = null; h.clockwork(); assert.equal(went.length, 2);
  // Days away: everything missed in one line.
  h.armed = null; t = new Date(2027, 0, 8, 9).getTime(); h.clockwork(); assert.match(said.at(-1), /I missed 3 meetings/); } finally { h.close(); J.saveJoins([]); }
});
test('“don’t join” right after a booking takes that one back and touches no other', async () => {
  const { Hub } = await import('../app/lib/hub.mjs'); const t = new Date(2027, 0, 4, 14).getTime(); const said = [];
  const h = new Hub({ jobs: { run: async () => null, busy: () => false }, uses: () => ({}), open() {}, now: () => t }); h.telegram.tell = async (x) => { said.push(x); return true; }; const say = async (text) => { await h.told({ text, sent: t }); return said.at(-1); };
  try { for (const no of ['don’t join', 'dont come', 'forget it', 'no need', 'skip it', 'never mind']) {
    J.saveJoins([]); J.putJoin({ name: 'Standup', link: 'meet.google.com/aaa-bbbb-ccc', profile: 'P', days: [1, 2, 3, 4, 5], time: '17:00' }); J.putJoin({ name: 'Design review', link: 'meet.google.com/ddd-eeee-fff', profile: 'P' });
    await say('join design review tomorrow at 6 pm'); assert.match(await say(no), /skip Design review tomorrow/, no);
    const [st, d] = ['Standup', 'Design review'].map((n) => J.joins().find((j) => j.name === n)); assert.deepEqual(st.skip, [], no); assert.equal(d.once, null, no);
  }
  await say('join design review tomorrow at 6 pm'); assert.match(await say('skip today'), /skip Standup today/); assert.ok(J.joins().find((j) => j.name === 'Design review').once, 'today is another day'); } finally { h.close(); J.saveJoins([]); }
});
