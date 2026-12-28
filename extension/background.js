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

const does = {
  begin: async ({ meeting }) => done((await store('meetings', 'readwrite')).put(meeting)),
  put: async ({ id, entry }) => {
    // A chat message read again after a reload keeps the time it was first seen.
    if (entry.kind === 'chat' && (await done((await store('entries')).get([id, entry.id])))) return;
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
    await Promise.all(all.filter((e) => e.speaker === name && e.kind !== 'screen').map((e) => done(s.delete([id, e.id]))));
  },
  end: async ({ id, facts }) => {
    const m = await done((await store('meetings')).get(id));
    if (!m) return;
    await done((await store('meetings', 'readwrite')).put({ ...m, ...facts }));
    await chrome.tabs.create({ url: chrome.runtime.getURL(`meetings.html?id=${encodeURIComponent(id)}&save=1`) });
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

// One at a time, so a late write can't undo a "leave this person out".
let line = Promise.resolve();
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !Object.hasOwn(does, m.do)) return;
  line = line.then(() => does[m.do](m)).then((value) => reply({ value }), (e) => reply({ error: String(e && e.message ? e.message : e) }));
  return true;
});

chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: chrome.runtime.getURL('meetings.html') }));
