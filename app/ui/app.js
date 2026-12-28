const key = location.hash.slice(1) || sessionStorage.getItem('key') || '';
if (location.hash) { sessionStorage.setItem('key', key); history.replaceState(null, '', location.pathname); }
const main = document.getElementById('main');
const live = document.getElementById('live');

async function api(path, body) {
  const r = await fetch('/api/' + path, { method: body ? 'POST' : 'GET', headers: { 'x-teammate': key }, body: body && JSON.stringify(body) }).catch(() => { throw new Error('The app isn’t running any more. Start it again on this computer.'); });
  if (/^(picture|shot)\//.test(path)) return r.ok ? r.blob() : null;
  const v = await r.json();
  if (!r.ok) throw new Error(v.error || 'Something went wrong.');
  return v;
}
const el = (tag, props, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) if (v !== undefined && v !== null) k in n && k !== 'list' ? (n[k] = v) : n.setAttribute(k, v);
  n.append(...kids.flat(3).filter((k) => k !== null && k !== undefined && k !== false && k !== ''));
  return n;
};
const text = (tag, cls, t) => el(tag, { className: cls, textContent: t });
const day = (iso) => { const d = new Date(iso); return iso && !isNaN(d) ? d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''; };
const many = (n, one, more) => `${n} ${n === 1 ? one : more || one + 's'}`;
const save = async (blob, name) => { const u = URL.createObjectURL(blob); el('a', { href: u, download: name }).click(); setTimeout(() => URL.revokeObjectURL(u), 9e4); };

let state = null;
let here = null; // meeting id
let problem = '';
let project = null;
const opened = new Set();

const go = (fn) => async (e) => { const b = e && e.currentTarget; if (b && 'disabled' in b) b.disabled = true; try { problem = ''; await fn(e); } catch (x) { problem = x.message; await draw(); } finally { if (b && b.isConnected) b.disabled = false; } };

// Only what the AI program itself said about the plan's limit.
function limitNote() {
  const names = (id) => (state.engines.find((e) => e.id === id) || {}).name || id;
  const out = [];
  for (const id of new Set(Object.values(state.use).filter(Boolean))) {
    const l = (state.limits || {})[id];
    if (!l || (l.resets && l.resets < Date.now()) || (!l.resets && Date.now() - l.at > 5 * 36e5)) continue;
    const when = l.resets ? ` It resets ${new Date(l.resets).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.` : '';
    if (l.status === 'rejected') out.push(`${names(id)} reached your plan’s limit.${when}`);
    else if (l.status === 'allowed_warning' || l.share >= 0.8) out.push(`${names(id)} is close to your plan’s limit${l.share ? ` (${Math.round(l.share * 100)}% used)` : ''}. The next step may stop halfway. Finished work is kept.${when}`);
  }
  return out.length ? text('div', 'note', out.join(' ')) : null;
}
const count = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' million' : n >= 1e4 ? Math.round(n / 1000) + ',000' : n.toLocaleString('en'));

function engineLine() {
  const box = document.getElementById('engines');
  if (state.demo) return box.replaceChildren('Demo with prepared answers');
  const ready = state.engines.filter((e) => e.installed && e.signedIn !== false && !e.risk);
  const name = (id) => (state.engines.find((e) => e.id === id) || {}).name;
  box.replaceChildren(...(ready.length ? [`${name(state.use.build)} builds, ${name(state.use.audit)} checks `, el('button', { className: 'link', textContent: 'Change', onclick: () => setup() })] : [el('button', { className: 'link', textContent: 'Set up an AI program', onclick: () => setup() })]));
}

// ---- first page -----------------------------------------------------------------------

const STAGE = { new: 'New', sorted: 'Sorted', running: 'Working', paused: 'Paused', built: 'Built', done: '' };

