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

// A four-hour call on a pretend clock, with a caption list that Meet keeps short.
test('four hours of talk: nothing lost, nothing twice, and it stays quick', async () => {
  let now = Date.UTC(2026, 11, 28, 9);
  const rows = [];
  const kept = new Map();
  const people = new Set(['a']);
  let told = 0;
  const page = { meeting: () => ({ code: 'abc-defg-hij', title: 'Long one' }), captions: () => ({ found: true, rows: rows.map((r) => ({ ...r })) }), chat: () => ({ open: true, messages: [] }), people: () => new Set(people), sharedScreen: () => null, selfName: () => 'Jay', openChat: async () => {}, sendChat: async () => { told++; return true; } };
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
  assert.ok(longest < 60, `one look took ${longest} ms`);
  console.log(`# ${got.length} turns in four hours, the slowest look took ${longest.toFixed(1)} ms`);
});
