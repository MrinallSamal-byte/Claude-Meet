// Keeps meetings in the extension's own storage, where the Meet page can't read them.
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('meet-teammate', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('meetings', { keyPath: 'id' });
    r.result.createObjectStore('entries', { keyPath: ['meeting', 'id'] });
    r.result.createObjectStore('pictures', { keyPath: ['meeting', 'id'] });
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
let db;
const store = async (name, mode) => { db = db || (await open()); return db.transaction(name, mode).objectStore(name); };
const done = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const range = (id) => IDBKeyRange.bound([id, ''], [id, '\uffff']);

const whole = async (id) => {
  const { meeting, entries, pictures } = await does.read({ id });
  return { format: 'meet-teammate/1', ...meeting, entries: entries.map(({ meeting: _, ...e }) => e).sort((a, b) => a.t - b.t), pictures: Object.fromEntries(pictures.map((p) => [p.id, { w: p.w, h: p.h, data: p.data }])) };
};

const does = {
  begin: async ({ meeting }) => done((await store('meetings', 'readwrite')).put(meeting)),
  put: async ({ id, entry }) => {
    // A chat message read again after a reload keeps the time it was first seen, and an
    // edited one keeps its place.
    const old = entry.kind === 'chat' && (await done((await store('entries')).get([id, entry.id])));
    if (old && old.text === entry.text) return;
    if (old) entry = { ...old, text: entry.text, links: entry.links, edited: true };
    await done((await store('entries', 'readwrite')).put({ meeting: id, ...entry }));
  },
  picture: async ({ id, name, picture }) => done((await store('pictures', 'readwrite')).put({ meeting: id, id: name, ...picture })),
  told: async ({ id, t }) => {
    const m = await done((await store('meetings')).get(id));
    if (!m) return;
    m.notice.repeats.push(t);
    await done((await store('meetings', 'readwrite')).put(m));
  },
  // Removes what one person said and typed, for good.
  forget: async ({ id, name }) => {
    const all = await done((await store('entries')).getAll(range(id)));
    const s = await store('entries', 'readwrite');
    const theirs = all.filter((e) => e.speaker === name);
    await Promise.all(theirs.map((e) => done(s.delete([id, e.id]))));
    const kept = new Set(all.filter((e) => e.speaker !== name && e.image).map((e) => e.image));
    const p = await store('pictures', 'readwrite');
    await Promise.all(theirs.filter((e) => e.image && !kept.has(e.image)).map((e) => done(p.delete([id, e.image]))));
  },
  // Takes out everything from a moment on.
  cut: async ({ id, from }) => {
    const all = await done((await store('entries')).getAll(range(id)));
    const s = await store('entries', 'readwrite');
    await Promise.all(all.filter((e) => e.kind !== 'event' && (e.tEnd || e.t) >= from).map((e) => done(s.delete([id, e.id]))));
  },
  // The tab says it's alive. When it stops saying so, the meeting is closed and saved.
  beat: async () => { if (chrome.alarms) await chrome.alarms.create('close', { delayInMinutes: 4 }); },
  close: async () => {
    const { active } = await chrome.storage.local.get('active');
    if (!active || Date.now() - active.at < 170000) return;
    await chrome.storage.local.remove('active');
    await does.end({ id: active.id, facts: { endedAt: new Date(active.at).toISOString(), people: active.names || [], leftOut: (active.omit || []).length, ...(active.seat ? { seat: true } : {}) } });
  },
  end: async ({ id, facts }) => {
    const m = await done((await store('meetings')).get(id));
    if (!m) return;
    await done((await store('meetings', 'readwrite')).put({ ...m, ...facts }));
    // The app on this computer takes the meeting itself. Without it, the file goes to Downloads.
    if (facts && facts.seat) try { await app('meeting', await whole(id), 60000); return; } catch {}
    try { await chrome.tabs.create({ url: chrome.runtime.getURL(`meetings.html?id=${encodeURIComponent(id)}&save=1`) }); } catch (e) { console.warn('The page with the meeting couldn’t be opened:', e.message); }
  },
  list: async () => (await done((await store('meetings')).getAll())).sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)),
  read: async ({ id }) => ({
    meeting: await done((await store('meetings')).get(id)),
    entries: await done((await store('entries')).getAll(range(id))),
    pictures: await done((await store('pictures')).getAll(range(id))),
  }),
  remove: async ({ id }) => {
    await done((await store('meetings', 'readwrite')).delete(id));
    await done((await store('entries', 'readwrite')).delete(range(id)));
    await done((await store('pictures', 'readwrite')).delete(range(id)));
  },
};