function first() {
  const known = new Set(state.meetings.map((m) => m.title));
  const drop = el('div', { className: 'drop' }, el('p', {}, 'Drop a meeting file here, or ', el('button', { className: 'link', textContent: 'choose one', onclick: () => pick.click() }), '. A plain text transcript with “Name: words” lines works too.'));
  const take = async (file) => { const { id } = await api('upload', { name: file.name, text: await file.text() }); here = id; await draw(); };
  const pick = el('input', { type: 'file', accept: '.json,.txt,.md', className: 'hide', onchange: go((e) => take(e.target.files[0])) });
  drop.append(pick);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', go((e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) return take(e.dataTransfer.files[0]); }));
  const question = el('input', { type: 'text', placeholder: 'What did we decide about the price?', 'aria-label': 'Ask your meetings', value: (state.job && state.job.answer && state.job.answer.question) || '' });
  const askNow = go(async () => { if (question.value.trim()) { await api('ask', { question: question.value }); await draw(); } });
  question.addEventListener('keydown', (e) => { if (e.key === 'Enter') askNow(e); });
  const ans = state.job && state.job.done && state.job.step === 'ask' ? state.job : null;
  const ready = state.demo || state.engines.some((e) => e.installed && e.signedIn !== false && !e.risk);
  const fresh = state.downloads.filter((d) => !state.meetings.some((m) => m.title && d.name.endsWith(m.title)));
  main.replaceChildren(...[
    el('h1', { textContent: state.meetings.length || fresh.length ? 'Your meetings' : 'No meetings yet' }),
    !state.meetings.length && !fresh.length && text('p', 'soft', 'Press Finish in the Meet panel after a call. The meeting file lands in Downloads and shows up here.'),
    problem && text('div', 'note', problem),
    !ready && el('div', { className: 'note' }, 'No AI program is ready on this computer yet. ', el('button', { className: 'link', textContent: 'Set one up', onclick: () => setup() })),
    state.meetings.length > 0 && el('div', { className: 'rows' }, state.meetings.map((m) => el('div', { className: 'row', style: 'padding:0' }, el('button', { className: 'meeting', onclick: go(async () => { here = m.id; await draw(); }) }, el('b', { textContent: m.title }), text('span', 'tag', m.stage === 'done' && m.summary ? `${m.summary.built} built${m.summary.open ? ', ' + m.summary.open + ' for you' : ''}` : STAGE[m.stage]), text('span', 'tag', day(m.startedAt)))))),
    fresh.length > 0 && el('h2', {}, 'In your Downloads'),
    fresh.length > 0 && el('div', { className: 'rows' }, fresh.map((d) => el('div', { className: 'row', style: 'padding:0' }, el('button', { className: 'meeting', onclick: go(async () => { here = (await api('open', { file: d.file })).id; await draw(); }) }, el('b', { textContent: d.name }), text('span', 'tag', 'Open'))))),
    drop,
    state.meetings.length > 0 && el('h2', {}, 'Ask your meetings'),
    state.meetings.length > 0 && el('div', { style: 'display:flex;gap:10px;margin-top:8px' }, question, el('button', { textContent: 'Ask', onclick: askNow })),
    state.meetings.length > 0 && !state.demo && text('p', 'soft', `The words of ${state.meetings.length === 1 ? 'this meeting' : 'these ' + state.meetings.length + ' meetings'} are sent to ${state.engines.find((e) => e.id === state.use.sort)?.name || 'your AI program'} with your question, without pictures.`),
    ans && ans.error && ans.error.kind !== 'stopped' && text('div', 'note', ans.error.message),
    ans && ans.answer && el('div', { style: 'margin-top:18px' }, el('p', { textContent: ans.answer.answer, style: 'white-space:pre-line' }), ans.answer.quotes.map((q) => said(q)), ans.answer.replaced.length > 0 && el('p', { className: 'soft', style: 'margin-top:14px' }, 'This replaced'), ans.answer.replaced.map((q) => said(q)), ans.answer.partly && el('p', { className: 'soft', style: 'margin-top:10px' }, 'There’s too much to read at once, so only the parts near your question’s words were used.')),
  ].filter(Boolean));
}

const said = (q) => el('blockquote', {}, el('time', { textContent: q.at }), ' ', el('b', { textContent: q.speaker, style: 'font-weight:560' }), ` “${q.quote}” `, el('button', { className: 'link', textContent: `${q.title}${day(q.startedAt) ? ', ' + day(q.startedAt) : ''}`, onclick: go(async () => { here = q.meeting; await draw(); }) }));

// ---- setup ------------------------------------------------------------------------------

