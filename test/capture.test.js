const test = require('node:test');
const assert = require('node:assert');
const { CaptionTracker, stitch } = require('../extension/lib/captions.js');
const { ScreenWatcher, sign, W, H } = require('../extension/lib/screens.js');
require('../extension/lib/recorder.js');
const { MT } = globalThis;

const say = (tr, key, speaker, text, t) => tr.update([{ key, speaker, text }], t);

test('a turn that grows and is corrected stays one turn', () => {
  const tr = new CaptionTracker();
  say(tr, 1, 'Asha', 'make the prize', 0);
  say(tr, 1, 'Asha', 'make the price four', 500);
  const [b] = say(tr, 1, 'Asha', 'make the price 499.', 1000);
  assert.equal(b.text, 'make the price 499.');
  assert.equal(tr.count, 1);
});
test('Meet dropping the start of a long turn loses nothing', () => {
  const first = 'First we talk about the home page and then we talk about the price of the box';
  const { text } = stitch(first, first.slice(30) + ' and the delivery area too', 0);
  assert.equal(text, first + ' and the delivery area too');
});
test('dropping the start twice still loses nothing', () => {
  const words = Array.from({ length: 80 }, (_, i) => 'word' + i).join(' ');
  let kept = { text: words.slice(0, 200), offset: 0 };
  kept = stitch(kept.text, words.slice(60, 300), kept.offset);
  kept = stitch(kept.text, words.slice(180, 420), kept.offset);
  assert.equal(kept.text, words.slice(0, 420));
});
test('a redraw of the caption list makes no copies, a real repeat does', () => {
  const tr = new CaptionTracker();
  say(tr, 1, 'Ravi', 'I agree with the new price', 0);
  assert.equal(say(tr, 2, 'Ravi', 'I agree with the new price', 900).length, 0);
  say(tr, 3, 'Asha', 'yes', 2000);
  say(tr, 4, 'Asha', 'yes', 9000);
  assert.equal(tr.count, 3);
});
test('two people with the same words are two turns', () => {
  const tr = new CaptionTracker();
  tr.update([{ key: 1, speaker: 'A', text: 'sounds good to me' }, { key: 2, speaker: 'B', text: 'sounds good to me' }], 0);
  assert.equal(tr.count, 2);
});
test('skipped words stay out, also after a redraw', () => {
  const tr = new CaptionTracker();
  tr.skip([{ key: 1, speaker: 'A', text: 'this is private talk' }]);
  assert.equal(say(tr, 1, 'A', 'this is private talk', 0).length, 0);
  assert.equal(say(tr, 2, 'A', 'this is private talk', 100).length, 0);
  assert.equal(say(tr, 2, 'A', 'this is private talk and this is not', 200)[0].text, 'and this is not');
});

function frame(paint) {
  const px = new Uint8ClampedArray(W * H * 4).fill(255);
  const rect = (x, y, w, h, [r, g, b]) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) px.set([r, g, b, 255], (j * W + i) * 4); };
  paint(rect);
  return sign(px);
}
const button = (c, extra) => frame((r) => { r(20, 20, 200, 8, [30, 30, 30]); r(20, 100, 60, 18, c); if (extra) extra(r); });
const settle = (w, f, t) => [0, 1000, 2000, 3000].map((d) => w.look(f, t + d)).find(Boolean) || null;

test('screens: colour of one button counts, a pointer does not, going back is recognised', () => {
  const w = new ScreenWatcher();
  const blue = button([34, 85, 204]);
  const green = button([26, 127, 90]);
  assert.equal(settle(w, blue, 0).id, 'p1');
  assert.equal(settle(w, button([34, 85, 204], (r) => r(200, 60, 4, 6, [0, 0, 0])), 5000), null);
  assert.equal(settle(w, green, 10000).id, 'p2');
  assert.deepEqual(settle(w, blue, 20000), { id: 'p1', back: true });
});
test('screens: a playing video does not flood the record', () => {
  const w = new ScreenWatcher();
  let n = 0;
  for (let s = 0; s < 120; s++) if (w.look(frame((r) => r((s * 37) % 200, (s * 13) % 100, 80, 60, [s * 2, 90, 200 - s])), s * 1000)) n++;
  assert.ok(n >= 3 && n <= 8, String(n));
});

