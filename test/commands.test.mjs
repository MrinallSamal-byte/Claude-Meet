// What short messages mean, and when saved meetings are due.
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

process.env.MEET_TEAMMATE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-joins-'));
test.after(() => fs.rmSync(process.env.MEET_TEAMMATE_HOME, { recursive: true, force: true }));
const { understand, when, say } = await import('../app/lib/commands.mjs');
const J = await import('../app/lib/joins.mjs');
const { meetLink } = await import('../app/lib/chrome.mjs');
const now = new Date(2026, 11, 28, 14, 0).getTime(); // a Monday, 2 PM here
const on = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();

test('times', () => {
  for (const [s, want] of [['at 5 PM', on(28, 17)], ['5:30pm', on(28, 17, 30)], ['at 17:00', on(28, 17)], ['tomorrow at 9 am', on(29, 9)], ['in 10 minutes', now + 6e5], ['in half an hour', now + 18e5], ['friday 6 p.m.', on(32, 18)], ['kal subah 10 baje', on(29, 10)], ['aaj shaam 6 baje', on(28, 18)], ['at 9 am', on(29, 9)], ['at noon tomorrow', on(29, 12)]]) assert.equal(when(s, now).t, want, s);
  assert.match(when('at 5', now).ask, /5 AM or PM/); assert.match(when('at 25:00', now).ask || '', /What time/); assert.match(when('tomorrow', now).ask, /what time/); assert.equal(when('now', now), null);
  assert.equal(when('at 1 PM', now).gone, true); assert.equal(when('today at 9 am', now).gone, true);
  assert.deepEqual(when('every weekday at 10:30 am', now), { time: '10:30', days: [1, 2, 3, 4, 5] }); assert.deepEqual(when('every monday and thursday at 17:00', now), { time: '17:00', days: [1, 4] });
  assert.equal(say(on(29, 9), now), 'tomorrow at 9:00 AM');
});
test('commands', () => {
  const is = (s, want) => { const u = understand(s, now); for (const [k, v] of Object.entries(want)) assert.deepEqual(u[k], v, `${s}: ${k} is ${JSON.stringify(u[k])}`); };
  is('join my 5 PM standup', { do: 'join', name: 'standup' }); is('Join standup at 5 pm', { do: 'join', name: 'standup' }); is('join now', { do: 'join', now: true, name: '' }); is('Join the design review now please', { do: 'join', name: 'design review', now: true });
  is('join https://meet.google.com/abc-defg-hij at 17:00', { do: 'join', name: '' }); assert.equal(understand('https://meet.google.com/abc-defg-hij', now).link.code, 'abc-defg-hij');
  is('skip today', { do: 'skip', name: '', day: 0 }); is('skip standup tomorrow', { do: 'skip', name: 'standup', day: 1 }); is('don’t join today', { do: 'skip' }); is('leave', { do: 'leave' }); is('leave the call', { do: 'leave' }); is('status', { do: 'status' });
  is('merge it', { do: 'merge', name: '' }); is('Merge it into main', { do: 'merge', name: '' }); is('merge the bakery changes', { do: 'merge', name: 'bakery' }); is('ok merge it now', { do: 'merge', name: '' }); is('don’t merge it', { do: 'nomerge' }); is('do not merge yet', { do: 'nomerge' }); is('undo the merge', { do: 'unmerge', name: '' });
  is('yes', { do: 'yes' }); is('No', { do: 'no' }); is('2', { do: 'pick', n: 2 }); is('/start 123456', { do: 'start', code: '123456' }); is('hello there', { do: 'unknown' }); is('did you merge?', { do: 'unknown' }); is('pm', { do: 'half', pm: true });
});
test('only real Meet links', () => {
  for (const bad of ['https://meet.google.com.evil.example/abc-defg-hij', 'https://evil.example/?u=meet.google.com', 'https://meet.google.com/landing', 'https://zoom.us/j/1', 'https://meet.google.com/abc-defg-hijk']) assert.equal(meetLink(bad), null, bad);
  assert.equal(meetLink('https://meet.google.com/ABC-defg-hij?authuser=1').link, 'https://meet.google.com/abc-defg-hij');
});
test('saved meetings: on time, a little late, missed while asleep, once only, skipped', () => {
  const j = J.putJoin({ name: 'Standup', link: 'meet.google.com/abc-defg-hij', profile: 'Profile 2', days: [1, 2, 3, 4, 5], time: '17:00' });
  assert.equal(J.nextStart(j, now), on(28, 17));
  assert.equal(J.due(on(28, 16, 59), on(28, 16, 58)).join.length, 0); assert.equal(J.due(on(28, 17, 0), on(28, 16, 59)).join.length, 1); assert.equal(J.due(on(28, 17, 1), on(28, 17)).join.length, 0, 'once only');
  const late = J.due(on(29, 17, 7), on(28, 17, 1)); assert.equal(late.join.length, 1); assert.equal(late.missed.length, 0);
  const missed = J.due(on(30, 18, 0), on(29, 17, 8)); assert.equal(missed.join.length, 0); assert.equal(missed.missed.length, 1);
  J.change(j.id, (x) => { x.skip = [J.dayOf(on(31, 12))]; }); assert.equal(J.due(on(31, 17), on(31, 16)).join.length, 0);
  J.change(j.id, (x) => { x.once = on(31, 19); }); assert.equal(J.due(on(31, 19), on(31, 18)).join.length, 1); assert.equal(J.joins()[0].once, null);
  assert.equal(J.byName('standup').length, 1); assert.equal(J.byName('design').length, 0); assert.throws(() => J.putJoin({ link: 'https://zoom.us/x' }), /isn’t a Meet link/);
});