function setup() {
  const s = state.settings;
  const list = state.engines.map((e) => el('div', { className: 'row' }, el('div', { className: 'top' }, el('b', { textContent: e.name }), text('span', 'tag ' + (e.risk ? 'look' : e.installed && e.signedIn !== false ? 'ok' : 'look'), !e.installed ? 'Not installed' : e.risk ? 'Unsafe settings' : e.signedIn === false ? 'Not signed in' : e.signedIn ? 'Ready' : 'Installed')),
    e.risk ? text('p', 'soft', e.risk + ' Change that first, or use the other one.') : !e.installed ? el('p', { className: 'soft' }, 'Install it from ', el('a', { href: e.install, target: '_blank', rel: 'noreferrer', textContent: 'its own page', style: 'color:inherit' }), '. ' + e.signIn) : e.signedIn !== true ? text('p', 'soft', e.signIn) : null));
  const radio = (id) => el('label', { style: 'display:flex;gap:8px;align-items:center' }, el('input', { type: 'radio', name: 'engine', checked: s.engine === id, onchange: go(async () => { await api('settings', { engine: id }); state = await api('state'); engineLine(); }) }), state.engines.find((e) => e.id === id)?.name || id);
  const mem = state.remembered || { names: {}, places: [] };
  const known = [...Object.entries(mem.names).map(([k, v]) => [k, v, { name: k }]), ...mem.places.map((p) => [`“${p.words}”`, `${p.where} (${p.project.split(/[\\/]/).pop()})`, { place: p }])];
  main.replaceChildren(...[
    el('button', { className: 'link', textContent: 'Back', onclick: () => draw() }),
    el('h1', { textContent: 'Your AI programs', style: 'margin-top:14px' }),
    text('p', 'soft', 'Both run on this computer with your own plan. This app never sees your sign-in. When both are ready, one makes the changes and the other checks them.'),
    el('div', { className: 'rows' }, list),
    el('div', { className: 'acts' }, el('button', { textContent: 'Check again', onclick: go(async () => { await api('recheck', {}); state = await api('state'); engineLine(); setup(); }) })),
    el('h2', {}, 'Who makes the changes'), el('div', { className: 'acts', style: 'margin-top:6px' }, radio('claude'), radio('antigravity')),
    el('h2', {}, 'Names and terms your team uses'),
    text('p', 'soft', 'Captions mishear names. List the ones that matter, separated by commas, such as products, people and screens.'),
    el('label', { className: 'field' }, el('textarea', { rows: 3, value: (s.terms || []).join(', '), 'aria-label': 'Names and terms your team uses', onchange: go((e) => api('settings', { terms: e.target.value.split(/[,\n]/) }).then(async () => { state = await api('state'); })) })),
    known.length > 0 && el('h2', {}, 'Remembered corrections'), known.length > 0 && text('p', 'soft', 'What you fixed once and don’t have to fix again. Kept on this computer.'), known.length > 0 && el('div', { className: 'rows' }, known.map(([a, b, body]) => el('div', { className: 'row' }, el('div', { className: 'top' }, el('span', {}, el('b', { textContent: a }), ' means ', b), el('button', { className: 'link', textContent: 'Remove', onclick: go(async () => { await api('forget', body); state = await api('state'); setup(); }) }))))),
  ].flat().filter(Boolean));
  main.focus();
}

// ---- one meeting --------------------------------------------------------------------------

const quote = (q) => el('blockquote', {}, el('time', { textContent: q.at || '' }), ' ', el('b', { textContent: q.speaker || '', style: 'font-weight:560' }), ` “${q.quote}”`);
function shot(m, id) {
  const img = el('img', { className: 'shot', alt: 'Shared screen ' + id });
  api(`picture/${encodeURIComponent(m.id)}/${id}`).then((b) => { if (b) img.src = URL.createObjectURL(b); });
  return img;
}
function shotOf(m, name, k) {
  const img = el('img', { className: 'shot', alt: `The page ${k} the change` });
  const a = el('a', { target: '_blank', title: 'Open full size' }, img);
  api(`shot/${encodeURIComponent(m.id)}/${name}`).then((b) => { if (b) a.href = img.src = URL.createObjectURL(b); });
  return a;
}
function why(m, i) {
  const seen = new Set();
  const quotes = [...i.quotes, ...i.agreement].filter((q) => !seen.has(q.line + q.quote) && seen.add(q.line + q.quote)).sort((a, b) => a.t - b.t);
  const d = el('details', { open: opened.has(i.id), ontoggle: (e) => { e.target.open ? opened.add(i.id) : opened.delete(i.id); if (e.target.open && !e.target.dataset.full) { e.target.dataset.full = 1; e.target.append(...i.screens.map((s) => shot(m, s))); } } }, el('summary', { textContent: 'What was said' }), i.reason && text('p', 'soft', i.reason), quotes.map(quote), i.earlier.length > 0 && el('p', { className: 'soft', style: 'margin-top:10px' }, 'Earlier versions, not used: ', i.earlier.map((e, n) => [n ? ', ' : '', el('s', { textContent: e.value || e.quote })])));
  return d;
}
// What an earlier meeting said about the same thing.
const before = (i) => i.before && text('p', 'soft', `${i.before.how === 'picks_up' ? 'Picked up from' : 'Goes against a decision from'} ${i.before.meeting}, ${i.before.date}: ${i.before.change || i.before.title}${i.before.how === 'picks_up' ? ` It was ${i.before.status === 'deferred' ? 'postponed' : 'left open'} then.` : ''}`);
const holds = (i) => i.holds.map((x) => el('div', { style: 'margin-top:8px' }, text('p', 'look', x.why), x.quote && quote(x)));
const answer = (m, i, a) => go(async () => { await api('answer', { id: m.id, item: i.id, answer: a }); await draw(); });

