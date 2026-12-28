const main = document.getElementById('main');
const ask = (m) => chrome.runtime.sendMessage(m).then((r) => { if (r.error) throw new Error(r.error); return r.value; });
const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props || {}); n.append(...kids.filter(Boolean)); return n; };
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600); return (h ? h + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') : Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0'); };
const nameOf = (m) => m.title || 'Meeting ' + (m.code || '');
const day = (m) => new Date(m.startedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

async function load(id) {
  // Read here and not through a message, which may carry 64 MB at most.
  const db = await new Promise((ok, no) => { const r = indexedDB.open('meet-teammate', 1); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onupgradeneeded = () => { r.transaction.abort(); }; });
  const get = (name, how) => new Promise((ok, no) => { const r = how(db.transaction(name).objectStore(name)); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const all = (s) => s.getAll(IDBKeyRange.bound([id, ''], [id, '\uffff']));
  const [meeting, entries, pictures] = [await get('meetings', (s) => s.get(id)), await get('entries', all), await get('pictures', all)];
  db.close();
  if (!meeting) return null;
  const strip = ({ meeting: _, ...e }) => e;
  return {
    format: 'meet-teammate/1',
    ...meeting,
    entries: entries.map(strip).sort((a, b) => a.t - b.t),
    pictures: Object.fromEntries(pictures.map((p) => [p.id, { w: p.w, h: p.h, data: p.data }])),
  };
}

function save(m) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: 'application/json' }));
  const safe = nameOf(m).replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'Meeting';
  const a = el('a', { href: url, download: `${m.startedAt.slice(0, 10)} ${safe}.meeting.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function one(id, autosave) {
  const m = await load(id);
  if (!m) return list();
  document.title = nameOf(m);
  const lines = m.entries.map((e) => {
    const body = el('div');
    if (e.kind === 'event') body.append(el('i', { textContent: e.text }));
    else if (e.kind === 'screen') {
      body.append(el('b', { textContent: e.speaker || 'Shared screen' }), ' ', el('i', { textContent: e.back ? 'went back to an earlier screen' : 'shared this screen' }));
      if (m.pictures[e.image]) body.append(el('img', { src: m.pictures[e.image].data, alt: 'Shared screen at ' + clock(e.t), loading: 'lazy' }));
    } else body.append(el('b', { textContent: e.speaker }), ' ', e.kind === 'chat' ? el('i', { textContent: 'in chat ' }) : e.kind === 'note' ? el('i', { textContent: 'added after the call ' }) : '', e.text);
    return el('div', { className: 'line' }, el('time', { textContent: (e.approx ? '~' : '') + clock(e.t) }), body);
  });
  const note = el('textarea', { placeholder: 'Paste chat or anything the notes missed' });
  main.replaceChildren(
    el('button', { className: 'link', textContent: 'All meetings', onclick: () => { history.replaceState(null, '', 'meetings.html'); list(); } }),
    el('h1', { textContent: nameOf(m), style: 'margin-top:14px' }),
    el('p', { textContent: autosave ? 'The meeting file is in your Downloads folder. Open Meet Teammate on this computer and it will be on the list there.' : `${day(m)}. ${(m.people || [...new Set(m.entries.map((e) => e.speaker).filter(Boolean))]).join(', ')}${m.endedAt ? '' : ' This one wasn’t finished in Meet. Everything up to the last second is here.'}` }),
    el('div', { className: 'acts' }, el('button', { className: 'main', textContent: autosave ? 'Save the file again' : 'Save file', onclick: () => save(m) }), el('button', { textContent: 'Delete meeting', onclick: async (e) => { if (e.target.dataset.sure) { await ask({ do: 'remove', id }); history.replaceState(null, '', 'meetings.html'); list(); } else { e.target.dataset.sure = 1; e.target.textContent = 'Delete for good?'; } } })),
    ...lines,
    el('div', { style: 'margin-top:32px' }, note, el('div', { className: 'acts', style: 'margin:10px 0' }, el('button', { textContent: 'Add to the notes', onclick: async () => { const text = note.value.trim(); if (!text) return; const t = m.entries.length ? m.entries[m.entries.length - 1].t + 1 : 0; await ask({ do: 'put', id, entry: { id: 'n' + Date.now(), kind: 'note', t, speaker: m.selfName || 'You', text } }); one(id, false); } })))
  );
  if (autosave) { history.replaceState(null, '', 'meetings.html?id=' + encodeURIComponent(id)); save(m); }
}

async function list() {
  document.title = 'Meet Teammate';
  const all = await ask({ do: 'list' });
  main.replaceChildren(...[
    el('h1', { textContent: 'Your meetings' }),
    el('p', { textContent: all.length ? 'Saved in this browser only.' : 'None yet. In a Google Meet call, press “Tell everyone and start” in the small panel at the bottom left.' }),
    all.length > 0 && el('ul', {}, ...all.map((m) => el('li', { className: 'm' }, el('button', { onclick: () => { history.pushState(null, '', '?id=' + encodeURIComponent(m.id)); one(m.id); } }, el('b', { textContent: nameOf(m) }), el('span', { textContent: day(m) }))))),
  ].filter(Boolean));
  await chairs();
}

// Only for the Chrome profile that belongs to the teammate itself.
async function chairs() {
  const p = await ask({ do: 'pairing' });
  const code = el('input', { type: 'text', placeholder: 'Pairing code from the app' });
  const say = el('p', { textContent: '' });
  const tryIt = async () => { try { const r = await ask({ do: 'pair', code: code.value }); await list(); return r; } catch (e) { say.textContent = e.message; } };
  main.append(el('h2', { textContent: 'The teammate’s own seat', style: 'margin-top:48px;font-size:19px' }), ...(p
    ? [el('p', { textContent: p.ok ? 'This Chrome profile is the teammate’s. The app opens it for the meetings you saved.' : 'This profile is paired, but the app isn’t running on this computer.' }), el('div', { className: 'acts' }, el('button', { textContent: 'End the pairing', onclick: async () => { await ask({ do: 'unpair' }); list(); } }))]
    : [el('p', { textContent: 'Only for a second Chrome profile, signed in to the teammate’s own Google account. In your own profile, leave this empty.' }), code, el('div', { className: 'acts', style: 'margin:10px 0' }, el('button', { textContent: 'Pair with the app', onclick: tryIt })), say]));
}

const q = new URLSearchParams(location.search);
addEventListener('popstate', () => location.reload());
q.get('id') ? one(q.get('id'), q.get('save') === '1') : list();
