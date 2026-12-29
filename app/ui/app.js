let key = location.hash.slice(1) || sessionStorage.getItem('key') || '';
if (location.hash) history.replaceState(null, '', location.pathname);
if (/^t[a-f0-9]{32}$/.test(key)) key = await fetch('/ticket', { method: 'POST', body: key }).then((r) => r.json()).then((v) => v.key || '', () => '');
sessionStorage.setItem('key', key);
addEventListener('hashchange', () => { if (location.hash.length > 1) location.reload(); });
const main = document.getElementById('main');
const live = document.getElementById('live');

async function api(path, body) {
  const r = await fetch('/api/' + path, { method: body ? 'POST' : 'GET', headers: { 'x-teammate': key }, body: body && JSON.stringify(body) }).catch(() => { throw new Error('The app isn’t running any more. Start it again on this computer.'); });
  if (/^(picture|shot)\//.test(path)) return r.ok ? r.blob() : null;
  const v = await r.json();
  if (!r.ok) throw Object.assign(new Error(v.error || 'Something went wrong.'), { status: r.status });
  return v;
}
const el = (tag, props, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) if (v !== undefined && v !== null) k in n && k !== 'list' ? (n[k] = v) : n.setAttribute(k, v);
  n.append(...kids.flat(4).filter((k) => k !== null && k !== undefined && k !== false && k !== ''));
  return n;
};
const text = (tag, cls, t) => el(tag, { className: cls, textContent: t });
const soft = (t) => text('p', 'soft', t);
const day = (iso) => { const d = new Date(iso); return iso && !isNaN(d) ? d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''; };
const many = (n, one, more) => `${n} ${n === 1 ? one : more || one + 's'}`;
const count = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' million' : n >= 1e4 ? Math.round(n / 1000) + ',000' : n.toLocaleString('en'));
const save = async (blob, name) => { const u = URL.createObjectURL(blob); el('a', { href: u, download: name }).click(); setTimeout(() => URL.revokeObjectURL(u), 9e4); };
const copy = (label, value) => el('button', { textContent: label, onclick: (e) => { const b = e.currentTarget; navigator.clipboard.writeText(typeof value === 'function' ? value() : value).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = label; }, 2000); }); } });
const fileName = (t) => t.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Meeting';

let state = null;
let view = 'home'; // home, meeting, settings, seat, telegram
let here = null; // meeting id
let problem = '';
let project = null;
let editing = null; // a saved meeting being edited
const opened = new Set();

// Runs something, shows what went wrong, and draws again.
let held = null; // where the keyboard was before the pressed button was switched off
const go = (fn) => async (e) => { const b = e && e.currentTarget; if (b && b === document.activeElement) held = spot(b); if (b && 'disabled' in b) b.disabled = true; try { problem = ''; await fn(e); } catch (x) { problem = x.message; await draw(); } finally { if (b && b.isConnected) b.disabled = false; } };
const button = (label, fn, props = {}) => el('button', { textContent: label, ...props, onclick: go(fn) });
const link = (label, fn) => button(label, fn, { className: 'link' });
const show = (v, id) => async () => { view = v; if (id !== undefined) here = id; editing = null; scrollTo(0, 0); await draw(); main.focus({ preventScroll: true }); };
// Drawing again keeps the keyboard where it was.
const nameOf = (n) => n.getAttribute('aria-label') || n.textContent || n.placeholder;
const spot = (a) => [a.tagName, nameOf(a), a.closest('.row')?.querySelector('b')?.textContent];
// Words somebody is still typing stay when the page draws itself again.
let auto = false;
const typed = () => [...main.querySelectorAll('input:not([type=checkbox]):not([type=file]),textarea')].filter((n) => n.value !== n.defaultValue).map((n) => [n.getAttribute('aria-label') || n.closest('label')?.textContent || n.placeholder, n.value]);
function page(...kids) {
  const a = main.contains(document.activeElement) && document.activeElement !== main ? document.activeElement : null;
  const was = a ? spot(a) : document.activeElement === document.body || document.activeElement === main ? held : null;
  held = null;
  const kept = auto ? typed() : [];
  auto = false;
  main.replaceChildren(...kids.flat(4).filter(Boolean));
  for (const [k, v] of kept) { const n = [...main.querySelectorAll('input,textarea')].find((x) => (x.getAttribute('aria-label') || x.closest('label')?.textContent || x.placeholder) === k); if (n) { n.value = v; for (let p = n.parentElement; p && p !== main; p = p.parentElement) p.classList.remove('hide'); } }
  if (!was) return;
  const same = [...main.querySelectorAll(was[0])].filter((n) => nameOf(n) === was[1]);
  // Never onto another button: a press of Space meant for scrolling would choose an answer.
  const row = was[2] && [...main.querySelectorAll('.row')].find((x) => x.querySelector('b')?.textContent === was[2]);
  if (row) row.tabIndex = -1;
  const n = same.find((x) => x.closest('.row')?.querySelector('b')?.textContent === was[2]) || row || main;
  n.focus({ preventScroll: true });
}
const input = (label, props) => el('label', { className: 'field' }, el('span', { textContent: label }), el(props.rows ? 'textarea' : 'input', { type: props.rows ? undefined : 'text', ...props }));
// One line that opens when it's needed. What's inside is made only then.
function more(id, title, fill) {
  const d = el('details', { className: 'more', open: opened.has(id) }, el('summary', { textContent: title }));
  const put = () => { if (d.open && !d.dataset.full) { d.dataset.full = 1; d.append(el('div', {}, fill())); } };
  d.ontoggle = () => { d.open ? opened.add(id) : opened.delete(id); put(); };
  put();
  return d;
}
const engine = (id) => (state.engines.find((e) => e.id === id) || {}).name || 'your AI program';
const isReady = () => state.demo || (state.git !== false && state.engines.some((e) => e.installed && e.signedIn !== false && !e.risk));

// Only what the AI program itself said about the plan's limit.
function limitNote() {
  const out = [];
  for (const id of new Set(Object.values(state.use).filter(Boolean))) {
    const l = (state.limits || {})[id];
    if (!l || (l.resets && l.resets < Date.now()) || (!l.resets && Date.now() - l.at > 5 * 36e5)) continue;
    const when = l.resets ? ` It resets ${new Date(l.resets).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.` : '';
    if (l.status === 'rejected') out.push(`${engine(id)} reached your plan’s limit.${when}`);
    else if (l.status === 'allowed_warning' || l.share >= 0.8) out.push(`${engine(id)} is close to your plan’s limit${l.share ? ` (${Math.round(l.share * 100)}% used)` : ''}, so the next step may stop halfway. Finished work is kept.${when}`);
  }
  return out.length ? text('div', 'note', out.join(' ')) : null;
}

// ---- first page -----------------------------------------------------------------------

const STAGE = { new: 'Not sorted yet', sorted: 'Sorted', running: 'Working', paused: 'Paused', built: 'Built', done: '' };
const stageOf = (m) => (m.stage === 'done' && m.summary ? (m.summary.open ? many(m.summary.open, 'question') + ' for you' : m.summary.merged ? 'Merged' : m.summary.built ? 'Ready to review' : 'Nothing built') : STAGE[m.stage]);