function place(m, i) {
  const w = i.where;
  if (!w) return i.words ? text('p', 'soft', 'Where: ' + i.words) : null;
  if (w.already) return text('p', 'soft', `This is already in the code: ${w.already.file}, line ${w.already.line}. Nothing will be changed.`);
  if (!w.places.length) return null;
  const p = w.places[0];
  const on = p.shows_on.length ? p.shows_on : w.pages;
  const field = el('input', { type: 'text', value: i.whereAnswer, placeholder: 'Say where it belongs instead', 'aria-label': 'Where ' + i.title + ' belongs' });
  field.addEventListener('change', go(async () => { await api('answer', { id: m.id, item: i.id, answer: { do: 'build', text: i.answer || i.change, where: field.value.trim() } }); await draw(); }));
  return el('div', {},
    el('div', { className: 'code' }, el('code', {}, el('span', { className: 'soft', textContent: `${p.file}, line ${p.line}` }), el('br'), p.text)),
    el('p', { className: 'soft', style: 'margin-top:6px' }, on.length ? (on.length > 4 ? `Shows on ${on.length} pages. ` : `Shows on ${on.join(', ')}. `) : '', w.places.length > 1 ? `${many(w.places.length - 1, 'more line')} to change. ` : '', w.how),
    w.elsewhere.length > 0 && text('p', 'soft', `The same words are also in ${w.elsewhere.map((e) => e.file).join(', ')}. Those stay as they are.`),
    el('details', {}, el('summary', { textContent: 'Not the right place?' }), el('div', { style: 'margin-top:8px' }, field)));
}

function openRow(m, i) {
  const a = m.answers[i.id];
  const isWhere = i.kind === 'where';
  const give = (t) => (i.kind === 'twice' ? { do: 'build', text: i.answer || i.change, anyway: true } : isWhere ? { do: 'build', text: i.answer || i.change, where: t } : { do: 'build', text: t });
  const field = el('input', { type: 'text', value: isWhere ? i.whereAnswer : a && a.do === 'build' && !i.options.includes(a.text) ? a.text : '', placeholder: 'Or say it in your own words', 'aria-label': 'Your answer for ' + i.title });
  const say = go(async () => { if (field.value.trim()) { await api('answer', { id: m.id, item: i.id, answer: give(field.value.trim()) }); await draw(); } });
  field.addEventListener('change', say);
  const head = i.kind === 'broke' ? `This broke ${i.failed.join(' and ')}, so it isn’t on the branch.` : i.kind === 'held' ? 'This was held back. ' + i.why.join(' ') : i.question || i.change;
  return el('div', { className: 'row' }, el('div', { className: 'top' }, el('b', { textContent: i.title }), i.kind === 'waiting' && text('span', 'tag', 'Not built yet')),
    el('p', { textContent: head }), before(i), isWhere && text('p', 'soft', i.change), isWhere && i.whereAnswer && text('p', 'soft', `Your answer: ${i.whereAnswer}. It’s used the next time you press the button below.`), holds(i),
    i.kind === 'broke' && i.tail && el('details', {}, el('summary', { textContent: 'What failed' }), el('div', { className: 'code' }, el('code', { textContent: i.tail.slice(-1500), style: 'white-space:pre-wrap' }))),
    i.kind !== 'waiting' && el('div', { className: 'opts' }, i.options.map((o) => el('button', { textContent: o, className: o === i.suggest ? 'hint' : '', 'aria-pressed': String(!!a && a.text === o), onclick: answer(m, i, /^(no|nope|none|don.?t|do not|leave|skip)\b/i.test(o) ? { do: 'skip' } : give(o)) })), !i.options.length && !isWhere && i.change && el('button', { textContent: i.kind === 'question' ? 'Build it' : 'Try again', 'aria-pressed': 'false', onclick: answer(m, i, { do: 'build', text: i.change }) }), el('button', { textContent: 'Leave it out', onclick: answer(m, i, { do: 'skip' }) })),
    i.suggest && text('p', 'soft', `Suggested: ${i.suggest}.${i.suggestWhy ? ' ' + i.suggestWhy : ''}`),
    i.kind !== 'waiting' && i.kind !== 'twice' && el('div', { style: 'margin-top:10px' }, field), why(m, i));
}

