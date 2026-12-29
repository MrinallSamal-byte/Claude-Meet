// The review as one file that can be kept or sent on. No scripts, nothing loaded from outside.
import { clock } from './timeline.mjs';
import { svg } from './made.mjs';
import { answeredSince, plan, told } from './work.mjs';

const h = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const NAMES = { deferred: 'Deferred', rejected: 'Rejected', brainstorm: 'Idea only', conflict: 'Needs you', skipped: 'You left it out', finalized: 'Not built' };

// One place that decides what the review says, for the page, the file and the terminal.
export function review(m) {
  const run = m.run;
  const items = plan(m);
  const audit = run && run.audit;
  const places = m.places;
  const rows = { built: [], open: [], left: [] };
  const NOT_YET = 'Not reviewed yet.';
  const seen = (a) => (!a ? { ok: null, notes: [] } : !a.ok && a.notes.length === 1 && a.notes[0] === NOT_YET ? { ok: null, notes: [], unseen: true } : { ok: a.ok, notes: a.notes });
  for (const i of items) {
    const r = run && run.items[i.id];
    const answers = [...(i.answer && !i.change.includes(i.answer) ? [i.answer] : []), ...(i.more || []).map((x) => (x.question && !/\s/.test(x.text.trim()) ? `${x.question} ${x.text}` : x.text))].join('. ');
    const given = (q) => ((i.more || []).find((x) => x.question === String(q || '').slice(0, 400)) || {}).text || '';
    const base = { id: i.id, title: i.title, change: i.change, quotes: i.quotes, agreement: i.agreement, earlier: i.earlier, screens: i.screens, reason: i.reason, status: i.status, answered: !!i.answered, answer: answers, given: i.said || '', sorted: i.sorted, none: i.none || '', question: i.question, options: i.options, suggest: i.suggest || '', suggestWhy: '', holds: i.holds, before: i.before || null, words: i.place && i.place.words, where: (places && places.items[i.id] && places.items[i.id].change === i.change && places.items[i.id]) || null, whereAnswer: i.whereAnswer || '' };
    if (i.status === 'conflict') rows.open.push({ ...base, kind: 'question' });
    else if (i.status !== 'finalized') { const a = audit && audit.left[i.id]; rows.left.push({ ...base, label: NAMES[i.status], ...seen(a) }); }
    else if ((!r || r.state === 'waiting') && base.where && base.where.twin && !base.where.question && !base.where.already && !i.twice) rows.open.push({ ...base, kind: 'twice', question: `A change like this is already on your branch ${base.where.twin.branch}${base.where.twin.file ? ` (${base.where.twin.file})` : `: “${base.where.twin.commit}”`}. Build it here too?`, options: ['Build it here too'] });
    else if (!r || r.state === 'waiting') rows.open.push({ ...base, kind: base.where && base.where.question ? (base.where.about === 'how' ? 'how' : 'where') : run ? 'waiting' : 'ready', ...(base.where && base.where.question ? { side: true, given: base.where.about === 'how' ? given(base.where.question) : i.whereAnswer || '', will: (i.whereAnswer || '') !== (places.items[i.id].whereAnswer || '') || told(i) !== (places.items[i.id].answer || ''), question: base.where.question, options: base.where.options, suggest: base.where.suggest, suggestWhy: base.where.suggestWhy } : {}) });
    else if (r.state === 'undone') { const a = audit && audit.left[i.id]; rows.left.push({ ...base, undone: true, label: 'You took it out', ...seen(a) }); }
    else if (r.state === 'merged') rows.built.push({ ...base, state: 'merged', files: r.files || [], summary: r.summary, affects: '', adjusts: r.adjusts || [], notes: [], ok: null });
    else if (r.state === 'done' || r.state === 'already') { const a = audit && audit.items[i.id]; rows.built.push({ ...base, state: r.state, commit: r.commit, lines: r.lines || '', files: r.files || [], summary: r.summary, affects: r.affects || '', adjusts: r.adjusts || [], kept: !!r.kept, repaired: r.repaired, checks: r.checks, ...(r.state === 'already' ? { ok: null, notes: [] } : seen(a)), file: a && a.file, line: a && a.line }); }
    else if (r.state === 'held-up') rows.open.push({ ...base, kind: 'waiting', onIds: r.on, on: r.on.map((id) => (items.find((x) => x.id === id) || {}).title).filter(Boolean) });
    else if (r.state === 'held' || r.state === 'broke') { const question = r.state === 'held' ? (r.why || []).join(' ') : `This broke ${(r.failed || []).join(' and ')}, so it isn’t on the branch.`; rows.open.push({ ...base, side: true, will: answeredSince(i, r), kind: r.state, question, given: given(question), options: [], suggest: '', why: r.why || [], ask: !!r.ask, lines: r.patch || '', failed: r.failed, tail: r.tail }); }
    else rows.open.push({ ...base, given: r.place ? i.whereAnswer || '' : r.twice ? '' : given(r.question), side: r.state === 'question' && !r.twice, will: answeredSince(i, r), suggest: r.suggest || '', suggestWhy: r.suggestWhy || '', kind: r.place ? 'where' : r.how ? 'how' : r.twice ? 'twice' : r.state, ...(r.options ? { options: r.options } : {}), question: r.question || i.question, why: r.why || [], ask: !!r.ask, lines: r.patch || '', failed: r.failed, tail: r.tail });
  }
  // What waits for another answer can't be built before that one is there.
  for (const x of rows.open) if (x.onIds) x.blocked = x.onIds.some((id) => rows.open.some((o) => o.id === id && !o.will && !['ready', 'waiting'].includes(o.kind)));
  rows.built.sort((a, b) => (a.state === 'merged') - (b.state === 'merged'));
  return rows;
}