test('a new turn never replaces or swallows an earlier one', () => {
  const tr = new CaptionTracker();
  tr.update([{ key: 1, speaker: 'Asha', text: 'I think we should raise the price to 279' }], 0);
  tr.update([{ key: 1, speaker: 'Asha', text: 'I think we should raise the price to 279' }, { key: 2, speaker: 'Asha', text: 'I think we should' }], 20000);
  const [b] = tr.update([{ key: 1, speaker: 'Asha', text: 'I think we should raise the price to 279' }, { key: 2, speaker: 'Asha', text: 'I think we should make the button green' }], 21000);
  assert.equal(tr.count, 2); assert.equal(b.text, 'I think we should make the button green');
  tr.update([{ key: 3, speaker: 'Ravi', text: 'Yes, let us do that.' }], 30000); tr.update([], 40000); tr.update([{ key: 4, speaker: 'Ravi', text: 'Yes, let us do that.' }], 90000);
  assert.equal(tr.count, 4);
});
test('words that were showing at the start don’t block later ones', () => {
  const tr = new CaptionTracker(); const old = [{ key: 1, speaker: 'Asha', text: 'Yes.' }, { key: 2, speaker: 'Ravi', text: 'I think we can start with the page' }];
  tr.skip(old, 0); assert.equal(tr.update(old, 500).length, 0);
  assert.equal(tr.update([...old.slice(1), { key: 3, speaker: 'Ravi', text: 'I agree, 279 it is.' }], 60000).length, 1);
  assert.equal(tr.update([{ key: 3, speaker: 'Ravi', text: 'I agree, 279 it is.' }, { key: 4, speaker: 'Asha', text: 'Yes.' }], 600000).length, 1);
  // The whole list drawn again: the skipped line stays out.
  const t2 = new CaptionTracker(); t2.skip(old, 0); t2.update(old, 500); assert.equal(t2.update(old.map((r) => ({ ...r, key: 'n' + r.key })), 90000).length, 0);
});
test('Meet drops the start and corrects the first word at once', () => {
  const kept = 'So the first thing is that the price goes to 279 on every page and also in the footer';
  assert.equal(stitch(kept, 'A price goes to 279 on every page and also in the footer of the site', 0).text, 'So the first thing is that A price goes to 279 on every page and also in the footer of the site');
  const twice = 'The price goes up in March for everyone. The price goes to 299 in April for the new ones';
  assert.equal(stitch(twice, 'The price goes to 299 in April for the new ones only', 0).text, twice + ' only');
});
test('a row that is given to somebody else is a new turn', () => {
  const tr = new CaptionTracker(); say(tr, 1, 'Asha', 'Let us take it off.', 0); say(tr, 1, 'Ravi', 'No, keep it.', 3000);
  assert.equal(tr.count, 2);
});
test('screens: one changed digit counts once it stays, a resting pointer doesn’t', () => {
  const w = new ScreenWatcher(); const page = (rect) => { rect(40, 40, 200, 12, [20, 20, 20]); };
  assert.ok(w.look(frame(page), 0)); let hit = null;
  for (let t = 1000; t <= 14000; t += 1000) hit = w.look(frame((r) => { page(r); r(300, 100, 5, 9, [20, 20, 20]); }), t) || hit;
  assert.ok(hit, 'the digit');
  const v = new ScreenWatcher(); const at = (x) => frame((r) => { page(r); r(x, 200, 5, 9, [0, 0, 0]); }); assert.ok(v.look(at(100), 0)); let n = 0;
  for (let t = 1000; t <= 20000; t += 1000) if (v.look(at(400), t)) n++;
  assert.equal(n, 0, 'the pointer');
});
test('“pause notes” in the ways people type it', () => {
  for (const s of ['pause notes', '“pause notes”', 'Pls pause notes', 'can you pause the notes?', 'please stop recording', 'notes band karo', 'Stop taking notes']) assert.ok(MT.PAUSE.test(s), s);
  for (const s of ['don’t stop notes', 'we paused the notes page', 'I will send notes', 'stop at the note on page 2']) assert.ok(!MT.PAUSE.test(s), s);
});