function readyRow(m, i) {
  const box = el('input', { type: 'checkbox', checked: true, 'aria-label': 'Build ' + i.title, onchange: answer(m, i, { do: 'skip' }) });
  return el('div', { className: 'row pick' }, box, el('div', {}, el('div', { className: 'top' }, el('b', { textContent: i.title }), i.answered && el('button', { className: 'link', textContent: 'Change your answer', onclick: answer(m, i, null) })), el('p', { textContent: i.change }), before(i), i.on && text('p', 'soft', `Waits for your answer on ${i.on.join(' and ')}, because it builds on it.`), place(m, i), why(m, i)));
}
const act = (m, i, what, more = {}) => go(async () => { await api(what, { id: m.id, item: i.id, ...more }); await draw(); });
const leftRow = (m, i) => el('div', { className: 'row' }, el('div', { className: 'top' }, el('b', { textContent: i.title }), i.label === 'You left it out' ? el('button', { className: 'link', textContent: 'Put it back', onclick: answer(m, i, null) }) : i.undone ? el('button', { className: 'link', textContent: 'Put it back', onclick: act(m, i, 'redo') }) : text('span', 'tag' + (i.ok ? ' ok' : i.ok === false ? ' look' : ''), i.label + (i.ok ? ', not in the code' : ''))), i.notes.map((n) => text('p', 'look', n)), why(m, i));
const builtRow = (m, i) => el('div', { className: 'row' }, el('div', { className: 'top' }, el('b', { textContent: i.title }), text('span', 'tag ' + (i.ok ? 'ok' : i.ok === false ? 'look' : ''), i.state === 'already' ? 'Already there' : i.ok ? 'Checked' : i.ok === false ? 'Look at this' : 'Not checked')),
  el('p', { textContent: i.change }), i.state === 'already' ? text('p', 'soft', i.summary) : [i.summary && text('p', 'soft', i.summary), i.affects && text('p', 'soft', i.affects), i.adjusts.length > 0 && text('p', 'soft', `Then adjusted: ${i.adjusts.join('. ')}`)], i.notes.map((n) => text('p', 'look', n)), i.line && el('div', { className: 'code' }, el('code', {}, el('span', { className: 'soft', textContent: i.file + '  ' }), i.line)), i.commit && text('p', 'soft', `Commit ${i.commit.slice(0, 7)}, ${many(i.files.length, 'file')}${i.repaired ? ', repaired once after a failed check' : ''}`), why(m, i),
  i.commit && choice(m, i));
// Each change can be kept, taken out or adjusted by itself.
function choice(m, i) {
  const busy = state.job && !state.job.done && state.job.meeting === m.id;
  const field = el('input', { type: 'text', placeholder: 'Make it a bit bigger', 'aria-label': 'What should be different about ' + i.title });
  const doIt = go(async () => { if (field.value.trim()) { await api('adjust', { id: m.id, item: i.id, text: field.value.trim() }); await draw(); } });
  field.addEventListener('keydown', (e) => { if (e.key === 'Enter') doIt(e); });
  const box = el('div', { className: 'hide', style: 'display:flex;gap:10px;margin-top:10px' }, field, el('button', { textContent: 'Adjust', disabled: busy, onclick: doIt }));
  return [el('div', { className: 'opts' }, el('button', { textContent: i.kept ? 'Kept' : 'Keep', 'aria-pressed': String(i.kept), disabled: busy, onclick: act(m, i, 'keep', { yes: !i.kept }) }), el('button', { textContent: 'Undo this change', disabled: busy, onclick: act(m, i, 'undo') }), el('button', { textContent: 'Adjust it', disabled: busy, onclick: () => { box.classList.toggle('hide'); field.focus(); } })), box];
}
const command = (label, cmd) => el('div', { style: 'margin-top:12px' }, text('p', 'soft', label), el('div', { className: 'code' }, el('code', { textContent: cmd }), el('button', { textContent: 'Copy', onclick: (e) => { const b = e.currentTarget; navigator.clipboard.writeText(cmd).then(() => { b.textContent = 'Copied'; }); } })));