// A short text to paste into the team's chat before anything is built.
export function teamText(m) {
  const items = plan(m);
  const pick = (s) => items.filter((i) => i.status === s);
  const part = (name, list, f) => (list.length ? `\n${name}\n${list.map((i) => '- ' + f(i)).join('\n')}\n` : '');
  const jobs = (m.sorted && m.sorted.jobs) || [];
  return `${m.timeline.title}: is this what we agreed?\n${part('Will change', pick('finalized'), (i) => i.change)}${part('Still open', pick('conflict'), (i) => i.question)}${part('Later', pick('deferred'), (i) => i.title)}${part('Not doing', pick('rejected'), (i) => i.title)}${part('Other jobs', jobs, (j) => `${j.what} (${j.who || 'person not given'}${j.when ? ', ' + j.when : ''})`)}\nPlease say so if something is wrong.`;
}

export function summary(m) {
  const v = review(m);
  const run = m.run;
  const a = run && run.audit;
  const here = v.built.filter((i) => i.state !== 'merged');
  const good = v.built.filter((i) => i.ok).length;
  const look = v.built.filter((i) => i.ok === false).length + v.left.filter((i) => i.ok === false).length + (a ? a.extras.length + a.branch.length : 0);
  return { built: here.length, good, look, kept: v.built.filter((i) => i.kept).length, open: v.open.filter((i) => !i.will).length, left: v.left.length, merged: !!(run && run.merged && !run.merged.undone) };
}

