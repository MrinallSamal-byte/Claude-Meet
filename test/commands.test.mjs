// What short messages mean, and when saved meetings are due.
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

process.env.MEET_TEAMMATE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-joins-'));
test.after(() => fs.rmSync(process.env.MEET_TEAMMATE_HOME, { recursive: true, force: true }));
const { corrected, understand, when, say } = await import('../app/lib/commands.mjs');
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
  is('skip today', { do: 'skip', name: '', on: on(28, 0) }); is('skip standup tomorrow', { do: 'skip', name: 'standup', on: on(29, 0) }); is('don’t join today', { do: 'skip' }); is('leave', { do: 'leave' }); is('leave the call', { do: 'leave' }); is('status', { do: 'status' });
  is('merge it', { do: 'merge', name: '' }); is('Merge it into main', { do: 'merge', name: '' }); is('merge the bakery changes', { do: 'merge', name: 'bakery' }); is('ok merge it now', { do: 'merge', name: '' }); is('don’t merge it', { do: 'nomerge' }); is('do not merge yet', { do: 'nomerge' }); is('undo the merge', { do: 'unmerge', name: '' });
  is('yes', { do: 'yes' }); is('No', { do: 'no' }); is('2', { do: 'pick', n: 2 }); is('/start 123456', { do: 'start', code: '123456' }); is('hello there', { do: 'unknown' }); is('did you merge?', { do: 'nomerge' }); is('pm', { do: 'half', pm: true });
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
const NAMES = ['Daily standup', 'Design review'];
const U = (s) => understand(s, now, NAMES);
const LINK = 'https://meet.google.com/xyz-abcd-efg';
test('days said in other ways, and those it has to ask about', () => {
  for (const [s, t] of [['join design day after tomorrow at 5 pm', on(30, 17)], ['join design parso 5 pm', on(30, 17)], ['join design on 5 jan at 5 pm', on(36, 17)], ['join design January 11 at 5 pm', on(42, 17)], ['join design next monday at 5 pm', on(35, 17)], ['join design aaj raat 12 baje', on(29, 0)], ['join design from 5 to 6 pm', on(28, 17)], ['join design at quarter to 6 pm', on(28, 17, 45)], ['join design at 1700', on(28, 17)], ['join design after 10 min', now + 6e5], [`Client call\nTuesday, December 29⋅11:00am – 12:00pm\nVideo call link: ${LINK}`, on(29, 11)]]) { const u = U(s); assert.equal(u.do, 'join', s); assert.equal(u.when.t, t, s); }
  for (const s of ['join design at 5pm EST', 'join design every 2 weeks on monday at 5 pm', 'join design every day except friday at 9 am', 'join design on 5/1 at 5 pm', 'join design next week at 5 pm', 'join design tmrw 10', `join ${LINK} at 5 pm\nand design at 6 pm`]) assert.ok(U(s).when.ask, s);
});
test('saved names win over days, times and commands, and filler words don’t matter', () => {
  for (const s of ['jion standup now', 'Join standup rn', 'abhi standup join karo', 'can you please join the standup now']) { const u = U(s); assert.deepEqual([u.do, u.name, u.now], ['join', 'Daily standup', true], s); }
  for (const n of ['Friday demo', '5 PM club', 'Merge review', 'Status', 'C++ sync', 'स्टैंडअप']) { const u = understand(`join ${n} now`, now, [n, 'Other']); assert.deepEqual([u.do, u.name, u.when], ['join', n, null], n); }
  assert.equal(U('join standup & design now').do, 'onething'); assert.equal(U('cancel standup').do, 'skip'); assert.equal(U('skip kal ka standup').on, on(29, 0)); assert.equal(U('skip friday').on, on(32, 0));
  const u = U(`Design sync ${LINK} at 6 pm`); assert.equal(u.name, 'Design sync', 'a new link is a new meeting');
});
test('only a clear order merges', () => {
  for (const s of ['merge it pls', 'plz merge it', 'merge kar do', 'all verified, merge it', 'merge it in the main rbanch', 'mrege it', 'yes merge it']) assert.deepEqual([U(s).do, U(s).name], ['merge', ''], s);
  for (const s of ['did you merge it?', 'when will you merge it?', 'should i merge it?', 'i will merge it myself', 'wait before you merge it', 'merge mat karo', 'dont merge', 'merge it at 6 pm', 'merge it tomorrow', 'merge it after the call', 'leave and merge it']) assert.ok(['nomerge', 'mergelater', 'onething'].includes(U(s).do), s);
  assert.equal(understand(LINK, now).now, false, 'a link alone asks when'); assert.equal(understand('join ' + LINK, now).now, true);
});
test('questions, refusals and other times never merge, undo, join or leave', () => {
  const list = (s) => s.split('|');
  for (const s of list('merge?|merge done?|ship it?|no need to merge it|merge na karo|merge it no|merge nhi karna|merge mt kro|merge ho gaya?|merge karu?|merge hogaya kya|stop merge|cancel the merge|merge conflict?')) assert.equal(U(s).do, 'nomerge', s);
  for (const s of list('merge it next|merge it evening|merge it tomorrow|merge it when tests pass')) assert.ok(['mergelater', 'nomerge'].includes(U(s).do), s);
  for (const s of list('undo merge?|undo merge na karo|undo the merge tomorrow|don’t undo the merge')) assert.equal(U(s).do, 'nounmerge', s);
  for (const s of list('👍 no wait|👍 looks nice but later|yes?|ok?')) assert.notEqual(U(s).do, 'yes', s);
  assert.equal(U('👍🏽').do, 'yes');
  for (const s of list('i cant join today|wont join|should i join standup now|why did you join|ravi will join design at 5 pm|client will call at 5 pm for standup|i’ll join standup at 5 pm|we have standup at 5 pm|don’t skip standup|is standup today?|join design if ravi is there|leave it|leave me a summary|leave nhi karna|stop talking')) assert.equal(U(s).do, 'unknown', s);
  for (const s of list('leave at 6 pm|leave in 10 min|leave after the demo')) assert.equal(U(s).do, 'leavelater', s);
  for (const s of list('leave|/leave|leave now please|stop|leave the call')) assert.equal(U(s).do, 'leave', s);
  for (const s of list('ship it|could you merge it?|I have checked, merge it|merge it bro all good')) assert.deepEqual([U(s).do, U(s).name], ['merge', ''], s);
  assert.equal(U('merge it xyz').name, 'xyz', 'a word it doesn’t know is never dropped');
});
test('punctuation and slips of the thumb don’t turn tomorrow into today', () => {
  for (const s of ['Skip standup tomorrow.', 'skip standup tomorow', 'pls skip standup tommorow!', 'skip Standup, tomorrow', 'kal standup skip kar do', 'no standup tomorrow', 'skip kal ka standup']) { const u = U(s); assert.deepEqual([u.do, u.name, u.on, u.unsure], ['skip', 'Daily standup', on(29, 0), false], s); }
  assert.equal(U('no meeting tomorrow').on, on(29, 0));
  assert.equal(U('join standup friady at 5 PM.').when.t, on(32, 17)); assert.equal(U('join standup, tomorrow, 5pm!').when.t, on(29, 17));
  assert.equal(U('join standup at 5 pm tmoorrw').unsure, true); assert.equal(U('skip standup tmoorrw').unsure, true);
  for (const s of ['join standup mon wed fri 5 pm', 'join standup on weekend 5pm', 'join standup on 30 at 5pm', 'join standup till friday 5pm']) assert.ok(U(s).when.ask, s);
  assert.ok(U('skip standup monday and tuesday').ask); assert.ok(U('skip standup till friday').ask);
  assert.deepEqual([U('standup moved to 6 pm').do, U('standup moved to 6 pm').when.t], ['join', on(28, 18)]);
  assert.equal(U('can you join standup at 5 pm?').when.t, on(28, 17));
  assert.equal(U(`don’t join ${LINK}`).link.code, 'xyz-abcd-efg');
});
test('merging and undoing need the shape of an order; anything else is asked back', () => {
  const list = (s) => s.split('|');
  for (const s of list('will it merge|i can merge it|thanks for the merge|merge main into this branch|great merge|merge looks good|i have to merge it|merge this into the test branch|merge commit')) assert.equal(U(s).do, 'mergeask', s);
  for (const s of list('can it undo the merge|thanks for the undo merge')) assert.equal(U(s).do, 'unmergeask', s);
  for (const s of list('merge it|ok merge|great, merge it|looks good, merge it|everything is fine merge it|merge it into main please|merge kar do na|isko merge karo|merge kr do bhai|i’ve checked it, merge it|merge my changes|mrege it pls')) assert.deepEqual([U(s).do, U(s).name], ['merge', ''], s);
  for (const s of list('undo the last merge|roll back the merge|undo it|please undo the merge')) assert.deepEqual([U(s).do, U(s).name], ['unmerge', ''], s);
  assert.equal(U('bakery merge kar do').name, 'bakery'); assert.equal(U('undo the bakery merge please').name, 'bakery');
  for (const s of list('yes pls|yes do it|haan kar do|👍👍|ok go ahead please')) assert.equal(U(s).do, 'yes', s);
  for (const s of list('please|right|thanks bro')) assert.notEqual(U(s).do, 'yes', s);
  assert.equal(U('leave design review').name, 'Design review'); assert.equal(U('leave now, thanks').do, 'leave');
  assert.equal(U('skip standup today, join tomorrow').do, 'onething'); assert.ok(U('skip today and tomorrow').ask); assert.ok(U('skip it').it); assert.ok(U('join standup today and tomorrow at 5 pm').when.ask);
});
test('a correction changes only what it names', () => {
  const once = { t: on(29, 17) }; const weekly = { time: '17:00', days: [5] };
  for (const [s, t] of [['no, 6 PM', on(29, 18)], ['make it 6', on(29, 18)], ['no, 6:30', on(29, 18, 30)], ['no, friday', on(32, 17)], ['friday instead', on(32, 17)], ['no, friday at 4 pm', on(32, 16)], ['in 10 minutes', now + 6e5]]) assert.equal(corrected(s, now, once).t, t, s);
  assert.deepEqual(corrected('no, 6 pm', now, weekly), { time: '18:00', days: [5] });
  for (const s of ['no', 'no thanks', 'what time?', '6 pm is too late', 'skip it', 'ok']) assert.equal(corrected(s, now, once), null, s);
});
test('“tomorrow’s standup” is tomorrow’s, and a pasted invitation keeps only its name', () => {
  for (const s of ['skip tomorrow’s standup', "cancel tomorrow's standup", 'can you skip tomorrow’s standup']) { const u = U(s); assert.equal(u.do, 'skip', s); assert.equal(u.name, 'Daily standup', s); assert.equal(u.on, on(29, 0), s); }
  assert.equal(U('join friday’s design review at 4 pm').when.t, on(32, 16)); assert.equal(U('join planning day after at 5 pm').when.t, on(30, 17));
  const a = U('Hiring sync https://meet.google.com/qwe-rtyu-iop?authuser=0 at 6 pm'); assert.equal(a.name, 'Hiring sync'); assert.equal(a.when.t, on(28, 18));
  const b = U('Hiring sync\nThursday, 31 December · 6:00 – 6:30pm\nGoogle Meet joining info\nVideo call link: https://meet.google.com/qwe-rtyu-iop\nOr dial: (US) +1 201-555-0123 PIN: 123 456 789#'); assert.equal(b.name, 'Hiring sync'); assert.equal(b.when.t, on(31, 18));
  const c = U('To join the video meeting, click this link: https://meet.google.com/qwe-rtyu-iop'); assert.deepEqual([c.name, c.now], ['', false]);
  assert.deepEqual([U('sab theek hai, merge kar do').do, U('sab theek hai, merge kar do').name], ['merge', '']);
});