function documents(m, busy) {
  const field = el('input', { type: 'text', placeholder: 'Notes for the client, or how the checkout works', 'aria-label': 'What the document or diagram should show' });
  const send = (kind) => go(async () => { await api('make', { id: m.id, want: field.value.trim(), kind }); await draw(); });
  const pic = (d) => el('img', { className: 'shot', style: 'max-height:none', alt: d.title, src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(d.svg) });
  return [el('h2', {}, 'Documents and diagrams'),
    m.made.length > 0 && el('div', { className: 'rows' }, m.made.map((d) => el('div', { className: 'row' }, el('div', { className: 'top' }, el('b', { textContent: d.title }), el('button', { className: 'link', textContent: 'Delete', onclick: go(async () => { await api('unmake', { id: m.id, made: d.id }); await draw(); }) })),
      d.kind === 'diagram' ? pic(d) : d.parts.map((p) => [p.heading && el('p', { style: 'margin-top:12px;font-weight:560', textContent: p.heading }), el('ul', {}, p.points.map((x) => el('li', {}, x.text + ' ', el('span', { className: 'soft', textContent: `${x.at} ${x.speaker}`, title: x.quote }))))]),
      d.dropped > 0 && text('p', 'soft', `${many(d.dropped, 'point')} left out, because the meeting has no words that show ${d.dropped === 1 ? 'it' : 'them'}.`),
      el('div', { className: 'opts' }, el('button', { textContent: 'Copy as text', onclick: (e) => { const b = e.currentTarget; navigator.clipboard.writeText(d.markdown).then(() => { b.textContent = 'Copied'; }); } }), el('button', { textContent: 'Save', onclick: () => save(new Blob([d.svg || d.markdown], { type: d.svg ? 'image/svg+xml' : 'text/markdown' }), d.title.replace(/[^\p{L}\p{N} _-]/gu, '') + (d.svg ? '.svg' : '.md')) }))))),
    el('div', { style: 'display:flex;gap:10px;margin-top:10px;flex-wrap:wrap' }, field, el('button', { textContent: 'Write a document', disabled: busy, onclick: send('document') }), el('button', { textContent: 'Draw a diagram', disabled: busy, onclick: send('diagram') })),
    text('p', 'soft', 'Made only from what was said in this meeting, and kept on this computer.')];
}

function transcript(m) {
  return el('details', { style: 'margin-top:44px' }, el('summary', { textContent: 'Read the whole meeting' }), m.lines.map((l) => el('div', { className: 'line' }, el('time', { textContent: l.at }), l.kind === 'event' ? text('div', 'soft', l.text) : l.kind === 'screen' ? el('div', { className: 'soft' }, `${l.speaker || 'Someone'} ${l.back ? 'went back to screen' : 'shared screen'} ${l.id} `, el('button', { className: 'link', textContent: 'Show', onclick: (e) => { const b = e.currentTarget; b.replaceWith(shot(m, l.id)); } })) : el('div', {}, el('b', { textContent: l.speaker, style: 'font-weight:560' }), l.kind === 'chat' ? text('span', 'soft', ' in chat ') : ' ', l.text))));
}

function people(m) {
  if (!m.heard.length) return null;
  const fields = m.heard.map((n) => [n, el('input', { type: 'text', value: m.names[n] || n, 'aria-label': 'Name for ' + n })]);
  return el('details', { style: 'margin-top:14px' }, el('summary', { textContent: 'Fix or join names' }), text('p', 'soft', 'Give two lines the same name to join them.' + (m.sorted && !m.run ? ' The decisions are then sorted again.' : '')), fields.map(([n, f]) => el('label', { className: 'field' }, el('span', { textContent: n }), f)), el('div', { className: 'acts', style: 'margin-top:12px' }, el('button', { textContent: 'Save names', onclick: go(async () => { await api('names', { id: m.id, names: Object.fromEntries(fields.map(([n, f]) => [n, f.value])) }); await draw(); }) })));
}

function chooser(m, n) {
  const box = el('div');
  const known = state.settings.projects;
  const field = el('input', { type: 'text', value: project ? project.root : known[0] || '', placeholder: 'Path to the project folder', 'aria-label': 'Project folder', list: 'known' });
  const info = el('p', { className: 'soft', style: 'margin-top:8px' });
  const located = m.review.open.some((i) => i.where) ;
  const button = el('button', { className: 'main', textContent: located ? `Build ${many(n, 'change')}` : `Find the ${n === 1 ? 'place' : 'places'} in the code`, disabled: true });
  const look = async () => {
    if (!field.value.trim()) return;
    project = await api('project', { folder: field.value });
    info.className = project.ok ? 'soft' : 'look';
    info.textContent = project.ok ? `${project.name}, from ${project.branch}. ${project.checks.length ? 'Checks: ' + project.checks.map((c) => c.name).join(', ') + '.' : 'No tests or build were found, so changes can’t be tested.'}${project.unsaved ? ` ${many(project.unsaved, 'file')} not committed yet, which the new branch won’t include.` : ''}` : project.why;
    button.disabled = !project.ok || !n;
  };
  field.addEventListener('change', go(look));
  button.addEventListener('click', go(async () => { await look(); if (project.ok) { await api(located ? 'build' : 'locate', { id: m.id, folder: project.root }); await draw(); } }));
  look().catch(() => {});
  box.append(el('h2', {}, 'Make the changes'), text('p', 'soft', located ? 'On a new branch, in a separate copy. Your own folder isn’t touched, and nothing is pushed.' : 'First the app looks up where each change belongs, so you can check it. Nothing is edited yet.'), el('label', { className: 'field' }, el('span', { textContent: 'Project folder' }), field), el('datalist', { id: 'known' }, known.map((k) => el('option', { value: k }))), info, el('div', { className: 'acts', style: 'margin-top:14px' }, button));
  return box;
}

