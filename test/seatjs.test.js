// The seat's own script in a made-up Meet page with a made-up clock.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { CaptionTracker } = require('../extension/lib/captions.js');
const src = fs.readFileSync(path.join(__dirname, '../extension/seat/seat.js'), 'utf8');

function world({ answers = true, people = ['me', 'asha'] } = {}) {
  let now = 1e12; const timers = []; const out = []; const ports = []; const ev = {};
  const w = { inCall: true, people, mic: false, out, ports, rec: { state: 'idle', omit: new Set(), untold: () => w.untold || new Set(), seen: { chat: true }, start: async () => { w.rec.state = 'on'; }, finish: async () => { w.rec.state = 'idle'; out.push({ finished: true }); } } };
  const page = { meeting: () => ({ code: 'abc-defg-hij' }), inCall: () => w.inCall, liveDevices: () => [], selfName: () => 'Nova (AI)', people: () => new Set(w.people), names: () => ['Asha'], handUp: () => false, hand: () => true, captions: () => ({ rows: w.rows || [] }), chat: () => ({ messages: w.msgs || [] }), turnCaptionsOn() {}, sendChat: async () => true, mic: async (on) => { w.mic = on; return true; }, micOn: () => w.mic, lobby: () => ({}), leaveCall() { w.inCall = false; out.push({ left: true }); }, cancelAsk() {} };
  const g = {
    MT: { page, captions: { CaptionTracker } }, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o.detail; } }, MutationObserver: class { observe() {} },
    document: { documentElement: {}, addEventListener: (k, f) => (ev[k] = f), dispatchEvent: (e) => { const m = JSON.parse(e.detail); if (e.type === 'mt-seat-in' && answers && m.do === 'say') ev['mt-seat-out']({ detail: JSON.stringify({ id: m.id, what: 'got' }) }); } },
    chrome: { runtime: { connect: () => { const p = { postMessage: (m) => out.push(m), onMessage: { addListener: (f) => (p.m = f) }, onDisconnect: { addListener: (f) => (p.gone = f) } }; ports.push(p); return p; } } },
    setInterval: (f, ms) => timers.push({ f, ms, next: now + ms }), setTimeout: (f, ms) => timers.push({ f, ms: 0, next: now + ms }), Date: class extends Date { static now() { return now; } },
  };
  g.globalThis = g; vm.createContext(g); vm.runInContext(src, g);
  g.MT.seat({ recorder: w.rec, panel: { seat() {}, draw() {} } });
  w.plan = (n = 0) => { ports[n].m({ live: true }); ports[n].m({ plan: { join: true, name: 'S', notice: 'hi' } }); };
  w.go = async (ms) => { for (const e = now + ms; now < e;) { now += 100; for (const t of [...timers]) if (t.next <= now) { if (t.ms) t.next = now + t.ms; else timers.splice(timers.indexOf(t), 1); t.f(); } for (let i = 0; i < 6; i++) await null; } };
  w.said = (k) => out.filter((x) => x[k] !== undefined).map((x) => x[k]);
  return w;
}
test('after a break it says that it’s in the call already', async () => {
  const w = world(); w.plan(); await w.go(6000); assert.deepEqual(w.said('status'), ['joined', 'listening']);
  w.ports[0].gone(); await w.go(3000); const h = w.said('hello').at(-1); assert.deepEqual([h.on, h.name], [true, 'Nova (AI)']);
});
test('the part inside the page is missing: the microphone closes and the app is told', async () => {
  const w = world({ answers: false }); w.plan(); await w.go(6000);
  w.ports[0].m({ order: { do: 'say', id: 'V1', clips: ['x'], more: false } }); await w.go(4000);
  assert.equal(w.mic, false); assert.equal(w.said('spoke').at(-1).what, 'nomic');
});
test('first in the room it waits a quarter of an hour, and three minutes once people have left', async () => {
  const w = world({ people: ['me'] }); w.plan(); await w.go(600000); assert.ok(!w.said('left').length); await w.go(360000); assert.ok(w.said('left').length); assert.equal(w.said('status').at(-1), 'never-came');
  const v = world(); v.plan(); await v.go(8000); v.people = ['me']; await v.go(120000); assert.ok(!v.said('left').length); await v.go(80000); assert.equal(v.said('status').at(-1), 'empty');
});
test('a dropped connection of a few seconds isn’t the end, and the end closes the record', async () => {
  const w = world(); w.plan(); await w.go(8000); w.inCall = false; await w.go(10000); w.inCall = true; await w.go(5000); assert.ok(!w.said('status').includes('gone'));
  w.inCall = false; await w.go(23000); assert.equal(w.said('status').at(-1), 'gone'); assert.equal(w.said('finished').length, 1);
});
test('captions drawn again don’t repeat an old invitation, and a reload starts after what’s on the page', async () => {
  const w = world(); w.plan(); w.rows = [{ key: 1, speaker: 'Asha', text: 'Before anybody was told.' }]; await w.go(6000);
  w.rows = [{ key: 1, speaker: 'Asha', text: 'Before anybody was told.' }, { key: 2, speaker: 'Ravi', text: 'Nova, go ahead please now.' }]; await w.go(600);
  w.rows = [{ key: 11, speaker: 'Asha', text: 'Before anybody was told.' }, { key: 12, speaker: 'Ravi', text: 'Nova, go ahead please now.' }]; await w.go(600);
  assert.deepEqual(w.said('words').flat().map((x) => x.text), ['Nova, go ahead please now.']);
});
test('what was said and typed during a pause, before a reload or by somebody left out never reaches the app', async () => {
  const w = world(); w.plan(); await w.go(6000);
  w.rec.state = 'paused'; w.rows = [{ key: 2, speaker: 'Asha', text: 'Nova, this is private.' }]; w.msgs = [{ id: 'm1', speaker: 'Asha', text: 'private too' }]; await w.go(1000);
  w.rec.state = 'on'; await w.go(1000); assert.deepEqual(w.said('words'), []);
  w.rec.omit.add('Ravi'); w.msgs = [...w.msgs, { id: 'm2', speaker: 'Ravi', text: 'leave me out' }, { id: 'm3', speaker: 'Asha', text: 'an old question', printed: 1e12 - 1200000 }]; await w.go(1000); assert.deepEqual(w.said('words'), []);
  w.msgs = [...w.msgs, { id: 'm4', speaker: 'Asha', text: 'a new one' }]; await w.go(1000); assert.deepEqual(w.said('words').flat().map((x) => x.text), ['a new one']);
});
test('somebody who hasn’t been told yet isn’t listened to', async () => {
  const w = world(); w.plan(); await w.go(6000); w.untold = new Set(['Kapoor']);
  w.rows = [{ key: 5, speaker: 'Kapoor', text: 'Nova, who else is here?' }]; w.msgs = [{ id: 'u1', speaker: 'Kapoor', text: 'hello all' }]; await w.go(1000); assert.deepEqual(w.said('words'), []);
  w.untold = null; w.rows = [{ key: 5, speaker: 'Kapoor', text: 'Nova, who else is here? I like the page.' }]; await w.go(1000); assert.deepEqual(w.said('words').flat().map((x) => x.text), ['I like the page.']);
});