// A four-hour call on a pretend clock, with a caption list that Meet keeps short.
test('four hours of talk: nothing lost, nothing twice, and it stays quick', async () => {
  let now = Date.UTC(2026, 11, 28, 9);
  const rows = [];
  const kept = new Map();
  const people = new Set(['a']);
  let told = 0;
  const page = { meeting: () => ({ code: 'abc-defg-hij', title: 'Long one' }), captions: () => ({ found: true, rows: rows.map((r) => ({ ...r })) }), chat: () => ({ open: true, messages: [] }), people: () => new Set(people), names: () => [...people], sharedScreen: () => null, selfName: () => 'Jay', openChat: async () => {}, sendChat: async () => { told++; return true; } };
  const r = new MT.Recorder({ page, screens: MT.screens, now: () => now, store: { begin: async () => {}, put: (id, e) => kept.set(e.id, e), told: () => {}, end: async () => {}, active: () => {} } });
  await r.start({ how: 'chat', text: 'notice' }, 'Jay');
  r.timers.forEach(clearInterval);
  const want = [];
  const words = 'we should move the price up and keep the old button until the shop opens again after the holidays then'.split(' ');
  let turn = null;
  let longest = 0;
  for (let tick = 0; tick < 4 * 3600 * 2; tick++) {
    now += 500;
    if (!turn || turn.left === 0) { turn = { key: 'k' + tick, speaker: ['Asha', 'Ravi', 'Meera'][tick % 3], left: 4 + (tick % 9), text: `Turn ${want.length}:` }; rows.push({ el: turn, key: turn.key, speaker: turn.speaker, text: turn.text }); want.push(turn); if (rows.length > 25) rows.shift(); }
    turn.text += ' ' + words[(tick * 7) % words.length] + ' ' + words[tick % words.length]; turn.left--;
    rows[rows.length - 1].text = turn.text;
    if (tick === 9000) people.add('late');
    const t0 = performance.now(); r.readWords(); longest = Math.max(longest, performance.now() - t0);
    if (tick % 10 === 0) await r.lateComers();
  }
  await r.finish();
  const got = [...kept.values()].filter((e) => e.kind === 'speech');
  assert.equal(got.length, want.length);
  assert.deepEqual(got.map((e) => e.text), want.map((w) => w.text));
  assert.equal(told, 1);
  assert.ok(longest < 250, `one look took ${longest} ms`);
  console.log(`# ${got.length} turns in four hours, the slowest look took ${longest.toFixed(1)} ms`);
});
test('a turn that runs on through the notice is kept from there, though Meet shows only its end', () => {
  const words = Array.from({ length: 400 }, (_, i) => `word${i}`); const shown = (n) => words.slice(Math.max(0, n - 60), n).join(' ');
  const t = new CaptionTracker(); const kept = new Map();
  t.skip([{ key: 1, speaker: 'Asha', text: shown(150) }], 0);
  for (let n = 151; n <= 400; n++) for (const b of t.update([{ key: 1, speaker: 'Asha', text: shown(n) }], (n - 150) * 350)) kept.set(b.id, b.text);
  assert.equal([...kept.values()].join(' '), words.slice(150).join(' '));
});
test('a skipped row that now belongs to somebody else is kept', () => {
  const t = new CaptionTracker(); t.skip([{ key: 1, speaker: 'Asha', text: 'Something long that was said before anybody was told about the notes.' }], 0);
  assert.deepEqual(t.update([{ key: 1, speaker: 'Ravi', text: 'Change the price.' }], 1000).map((b) => [b.speaker, b.text]), [['Ravi', 'Change the price.']]);
});
test('a short yes isn’t taken for one from before the notice', () => {
  const t = new CaptionTracker(); t.skip([{ key: 1, speaker: 'Ravi', text: 'Yes.' }], 0);
  t.update([{ key: 3, speaker: 'Asha', text: 'Shall we make the button green?' }], 60000);
  assert.ok(t.update([{ key: 4, speaker: 'Asha', text: 'Shall we make the button green?' }, { key: 5, speaker: 'Ravi', text: 'Yes.' }], 62000).some((b) => b.text === 'Yes.'));
});

