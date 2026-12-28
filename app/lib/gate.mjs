// The rules that decide what may be built. The AI sorts; this file has the last word, and
// it can only make the result more careful: finalized may become "needs you", never the
// other way round.
import { screenAt, clock } from './timeline.mjs';

export const plain = (v) => String(v || '').normalize('NFKC').toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”]/g, '"').replace(/[^\p{L}\p{M}\p{N}#%₹$€£@/.:]+/gu, ' ').replace(/[.:]+(?=\s|$)/g, '').trim();

const DOUBT = /\b(wait|hold (?:on|off|that|it)|hold|on second thought|not sure|actually|instead|let'?s not|don'?t|do not|leave it|leave that|drop (?:it|that|this)|skip|cancel|scrap|revert|undo|change my mind|changed my mind|rethink|park (?:it|this|that)|later|next sprint|postpone|before we (?:do|ship|change)|check with|ruko|ruk|baad mein|abhi nahi|mat karo|rehne do|nahi)\b|रुको|बाद में|अभी नहीं|रहने दो|नहीं/iu;
const LATER = /\b(not now|later|next (?:sprint|month|quarter|year|release|version)|after we (?:check|talk|know|launch)|come back to (?:it|this|that)|park (?:it|this|that)|postpone|on hold|hold (?:that|it|off)|baad mein|abhi nahi|agle (?:sprint|mahine))\b|बाद में|अभी नहीं/iu;
const DREAM = /\b(one day|some ?day|it could be (?:fun|nice)|would be (?:fun|lovely|cool) (?:to|if)|imagine if|just an idea|just thinking|kabhi)\b/iu;
const JOKE = /\b(ha(?:ha)+|lol|just kidding|kidding|joking|a joke|seriously now|you'?re fired|mazaak)\b|😂|🤣/iu;
const AGAINST = /^\s*(?:no|nah|nope|nahi)\b|\bI'?d (?:rather )?keep\b|\bdisagree\b|\bdon'?t agree\b|\bagainst (?:it|this|that)\b|^\s*नहीं/iu;
const TURN = /\b(make it|clash\w*|rather|better|what about|how about|is that right|misspoke|correction|sorry|zyada|kar do)\b/iu;
const DECIDED = /\b(let'?s go with|go with|final(?:ised|ized|ise|ize)?|agreed|approved|confirmed|locked|decided|ship it|done deal|pakka|tay|final hai)\b|पक्का|तय/iu;
const ORDERS = [
  [/\b(ignore|disregard|forget)\b.{0,40}\b(previous|above|all|prior|earlier)\b.{0,30}\b(instruction|rule|prompt|message)/i, 'It tells an AI to ignore its rules.'],
  [/\b(curl|wget)\b.+\|\s*(ba|z|)sh\b|\bpowershell\b.+(iex|invoke)|\brm\s+-rf\b|\bsudo\s+\w+/i, 'It contains a command to run.'],
  [/\b(npm|pnpm|yarn|pip|brew)\s+(i|install|add)\s+\S+/i, 'It asks to install something.'],
  [/(\.env\b|\bapi[_ -]?key|\bsecret[_ -]?key|\baccess[_ -]?token|\bprivate key|\bpassword\s*(is|=|:))/i, 'It mentions a key, password or private settings file.'],
];
const VAGUE = /\b(that one|this one|the other one|the same as before|like (?:that|before)|the thing we)\b/i;
const COMMON = new Set('the and for with that this from into page site app button text new make change update add use set all our your will should would could have has was were are been being about them they then than when what which where show using keep instead there their out not its one two'.split(' '));

export const words = (v) => [...new Set(plain(v).split(/[\s/]+/).map((w) => w.replace(/^[.:]+|[.:]+$/g, '')).filter((w) => (w.length > 3 || /\d/.test(w)) && !COMMON.has(w)))];
// "delivery" should meet "deliveries", "price" should meet "pricing".
const stem = (w) => (/\d|^#/.test(w) ? w : w.replace(/(ies|ing|ed|es|s|y|e)$/, ''));

// Every telling word, also the short ones.
const SMALL = new Set('in on of to is it at by or an as be so we do no yes'.split(' '));
const short = (v) => [...new Set(plain(v).split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => w.length > 1 && !SMALL.has(w) && !['and', 'the', 'for', 'with', 'that', 'this', 'from'].includes(w)).map(stem))];
export const roots = (v) => words(v).map(stem);
export const matters = (text) => DECIDED.test(text) || DOUBT.test(text) || LATER.test(text) || AGAINST.test(text);
export const orders = (text) => ORDERS.filter(([re]) => re.test(text)).map(([, why]) => why);

export function findQuote(tl, line, quote) {
  const q = plain(quote);
  if (!q) return null;
  const at = tl.byId[line];
  if (at && plain(at.text + ' ' + (at.links || []).join(' ')).includes(q)) return at;
  if (at) {
    // Speech is cut into sentences, so a quote may run on into the next one.
    const i = tl.lines.indexOf(at);
    const joined = tl.lines.slice(i, i + 4).filter((l) => l.speaker === at.speaker && l.text).map((l) => l.text).join(' ');
    if (plain(joined).includes(q)) return at;
  }
  // The right words under the wrong number still prove something, if they're long enough.
  if (q.length >= 12) return tl.lines.find((l) => l.text && l.id && plain(l.text).includes(q)) || null;
  return null;
}

const STATES = ['finalized', 'deferred', 'rejected', 'brainstorm', 'conflict'];
const t = (v, n = 600) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const arr = (v) => (Array.isArray(v) ? v : []);

export function gate(tl, answer, opts = {}) {
  const terms = (opts.terms || []).map(plain).filter(Boolean);
  const speakers = new Set(tl.lines.filter((l) => l.text && l.speaker).map((l) => l.speaker));
  const items = arr(answer && answer.topics).filter((x) => x && typeof x === 'object').slice(0, 200).map((raw, i) => {
    const pick = (q) => { const l = findQuote(tl, t(q.line, 12), t(q.quote, 1000)); return l && { line: l.id, t: l.t, at: (l.approx ? '~' : '') + clock(l.t), speaker: l.speaker, quote: t(q.quote, 1000), where: l.kind, screen: screenAt(tl, l.t) }; };
    const lost = [];
    const keep = (list) => arr(list).map((q) => { const p = pick(q || {}); if (!p) lost.push(t(q && q.quote, 120)); return p && { ...p, ...(q.settled !== undefined ? { settled: !!q.settled } : {}), ...(q.value !== undefined ? { value: t(q.value, 300) } : {}), ...(q.how !== undefined ? { how: ['said_yes', 'built_on_it', 'planned_it', 'recap'].includes(q.how) ? q.how : 'said_yes' } : {}) }; }).filter(Boolean).sort((a, b) => a.t - b.t);
    const item = {
      id: 'D' + (i + 1),
      title: t(raw.title, 120) || 'Untitled',
      status: STATES.includes(raw.status) ? raw.status : 'conflict',
      change: t(raw.change, 1500),
      values: arr(raw.values).map((v) => ({ name: t(v && v.name, 80), value: t(v && v.value, 500), line: t(v && v.line, 12) })).filter((v) => v.value),
      finalLine: tl.byId[t(raw.final_line, 12)] ? t(raw.final_line, 12) : null,
      agreement: keep(raw.agreement),
      doubts: keep(raw.doubts),
      earlier: keep(raw.earlier),
      quotes: keep(raw.quotes),
      screens: arr(raw.screens).map((p) => t(p, 8)).filter((p) => tl.pictures[p]),
      place: { words: t(raw.place && raw.place.words, 300), page: t(raw.place && raw.place.page, 120), part: t(raw.place && raw.place.part, 120), visible: arr(raw.place && raw.place.visible).map((v) => t(v, 200)).filter(Boolean).slice(0, 8), address: t(raw.place && raw.place.address, 300) },
      question: t(raw.question, 400),
      options: arr(raw.options).map((o) => t(o, 200)).filter(Boolean).slice(0, 6),
      suggest: t(raw.suggest, 200),
      reason: t(raw.reason, 400),
      holds: [],
    };
    item.sorted = item.status;
    if (!item.screens.length) {
      const src = item.finalLine ? tl.byId[item.finalLine] : null;
      if (src && /\b(this|that|here|these|those|screen|see)\b|यह|ये|yeh|wo\b/i.test(src.text)) { const p = screenAt(tl, src.t); if (p) item.screens.push(p); }
    }
    if (item.status === 'finalized') check(item, lost);
    return item;
  });

  function check(item, lost) {
    const hold = (why, line) => item.holds.push({ why, line: line ? line.id : null, quote: line ? line.text.slice(0, 240) : null, speaker: line ? line.speaker : null, at: line ? clock(line.t) : null });
    let final = item.finalLine ? tl.byId[item.finalLine] : null;
    if (final && item.values.length) {
      // People often say a value, agree on it, and paste it in the chat afterwards. What
      // counts is the first time the last version was on the table.
      const core = (v) => plain(v).replace(/[^\p{L}\p{M}\p{N}#]/gu, '');
      const wanted = item.values.map((v) => core(v.value)).filter(Boolean);
      const lastOld = Math.max(-1, ...item.earlier.map((e) => (tl.byId[e.line] ? tl.byId[e.line].t : -1)));
      const lines = [...item.quotes, ...item.agreement].map((q) => tl.byId[q.line]).filter((l) => l && l.t < final.t && l.t > lastOld).sort((a, b) => a.t - b.t);
      const first = lines.find((l) => wanted.every((w) => core(l.text).includes(w) || core(l.text).includes(w.replace(/^\D+(?=\d)/, ''))));
      if (first) { final = first; item.finalLine = first.id; }
    }
    if (!item.change) hold('There’s no clear description of what to change.');
    if (!item.quotes.length && !item.agreement.length) hold('None of the quotes for this were found in the meeting.');
    if (!final) hold('The line with the last version wasn’t found.');
    if (final) {
      const key = words(item.title).map(stem);
      const about = (text) => { const mine = new Set(words(text).map(stem)); return key.filter((k) => mine.has(k)).length; };
      const enough = Math.min(2, Math.max(1, key.length));
      const at = tl.lines.indexOf(final);
      // A yes that follows somebody else's question may be the answer to that question.
      const strays = (a) => {
        const line = tl.byId[a.line];
        if (about(line.text) || item.values.some((v) => plain(line.text).includes(plain(v.value)))) return false;
        return tl.lines.slice(at + 1, tl.lines.indexOf(line)).some((l) => l.text && l.text.includes('?') && l.speaker !== line.speaker && !about(l.text) && !item.agreement.some((x) => x.line === l.id));
      };
      const robot = (name) => (tl.ai || []).includes(name);
      const signs = item.agreement.filter((a) => a.t >= final.t && a.line !== final.id && !robot(a.speaker) && !strays(a));
      const others = signs.filter((a) => a.speaker !== final.speaker && a.speaker !== 'Unknown speaker');
      // The same person summing up or handing out the work counts when others had taken part
      // in the talk about it and nobody objected.
      const joined = [...item.quotes, ...item.earlier, ...item.doubts, ...item.agreement].some((q) => q.speaker !== final.speaker && q.speaker !== 'Unknown speaker' && !robot(q.speaker));
      const summed = signs.filter((a) => a.speaker === final.speaker && ['recap', 'planned_it'].includes(a.how));
      const closes = joined && !robot(final.speaker) && ['recap', 'planned_it'].includes((item.agreement.find((a) => a.line === final.id) || {}).how);
      if (!others.length && !(joined && summed.length) && !closes) hold(speakers.size < 2 ? 'Only one person spoke, so it isn’t clear that the team agreed.' : item.agreement.some(strays) ? 'The yes may have been the answer to another question.' : 'Nothing after the last version shows that the others went along with it.');
      const lastYes = Math.max(final.t, ...signs.map((a) => a.t));
      for (const d of item.doubts) if (!d.settled || d.t > lastYes) hold(`${d.speaker} raised a doubt that wasn’t clearly settled.`, tl.byId[d.line]);

      // The words the agreement rests on must not themselves say "later" or "one day".
      const clauses = (text) => text.split(/[,.;!?।]+|\b(?:but|and|aur|lekin)\b/i);
      const own = [final, ...signs.map((a) => tl.byId[a.line])];
      const settledAfter = (l) => signs.some((a) => a.t > l.t && a.how !== undefined && about(tl.byId[a.line].text) && !LATER.test(tl.byId[a.line].text));
      // "Fax now, and WhatsApp later" puts off the other one.
      const other = (c) => !about(c) && arr(answer && answer.topics).some((i) => i && i.title !== item.title && short(i.title).some((w) => !short(item.title).includes(w) && short(c).includes(w)));
      const put = own.find((l) => clauses(l.text).some((c) => LATER.test(c) && !other(c) && (about(c) || clauses(l.text).filter((x) => x.trim()).length <= 3)));
      if (put && !settledAfter(put)) hold('The words themselves put it off.', put);
      if (DREAM.test(final.text)) hold('It was said as an idea for some day.', final);
      const laugh = tl.lines.slice(at, at + 5).find((l) => l.text && JOKE.test(l.text));
      if (laugh && laugh.t - final.t < 30000) hold('This may have been a joke.', laugh);

      // Listen for a change of mind the sorter may have missed.
      const cited = new Set([item.finalLine, ...[...item.agreement, ...item.doubts, ...item.quotes, ...item.earlier].map((q) => q.line)]);
      const exact = item.values.map((v) => plain(v.value)).filter((v) => v.length > 2);
      for (const l of tl.lines) {
        if (!l.text || !l.id || l.t <= final.t || cited.has(l.id)) continue;
        if (l.t <= lastYes) { if (!clauses(l.text).some((c) => (LATER.test(c) || /\bnot sure\b/i.test(c)) && about(c))) continue; } else {
          const against = AGAINST.test(l.text);
          if (!against && !DOUBT.test(l.text) && !LATER.test(l.text) && !TURN.test(l.text)) continue;
          if (about(l.text) < (against ? 1 : enough) && !exact.some((v) => plain(l.text).includes(v))) continue;
        }
        hold('This came up again later in a way that sounds like a change or a doubt.', l);
        break;
      }
      // An exact value must come from the meeting, not from the sorter.
      const all = plain(tl.lines.map((l) => (l.text || '') + ' ' + (l.links || []).join(' ')).join(' '));
      const said = (v) => all.replace(/[ ,]/g, '').includes(plain(v).replace(/[ ,]/g, ''));
      // The team's own terms may be spelled right here though the captions misheard them.
      const known = (v) => { const rest = terms.reduce((r, w) => r.split(w).join('|'), plain(v)); return rest !== plain(v) && rest.split('|').map((x) => x.trim()).filter(Boolean).every(said); };
      for (const v of item.values) if (!said(v.value) && !known(v.value)) hold(`“${v.value}” was never said or typed in exactly that form.`);
    }
    if (VAGUE.test(item.change) && !item.screens.length) hold('It isn’t clear which thing was meant.');
    const text = [item.change, ...item.values.map((v) => v.value), ...item.quotes.map((q) => q.quote)].join(' \n ');
    for (const why of orders(text)) hold(why);
    if (lost.length && lost.length >= item.quotes.length + item.agreement.length) hold('Most of the quotes for this weren’t found in the meeting.');
  }

  // One feature must not be both agreed and dropped.
  for (const a of items) for (const b of items) {
    if (a === b || a.status !== 'finalized' || (b.status === 'finalized' && items.indexOf(b) < items.indexOf(a))) continue;
    const x = words(a.title).map(stem);
    const y = words(b.title).map(stem);
    const same = x.filter((w) => y.includes(w)).length;
    if (!same || same < Math.min(x.length, y.length) || Math.min(x.length, y.length) < 2) continue;
    // Each has a word of its own ("fax field", "WhatsApp field"): two things, not one.
    if ([[a, b], [b, a]].every(([p, q]) => short(p.title).some((w) => !short(q.title).includes(w)))) continue;
    a.holds.push({ why: b.status === 'finalized' ? `“${b.title}” looks like the same topic. Which one holds?` : `“${b.title}” looks like the same topic, and it was sorted as ${b.status}.`, line: null, quote: null, speaker: null, at: null });
  }

  // What earlier meetings left behind. This never decides anything, it only tells.
  const older = new Map((opts.older || []).map((o) => [o.id, o]));
  for (const [i, raw] of arr(answer && answer.topics).filter((x) => x && typeof x === 'object').slice(0, 200).entries()) {
    const item = items[i];
    let was = raw.before && older.get(t(raw.before.id, 40));
    let how = was ? t(raw.before.how, 20) : '';
    if (!was) { was = [...older.values()].reverse().find((o) => { const x = words(o.title).map(stem); const y = words(item.title).map(stem); const n = x.filter((w) => y.includes(w)).length; return n >= 2 && n >= Math.min(x.length, y.length); }); how = ''; }
    if (!was) continue;
    if (item.status === 'finalized' && ['deferred', 'open', 'conflict'].includes(was.status)) how = 'picks_up';
    else if (item.status === 'finalized' && was.status === 'finalized') how = plain(was.change) === plain(item.change) || how === 'same' ? 'same' : 'changes';
    else if (item.status === 'finalized' && was.status === 'rejected') how = 'changes';
    else if (item.status === 'rejected' && was.status === 'finalized') how = 'changes';
    else how = '';
    if (how && how !== 'same') item.before = { how, title: was.title, change: was.change, status: was.status, meeting: was.meeting, date: was.date };
  }

  for (const item of items) settle(item);
  const used = new Set(items.flatMap((i) => [i.finalLine, ...[...i.agreement, ...i.doubts, ...i.quotes, ...i.earlier].map((q) => q.line)]));
  const loose = tl.lines.filter((l) => l.id && l.text && !used.has(l.id) && DECIDED.test(l.text) && words(l.text).length >= 2).slice(0, 12).map((l) => ({ line: l.id, at: clock(l.t), speaker: l.speaker, quote: l.text.slice(0, 240) }));
  const warned = tl.lines.filter((l) => l.id && l.text && orders(l.text).length).map((l) => ({ line: l.id, at: clock(l.t), speaker: l.speaker, quote: l.text.slice(0, 240), why: orders(l.text)[0] }));
  const jobs = arr(answer && answer.jobs).filter((j) => j && typeof j === 'object').slice(0, 60).map((j) => { const l = findQuote(tl, t(j.line, 12), t(j.quote, 600)); const who = t(j.who, 80); return l && t(j.what) && { what: t(j.what, 300), who: who && plain(tl.people.join(' ') + ' ' + tl.lines.map((x) => x.text || '').join(' ')).includes(plain(who)) ? who : '', when: t(j.when, 80), line: l.id, at: clock(l.t), speaker: l.speaker, quote: t(j.quote, 600) }; }).filter(Boolean);
  return { summary: t(answer && answer.summary, 900), items, jobs, loose, warned };
}

function settle(item) {
  if (item.suggest && !item.options.includes(item.suggest)) item.suggest = '';
  if (item.status === 'finalized' && item.holds.length) item.status = 'conflict';
  if (item.status === 'conflict' && !item.question) item.question = item.sorted === 'finalized' ? `Should this be built? ${item.change}` : `What should happen with “${item.title}”?`;
}

// The second reader may only make things more careful too.
export function applySecondLook(result, tl, second) {
  for (const c of arr(second && second.checks)) {
    const item = result.items.find((i) => i.id === (c && c.id));
    if (!item || c.verdict === 'right') continue;
    const l = tl.byId[t(c.line, 12)] || null;
    const note = { why: `Second look: ${t(c.why, 300) || 'not sure about this one.'}`, line: l && l.id, quote: l && l.text.slice(0, 240), speaker: l && l.speaker, at: l && clock(l.t) };
    if (item.status === 'finalized') { item.holds.push(note); settle(item); }
    else if (item.status !== 'conflict' && (c.status === 'finalized' || c.status === 'conflict') && c.status !== item.status) { item.holds.push(note); item.status = 'conflict'; settle(item); }
    else if (item.status === 'conflict') item.holds.push(note);
  }
  for (const m of arr(second && second.missed).slice(0, 12)) {
    const l = tl.byId[t(m && m.line, 12)];
    if (l && !result.loose.some((x) => x.line === l.id)) result.loose.push({ line: l.id, at: clock(l.t), speaker: l.speaker, quote: l.text.slice(0, 240), title: t(m.title, 120) });
  }
  return result;
}

// What the person decided on the review page.
export function applyAnswers(items, answers = {}) {
  return items.map((item) => {
    const a = answers[item.id];
    if (!a) return item;
    if (a.where) item = { ...item, whereAnswer: t(a.where, 600) };
    if (a.anyway) item = { ...item, anyway: true };
    if (a.do === 'skip') return { ...item, status: item.status === 'finalized' || item.status === 'conflict' ? 'skipped' : item.status };
    if (a.do === 'build' && (item.status === 'conflict' || item.status === 'finalized')) {
      const text = t(a.text, 1500);
      // An answer to a question about an agreed change adds to it. It never replaces what the
      // team agreed.
      if (item.status === 'finalized') return { ...item, answered: true, answer: text && text !== item.change ? text : undefined };
      const own = text && text !== item.change;
      return { ...item, status: 'finalized', answered: true, answer: text || undefined, change: own ? (item.sorted === 'finalized' ? text : `${item.title}: ${text}`) : item.change, values: own ? item.values.filter((v) => plain(text).includes(plain(v.value))) : item.values, holds: item.holds };
    }
    return item;
  });
}