if (chrome.alarms) chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'close') line = line.then(() => does.close()).catch(() => {}); });

// One at a time, so a late write can't undo a "leave this person out".
let line = Promise.resolve();
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !Object.hasOwn(does, m.do)) return;
  line = line.then(() => does[m.do](m)).then((value) => reply({ value }), (e) => reply({ error: String(e && e.message ? e.message : e) }));
  return true;
});

// ---- the teammate's own seat -------------------------------------------------------------
// Only in a Chrome profile that the person paired with the app on this computer. The only
// address used is this computer itself.
const paired = async () => (await chrome.storage.local.get('pair')).pair || null;
const app = async (path, body, wait = 8000) => {
  const p = await paired();
  if (!p) throw new Error('not paired');
  const r = await fetch(`http://127.0.0.1:${p.port}/seat/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-teammate-seat': p.key }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(wait) });
  if (!r.ok) throw new Error(r.status === 401 ? 'wrong code' : 'app ' + r.status);
  return r.json();
};
async function voicePage() {
  const on = !!(await paired());
  const have = (await chrome.scripting.getRegisteredContentScripts({ ids: ['voice'] })).length > 0;
  if (on && !have) await chrome.scripting.registerContentScripts([{ id: 'voice', matches: ['https://meet.google.com/*'], js: ['seat/page.js'], runAt: 'document_start', world: 'MAIN' }]);
  if (!on && have) await chrome.scripting.unregisterContentScripts({ ids: ['voice'] });
}
Object.assign(does, {
  pair: async ({ code }) => {
    const m = /^\s*(\d{4,5})-([a-f0-9]{32})\s*$/.exec(code || '');
    if (!m) throw new Error('This isn’t a pairing code. Copy it from the app’s settings, under “Joining calls by itself”.');
    await chrome.storage.local.set({ pair: { port: +m[1], key: m[2] } });
    try { const r = await app('hello', { pairing: true }); await voicePage(); return r; } catch (e) { console.warn('pairing:', e.message); await chrome.storage.local.remove('pair'); throw new Error(e.message === 'wrong code' ? 'The app doesn’t know this code. Copy the new one.' : 'The app isn’t running on this computer. Start it and try again.'); }
  },
  unpair: async () => { await chrome.storage.local.remove('pair'); await voicePage(); },
  pairing: async () => { const p = await paired(); if (!p) return null; try { return { ok: true, ...(await app('hello', { pairing: true })) }; } catch { return { ok: false }; } },
});
chrome.runtime.onInstalled.addListener(voicePage);
chrome.runtime.onStartup.addListener(voicePage);

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'seat' || !port.sender || port.sender.id !== chrome.runtime.id) return;
  const tab = port.sender.tab && port.sender.tab.id;
  let open = true; let was = null; let hello = null; let seat = null;
  let queue = Promise.resolve();
  const tell = (m) => { try { open && port.postMessage(m); } catch {} };
  const state = (on) => { if (on !== was) { was = on; tell({ live: on }); } };
  const push = (body) => (queue = queue.then(() => (seat ? app('events', { seat, ...body }).then(() => state(true)) : null)).catch(() => state(false)));
  async function loop() {
    while (open) {
      try {
        if (!seat) { const r = await app('hello', { ...hello, tab: tab ?? null }); seat = r.seat; state(true); tell({ plan: r.plan }); if (r.plan && r.plan.join && tab) chrome.tabs.update(tab, { muted: true }).catch(() => {}); }
        const r = await app('orders', { seat }, 28000);
        state(true);
        for (const order of r.orders || []) tell({ order });
        if (r.again) seat = null; // the app was started anew
      } catch (e) { if (e.message === 'not paired') return; if (/^app 4|wrong/.test(e.message)) seat = null; if (e.name !== 'TimeoutError') { state(false); await new Promise((r) => setTimeout(r, 3000)); } }
    }
  }
  port.onMessage.addListener((m) => { if (m.hello) { hello = m.hello; loop(); } else { if (m.status) hello = { ...hello, on: m.status === 'listening', name: m.name || hello.name }; push(m); } });
  port.onDisconnect.addListener(() => { if (seat) app('events', { seat, status: 'tab-closed' }).catch(() => {}); open = false; });
});

chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: chrome.runtime.getURL('meetings.html') }));