function home() {
  const fresh = state.downloads;
  if ((!isReady() && !state.meetings.length) || view === 'ai') return firstAI();
  if (!state.demo && !state.settings.helper && !state.meetings.length && !fresh.length) return firstHelper();
  const take = async (file) => { if (!file) return; const { id } = await api('upload', { name: file.name, text: await file.text() }); await show('meeting', id)(); };
  const pick = el('input', { type: 'file', accept: '.json,.txt,.md', className: 'hide', onchange: go((e) => take(e.target.files[0])) });
  main.ondragover = (e) => e.preventDefault();
  main.ondrop = go((e) => { e.preventDefault(); return take(e.dataTransfer.files[0]); });
  const now = state.hub && state.hub.now;
  const some = state.meetings.length + fresh.length > 0;
  page(
    el('h1', { textContent: some ? 'Your meetings' : 'No meetings yet' }),
    !some && soft('In your next Google Meet call, press “Tell everyone and start” in the small panel. After you press Stop, the meeting shows up here.'),
    problem && text('div', 'note', problem),
    !isReady() && el('div', { className: 'note' }, 'No AI program is ready, so nothing new can be sorted or built. ', link('Connect one', show('ai'))),
    now && el('div', { className: 'note plain now' }, el('span', {}, `${now.status === 'listening' ? (now.speaking ? 'Speaking in' : now.hand ? 'Its hand is up in' : 'Listening in') : now.status === 'asking' ? 'Waiting to be let in to' : 'Joining'} ${now.name}.${now.note ? ' ' + now.note : ''}`), button('Leave the call', async () => { await api('leavecall', {}); await draw(); })),
    state.meetings.length > 0 && asking(),
    some && el('div', { className: 'rows' },
      fresh.map((d) => el('button', { className: 'meeting', onclick: go(async () => show('meeting', (await api('open', { file: d.file })).id)()) }, el('b', { textContent: d.name }), text('span', 'tag', 'In your Downloads'))),
      state.meetings.map((m) => el('button', { className: 'meeting', onclick: go(show('meeting', m.id)) }, el('b', { textContent: m.title }), text('span', 'tag', [stageOf(m), day(m.startedAt)].filter(Boolean).join(', '))))),
    el('p', { className: 'soft', style: 'margin-top:18px' }, link('Open a meeting file', () => pick.click()), pick, !some && [' or ', example()]));
}

// A finished sample, in a window of its own. Nothing is sent anywhere.
const example = () => link('look at a sample', async () => { const w = window.open('', '_blank'); const { url } = await api('example', {}); if (w) w.location = url; else location.href = url; });

function asking() {
  const last = state.job && state.job.done && state.job.step === 'ask' ? state.job : null;
  const field = el('input', { type: 'text', placeholder: 'Ask your meetings: what did we decide about the price?', 'aria-label': 'Ask your meetings', value: (last && last.answer && last.answer.question) || '' });
  const send = go(async () => { if (field.value.trim()) { await api('ask', { question: field.value }); await draw(); } });
  field.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(e); });
  const a = last && last.answer;
  return [el('div', { className: 'side', style: 'margin-top:22px' }, field, el('button', { textContent: 'Ask', onclick: send })),
    last && last.error && last.error.kind !== 'stopped' && text('div', 'note', last.error.message),
    a && el('div', { style: 'margin-top:18px' }, el('p', { textContent: a.answer, style: 'white-space:pre-line' }), a.quotes.map(said), a.replaced.length > 0 && more('replaced', 'What this replaced', () => a.replaced.map(said)), a.partly && soft('There’s too much to read at once, so only the parts near your question were used.'))];
}
const said = (q) => el('blockquote', {}, el('time', { textContent: q.at }), ' ', text('b', '', q.speaker), ` “${q.quote}” `, link(`${q.title}${day(q.startedAt) ? ', ' + day(q.startedAt) : ''}`, show('meeting', q.meeting)));

// ---- setting up, one step at a time ----------------------------------------------------

function firstAI() {
  const both = state.engines;
  page(
    state.meetings.length ? link('All meetings', show('home')) : text('p', 'soft', 'Step 1 of 2'),
    el('h1', { textContent: 'Connect an AI program' }),
    soft('Meet Teammate works with your own Claude or Google plan. One is enough. It never sees your sign-in.'),
    problem && text('div', 'note', problem),
    el('div', { className: 'rows' }, state.git === false && el('div', { className: 'row' }, el('div', { className: 'top' }, text('b', '', 'Git'), text('span', 'tag', 'Not installed')), el('p', { className: 'soft' }, 'It keeps your changes on a branch of their own. Install it from ', el('a', { href: 'https://git-scm.com/downloads', target: '_blank', rel: 'noreferrer', textContent: 'git-scm.com' }), '.')), both.map((e) => el('div', { className: 'row' }, el('div', { className: 'top' }, text('b', '', e.name), text('span', 'tag', e.risk ? 'Unsafe settings' : e.installed ? 'Not signed in' : 'Not installed')), el('p', { className: 'soft' }, e.risk ? e.risk + ' Change that first, or use the other one.' : e.installed ? e.signIn : ['Install it from ', el('a', { href: e.install, target: '_blank', rel: 'noreferrer', textContent: 'its own page' }), '. ', e.signIn])))),
    el('div', { className: 'acts' }, button('I’ve done that', async () => { await api('recheck', {}); state = await api('state'); if (!isReady()) problem = state.git === false ? 'Git isn’t installed yet.' : 'Neither program is ready yet.'; else if (view === 'ai') view = 'home'; await draw(); }, { className: 'main' }), !state.meetings.length && el('span', { className: 'soft' }, 'Or ', example(), ' first.')));
}

const helperSteps = () => el('ol', {}, el('li', {}, 'Open ', el('code', { textContent: 'chrome://extensions' }), ' in Chrome. ', copy('Copy', 'chrome://extensions')), el('li', { textContent: 'Switch on Developer mode, top right.' }), el('li', {}, 'Press Load unpacked and choose this folder:', el('div', { className: 'code' }, el('code', { textContent: state.extension }), copy('Copy', state.extension))));
function firstHelper() {
  page(
    text('p', 'soft', 'Step 2 of 2'),
    el('h1', { textContent: 'Add the helper to Chrome' }),
    soft('It shows a small panel in your Google Meet calls and saves what’s said.'),
    helperSteps(),
    el('div', { className: 'acts' }, button('It’s added', async () => { await api('settings', { helper: true }); await draw(); }, { className: 'main' })));
}

// ---- one meeting --------------------------------------------------------------------------