// whole: also everything that was said and shown.
export function html(m, { whole = true } = {}) {
  const tl = m.timeline;
  const v = review(m);
  const run = m.run || {};
  const a = run.audit;
  const pic = (id) => (tl.pictures[id] ? `<img alt="Shared screen ${h(id)}" src="data:image/${tl.pictures[id].type};base64,${tl.pictures[id].base64}">` : '');
  const quote = (q) => `<blockquote><time>${h(q.at)}</time> <b>${h(q.speaker)}</b> “${h(q.quote)}”</blockquote>`;
  const proof = (i) => [...new Map([...i.quotes, ...i.agreement].map((q) => [q.line + q.quote, q])).values()].sort((x, y) => x.t - y.t).map(quote).join('') + i.screens.map(pic).join('');
  const mark = (ok) => (ok === true ? '<span class="ok">AI checked</span>' : ok === false ? '<span class="look">Look at this</span>' : '<span class="soft">Not checked</span>');
  const notes = (n) => (n.length ? `<ul class="look">${n.map((x) => `<li>${h(x)}</li>`).join('')}</ul>` : '');
  const built = v.built.map((i) => `<article><h3>${h(i.title)} ${i.state === 'merged' ? '<span class="soft">Merged earlier</span>' : i.state === 'already' ? '<span class="soft">Already there</span>' : mark(i.ok)}</h3><p>${h(i.change)}</p>${i.summary && i.state !== 'already' ? `<p>${h(i.summary)}${i.affects ? ' ' + h(i.affects) : ''}</p>` : ''}${i.adjusts.length ? `<p>Then adjusted: ${h(i.adjusts.join('. '))}</p>` : ''}${notes(i.notes)}${i.lines ? `<details><summary>All changed lines</summary><pre>${h(i.lines)}</pre></details>` : ''}<p class="soft">${i.commit ? `Commit ${h(i.commit.slice(0, 7))} in ${h(i.files.join(', '))}` : h(i.summary)}${i.answer ? `. You decided: ${h(i.answer)}` : i.answered ? '. You decided this on the review page' : ''}</p>${i.earlier.length ? `<p class="soft">Earlier versions, not used: ${i.earlier.map((e) => `<s>${h(e.value)}</s>`).join(', ')}</p>` : ''}${proof(i)}</article>`).join('');
  const open = v.open.map((i) => `<article><h3>${h(i.title)}</h3><p>${h(i.kind === 'question' ? i.question : i.kind === 'broke' ? `Not kept: it broke ${(i.failed || []).join(', ')}.` : i.kind === 'held' ? (i.why || []).join(' ') : i.question || 'Not built yet.')}</p>${i.on ? `<p class="soft">Waits for: ${h(i.on.join(', '))}</p>` : ''}${i.options.length ? `<p class="soft">Options: ${h(i.options.join(' or '))}</p>` : ''}${i.suggest ? `<p class="soft">Suggested: ${h(i.suggest)}. ${h(i.suggestWhy)}</p>` : ''}${i.holds.map((x) => `<p class="soft">${h(x.why)}${x.quote ? ` <time>${h(x.at)}</time> ${h(x.speaker)}: “${h(x.quote)}”` : ''}</p>`).join('')}${proof(i)}</article>`).join('');
  const left = v.left.map((i) => `<article><h3>${h(i.title)} <span class="soft">${h(i.label)}</span> ${i.ok === true ? '<span class="ok">Not in the code</span>' : mark(i.ok)}</h3>${notes(i.notes)}<p class="soft">${h(i.reason)}</p>${i.quotes.map(quote).join('')}</article>`).join('');
  const extra = a && (a.extras.length || a.branch.length) ? `<h2>Also look at</h2>${[...a.branch.map((b) => `<p class="look">${h(b)}</p>`), ...a.extras.map((x) => `<article><p>${h(x.note)}</p><p class="code"><code>${h(x.file)}</code> <code>${h(x.line)}</code></p></article>`)].join('')}` : '';
  const checks = run.before ? Object.entries(run.before).map(([k, b]) => `${h(k)} ${b.ok ? 'passed' : 'didn’t pass'} before the changes`).join(', ') : '';
  const jobs = (m.sorted && m.sorted.jobs) || [];
  const shots = m.shots().length ? `<h2>Before and after</h2>${m.shots().map((x) => `<article><h3>${h(x.page)}${x.same ? ' <span class="look">looks the same</span>' : ''}</h3>${x.error ? `<p class="soft">${h(x.error)}</p>` : `<div class="two"><figure><figcaption>Before</figcaption><img alt="Before" src="${m.shotData(x.before)}"></figure><figure><figcaption>After</figcaption><img alt="After" src="${m.shotData(x.after)}"></figure></div>`}</article>`).join('')}` : '';
  const made = m.made.map((d) => `<article><h3>${h(d.title)}</h3>${d.kind === 'diagram' ? svg(d) : d.parts.map((p) => `${p.heading ? `<h4>${h(p.heading)}</h4>` : ''}<ul>${p.points.map((x) => `<li>${h(x.text)} <span class="soft">${h(x.at)} ${h(x.speaker)}: “${h(x.quote)}”</span></li>`).join('')}</ul>`).join('')}</article>`).join('');
  const record = `<h2>Everything that was said and shown</h2>${tl.lines.map((l) => (l.kind === 'event' ? `<p class="soft"><time>${clock(l.t)}</time> ${h(l.text)}</p>` : l.kind === 'screen' ? `<p class="soft"><time>${clock(l.t)}</time> ${h(l.speaker || 'Someone')} ${l.back ? 'went back to screen' : 'shared screen'} ${l.id}</p>${l.back ? '' : pic(l.id)}` : `<p><time>${clock(l.t)}</time> <b>${h(l.speaker)}</b>${l.kind === 'chat' ? ' <span class="soft">in chat</span>' : ''} ${h(l.text)}</p>`)).join('')}`;
  const s = summary(m);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${h(tl.title)}: review</title><style>:root{color-scheme:light dark;--ink:#1b1b19;--soft:#5b594f;--line:#e2dfd3;--bg:#fbfaf7;--ok:#1d6b45;--look:#8f4f00}@media(prefers-color-scheme:dark){:root{--ink:#f1efe8;--soft:#a9a69b;--line:#33322e;--bg:#171715;--ok:#5cc792;--look:#eab566}}body{font:15px/1.55 system-ui,sans-serif;color:var(--ink);background:var(--bg);max-width:760px;margin:0 auto;padding:48px 24px 80px}h1{font-size:27px;line-height:1.2;letter-spacing:-.015em;margin:0}h2{font-size:19px;margin:44px 0 4px}h3{font-size:16px;margin:0 0 4px}article{border-top:1px solid var(--line);padding:18px 0}p{margin:4px 0}.soft,time{color:var(--soft)}h3 span{font-weight:400;font-size:14px;margin-left:6px}.ok{color:var(--ok)}.look{color:var(--look)}blockquote{margin:8px 0;padding-left:12px;border-left:2px solid var(--line)}img{max-width:100%;border:1px solid var(--line);border-radius:8px;margin-top:8px}code{font:13px/1.5 ui-monospace,Menlo,Consolas,monospace;overflow-wrap:anywhere}.code{border:1px solid var(--line);border-radius:8px;padding:8px 10px}pre{font:13px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}ul{margin:4px 0;padding-left:18px}.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}figure{margin:8px 0 0}figcaption{color:var(--soft);font-size:13px}h4{margin:14px 0 0}svg{max-width:100%;height:auto;border:1px solid var(--line);border-radius:8px}</style>
<h1>${h(tl.title)}</h1><p class="soft">${h((tl.startedAt || '').slice(0, 10))}${tl.people.length ? '. ' + h(tl.people.join(', ')) : ''}</p>
${m.sorted && m.sorted.summary ? `<p>${h(m.sorted.summary)}</p>` : ''}<p>${s.built} built, ${s.open} for you to decide, ${s.left} left out.${run.branch ? ` Branch <code>${h(run.branch)}</code> in ${h(run.project)}.` : ''}${s.look ? ` <span class="look">${s.look} to look at.</span>` : a && a.clean ? ' <span class="ok">Every change matches a decision.</span>' : ''}</p>${checks ? `<p class="soft">${checks}.</p>` : ''}${a && a.reviewError ? `<p class="look">The reviewer didn’t finish: ${h(a.reviewError.message)}</p>` : ''}
${open ? `<h2>For you to decide</h2>${open}` : ''}${built ? `<h2>Built</h2>${built}` : ''}${extra}${shots}${left ? `<h2>Left out</h2>${left}` : ''}${jobs.length ? `<h2>Other jobs</h2>${jobs.map((j) => `<article><h3>${h(j.what)} <span class="soft">${h(j.who || 'Person not given')}${j.when ? ', ' + h(j.when) : ''}</span></h3>${quote(j)}</article>`).join('')}` : ''}${made ? `<h2>Documents and diagrams</h2>${made}` : ''}${whole ? record : ''}</html>`;
}
export { clock };