// People who come during the call, on a pretend clock. count: whether Meet says how many are here.
function room({ count } = {}) {
  let now = Date.UTC(2026, 11, 29, 9);
  const w = { rows: [], chat: [], names: ['Asha'], total: 2, notices: [], kept: new Map() };
  const page = { meeting: () => ({ code: 'abc-defg-hij', title: 'T' }), captions: () => ({ found: true, rows: w.rows.map((r) => ({ ...r })) }), chat: () => ({ open: true, messages: w.chat }), people: () => new Set(w.names), names: () => [...w.names], total: () => (count ? w.total : null), sharedScreen: () => null, selfName: () => 'Jay', openChat: async () => true, sendChat: async () => { if (w.deaf) return false; w.notices.push(Math.round((now - w.t0) / 1000)); return true; } };
  const r = (w.r = new MT.Recorder({ page, screens: MT.screens, now: () => now, store: { begin: async () => {}, put: (id, e) => w.kept.set(e.id, e), told: () => {}, end: async () => {}, active: () => {} } }));
  w.start = async () => { w.t0 = now; await r.start({ how: 'chat', text: 'notice' }, 'Jay'); r.timers.forEach(clearInterval); };
  w.go = async (s) => { for (let i = 1; i <= s * 2; i++) { now += 500; r.readWords(); if (i % 4 === 0) await r.lateComers(); } };
  w.said = () => [...w.kept.values()].filter((e) => e.text && e.kind !== 'event').map((e) => e.text);
  return w;
}
test('whoever comes later is told before a word of theirs is kept', async () => {
  const w = room(); await w.start(); await w.go(10);
  w.names.push('Ravi'); await w.go(1); w.rows.push({ key: 1, speaker: 'Ravi', text: 'Between us, I look for another job.' }); w.chat.push({ id: 'm1', speaker: 'Ravi', text: 'secret link' }); await w.go(1);
  assert.deepEqual(w.said(), []); await w.go(8); assert.equal(w.notices.length, 1); assert.ok(w.notices[0] <= 16, String(w.notices));
  w.rows[0].text += ' The button should be green.'; await w.go(2); assert.deepEqual(w.said(), ['The button should be green.']);
  // Someone who can't be told isn't recorded, and the notes pause.
  w.deaf = true; w.names.push('Meera'); w.rows.push({ key: 2, speaker: 'Meera', text: 'Nobody told me about this.' }); await w.go(60);
  assert.equal(w.r.state, 'paused'); assert.deepEqual(w.said(), ['The button should be green.']);
});
test('ten people come one after another: a few notices, not ten', async () => {
  const w = room(); await w.start(); await w.go(5);
  for (let i = 0; i < 10; i++) { w.names.push('Person ' + i); await w.go(6); } await w.go(40); assert.ok(w.notices.length <= 3, String(w.notices));
});
test('a big call: somebody who only comes into the picture was here all along', async () => {
  const w = room({ count: true }); w.total = 30; await w.start(); await w.go(20);
  w.names = ['Asha', 'Ravi']; w.rows.push({ key: 1, speaker: 'Ravi', text: 'Let us move the login button.' }); await w.go(40); assert.equal(w.notices.length, 0); assert.deepEqual(w.said(), ['Let us move the login button.']);
  w.total = 31; w.names = ['Asha', 'Meera']; await w.go(1); w.rows.push({ key: 2, speaker: 'Meera', text: 'Am I late?' }); await w.go(10); assert.equal(w.notices.length, 1); assert.deepEqual(w.said(), ['Let us move the login button.']);
});
test('drawn again at the moment a line is corrected: still one turn', () => {
  const t = new CaptionTracker(); t.update([{ key: 1, speaker: 'Asha', text: 'We talk about the shop.' }, { key: 2, speaker: 'Ravi', text: 'The delivery page should show four' }], 0);
  t.update([{ key: 11, speaker: 'Asha', text: 'We talk about the shop.' }, { key: 12, speaker: 'Ravi', text: 'The delivery page should show 499 rupees.' }], 500); assert.equal(t.count, 2);
});
test('a big call: a newcomer without a picture, or whose picture comes before the number, is told first', async () => {
  const w = room({ count: true }); w.total = 8; w.names = ['Asha', 'Ravi']; await w.start(); await w.go(20);
  w.total = 9; await w.go(1); w.rows.push({ key: 1, speaker: 'Kapoor', text: 'Nobody told me.' }); await w.go(8); assert.equal(w.notices.length, 1); assert.deepEqual(w.said(), []);
  w.rows[0].text += ' Make it green.'; await w.go(2); assert.deepEqual(w.said(), ['Make it green.']);
  w.names = ['Asha', 'Meera']; await w.go(3); w.total = 10; w.rows.push({ key: 2, speaker: 'Meera', text: 'Hello from me.' }); await w.go(40); assert.equal(w.notices.length, 2); assert.deepEqual(w.said(), ['Make it green.']);
});
