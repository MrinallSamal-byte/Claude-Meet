// The manners of the teammate in a call, played out on a made-up clock. The AI is a stand-in
// that always answers the same, so this tests the rules around it.
import assert from 'node:assert';
import test from 'node:test';
import { Seat } from '../app/lib/live.mjs';

const VIEW = { raise: true, kind: 'missing', topic: 'delivery fee', say: 'Nobody has said what the delivery fee is above eight kilometres. That’s needed before it can be built.', sure: true, line: '', quote: 'deliver up to eight kilometres', file: '', line_text: '', older: '', pending: 'none' };
function call({ view = VIEW, answer = ['The header is shared', ' by all five pages. ', 'So it changes everywhere.'], people = ['Asha Rao', 'Ravi'], ...o } = {}) {
  let now = 1.7e12;
  const sent = [];
  const seen = [];
  const talk = { asked: [], hushed: 0, async ask(p, on) { this.asked.push(p); if (answer instanceof Error) throw answer; for (const a of answer) { on(a); await null; } }, hush() { this.hushed++; }, close() { this.closed = true; } };
  const seat = new Seat({ name: 'Claude (AI)', now: () => now, send: (x) => sent.push(x), talk, speak: async (t) => Buffer.from(t), think: async (p, c) => { seen.push(p); const v = typeof view === 'function' ? view(p, seen.length, c) : view; if (v instanceof Error) throw v; return v; }, ...o });
  seat.setPeople(people);
  let k = 0;
  const c = {
    seat, sent, seen, talk,
    async wait(ms) { for (let t = 0; t < ms; t += 250) { now += 250; await seat.tick(); await new Promise((r) => setImmediate(r)); } },
    async say(speaker, text, pause = 3000) { const key = 'k' + ++k; const w = text.split(' '); for (let i = 3; i < w.length; i += 4) { seat.words({ key, speaker, text: w.slice(0, i).join(' ') }); now += 400; await seat.tick(); } seat.words({ key, speaker, text }); await c.wait(pause); },
    async talkAbout() { for (const [s, x] of [['Asha Rao', 'Let’s talk about the delivery page.'], ['Ravi', 'Right now it says five kilometres.'], ['Asha Rao', 'We could deliver up to eight kilometres.'], ['Ravi', 'That works with the new scooter.'], ['Asha Rao', 'Good, then the page says eight.'], ['Ravi', 'I’ll tell the drivers about the change.']]) await c.say(s, x); await c.wait(50000); await c.say('Ravi', 'So the text on the page changes.'); await c.wait(4000); },
    did: (what) => sent.filter((x) => x.do === what),
    async speaks(end = 'ended', after = 600) { const s = sent.filter((x) => x.do === 'say').pop(); if (!s) return; now += after; seat.spoke({ id: s.id, what: 'started' }); await c.wait(500); seat.spoke({ id: s.id, what: end }); },
  };
  return c;
}
const spoken = (c) => c.did('say').flatMap((x) => x.clips.map(String)).join(' ');
const OTHER = ['Now the hiring plan.', 'We need one more designer by March.', 'Meera knows somebody from her last company.', 'Her salary would be fine for us.', 'Then the office party next week.', 'I booked the place on the corner.', 'Everyone brings a small present.', 'The band starts around eight.', 'Parking is behind the building there.', 'Nikhil is coming with his family.'];