const quote = (q) => el('blockquote', {}, el('time', { textContent: q.at || '' }), ' ', text('b', '', q.speaker || ''), ` “${q.quote}”`);
function shot(m, id) { const img = el('img', { className: 'shot', alt: 'Shared screen ' + id }); api(`picture/${encodeURIComponent(m.id)}/${id}`).then((b) => { if (b) img.src = URL.createObjectURL(b); }); return img; }
function shotOf(m, name, k) { const img = el('img', { className: 'shot', alt: `The page ${k} the change` }); const a = el('a', { target: '_blank', title: 'Open full size' }, img); api(`shot/${encodeURIComponent(m.id)}/${name}`).then((b) => { if (b) a.href = img.src = URL.createObjectURL(b); }); return a; }
const quotesOf = (i) => { const seen = new Set(); return [...i.quotes, ...i.agreement].filter((q) => !seen.has(q.line + q.quote) && seen.add(q.line + q.quote)).sort((a, b) => a.t - b.t); };
// Everything behind one decision: what was said, what was shown, what it replaced.
const why = (m, i) => more('why' + i.id, 'What was said', () => [i.reason && soft(i.reason), quotesOf(i).map(quote), i.earlier.length > 0 && el('p', { className: 'soft', style: 'margin-top:10px' }, 'Earlier versions, not used: ', i.earlier.map((e, n) => [n ? ', ' : '', el('s', { textContent: e.value || e.quote })])), i.screens.map((s) => shot(m, s))]);
const before = (i) => i.before && soft(`${i.before.how === 'picks_up' ? 'Picked up from' : 'Goes against a decision from'} ${i.before.meeting}, ${i.before.date}: ${i.before.change || i.before.title}`);
const answer = (m, i, a) => async () => { await api('answer', { id: m.id, item: i.id, answer: a }); await draw(); };
// Every line the change touched, exactly as in the project.
const allLines = (t) => el('div', { className: 'code' }, el('code', { style: 'white-space:pre-wrap' }, t.split('\n').filter((l) => !/^(index |new file mode|deleted file mode|--- |\+\+\+ |@@ )/.test(l)).map((l) => (l.startsWith('diff --git') ? [text('b', '', l.replace(/^diff --git a\/.* b\//, '')), '\n'] : [text('span', l[0] === '+' ? 'ok' : l[0] === '-' ? 'look' : 'soft', l), '\n']))));
const act = (m, i, what, extra = {}) => async () => { await api(what, { id: m.id, item: i.id, ...extra }); await draw(); };

function place(m, i) {
  const w = i.where;
  if (!w) return null;
  if (w.already) return soft(`Already in the code: ${w.already.file}, line ${w.already.line}. Nothing will be changed.`);
  if (!w.places.length) return null;
  const p = w.places[0];
  const on = p.shows_on.length ? p.shows_on : w.pages;
  const box = el('input', { type: 'text', value: i.whereAnswer, placeholder: 'Say where it belongs instead', 'aria-label': 'Where ' + i.title + ' belongs' });
  box.addEventListener('change', go(async () => { await api('answer', { id: m.id, item: i.id, answer: { do: 'build', where: box.value.trim() } }); await draw(); }));
  return more('place' + i.id, `Where: ${p.file}${on.length ? `, on ${on.length > 3 ? on.length + ' pages' : on.join(', ')}` : ''}`, () => [el('div', { className: 'code' }, el('code', {}, text('span', 'soft', `Line ${p.line}`), el('br'), p.text)), soft([w.places.length > 1 ? `${many(w.places.length - 1, 'more line')} to change.` : '', w.how].filter(Boolean).join(' ')), w.elsewhere.length > 0 && soft(`The same words are also in ${w.elsewhere.map((e) => e.file).join(', ')}. Those stay as they are.`), el('div', { style: 'margin-top:10px' }, box)]);
}

const plainNo = (o) => /^(no|nope|none|leave it out)\W*$/i.test(o);
function openRow(m, i) {
  const a = m.answers[i.id];
  const isNo = (o) => o === i.none || (!i.side && plainNo(o));
  const isWhere = i.kind === 'where';
  const give = (t) => (i.kind === 'twice' ? { do: 'build', twice: true } : { do: 'build', reply: t });
  const field = el('input', { type: 'text', value: isWhere || !i.options.includes(i.given) ? i.given : '', placeholder: isWhere ? 'For example: the price on the menu page' : 'Say it in your own words', 'aria-label': 'Your answer for ' + i.title });
  field.addEventListener('change', go(async () => { if (field.value.trim()) { await api('answer', { id: m.id, item: i.id, answer: give(field.value.trim()) }); await draw(); } }));
  const head = i.question || i.change;
  const own = isWhere || !!field.value || opened.has('own' + i.id);
  const box = el('div', { className: own ? '' : 'hide', style: 'margin-top:10px' }, field);
  const options = [...i.options].sort((x, y) => (y === i.suggest) - (x === i.suggest));
  return el('div', { className: 'row' }, text('b', 'name', i.title), el('p', { textContent: head }), i.answer && i.kind !== 'question' && soft(`You decided: ${i.answer}`), before(i),
    (m.sorted.alone ? [] : i.holds.slice(0, 1)).map((x) => [soft(x.why), x.quote && quote(x)]),
    i.suggest && soft(`Suggested: ${i.suggest}.${i.suggestWhy ? ' ' + i.suggestWhy : ''}`),
    el('div', { className: 'opts' }, options.map((o) => button(o, answer(m, i, isNo(o) ? { do: 'skip' } : give(o)), { 'aria-pressed': String(!!a && i.given === o) })), !options.length && !isWhere && i.change && (i.ask ? button('Allow it', answer(m, i, { do: 'build', anyway: true })) : button(i.kind === 'question' ? 'Build it' : 'Try again', answer(m, i, i.kind === 'question' ? { do: 'build', text: '' } : { do: 'build', again: Date.now() }))), !options.some(isNo) && button('Leave it out', answer(m, i, { do: 'skip' })), i.kind !== 'twice' && !own && button('Something else', () => { opened.add('own' + i.id); box.classList.remove('hide'); field.focus(); })),
    i.kind !== 'twice' && box,
    i.will && soft(`${a && a.anyway && i.ask ? 'You allowed it. It’s built' : 'Your answer is used'} when you press the button below.`),
    i.kind === 'broke' && i.tail && more('tail' + i.id, 'What failed', () => el('div', { className: 'code' }, el('code', { textContent: i.tail.slice(-1500), style: 'white-space:pre-wrap' }))),
    i.lines && more('code' + i.id, 'The code', () => allLines(i.lines)),
    why(m, i));
}

const readyRow = (m, i) => el('div', { className: 'row pick' }, el('input', { type: 'checkbox', checked: i.kind !== 'off', 'aria-label': 'Build ' + i.title, onchange: go(answer(m, i, i.kind === 'off' ? null : { do: 'skip' })) }), el('div', {}, el('div', { className: 'top' }, text('b', 'name', i.title), i.answered && link('Change your answer', answer(m, i, null))), el('p', { className: i.kind === 'off' ? 'soft' : '', textContent: i.change }), i.answer && soft(`You decided: ${i.answer}`), before(i), i.on && soft(`Waits for your answer on ${i.on.join(' and ')}, because it builds on it.`), place(m, i), why(m, i)));
const leftRow = (m, i) => el('div', { className: 'row' }, el('div', { className: 'top' }, text('b', 'name', i.title), i.label === 'You left it out' ? link('Put it back', answer(m, i, null)) : i.undone ? link('Put it back', act(m, i, 'redo')) : ['deferred', 'rejected', 'brainstorm'].includes(i.status) ? el('span', { className: 'top' }, text('span', 'tag' + (i.ok === false ? ' look' : ''), i.label), link('Build it anyway', answer(m, i, { do: 'build', text: '' }))) : text('span', 'tag' + (i.ok === false ? ' look' : ''), i.label)), i.notes.map((n) => text('p', 'look', n)), why(m, i));

function builtRow(m, i) {
  const busy = state.job && !state.job.done && state.job.meeting === m.id;
  const pic = ((m.run && m.run.shots) || []).find((x) => x.items.includes(i.id));
  const field = el('input', { type: 'text', placeholder: 'What should be different? For example “a bit bigger”', 'aria-label': 'What should be different about ' + i.title });
  const send = go(async () => { if (field.value.trim()) { await api('adjust', { id: m.id, item: i.id, text: field.value.trim() }); opened.delete('adj' + i.id); await draw(); } });
  field.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(e); });
  const adj = el('div', { className: 'side' + (opened.has('adj' + i.id) ? '' : ' hide'), style: 'margin-top:10px' }, field, el('button', { textContent: 'Send', disabled: busy, onclick: send }));
  const over = m.run && m.run.merged && !m.run.merged.undone;
  return el('div', { className: 'row' }, el('div', { className: 'top' }, text('b', 'name', i.title), text('span', 'tag ' + (i.ok ? 'ok' : i.ok === false ? 'look' : ''), i.state === 'merged' ? 'Merged earlier' : i.state === 'already' ? 'Already there' : i.kept ? 'Kept' : i.ok ? 'AI checked' : i.ok === false ? 'Look at this' : 'Not checked')),
    el('p', { textContent: i.change }), i.answer && soft(`You decided: ${i.answer}`), i.state === 'already' ? soft(i.summary) : (i.affects || i.adjusts.length > 0) && soft([i.affects, i.adjusts.length ? `Adjusted: ${i.adjusts.join('. ')}.` : ''].filter(Boolean).join(' ')), i.notes.map((n) => text('p', 'look', n)),
    i.commit && !over && el('div', { className: 'opts' }, button(i.kept ? 'Kept' : 'Keep', act(m, i, 'keep', { yes: !i.kept }), { 'aria-pressed': String(i.kept), disabled: busy }), button('Undo', act(m, i, 'undo'), { disabled: busy }), button('Adjust', () => { adj.classList.toggle('hide'); opened.has('adj' + i.id) ? opened.delete('adj' + i.id) : opened.add('adj' + i.id); field.focus(); }, { disabled: busy })), i.commit && !over && adj,
    pic && more('pic' + i.id, 'Before and after', () => (pic.error ? soft(pic.error) : [pic.same && soft('The page looks the same in both pictures.'), el('div', { className: 'two' }, ['before', 'after'].map((k) => el('figure', {}, el('figcaption', { textContent: k === 'before' ? 'Before' : 'After' }), shotOf(m, pic[k], k))))])),
    i.commit && more('code' + i.id, 'The code', () => [soft(i.summary), i.lines && allLines(i.lines), soft(`Commit ${i.commit.slice(0, 7)}, ${i.files.join(', ')}${i.repaired ? '. Repaired once after a failed check' : ''}`)]),
    why(m, i));
}

function chooser(m, n, strong) {
  const known = state.settings.projects;
  const located = !!m.run || m.review.open.some((i) => i.where);
  const src = m.run || m.places;
  // Once something is built, the rest belongs in the same project.
  const fixed = !!m.run && !opened.has('folder');
  const field = el('input', { type: 'text', value: project && project.for === m.id ? project.folder : src ? src.folder : known[0] || '', placeholder: 'Path to the project folder', 'aria-label': 'Project folder', list: 'known' });
  const info = soft('');
  const press = el('button', { className: strong ? 'main' : '', textContent: located ? `Build ${many(n, 'change')}` : `Find the ${n === 1 ? 'place' : 'places'} in the code`, disabled: true });
  const look = async () => {
    if (!field.value.trim()) return;
    project = { ...(await api('project', { folder: field.value })), for: m.id };
    info.className = project.ok ? 'soft' : 'look';
    info.textContent = project.ok ? `${project.name}${project.sub ? `, ${project.sub}` : ''}, from ${project.branch}.${project.checks.length ? '' : ' It has no tests, so changes can’t be tested.'}${project.unsaved ? ` ${many(project.unsaved, 'file')} not committed yet, which the new branch won’t include.` : ''}` : project.why;
    press.disabled = !project.ok || !n;
  };
  field.addEventListener('change', go(look));
  // A pasted path is looked at right away, so the button is ready when they reach for it.
  let soon; field.addEventListener('input', () => { clearTimeout(soon); soon = setTimeout(() => { if (field.isConnected) look().catch(() => {}); }, 300); });
  press.addEventListener('click', go(async () => { await look(); if (project.ok) { await api(located ? 'build' : 'locate', { id: m.id, folder: project.folder }); await draw(); } }));
  look().catch(() => {});
  return el('div', { className: 'end' }, !fixed && el('label', { className: 'field' }, el('span', { textContent: 'Project folder' }), field), el('datalist', { id: 'known' }, known.map((k) => el('option', { value: k }))), info, fixed && project && project.for === m.id && !project.ok && link('Choose another folder', async () => { opened.add('folder'); await draw(); }), el('div', { className: 'acts', style: 'margin-top:14px' }, press, text('span', 'soft', located ? 'On a new branch. Your own folder isn’t touched.' : 'Nothing is edited yet.')));
}

// The last step: checked, then merged, here or by a message.
function merging(m, strong) {
  const r = m.run;
  const first = r && r.state === 'built' && m.merged && !(r.merged && r.merged.commit === m.merged.commit) && !m.merged.found ? m.merged : null;
  const prior = first && el('p', { className: 'soft', style: 'margin-top:14px' }, `An earlier part was merged into ${first.into}, ${day(first.at)}. `, link('Undo that merge', async () => { await api('unmerge', { id: m.id, publishOk: !!m.publishes }); await draw(); }));
  const now = mergingNow(m, strong);
  return now || prior ? [now, prior] : null;
}
function mergingNow(m, strong) {
  const top = strong ? 'main' : '';
  const r = m.run;
  if (!r || r.state !== 'built' || !r.audit || !m.review.built.some((i) => i.commit)) return null;
  const g = r.merged;
  const mine = state.job && state.job.meeting === m.id && state.job.step === 'merge' && state.job.done ? state.job : null;
  const e = mine && mine.error;
  const paired = state.hub && state.hub.telegram.paired;
  if (g && !g.undone) return el('div', { className: 'end' }, el('p', { textContent: `Merged into ${g.into}${g.remote ? ' and sent online' : ''}, ${day(g.at)}.` }), g.behind && soft(`Your own folder is one step behind. Pull when you like.`), g.packs && soft('The packages changed, so run npm install before you start it again.'), e && text('div', 'note', e.message), !g.found && el('div', { className: 'acts', style: 'margin-top:14px' }, button('Undo the merge', async () => { await api('unmerge', { id: m.id, publishOk: !!(e && e.kind === 'publish') }); await draw(); })));
  const ok = r.checked && r.checked.commit === r.head;
  if (m.moved) return el('div', { className: 'end' }, el('div', { className: 'note plain' }, `Somebody changed ${r.branch} outside this app.`), el('div', { className: 'acts', style: 'margin-top:14px' }, button('Check it as it is now', async () => { await api('adopt', { id: m.id }); await draw(); }, { className: top })));
  if (!ok) return el('div', { className: 'end' }, el('div', { className: 'acts', style: 'margin-top:0' }, button('I’ve checked these changes', async () => { await api('checked', { id: m.id, commit: r.head }); await draw(); }, { className: top }), text('span', 'soft', `Then you can merge them into ${r.baseBranch}.`)));
  const publish = m.publishes ? `This will probably put the site online, because ${m.publishes}.` : '';
  const sent = mine && mine.request;
  return el('div', { className: 'end' }, e && text('div', 'note', e.message), e && e.tail && more('mergetail', 'What failed', () => el('div', { className: 'code' }, el('code', { textContent: e.tail, style: 'white-space:pre-wrap' }))), sent && el('div', { className: 'note plain' }, mine.request.url ? ['The branch is online. ', el('a', { href: mine.request.url, target: '_blank', rel: 'noreferrer', textContent: mine.request.opened ? 'See the request' : 'Open the request' })] : `The branch ${r.branch} is online.`),
    el('div', { className: 'acts', style: 'margin-top:0' }, e && e.kind === 'protected' ? button('Open a request for review', async () => { await api('request', { id: m.id }); await draw(); }, { className: top }) : e && ['conflict', 'tests', 'old', 'gone'].includes(e.kind) ? button(`Build again on the latest ${r.baseBranch}`, async () => { await api('rebuild', { id: m.id }); await draw(); }, { className: top }) : button(sent ? 'It’s merged online' : `Merge into ${r.baseBranch}`, async () => { await api('merge', { id: m.id, publishOk: !!publish }); await draw(); }, { className: sent ? '' : top }), text('span', 'soft', sent ? 'Press this after it was merged there.' : e && e.kind === 'tests' ? 'Nothing was merged.' : publish || (paired ? 'Or send “merge it” on Telegram.' : 'The tests run once more before anything is merged.'))));
}

function documents(m) {
  const busy = state.job && !state.job.done;
  const field = el('input', { type: 'text', placeholder: 'Notes for the client, or how the checkout works', 'aria-label': 'What the document or diagram should show' });
  const send = (kind) => async () => { await api('make', { id: m.id, want: field.value.trim(), kind }); await draw(); };
  return [m.made.map((d) => el('div', { className: 'row' }, el('div', { className: 'top' }, text('b', 'name', d.title), link('Delete', async () => { await api('unmake', { id: m.id, made: d.id }); await draw(); })),
    d.kind === 'diagram' ? el('img', { className: 'shot', alt: d.title, src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(d.svg) }) : d.parts.map((p) => [p.heading && el('p', { style: 'margin-top:12px;font-weight:560', textContent: p.heading }), el('ul', {}, p.points.map((x) => el('li', {}, x.text + ' ', el('span', { className: 'soft', textContent: `${x.at} ${x.speaker}`, title: x.quote }))))]),
    d.dropped > 0 && soft(`${many(d.dropped, 'point')} left out, because nobody’s words show ${d.dropped === 1 ? 'it' : 'them'}.`),
    el('div', { className: 'opts' }, copy('Copy as text', d.markdown), button('Save', () => save(new Blob([d.svg || d.markdown], { type: d.svg ? 'image/svg+xml' : 'text/markdown' }), fileName(d.title) + (d.svg ? '.svg' : '.md')))))),
  el('div', { style: 'margin-top:12px' }, field), el('div', { className: 'opts' }, button('Write a document', send('document'), { disabled: busy }), button('Draw a diagram', send('diagram'), { disabled: busy }))];
}

function people(m) {
  const fields = m.heard.map((n) => [n, el('input', { type: 'text', value: m.names[n] || n, 'aria-label': 'Name for ' + n })]);
  return [soft('Give two people the same name to join them. The app remembers it.' + (m.sorted && !m.run ? ' The decisions are then sorted again.' : '')), fields.map(([n, f]) => el('label', { className: 'field' }, el('span', { textContent: n }), f)), el('div', { className: 'acts', style: 'margin-top:12px' }, button('Save names', async () => { await api('names', { id: m.id, names: Object.fromEntries(fields.map(([n, f]) => [n, f.value])) }); await draw(); }))];
}
const transcript = (m) => m.lines.map((l) => el('div', { className: 'line' }, el('time', { textContent: l.at }), l.kind === 'event' ? text('div', 'soft', l.text) : l.kind === 'screen' ? el('div', { className: 'soft' }, `${l.speaker || 'Someone'} ${l.back ? 'went back to screen' : 'shared screen'} ${l.id} `, el('button', { className: 'link', textContent: 'Show', onclick: (e) => { const b = e.currentTarget; b.replaceWith(shot(m, l.id)); } })) : el('div', {}, text('b', '', l.speaker), l.kind === 'chat' ? text('span', 'soft', ' in chat ') : ' ', l.text)));

function usage(m) {
  const u = m.used;
  return [u.in + u.out + u.cached ? soft(`${count(u.in + u.out)} tokens${u.cached ? `, and ${count(u.cached)} from the cache, which count for less` : ''}, over ${many(u.steps, 'step')}.${u.unknown ? ` ${many(u.unknown, 'step')} didn’t report a number.` : ''}`) : soft(`${many(u.steps, 'step')}. The AI program didn’t report how much they used.`)];
}

async function meeting() {
  const m = await api('meeting/' + encodeURIComponent(here));
  document.title = m.title;
  const r = m.review;
  const run = m.run;
  const audit = run && run.audit;
  const mine = state.job && state.job.meeting === m.id ? state.job : null;
  const busy = mine && !mine.done;
  const kind = (f) => (r ? r.open.filter(f) : []);
  const ready = kind((i) => i.kind === 'ready');
  const wait = kind((i) => i.kind === 'waiting');
  // What was unticked stays in its place until something is built.
  const off = r && !run ? r.left.filter((i) => i.label === 'You left it out' && i.sorted === 'finalized').map((i) => ({ ...i, kind: 'off' })) : [];
  const left = r ? r.left.filter((i) => !off.some((o) => o.id === i.id)) : [];
  const red = run && run.before ? Object.entries(run.before).filter(([, b]) => !b.ok && !b.later).map(([k, b]) => (b.why === 'time' ? `${k} didn’t finish` : `${k} failed`)) : [];
  const ask = kind((i) => i.kind !== 'ready' && i.kind !== 'waiting');
  const s = m.summary;
  const n = ready.length + wait.filter((i) => !i.blocked).length + ask.filter((i) => i.will).length;
  const unseen = audit && !audit.reviewError && r.built.some((i) => i.unseen);
  const bad = left.filter((i) => i.ok === false);
  const later = run && run.before ? Object.keys(run.before).filter((k) => run.before[k].later) : [];
  const next = run && run.state === 'built' && !busy && (!audit || unseen || audit.reviewError);
  const headline = !r ? null : audit ? `${many(s.built, 'change')} built${s.look ? `, ${s.look} to look at` : audit.clean && s.built ? ' and checked by AI' : ''}${s.open ? `, ${many(s.open, 'question')} for you` : ''}.` : `${many(ready.length + wait.length, 'change')} agreed${ask.some((i) => !i.will) ? `, ${many(ask.filter((i) => !i.will).length, 'question')} for you` : ''}.`;
  const section = (title, list, row) => list.length > 0 && [el('h2', { textContent: title }), el('div', { className: 'rows' }, list.map((i) => row(m, i)))];
  const err = mine && mine.done && mine.error && mine.error.kind !== 'stopped' && mine.step !== 'merge' ? mine.error : null;
  page(
    link('All meetings', show('home')),
    el('h1', { textContent: m.title, style: 'margin-top:14px' }),
    soft([day(m.startedAt), m.people.join(', ')].filter(Boolean).join('. ')),
    headline && text('p', 'lead', headline),
    m.sorted && m.sorted.alone && soft('You were alone in this call, so nothing counts as agreed yet. Choose what to build.'),
    red.length > 0 && soft(`${red.join(' and ')} before any change was made, so ${red.length === 1 ? 'it' : 'they'} can’t show whether something broke.`),
    later.length > 0 && el('p', { className: 'soft' }, `${later.join(' and ')} now fails without the new change too, often because packages were updated since. So it can’t show whether something broke. `, !busy && link(`Build again on the latest ${run.baseBranch}`, async () => { await api('rebuild', { id: m.id }); await draw(); })),
    run && run.byHandOn && soft(`Your own commits are still on ${run.byHandOn}. They aren’t on the new branch.`),
    m.sorted && m.sorted.summary && el('p', { textContent: `At the end of the call: ${m.sorted.summary}` }),
    problem && text('div', 'note', problem),
    !busy && !(err && err.kind === 'limit') && limitNote(),
    err && text('div', 'note', err.message + (err.kind === 'limit' ? ' Finished work is kept. Come back when the limit resets and go on from here.' : err.kind === 'signin' ? ' Sign in, then go on from here.' : '')),
    run && run.state === 'paused' && !busy && el('div', { className: 'acts' }, button('Go on building', async () => { await api('build', { id: m.id, folder: run.root }); await draw(); }, { className: 'main' })),
    !r && !isReady() && el('div', { className: 'note' }, 'No AI program is ready, so this can’t be sorted yet. ', link('Connect one', show('ai'))),
    !r && isReady() && el('div', { className: 'acts' }, button('Sort the decisions', async () => { await api('sort', { id: m.id }); await draw(); }, { className: 'main', disabled: busy })),
    !r && !state.demo && isReady() && soft(`Sends the words and pictures to ${engine(state.use.sort)} under your own account, about ${count(m.estimate)} tokens.`),
    audit && audit.reviewError && text('div', 'note', `The reviewer didn’t finish: ${audit.reviewError.message}`),
    next && el('div', { className: 'acts' }, button(audit && audit.reviewError ? 'Review again' : 'Check the changes', async () => { await api('audit', { id: m.id }); await draw(); }, { className: 'main' })),
    section('For you to decide', ask, openRow),
    r && section('Built', r.built, builtRow),
    audit && (audit.extras.length > 0 || audit.branch.length > 0 || bad.length > 0) && [el('h2', { textContent: 'Also look at' }), audit.branch.map((b) => text('div', 'note', b)), bad.map((i) => leftRow(m, i)), audit.extras.map((x) => el('div', { className: 'row' }, el('p', { textContent: x.note }), el('div', { className: 'code' }, el('code', {}, text('span', 'soft', x.file), el('br'), x.line))))],
    section(run ? 'Not built yet' : 'Will be built', [...ready, ...wait, ...off].sort((a, b) => +a.id.slice(1) - +b.id.slice(1)), readyRow),
    r && !busy && !(run && run.state === 'paused') && n > 0 && chooser(m, n, !next),
    !busy && merging(m, !next && !(n > 0) && !(run && run.state === 'paused')),
    el('div', { className: 'mores' },
      left.length > bad.length && more('left', `Left out (${left.length - bad.length})`, () => left.filter((i) => !bad.includes(i)).map((i) => leftRow(m, i))),
      r && m.sorted.jobs.length > 0 && more('jobs', `Jobs that need no code (${m.sorted.jobs.length})`, () => [...m.sorted.jobs].sort((a, b) => !a.who - !b.who || a.who.localeCompare(b.who)).map((j) => el('div', { className: 'row' }, el('div', { className: 'top' }, text('b', 'name', j.what), text('span', 'tag', [j.who || 'Person not given', j.when].filter(Boolean).join(', '))), quote(j)))),
      m.unsaid.length > 0 && more('unsaid', `What your teammate didn’t get to say (${m.unsaid.length})`, () => m.unsaid.map((u) => el('div', { className: 'row' }, el('p', { textContent: u.say }), soft(`${u.at}, ${u.why}. ${u.proof}`)))),
      r && m.sorted.loose.length + m.sorted.warned.length > 0 && more('loose', `Lines worth a second look (${m.sorted.loose.length + m.sorted.warned.length})`, () => [m.sorted.loose.length > 0 && soft('Sounded like a decision, but isn’t on the list.'), m.sorted.loose.map(quote), m.sorted.warned.map((w) => [soft(`Ignored on purpose. ${w.why}`), quote(w)])]),
      r && more('docs', `Documents and diagrams${m.made.length ? ` (${m.made.length})` : ''}`, () => documents(m)),
      more('all', 'The whole meeting', () => transcript(m)),
      more('more', 'More', () => [r && el('div', { className: 'opts', style: 'margin-top:0' }, copy('Copy the list for the team', m.teamText), ['Save the review', 'Save with everything said'].map((label, n) => button(label, async () => { const x = await fetch('/api/report/' + encodeURIComponent(m.id) + (n ? '/whole' : ''), { headers: { 'x-teammate': key } }); save(await x.blob(), fileName(m.title) + (n ? ' whole meeting.html' : ' review.html')); })), run && copy('Copy the branch name', run.branch), !busy && !run && button('Sort again', async () => { await api('sort', { id: m.id }); await draw(); })), m.heard.length > 0 && more('names', 'Correct names', () => people(m)), m.used.steps > 0 && more('use', 'Plan use', () => usage(m))])),
    el('p', { style: 'margin-top:28px' }, el('button', { className: 'link', textContent: 'Delete this meeting', onclick: async (e) => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Delete it for good, with its file if it came from your Downloads? The branch stays in your project, and the Chrome helper keeps its own copy until you delete it there.'; return; } try { await api('remove', { id: m.id }); here = null; view = 'home'; } catch (x) { problem = x.message; } draw(); } })));
}

// ---- settings ---------------------------------------------------------------------------

const set = async (v) => { await api('settings', v); await draw(); };

function settings() {
  const s = state.settings;
  const h = state.hub;
  const mem = state.remembered || { names: {}, places: [] };
  const known = [...Object.entries(mem.names).map(([k, v]) => [k, v, { name: k }]), ...mem.places.map((p) => [`“${p.words}”`, `${p.where} (${p.project.split(/[\\/]/).pop()})`, { place: p }])];
  const line = (name, value, open) => el('button', { className: 'meeting', onclick: go(open) }, text('b', '', name), text('span', 'tag', value));
  page(
    link('Back', show('home')),
    el('h1', { textContent: 'Settings', style: 'margin-top:14px' }),
    problem && text('div', 'note', problem),
    el('div', { className: 'rows' },
      line('Joining calls by itself', !h ? 'Not in the demo' : h.joins.length ? many(h.joins.length, 'meeting') + ' saved' : 'Off', show('seat')),
      line('Telegram', !h ? 'Not in the demo' : h.telegram.paired ? 'On' : 'Off', show('telegram'))),
    el('div', { className: 'mores' },
      more('ai', `AI program: ${state.use.build ? engine(state.use.build) : 'none'}${state.use.audit && state.use.audit !== state.use.build ? `, checked by ${engine(state.use.audit)}` : ''}`, () => [state.engines.map((e) => el('label', { className: 'choice' }, el('input', { type: 'radio', name: 'engine', checked: state.use.build === e.id, disabled: !e.installed || e.signedIn === false || !!e.risk, onchange: go(() => set({ engine: e.id })) }), el('span', {}, e.name, ' ', text('span', 'soft', e.risk ? 'Unsafe settings' : !e.installed ? 'Not installed' : e.signedIn === false ? 'Not signed in' : 'Makes the changes')))), soft('When both are ready, the other one checks the result.'), el('div', { className: 'opts' }, button('Check again', async () => { await api('recheck', {}); await draw(); }))]),
      more('helper', 'The Chrome helper', () => [helperSteps(), soft('After an update, press the round arrow on its card on that page.')]),
      more('terms', 'Names and terms your team uses', () => [soft('Captions mishear names. List the ones that matter, separated by commas.'), el('textarea', { rows: 3, value: (s.terms || []).join(', '), 'aria-label': 'Names and terms your team uses', style: 'margin-top:8px', onchange: go((e) => api('settings', { terms: e.target.value.split(/[,\n]/) })) })]),
      known.length > 0 && more('known', `Corrections it remembers (${known.length})`, () => known.map(([a, b, body]) => el('div', { className: 'row' }, el('div', { className: 'top' }, el('span', {}, text('b', '', a), ' means ', b), link('Remove', async () => { await api('forget', body); await draw(); })))))));
}

// ---- its own seat ------------------------------------------------------------------------

const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const nextOf = (j) => (j.next ? new Date(j.next).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'No time set');

const isAI = (p) => /\(\s*AI\s*\)/i.test(p.person || '');
function seat() {
  const h = state.hub;
  const top = (n, title, note) => [link('Settings', show('settings')), n && el('p', { className: 'soft', style: 'margin-top:14px', textContent: `Step ${n} of 3` }), el('h1', { textContent: title, style: n ? '' : 'margin-top:14px' }), note && soft(note), problem && text('div', 'note', problem)];
  if (!h) return page(top(0, 'Joining calls by itself', 'The demo doesn’t join calls.'));
  const s = state.settings;
  if (!s.owner) {
    const f = input('Your name', { value: '', autocomplete: 'given-name' });
    const send = go(async () => { const v = f.querySelector('input').value.trim(); if (!v) throw new Error('Type your name first.'); await set({ owner: v }); });
    f.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(e); });
    return page(top(1, 'Give it a seat in your calls', 'It joins with its own Google account, tells everyone that it’s an AI, and speaks only when somebody asks it to. This is your name in that notice.'), f, el('div', { className: 'acts' }, el('button', { className: 'main', textContent: 'Next', onclick: send })));
  }
  if (!s.seatProfile) {
    const list = h.profiles;
    return page(top(2, 'Choose its Chrome profile', 'Not your own one. In Chrome, open the profile menu, add a profile, and sign in with the teammate’s Google account. Its account name has to end with “(AI)”, such as “Nova (AI)”.'),
      list.length > 0 && el('div', { className: 'rows' }, [...list].sort((a, b) => isAI(b) - isAI(a)).map((p) => el('button', { className: 'meeting' + (isAI(p) ? '' : ' dim'), onclick: go(() => set({ seatProfile: p.dir })) }, el('b', { textContent: p.name }), text('span', 'tag', !p.account ? 'Not signed in' : `${p.person || p.account}${isAI(p) ? '' : ', no “(AI)” in its name'}`)))),
      el('div', { className: 'acts' }, button('Look again', draw)));
  }
  if (!h.paired && !h.joins.length) return page(top(3, 'Connect that profile', 'In the new profile, add the Chrome helper as you did in your own. Press its icon, paste this code, and press “Pair with the app”.'),
    el('div', { className: 'code' }, el('code', { textContent: h.code }), copy('Copy', h.code)), soft('In that profile, open a Meet link once and allow the microphone. Under the site’s settings, set Sound to Allow.'), el('div', { className: 'acts' }, button('I’ve paired it', async () => { state = await api('state'); if (!state.hub.paired) problem = 'The app hasn’t heard from that profile yet.'; await draw(); }, { className: 'main' }), link('Choose another profile', () => set({ seatProfile: '' }))));
  if (editing) return form(h);
  page(top(0, 'Joining calls by itself', h.joins.length ? 'This computer has to be on and awake at the time, with this app open.' : 'Save a meeting, and it joins at the time you set.'),
    !h.voice && text('div', 'note', 'This computer has no voice, so it writes in the chat instead of speaking.'),
    h.joins.length > 0 && el('div', { className: 'rows' }, h.joins.map((j) => el('div', { className: 'row' }, el('div', { className: 'top' }, text('b', 'name', j.name), text('span', 'tag', nextOf(j))), el('div', { className: 'opts' }, button('Join now', async () => { const { said } = await api('joinnow', { id: j.id }); if (said) problem = said; await draw(); }), button('Edit', async () => { editing = j; await draw(); }))))),
    el('div', { className: 'acts' }, button('Add a meeting', async () => { editing = { name: '', link: '', days: [], time: '', project: state.settings.projects[0] || '', build: true, team: false }; await draw(); }, { className: h.joins.length ? '' : 'main' })),
    el('div', { className: 'mores' },
      h.log.length > 0 && more('log', 'What it did lately', () => h.log.map((x) => el('div', { className: 'line' }, el('time', { textContent: new Date(x.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) }), text('div', '', x.text)))),
      more('seatset', 'Its profile and code', () => [soft(`Chrome profile: ${(h.profiles.find((p) => p.dir === s.seatProfile) || {}).name || s.seatProfile}. The notice names ${s.owner}.`), el('div', { className: 'code' }, el('code', { textContent: h.code }), copy('Copy', h.code)), el('div', { className: 'opts' }, button('Choose another profile', () => set({ seatProfile: '' })), button('Change your name', () => set({ owner: '' })), button('Make a new code', async () => { await api('newkey', {}); await draw(); }))])));
}

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function form() {
  const j = editing;
  const days = new Set(j.days);
  const f = { name: input('Name', { value: j.name, placeholder: 'Weekly standup' }), link: input('Meet link', { value: j.link, placeholder: 'https://meet.google.com/abc-defg-hij' }), time: input('Time', { value: j.time || (j.once ? new Date(j.once).toTimeString().slice(0, 5) : ''), type: 'time' }), project: input('Project folder', { value: j.project, list: 'known' }), date: input('Or once, on', { value: iso(new Date(j.once || Date.now())), type: 'date' }) };
  const val = (x) => f[x].querySelector('input').value.trim();
  const box = (label, note, key2) => el('label', { className: 'choice' }, el('input', { type: 'checkbox', checked: j[key2], onchange: (e) => { j[key2] = e.target.checked; if (key2 === 'team') document.getElementById('team').classList.toggle('hide', !j.team); } }), el('span', {}, label, ' ', text('span', 'soft', note)));
  page(link('Back', async () => { editing = null; await draw(); }), el('h1', { textContent: j.id ? j.name : 'Add a meeting', style: 'margin-top:14px' }), problem && text('div', 'note', problem),
    f.name, f.link, f.time,
    el('div', { className: 'opts', role: 'group', 'aria-label': 'Days' }, [1, 2, 3, 4, 5, 6, 0].map((d) => el('button', { textContent: DAYS[d], 'aria-pressed': String(days.has(d)), onclick: (e) => { days.has(d) ? days.delete(d) : days.add(d); e.currentTarget.setAttribute('aria-pressed', String(days.has(d))); document.getElementById('once').classList.toggle('hide', days.size > 0); } }))),
    el('div', { className: days.size ? 'hide' : '', id: 'once' }, f.date),
    f.project, el('datalist', { id: 'known' }, state.settings.projects.map((k) => el('option', { value: k }))),
    box('Only my team is in this call', 'then it may speak about the code and earlier decisions', 'team'),
    el('div', { id: 'team', className: j.team ? '' : 'hide' }, box('Build the agreed changes right after the call', 'on a separate branch', 'build'), (j.strangers || []).map((n) => el('p', { className: 'soft' }, `${n} was new, so it kept the code to itself. `, link('Part of the team', async () => { const { strangers } = await api('teammate', { id: j.id, name: n }); j.strangers = strangers; await draw(); })))),
    el('div', { className: 'acts' }, button('Save', async () => { const t = val('time'); const d = new Date(); if (t) { const [y, mo, dd] = (val('date') || iso(d)).split('-').map(Number); const [h, n] = t.split(':').map(Number); d.setFullYear(y, mo - 1, dd); d.setHours(h, n, 0, 0); if (!days.size && d <= new Date()) throw new Error('That time has passed already.'); } Object.assign(j, { name: val('name'), link: val('link'), time: days.size ? t : '', once: t && !days.size ? d.getTime() : null, project: val('project'), days: [...days] }); await api('join', { ...j, profile: state.settings.seatProfile }); editing = null; await draw(); }, { className: 'main' }), j.id && button('Remove', async () => { await api('unjoin', { id: j.id }); editing = null; await draw(); })));
}

function telegram() {
  const h = state.hub;
  const t = h && h.telegram;
  const top = (n, title, note) => [link('Settings', show('settings')), n && el('p', { className: 'soft', style: 'margin-top:14px', textContent: `Step ${n} of 2` }), el('h1', { textContent: title, style: n ? '' : 'margin-top:14px' }), note && soft(note), problem && text('div', 'note', problem)];
  if (!t) return page(top(0, 'Telegram', 'Not in the demo.'));
  if (!t.set) {
    const f = input('The key @BotFather gave you', { value: '', type: 'password', autocomplete: 'off' });
    const send = go(async () => { await api('telegram', { token: f.querySelector('input').value }); await draw(); });
    f.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(e); });
    return page(top(1, 'Give it orders from your phone', 'In Telegram, open @BotFather, send /newbot, and choose a name. It answers with a key. The key stays on this computer.'), f, el('div', { className: 'acts' }, el('button', { className: 'main', textContent: 'Next', onclick: send })));
  }
  if (!t.paired) return page(top(2, `Send this code to @${t.bot || 'your bot'}`, 'Then only that chat can give it orders. The code works for 15 minutes.'), text('p', 'big', t.code || ''), t.state === 'key' && text('div', 'note', 'Telegram doesn’t accept the key any more.'), el('div', { className: 'acts' }, link('Use another key', async () => { await api('telegram', { off: true }); await draw(); })));
  page(top(0, 'Telegram', `@${t.bot} listens to your chat only.`),
    t.state !== 'on' && text('div', 'note', { key: 'Telegram doesn’t accept the bot’s key any more. Make a new one with @BotFather.', twice: 'This bot is in use by another program, so messages may get lost.', network: 'Telegram can’t be reached right now. It tries again by itself.' }[t.state] || 'It isn’t listening right now.'),
    el('p', { style: 'margin-top:18px' }, 'Send “join standup at 5 PM”, “skip today”, “leave” or “merge it”. “Help” shows the rest.'),
    soft('It sends short status lines only. No words from your meetings, no pictures and no code go through Telegram, because bot chats aren’t end-to-end encrypted.'),
    el('div', { className: 'acts' }, button('Pair another chat', async () => { await api('telegram', { unpair: true }); await draw(); }), button('Switch it off', async () => { await api('telegram', { off: true }); await draw(); })));
}

// ---- drawing --------------------------------------------------------------------------------

let running = false;
let down = false;
function progress() {
  const j = state.job;
  const on = j && !j.done;
  live.classList.toggle('hide', !on);
  if (on && live.firstChild) live.firstChild.textContent = j.say;
  else if (!on) live.replaceChildren();
  else live.replaceChildren(el('span', { textContent: j.say }), el('button', { textContent: 'Stop', onclick: go(() => api('stop', {})) }));
  return on;
}
let old = false; // the app was started again, and this page still has the earlier key
async function draw() {
  try { state = await api('state'); } catch (e) { down = true; document.getElementById('engines').replaceChildren(); live.classList.add('hide'); old = e.status === 401; if (old) return page(el('h1', { textContent: 'This page is from before' }), soft('Meet Teammate was started again since. Use the page it opened then, or start it once more. It opens a new one.')); page(el('h1', { textContent: 'The app is closed' }), soft('Start Meet Teammate again on this computer. This page goes on by itself.')); return; }
  down = false;
  const side = document.getElementById('engines');
  side.replaceChildren(...(state.demo ? ['Demo with prepared answers'] : view === 'settings' || (!isReady() && !state.meetings.length) ? [] : [link('Settings', show('settings'))]));
  main.ondragover = main.ondrop = null;
  if (view !== 'meeting') document.title = 'Meet Teammate';
  if (view === 'meeting' && here) { try { await meeting(); } catch (e) { here = null; view = 'home'; problem = e.message; home(); } } else ({ settings, seat, telegram, ai: home }[view] || home)();
  problem = '';
  running = progress();
}
setInterval(async () => {
  if (old) return;
  if (down) return void (Date.now() % 3000 < 900 && draw());
  const waiting = view === 'telegram' && state && state.hub && state.hub.telegram.set && !state.hub.telegram.paired;
  if (!running && !waiting && !(state && state.hub && (state.hub.now || view === 'seat'))) return;
  const was = JSON.stringify([state.hub && [state.hub.now, state.hub.telegram, state.hub.paired, state.hub.log.length], state.meetings.length]);
  try { state = await api('state'); } catch { return; }
  const now = JSON.stringify([state.hub && [state.hub.now, state.hub.telegram, state.hub.paired, state.hub.log.length], state.meetings.length]);
  const typing = /^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '');
  if (running ? !progress() : was !== now && view !== 'meeting' && !typing) { running = false; auto = true; await draw(); } else running = progress();
}, 900);
document.getElementById('home').onclick = show('home');
// Coming back from the call or the editor shows what's new.
addEventListener('focus', () => { const a = document.activeElement; if (state && !running && !editing && !(a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.value)) { auto = true; draw(); } });
draw();