async function meeting() {
  const m = await api('meeting/' + encodeURIComponent(here));
  document.title = m.title;
  const r = m.review;
  const run = m.run;
  const audit = run && run.audit;
  const mine = state.job && state.job.meeting === m.id ? state.job : null;
  const busy = mine && !mine.done;
  const ready = r ? r.open.filter((i) => i.kind === 'ready') : [];
  const wheres = r ? r.open.filter((i) => i.kind === 'where').length : 0;
  const ask = r ? r.open.filter((i) => i.kind !== 'ready' && i.kind !== 'waiting') : [];
  const wait = r ? r.open.filter((i) => i.kind === 'waiting') : [];
  const s = m.summary;
  const headline = !r ? null : audit ? `${s.built} built${s.look ? `, ${s.look} to look at` : audit.clean ? ' and checked' : ''}. ${s.open ? many(s.open, 'question') + ' for you. ' : ''}${s.left} left out.` : `${many(ready.length + wait.length, 'change')} agreed, ${ask.length ? many(ask.length, 'question') + ' for you, ' : ''}${s.left} left out.`;
  main.replaceChildren(...[
    el('button', { className: 'link', textContent: 'All meetings', onclick: go(async () => { here = null; await draw(); }) }),
    el('h1', { textContent: m.title, style: 'margin-top:14px' }),
    text('p', 'soft', [day(m.startedAt), m.people.join(', ')].filter(Boolean).join('. ')),
    headline && el('p', { textContent: headline, style: 'margin-top:14px;font-size:17px' }),
    m.sorted && m.sorted.summary && text('p', '', m.sorted.summary),
    problem && text('div', 'note', problem),
    !busy && limitNote(),
    mine && mine.done && mine.error && mine.error.kind !== 'stopped' && el('div', { className: 'note' }, mine.error.message + (mine.error.kind === 'limit' ? ' Finished work is kept. Come back when the limit resets and go on from here.' : mine.error.kind === 'signin' ? ' Sign in, then go on from here. Finished work is kept.' : '')),
    !r && el('div', { className: 'acts' }, el('button', { className: 'main', textContent: 'Sort the decisions', disabled: busy, onclick: go(async () => { await api('sort', { id: m.id }); await draw(); }) })),
    !r && !state.demo && text('p', 'soft', `This sends the meeting’s words and pictures to ${state.engines.find((e) => e.id === state.use.sort)?.name || 'your AI program'}, under your own account. That’s about ${count(m.estimate)} tokens to start with.`),
    audit && audit.reviewError && el('div', { className: 'note' }, `The reviewer didn’t finish: ${audit.reviewError.message} `, el('button', { className: 'link', textContent: 'Review again', onclick: go(async () => { await api('audit', { id: m.id }); await draw(); }) })),
    run && run.state === 'built' && !audit && !busy && el('div', { className: 'acts' }, el('button', { className: 'main', textContent: 'Check the changes', onclick: go(async () => { await api('audit', { id: m.id }); await draw(); }) })),
    ask.length > 0 && el('h2', {}, 'For you to decide'), ask.length > 0 && el('div', { className: 'rows' }, ask.map((i) => openRow(m, i))),
    r && r.built.length > 0 && el('h2', {}, 'Built'), r && r.built.length > 0 && el('div', { className: 'rows' }, r.built.map((i) => builtRow(m, i))),
    run && run.shots && run.shots.length > 0 && el('h2', {}, 'Before and after'), run && run.shots && run.shots.length > 0 && el('div', { className: 'rows' }, run.shots.map((x) => el('div', { className: 'row' }, el('div', { className: 'top' }, el('b', { textContent: x.page || 'Pictures' }), x.same && text('span', 'tag look', 'Looks the same')), x.error ? text('p', 'soft', x.error) : el('div', { className: 'two' }, ['before', 'after'].map((k) => el('figure', {}, el('figcaption', { textContent: k === 'before' ? 'Before' : 'After' }), shotOf(m, x[k], k))))))),
    audit && (audit.extras.length > 0 || audit.branch.length > 0) && el('h2', {}, 'Also look at'),
    audit && audit.branch.map((b) => text('div', 'note', b)),
    audit && audit.extras.length > 0 && el('div', { className: 'rows' }, audit.extras.map((x) => el('div', { className: 'row' }, el('p', { textContent: x.note }), el('div', { className: 'code' }, el('code', {}, el('span', { className: 'soft', textContent: x.file + '  ' }), x.line))))),
    ready.length + wait.length > 0 && el('h2', {}, run ? 'Not built yet' : 'Will be built'), ready.length + wait.length > 0 && el('div', { className: 'rows' }, [...ready, ...wait].map((i) => readyRow(m, i))),
    r && !busy && ready.length + wait.length + wheres > 0 && chooser(m, ready.length + wait.length + r.open.filter((i) => i.kind === 'where' && i.whereAnswer).length),
    r && r.left.length > 0 && el('h2', {}, 'Left out'), r && r.left.length > 0 && el('div', { className: 'rows' }, r.left.map((i) => leftRow(m, i))),
    r && m.sorted.jobs.length > 0 && el('h2', {}, 'Other jobs', text('span', '', 'no code needed')), r && m.sorted.jobs.length > 0 && el('div', { className: 'rows' }, [...m.sorted.jobs].sort((a, b) => (!a.who - !b.who) || a.who.localeCompare(b.who)).map((j) => el('div', { className: 'row' }, el('div', { className: 'top' }, el('b', { textContent: j.what }), text('span', 'tag', [j.who || 'Person not given', j.when].filter(Boolean).join(', '))), quote(j)))),
    r && m.sorted.loose.length > 0 && el('h2', {}, 'Sounded like a decision, but isn’t on the list'), r && m.sorted.loose.map(quote),
    r && m.sorted.warned.length > 0 && el('h2', {}, 'Ignored on purpose'), r && m.sorted.warned.map((w) => [text('p', 'soft', w.why), quote(w)]),
    audit && r.built.some((i) => i.commit) && el('div', {}, el('h2', {}, 'Your next step'), command('Look at the changes', `git diff ${run.base.slice(0, 10)} ${run.branch}`), command(`Take them into ${run.baseBranch}, when you’re happy`, `git switch ${run.baseBranch} && git merge ${run.branch}`)),
    r && el('div', { className: 'acts', style: 'margin-top:36px' }, el('button', { textContent: 'Copy the list for the team', title: 'Copies the decisions as text. The app sends nothing.', onclick: (e) => { const b = e.currentTarget; navigator.clipboard.writeText(m.teamText).then(() => { b.textContent = 'Copied'; }); } }), el('button', { textContent: 'Save the review as a file', onclick: go(async () => { const x = await fetch('/api/report/' + encodeURIComponent(m.id), { headers: { 'x-teammate': key } }); save(await x.blob(), m.title.replace(/[^\p{L}\p{N} _-]/gu, '') + ' review.html'); }) }), !busy && !run && el('button', { textContent: 'Sort again', onclick: go(async () => { await api('sort', { id: m.id }); await draw(); }) })),
    r && documents(m, busy),
    transcript(m),
    people(m),
    m.used.steps > 0 && text('p', 'soft', m.used.in + m.used.out + m.used.cached ? `Used so far: ${count(m.used.in + m.used.out)} tokens${m.used.cached ? ` and ${count(m.used.cached)} read from the cache, which count for less` : ''}, over ${many(m.used.steps, 'step')}.${m.used.unknown ? ` ${many(m.used.unknown, 'step')} didn’t report any number.` : ''}` : `${many(m.used.steps, 'step')} so far. The AI program didn’t report how much they used.`),
    el('div', { style: 'margin-top:20px' }, el('button', { className: 'link', textContent: 'Delete this meeting from the app', onclick: async (e) => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Delete it for good? The branch stays in your project.'; return; } await api('remove', { id: m.id }); here = null; draw(); } })),
  ].flat(3).filter(Boolean));
}

let running = false;
function progress() {
  const j = state.job;
  const on = j && !j.done;
  live.classList.toggle('hide', !on);
  if (on) live.replaceChildren(el('span', { textContent: j.say }), el('button', { textContent: 'Stop', onclick: go(() => api('stop', {})) }));
  return on;
}
async function draw() {
  try { state = await api('state'); } catch (e) { main.replaceChildren(el('h1', { textContent: 'Not connected' }), text('p', 'soft', e.message)); return; }
  engineLine();
  if (here) { try { await meeting(); } catch (e) { here = null; problem = e.message; first(); } } else { document.title = 'Meet Teammate'; first(); }
  running = progress();
}
setInterval(async () => {
  if (!running) return;
  try { state = await api('state'); } catch { return; }
  if (!progress()) { running = false; await draw(); }
}, 700);
document.getElementById('home').onclick = () => { here = null; problem = ''; draw(); };
draw();