test('raises its hand, speaks only when invited, shows what it stands on, then is quiet', async () => {
  const c = call(); await c.talkAbout();
  assert.equal(c.did('raise').length, 1); assert.equal(c.did('say').length, 0, 'not a word without being asked');
  await c.say('Asha Rao', 'OK Claude, go ahead.', 700); assert.match(spoken(c), /delivery fee is above eight/); assert.equal(c.did('say').length, 1);
  await c.speaks(); assert.ok(c.did('lower').length >= 1); assert.match(c.did('chat')[0].text, /Asha Rao: “deliver up to eight kilometres”/);
  await c.wait(60000); assert.equal(c.did('say').length, 1); assert.equal(c.did('raise').length, 1);
});
test('only mentioned, or somebody else is asked: it stays quiet', async () => {
  const c = call(); await c.talkAbout();
  for (const s of ['I asked Claude about it yesterday.', 'Go ahead, Ravi.', 'What do you think, Meera?', 'The cloud bill is due.']) await c.say('Asha Rao', s, 1000);
  assert.equal(c.did('say').length, 0); assert.equal(c.did('lower').length, 0);
});
test('nobody asks and the talk moves on: the hand goes down and the point is kept', async () => {
  const c = call(); await c.talkAbout();
  for (const [i, s] of OTHER.entries()) await c.say(i % 2 ? 'Ravi' : 'Asha Rao', s, 5000);
  assert.equal(c.did('lower').length, 1); assert.equal(c.did('say').length, 0); assert.match(c.seat.unsaid[0].why, /moved on|nobody asked/); assert.match(c.seat.unsaid[0].say, /delivery fee/);
});
test('invited just after the topic changed: it says what it goes back to', async () => {
  const c = call(); await c.talkAbout();
  for (const s of OTHER.slice(0, 4)) await c.say('Ravi', s, 2500);
  await c.say('Asha Rao', 'Claude, go ahead.', 700); assert.match(spoken(c), /^Going back to delivery fee\. Nobody/);
});
test('somebody makes the point first: the hand goes down, also at the last moment', async () => {
  const c = call(); await c.talkAbout();
  await c.say('Ravi', 'Wait, nobody has said what the delivery fee is above eight kilometres, that is needed to build it.', 0);
  await c.say('Asha Rao', 'Claude, go ahead.', 1500);
  assert.doesNotMatch(spoken(c), /Nobody has said/); assert.match(c.seat.unsaid[0].why, /said it already/);
});
test('invited, then told to wait: not a word, and a new invitation works', async () => {
  const c = call(); await c.talkAbout();
  c.seat.words({ key: 'x', speaker: 'Asha Rao', text: 'Claude go ahead' }); await c.wait(250); c.seat.words({ key: 'x', speaker: 'Asha Rao', text: 'Claude go ahead, no wait, hold on Claude.' }); await c.wait(3000);
  assert.equal(c.did('say').length, 0); assert.equal(c.did('lower').length, 0, 'the hand stays up');
  await c.say('Asha Rao', 'Okay now Claude, go ahead.', 700); assert.equal(c.did('say').length, 1);
});
test('told to stop while it speaks: stops, and doesn’t start again', async () => {
  const c = call(); await c.talkAbout(); await c.say('Asha Rao', 'Claude, go ahead.', 700);
  c.seat.spoke({ id: c.did('say')[0].id, what: 'started' }); await c.say('Ravi', 'Okay thanks Claude', 500);
  assert.equal(c.did('hush').length, 1); await c.wait(20000); assert.equal(c.did('say').length, 1); assert.equal(c.did('chat').length, 0);
});
test('talked over: the browser stops it, and the point is kept for later', async () => {
  const c = call(); await c.talkAbout(); await c.say('Asha Rao', 'Claude, go ahead.', 700); await c.speaks('stopped'); await c.wait(5000);
  assert.equal(c.did('say').length, 1); assert.equal(c.seat.unsaid[0].why, 'it was interrupted');
});
test('a surprise question: starts with the first sentence and takes no more than its limit', async () => {
  const c = call({ answer: ['The header is shared by all five pages. ', 'One more sentence that goes on and on with many words so that it is far too long for a call. '.repeat(6)] });
  await c.say('Ravi', 'Claude, is the header the same on every page?', 2500);
  const says = c.did('say'); assert.equal(String(says[0].clips[0]), 'The header is shared by all five pages.'); assert.ok(spoken(c).split(' ').length <= 75); assert.equal(says.pop().more, false);
  assert.match(c.talk.asked[0], /Ravi: Claude, is the header the same/);
});
test('its own voice under a person’s name isn’t heard as that person', async () => {
  const c = call(); await c.talkAbout(); await c.say('Asha Rao', 'Claude, go ahead.', 700); await c.speaks();
  await c.say('Ravi', 'nobody has said what the delivery fee is above eight kilometres that’s needed', 500);
  assert.equal(c.seat.lines.at(-1).echo, true);
  const raw = c.seat.clean({ startedAt: new Date(1.7e12).toISOString(), entries: [{ kind: 'speech', t: c.seat.lines.at(-1).t, speaker: 'Ravi', text: 'nobody has said what the delivery fee is above eight kilometres that’s needed' }, { kind: 'speech', t: 1, speaker: 'Ravi', text: 'Yes, let’s do that.' }] });
  assert.deepEqual(raw.entries.map((e) => e.speaker), ['Claude (AI)', 'Ravi']); assert.deepEqual(raw.ai, ['Claude (AI)']);
});
test('a person with nearly its name: it listens only to “AI”', async () => {
  const c = call({ people: ['Claude Martin', 'Asha Rao'] }); await c.talkAbout();
  await c.say('Asha Rao', 'Claude, go ahead.', 1000); assert.equal(c.did('say').length, 0); assert.match(c.seat.note, /Claude Martin/);
  await c.say('Asha Rao', 'AI, go ahead.', 1000); assert.equal(c.did('say').length, 1);
});
test('somebody lowers its hand: it accepts that and doesn’t raise it for the same point', async () => {
  const c = call({ rules: { apart: 1000 } }); await c.talkAbout(); c.seat.hand(true); await c.wait(500); c.seat.hand(false);
  assert.match(c.seat.unsaid[0].why, /lowered/); await c.wait(60000); await c.talkAbout(); assert.equal(c.did('raise').length, 1);
});
test('no raise-hand button, no microphone: nothing breaks', async () => {
  const c = call(); await c.talkAbout(); c.seat.raiseFailed(); assert.equal(c.seat.pending, null); assert.equal(c.seat.unsaid.length, 1);
  const d = call(); await d.talkAbout(); await d.say('Asha Rao', 'Claude, go ahead.', 700); d.seat.spoke({ id: d.did('say')[0].id, what: 'nomic' }); assert.match(d.did('chat')[0].text, /delivery fee is above eight[\s\S]*“deliver up to eight/);
});
test('no microphone for a surprise question: the whole answer goes into the chat', async () => {
  let go; const c = call(); c.talk.ask = async (p, on) => { on('The header is shared by all pages. '); await new Promise((r) => { go = r; }); on('So it changes everywhere.'); };
  c.seat.words({ key: 'q', speaker: 'Ravi', text: 'Claude, is the header the same on every page?' }); c.seat.due.at = 0; const t = c.seat.tick(); await new Promise((r) => setTimeout(r, 5)); c.seat.spoke({ id: c.did('say')[0].id, what: 'nomic' }); go(); await t;
  assert.equal(c.did('chat')[0].text, 'The header is shared by all pages. So it changes everywhere.');
});
test('the plan’s limit runs out: it keeps listening, says so once when asked', async () => {
  const limit = Object.assign(new Error('limit'), { kind: 'limit' });
  const c = call({ view: limit, answer: limit }); await c.talkAbout(); assert.equal(c.did('raise').length, 0); assert.match(c.seat.note, /limit/); const n = c.seen.length;
  await c.talkAbout(); assert.equal(c.seen.length, n, 'it doesn’t keep trying'); await c.say('Ravi', 'Claude, which page is it?', 2000); assert.match(spoken(c), /can’t answer that right now/);
  await c.speaks(); await c.say('Ravi', 'Claude, which page is it?', 2000); assert.equal(c.did('say').length, 1);
});
test('the call ends with its hand up, or while it speaks', async () => {
  const c = call(); await c.talkAbout(); c.seat.end(); assert.equal(c.seat.unsaid[0].why, 'the call ended'); await c.wait(3000); c.seat.words({ key: 'z', speaker: 'Asha Rao', text: 'Claude, go ahead.' }); await c.wait(2000); assert.equal(c.did('say').length, 0);
  const d = call(); await d.talkAbout(); await d.say('Asha Rao', 'Claude, go ahead.', 700); d.seat.end(); d.seat.spoke({ id: 'V1', what: 'stopped' }); assert.equal(d.talk.closed, true);
});
test('captions that come late or are rewritten don’t make it speak twice', async () => {
  const c = call(); await c.talkAbout(); const w = (t) => c.seat.words({ key: 'r', speaker: 'Asha Rao', text: t });
  w('ok cloud go'); await c.wait(250); w('OK, Claude, go ahead.'); await c.wait(900); w('OK, Claude. Go ahead.'); await c.wait(900); assert.equal(c.did('say').length, 1);
});
test('at most a few hands in a call, and small talk costs nothing', async () => {
  let n = 0; const c = call({ rules: { apart: 1000, up: 2000 }, view: () => ({ ...VIEW, topic: ['fee', 'colour', 'phone', 'form', 'logo', 'menu'][n], say: `This one is about something quite different, point ${['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'][n++]} here.` }) });
  for (let i = 0; i < 6; i++) await c.talkAbout(); assert.equal(c.did('raise').length, 3); assert.ok(c.seen.length <= 4);
  const d = call(); for (const s of [...OTHER.slice(4), ...OTHER.slice(4)]) await d.say('Ravi', s, 9000); assert.equal(d.seen.length, 0);
});
test('a view that stands on nothing, gives something away or claims to be human is kept to itself', async () => {
  for (const bad of [{ quote: 'nobody ever said this' }, { kind: 'clash_code', file: 'src/a.ts', line_text: 'x' }, { say: 'As a human I would rather keep the delivery distance short, honestly speaking.' }, { say: 'The api_key is in the settings file, so anyone can use it for this.' }, { kind: 'clash_older', older: 'E1' }, { say: 'Yes.' }]) { const c = call({ view: { ...VIEW, ...bad }, open: false }); await c.talkAbout(); assert.equal(c.did('raise').length, 0, JSON.stringify(bad)); }
});
test('with outsiders possible it gets no code and no older decisions', async () => {
  const older = [{ id: 'E1', title: 'delivery page', status: 'finalized', change: 'Secret older plan', meeting: 'M', date: '2026-12-01' }];
  const c = call({ older }); await c.talkAbout(); assert.doesNotMatch(c.seen[0], /Secret older plan/); await c.say('Ravi', 'Claude, what about the delivery distance page?', 1500); assert.doesNotMatch(c.talk.asked[0], /Secret older/);
  const d = call({ older, open: true }); await d.talkAbout(); assert.match(d.seen[0], /Secret older plan/);
});
test('asked something else while its hand is up: it answers, knows its point, and keeps the hand', async () => {
  const c = call(); await c.talkAbout(); await c.say('Ravi', 'Claude, which file has the header?', 2000);
  assert.match(c.talk.asked[0], /delivery fee is above eight/); await c.speaks(); assert.ok(c.seat.pending); assert.equal(c.did('lower').length, 0);
});
test('no voice on this computer: the answer goes into the chat', async () => {
  const c = call({ speak: async () => { throw new Error('no voice'); } }); await c.say('Ravi', 'Claude, is the header the same on every page?', 2500);
  assert.equal(c.did('say').length, 0); assert.equal(c.did('chat')[0].text, 'The header is shared by all five pages. So it changes everywhere.'); assert.equal(c.seat.saying, null);
});
test('a slow answer: says that it’s looking, and a very slow one comes in the chat', async () => {
  const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  const c = call({ rules: { check: 20, late: 60 } }); let go; c.talk.ask = async (p, on) => { await new Promise((r) => { go = r; }); on('The header is shared by all pages. '); };
  c.seat.words({ key: 'q', speaker: 'Ravi', text: 'Claude, is the header the same on every page?' }); c.seat.due.at = 0; const t = c.seat.tick(); await nap(40);
  assert.equal(spoken(c), 'Let me check.'); await nap(60); assert.equal(c.did('say').at(-1).more, false); c.seat.spoke({ id: c.did('say')[0].id, what: 'ended' }); go(); await t;
  assert.equal(c.did('chat')[0].text, 'The header is shared by all pages.'); assert.equal(c.seat.saying, null);
});
test('the browser never answers: it doesn’t stay stuck', async () => {
  const c = call(); await c.talkAbout(); await c.say('Asha Rao', 'Claude, go ahead.', 700); await c.wait(15000); assert.equal(c.seat.saying, null);
  await c.say('Ravi', 'Claude, which file has the header?', 2000); assert.equal(c.did('say').length > 1, true);
});
test('a person who repeats its words later is heard as that person', async () => {
  const c = call(); await c.talkAbout(); await c.say('Asha Rao', 'Claude, go ahead.', 700); await c.speaks(); await c.wait(6000);
  await c.say('Ravi', 'Right, nobody has said what the delivery fee is above eight kilometres, so it is forty rupees', 500); assert.ok(!c.seat.lines.at(-1).echo);
});
test('somebody who came late isn’t told what was said before', async () => {
  const c = call(); await c.say('Asha Rao', 'Priya’s contract ends in March, we shouldn’t tell her yet.', 90000); c.seat.setPeople(['Asha Rao', 'Ravi', 'Priya']); await c.say('Priya', 'Claude, what did they say about me?', 2000);
  assert.doesNotMatch(c.talk.asked[0], /contract ends in March/);
});
test('a name this team’s calls never had: no code from then on', () => {
  const c = call({ open: true, known: ['Asha Rao', 'Ravi'] }); assert.equal(c.seat.open, true); c.seat.setPeople(['Asha Rao', 'Ravi', 'Client Person']); assert.equal(c.seat.open, false); assert.match(c.seat.note, /Client Person is new/);
});
test('nothing that looks like a key is said, and the chat gets the place, not the line of code', async () => {
  const c = call({ answer: ['The key is sk-abcdef1234567890abcd. ', 'It is in the settings.'] }); await c.say('Ravi', 'Claude, which key does the page use?', 2500); assert.doesNotMatch(spoken(c), /sk-/);
  const site = { files: new Map([['src/a.js', { name: 'src/a.js', lines: ['const FEE = secretPlan(8);'], test: false }]]), routes: [], all: new Set() };
  const d = call({ open: true, site, view: { ...VIEW, kind: 'clash_code', file: 'src/a.js', line_text: 'const FEE = secretPlan(8);' } }); await d.talkAbout(); await d.say('Asha Rao', 'Claude, go ahead.', 700); await d.speaks(); assert.match(d.did('chat')[0].text, /^src\/a\.js, line 1$/);
});
// 252 sentences, each with what it should do with its hand up and with its hand down:
// g and q speak, a either of them, w wait, n nothing. Played word by word, as captions grow.
const plays = async (text, hand, name = 'Nova', people = ['Asha Rao', 'Ravi', 'Meera Iyer', 'Nikhil']) => {
  let now = 1.7e12; let got = 0;
  const seat = new Seat({ name: name + ' (AI)', now: () => now, send() {}, talk: { ask: async () => {}, hush() {}, close() {} }, speak: async (t) => Buffer.from(t), think: async () => ({ raise: false }) });
  seat.invited = async () => { got++; };
  seat.setPeople([...people, name + ' (AI)']);
  if (hand) seat.pending = { up: true, say: 'x', about: [], key: ['zz'], t: now, related: now, near: 0, from: 0, sound: Buffer.from('x') };
  const w = text.split(' ');
  for (let i = 1; i <= w.length; i++) { const x = w.slice(0, i).join(' '); seat.words({ key: 'k', speaker: 'Asha Rao', text: i < w.length ? x.replace(/[,.?!]$/, '') : x }); for (let t = 0; t < 350; t += 50) { now += 50; await seat.tick(); } }
  for (let t = 0; t < 3000; t += 50) { now += 50; await seat.tick(); }
  return got > 0;
};
test('252 sentences heard word by word: it hardly ever speaks unasked, and rarely misses an invitation', async (t) => {
  const { readFileSync } = await import('node:fs');
  const n = { quiet: 0, spoke: 0, asked: 0, missed: 0 };
  for (const l of readFileSync(new URL('./said-to-nova.txt', import.meta.url), 'utf8').split('\n').filter(Boolean)) {
    const [text, up, down] = l.split('|').map((x) => x.trim());
    for (const [hand, want] of [[true, up], [false, down]]) { const spoke = await plays(text, hand); if ('gqa'.includes(want)) { n.asked++; if (!spoke) n.missed++; } else { n.quiet++; if (spoke) n.spoke++; } }
  }
  t.diagnostic(JSON.stringify(n));
  assert.ok(n.spoke <= 4 && n.missed <= 5, JSON.stringify(n));
});
test('201 more, with other names and in Hindi letters', async (t) => {
  const { readFileSync } = await import('node:fs');
  const n = { quiet: 0, spoke: 0, asked: 0, missed: 0 };
  for (const l of readFileSync(new URL('./said-to-others.txt', import.meta.url), 'utf8').split('\n').filter(Boolean)) {
    const [name, text, up, down] = l.split('|').map((x) => x.trim());
    for (const [hand, want] of [[true, up], [false, down]]) { if (want === 'a') continue; const spoke = await plays(text, hand, name, ['Priyanka Das', 'Sameer', 'Fatima Shaikh', 'Lukas']); if ('gq'.includes(want)) { n.asked++; if (!spoke) n.missed++; } else { n.quiet++; if (spoke) n.spoke++; } }
  }
  t.diagnostic(JSON.stringify(n));
  assert.ok(n.spoke <= 5 && n.missed <= 1, JSON.stringify(n));
});
test('somebody new comes: a point about the code is dropped, and what was said before stays before', async () => {
  const site = { files: new Map([['src/a.js', { name: 'src/a.js', lines: ['const FEE = plan(8);'], test: false }]]), routes: [], all: new Set() };
  const c = call({ open: true, known: ['Asha Rao', 'Ravi', 'Priya'], site, view: { ...VIEW, kind: 'clash_code', file: 'src/a.js', line_text: 'const FEE = plan(8);' } });
  c.talk.fresh = () => { c.fresh = (c.fresh || 0) + 1; };
  await c.talkAbout(); assert.equal(c.did('raise').length, 1);
  await c.say('Customer Kapoor', 'Hello everybody, I am here now.', 500); // only the captions show them
  assert.equal(c.seat.open, false); assert.ok(c.did('lower').length);
  await c.say('Customer Kapoor', 'Claude, what did you want to say?', 1500);
  assert.doesNotMatch(spoken(c), /delivery fee/); assert.doesNotMatch(c.talk.asked.join('\n'), /src\/a\.js|above eight kilometres/);
});
test('whoever comes late isn’t told what was said before, in the team’s own calls too', async () => {
  const c = call({ open: true, known: ['Asha Rao', 'Ravi', 'Priya'] });
  let fresh = 0; c.talk.fresh = () => { fresh++; };
  await c.say('Asha Rao', 'Priya’s contract ends in March, we shouldn’t tell her yet.');
  await c.say('Ravi', 'Claude, is the header the same on every page?'); await c.speaks(); await c.wait(90000);
  c.seat.setPeople(['Asha Rao', 'Ravi', 'Priya']);
  await c.say('Priya', 'Claude, what did they say about me?');
  assert.ok(fresh >= 1); assert.doesNotMatch(c.talk.asked.at(-1), /contract ends/);
});
test('the thanks after an invitation don’t cut it off, and later thanks do', async () => {
  const c = call(); await c.talkAbout();
  c.seat.words({ key: 'g', speaker: 'Asha Rao', text: 'Claude, go ahead.' }); await c.wait(750); const id = c.did('say')[0].id; c.seat.spoke({ id, what: 'started' });
  c.seat.words({ key: 'g', speaker: 'Asha Rao', text: 'Claude, go ahead. Thanks.' }); await c.wait(500); assert.equal(c.did('hush').length, 0);
  await c.wait(3000); c.seat.words({ key: 'g', speaker: 'Asha Rao', text: 'Claude, go ahead. Thanks. Okay thanks.' }); await c.wait(500); assert.equal(c.did('hush').length, 1);
});
test('a very long turn, a new page and a new start: only new words count', async () => {
  const c = call();
  const long = 'We talk about the page. '.repeat(90);
  c.seat.words({ key: 'k', speaker: 'Asha Rao', text: long.slice(-1500), from: long.length - 1500 });
  const more = long + 'Claude, which file has the header?';
  c.seat.words({ key: 'k', speaker: 'Asha Rao', text: more.slice(-1500), from: more.length - 1500 }); await c.wait(1500);
  assert.equal(c.talk.asked.length, 1); await c.speaks();
  // The app was started again: an invitation from before isn't heard a second time.
  const d = call(); d.seat.words({ key: 'k', speaker: 'Asha Rao', text: 'Claude, which file has the header? Fine.', from: 0, had: 34 }); await d.wait(1500); assert.equal(d.talk.asked.length, 0);
});
test('sentences about keys and long file paths may be said, a key may not', async () => {
  const c = call({ answer: ['The API key setting is in src/components/settings/ApiKeyFormField.tsx. ', 'The key is 9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e. '] });
  await c.say('Ravi', 'Claude, where is the API key setting?', 2500); assert.match(spoken(c), /ApiKeyFormField/); assert.doesNotMatch(spoken(c), /9f8a7b/);
});
test('after a break the old question isn’t answered again, however the rest arrives', async () => {
  const d = call(); const q = 'Claude, which file has the header?';
  for (const x of [q + ' Fine.', q + ' Fine. And then', q + ' Fine. And then we eat.']) { d.seat.words({ key: 'k', speaker: 'Asha Rao', text: x, from: 0, had: q.length }); await d.wait(800); }
  assert.equal(d.talk.asked.length, 0);
});
test('somebody comes while its hand is up: the point is kept for later, not said to them', async () => {
  const c = call({ open: true, known: ['Asha Rao', 'Ravi', 'Priya'] }); await c.wait(61000); await c.talkAbout(); assert.equal(c.did('raise').length, 1);
  c.seat.setPeople(['Asha Rao', 'Ravi', 'Priya']); await c.say('Ravi', 'Claude, go ahead.', 1500);
  assert.doesNotMatch(spoken(c), /delivery fee/); assert.match(c.seat.unsaid[0].why, /somebody new/); assert.doesNotMatch(c.talk.asked.join(), /above eight/);
});
test('a customer comes after four minutes: nothing from before is said aloud, by its own view or on a colleague’s question', async () => {
  for (const o of [{ open: false }, { open: true, known: ['Asha Rao', 'Ravi'] }]) {
    const seen = []; const view = { raise: true, kind: 'missing', topic: 'release date', say: 'You said the release slips to March, so the customer page needs a date first.', sure: true, line: '', quote: 'the release slips to March', pending: 'none' };
    const c = call({ ...o, view }); c.seat.think = async (p) => { seen.push(p); return c.late ? view : { raise: false }; };
    c.seat.setPeople(['Asha Rao', 'Ravi']); await c.say('Asha Rao', 'Between us, the release slips to March, don’t tell them yet.'); await c.wait(230000);
    c.late = true; c.seat.setPeople(['Asha Rao', 'Ravi', 'Mr Kapoor']);
    for (const t of ['Hello, good to see you.', 'Let us start with the customer page.', 'The headline should be shorter.', 'And the button should be green.', 'Can the page show the prices too?', 'Good, prices on the page then.', 'We add the menu next.']) await c.say('Mr Kapoor', t, 9000);
    await c.wait(60000); assert.ok(seen.length); assert.ok(!seen.some((p) => /slips to March/.test(p)));
    await c.say('Ravi', 'Claude, what do we still need for the customer page?', 1500); assert.doesNotMatch(c.talk.asked.at(-1), /slips to March/); assert.match(c.talk.asked.at(-1), /not everybody was here yet/); await c.speaks();
    await c.say('Ravi', 'Claude, go ahead.', 1500); assert.doesNotMatch(spoken(c) + JSON.stringify(c.did('chat')), /slips to March/);
  }
});
test('a picture that’s gone for a moment isn’t somebody leaving', async () => {
  const c = call({ open: true, known: ['Asha Rao', 'Ravi', 'Priya'] }); c.seat.setPeople(['Asha Rao', 'Ravi', 'Priya']); await c.wait(61000); await c.talkAbout(); assert.equal(c.did('raise').length, 1);
  c.seat.setPeople(['Asha Rao', 'Priya']); await c.wait(3000); c.seat.setPeople(['Asha Rao', 'Ravi', 'Priya']); await c.wait(500); assert.equal(c.did('lower').length, 0); assert.ok(c.seat.pending);
});
test('"when Ravi is done" waits, and a "hold on" that is over doesn’t', async () => {
  for (const s of ['When Ravi is done, Nova, you can go ahead.', 'Once Ravi is finished, Nova can speak.', 'Nova, when I’m done you can go ahead.', 'As soon as I finish, Nova can go ahead.', 'Nova abhi mat bolo.', 'Claude or Nova, which one is cheaper?']) assert.equal(await plays(s, true), false, s);
  for (const s of ['Hold on. Nova, go ahead.', 'Sorry for the wait, Nova, go ahead.', 'Okay everybody quiet for a second. Nova, go ahead.', 'Nova, we have a minute, go ahead.', 'Now that Ravi is done, Nova, go ahead.', 'When you’re ready, Nova, go ahead.', 'I’d like to hear what Nova thinks.', 'Right, over to you then, Nova.', 'Nova, we’re all ears.']) assert.equal(await plays(s, true), true, s);
});
test('a big call: who only comes into the picture was here all along, and a real newcomer still counts', async () => {
  const team = ['Asha Rao', 'Ravi', 'Meera', 'Omar', 'Lena', 'Tara', 'Sam', 'Priya'];
  const c = call({ open: true, known: team }); c.seat.setPeople(team.slice(0, 3), 9); await c.wait(61000); await c.talkAbout(); assert.equal(c.did('raise').length, 1);
  c.seat.setPeople(['Asha Rao', 'Priya', 'Sam'], 9); await c.wait(500); assert.equal(c.did('lower').length, 0, 'the hand stays up');
  await c.say('Priya', 'Claude, what did we say about the delivery?', 1500); assert.match(c.talk.asked.at(-1), /eight kilometres/); await c.speaks();
  // Now the number goes up: somebody came, though there is no picture of them.
  c.seat.setPeople(['Asha Rao', 'Priya', 'Sam'], 10); await c.wait(500); assert.equal(c.did('lower').length, 1);
  const d = call({ open: false }); d.seat.setPeople(team.slice(0, 3), 5); await d.say('Asha Rao', 'The release slips to March.'); await d.wait(90000);
  d.seat.setPeople(['Asha Rao', 'Mr Kapoor'], 5); await d.wait(1000); d.seat.setPeople(['Asha Rao', 'Mr Kapoor'], 6); await d.say('Ravi', 'Claude, what is open?', 1500); assert.doesNotMatch(d.talk.asked.at(-1), /slips to March/, 'the picture came just before the number');
});
