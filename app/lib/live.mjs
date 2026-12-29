// The teammate's manners during a call: when it raises its hand, when it may speak, and when
// it stops. Fixed rules decide all of that. The AI only offers a view and answers questions.
import { findQuote, matters, orders, plain, roots } from './gate.mjs';
import { echo, hear, sameSounding } from './invite.mjs';
import { confirm, showsOn } from './places.mjs';
import { opinionPrompt, talkPrompt } from './prompts.mjs';
import { sentences } from './voice.mjs';
import { clock, story } from './timeline.mjs';

export const RULES = {
  hands: 3, // raised at most this often in one call
  apart: 240000, // and this far apart
  up: 240000, // a hand nobody notices goes down again
  check: 1700, late: 8000, // a slow answer: says that it's looking, then writes it in the chat
  thinkEvery: 45000, thinkRest: 180000, thinkLines: 6, thinkMax: 100, // the gap grows while it has nothing to add
  pause: 2500, // people correct themselves first
  answers: 30,
  words: 65, // longest thing it says at once
};
const WORK = /\b(button|page|screen|site|app|header|footer|menu|link|form|field|price|colou?r|text|title|headline|image|photo|logo|login|sign ?up|checkout|cart|payment|email|search|filter|table|list|card|popup|banner|section|font|size|mobile|api|database|server|error|bug|feature|add|remove|change|move|rename|build|ship|release|badal\w*|hata\w*|jod\w*|lagा\w*)\b|बटन|पेज|रंग|कीमत|बदल|हटा|जोड़|फॉर्म/iu;
const HUMAN = /\bI(?:'| a|’)m (?:a |just a |also )?(?:human|(?:real )?person)\b|\bas a (?:human|person)\b|मैं (?:एक )?(?:इंसान|इन्सान)/i;
const KEY = /\b(?:sk|pk|ghp|gho|xox[abp]|AKIA|AIza)[-_\w]{8,}|\b(?:api|secret|access|private)[ _-]?(?:key|token)\b\s*(?:is|=|:)\s*\S*\d\S*|\bpass(?:word|code) (?:is|=|:)/i;
// A long run of letters and digits that isn't a path or a name is some kind of key.
const secret = (v) => KEY.test(v) || (v.match(/[\w+=-]{28,}/g) || []).some((w) => /\d/.test(w) && /[a-z]/i.test(w) && (w.match(/\d/g).length > 4 || /[A-Z]/.test(w) && /[a-z]/.test(w)));
// Naming a key's place is fine to say. A key itself is caught above.
const command = (v) => orders(v).some((w) => !/mentions a key/.test(w));
const share = (a, b) => { const s = new Set(b); return a.length ? a.filter((x) => s.has(x)).length / a.length : 0; };

// Lines of code that share rare words with what was just said. No AI, no cost.
export function match(site, text, max = 6) {
  if (!site) return [];
  if (!site.words) {
    site.words = new Map();
    for (const f of site.files.values()) if (!f.test) f.lines.forEach((l, i) => { if (l.length < 400) for (const w of new Set(roots(l.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_/.-]/g, ' ')))) { if (!site.words.has(w)) site.words.set(w, []); const at = site.words.get(w); if (at.length < 400) at.push([f.name, i]); } });
  }
  const score = new Map();
  for (const w of new Set(roots(text))) { const at = site.words.get(w); if (!at || at.length >= 400) continue; for (const [f, i] of at) { const k = f + '\n' + i; score.set(k, (score.get(k) || 0) + 1 / Math.sqrt(at.length)); } }
  return [...score].sort((a, b) => b[1] - a[1]).slice(0, max).map(([k]) => { const [file, i] = k.split('\n'); const on = showsOn(site, file); return { file, line: +i + 1, code: site.files.get(file).lines[+i].trim().slice(0, 180), shows_on: on.length > 5 ? `${on.length} pages` : on.join(', ') || undefined }; });
}

export class Seat {
  // send(order): to the browser. think(prompt): one opinion. talk: a Talk. speak(text): sound.
  constructor({ known = null, name, send, think, talk, speak, site = null, older = [], open = false, now = Date.now, rules = {}, log = () => {} }) {
    Object.assign(this, { name, send, think, talk, speak, site, older, open, now, log, rules: { ...RULES, ...rules } });
    this.lines = [];
    this.byKey = new Map();
    this.t0 = now();
    this.people = [];
    this.came = new Map(); // when each person was first seen
    this.known = known && known.length ? new Set(known) : null; // names seen in earlier calls of this team
    this.quietAt = 0;
    this.mine = []; // what it said itself: { text, t }
    this.unsaid = [];
    this.topics = []; // what it brought up already
    this.delays = [];
    this.count = { thinks: 0, hands: 0, answers: 0 };
    this.lastWord = 0; this.lastThink = 0; this.lastHand = -1e12; this.thoughtTo = 0;
    this.pending = null; this.saying = null; this.due = null; this.thinking = false; this.n = 0;
    this.total = null; this.fell = -1e12; this.rose = 0; this.joining = 0; this.shown = new Map();
    this.note = ''; this.talkFrom = Infinity; this.left = new Map(); this.strangers = new Set();
    this.over = false;
  }

  // ---- what it hears

  // from: where this piece starts in a long turn. had: how much of it was heard before a break.
  words({ key, speaker, text, from = 0, had = 0 }) {
    if (this.over || !text) return;
    const now = this.now();
    const me = !speaker || speaker === 'You' || speaker === this.name;
    let l = this.byKey.get(key);
    if (l && l.speaker !== speaker && !me) l = null;
    if (!l && had > from) { text = text.slice(had - from); from = had; if (!text.trim()) return; }
    if (!me) { this.arrive([speaker]); if (this.left.has(speaker)) this.left.set(speaker, now); }
    if (!l) { l = { from, id: 'S' + (this.lines.length + 1), kind: 'speech', t: now - this.t0, speaker: me ? this.name : speaker, text: '', me, done: 0 }; this.lines.push(l); this.byKey.set(key, l); }
    if (from < l.from) { text = text.slice(l.from - from); from = l.from; if (!text.trim()) return; }
    text = l.text.slice(0, from - l.from) + text;
    if (l.text === text) return;
    l.text = text; l.end = now;
    if (l.me) return;
    const mine = this.mine.filter((m) => now - m.t < 25000).map((m) => m.text);
    const fresh = text.slice(l.done).trim();
    // Only while it speaks or just after: a person who repeats its words later means them.
    l.first = l.first || now;
    if (mine.length && (this.saying || l.first <= this.quietAt + 2500) && (echo(fresh, mine) || (fresh.split(' ').length < 4 && echo(text, mine)))) { l.echo = echo(text, this.mine.map((m) => m.text)); l.done = text.length; return; }
    l.echo = false;
    this.lastWord = now;
    this.listen(l, now);
  }

  typed({ speaker, text }) {
    if (this.over || speaker === 'You' || speaker === this.name) return;
    this.arrive([speaker]);
    const l = { id: 'C' + (this.lines.length + 1), kind: 'chat', t: this.now() - this.t0, speaker, text, me: false, done: 0, end: this.now() };
    this.lines.push(l); this.lastWord = this.now(); this.listen(l, this.now());
  }

  // Only the words since the last time something was understood in this turn.
  listen(l, now) {
    if (l.done > l.text.length) l.done = Math.max(0, l.text.length - 40);
    const fresh = l.text.slice(l.done).trim();
    if (!fresh) return;
    const parts = fresh.match(/[^.!?।]+[.!?।]*/g) || [fresh];
    const tries = [parts.slice(-1)[0], parts.slice(-2).join(' '), parts.slice(-3).join(' ')].map((x) => x.trim()).filter((x, i, a) => x && a.indexOf(x) === i);
    const o = { name: this.name, handUp: !!(this.pending && this.pending.up), speaking: !!this.saying, twin: !!this.twin, people: [...new Set([...this.people, ...this.came.keys()])] };
    const heard = tries.map((x) => [hear(x, o), x]).filter(([h]) => h);
    // An invitation in the last sentence stands, whatever was said before it.
    // And its name, just begun after a full stop, may be the start of one.
    const inLast = (heard.length && heard[0][1] === tries[0] && ['go', 'question'].includes(heard[0][0])) || !plain(tries[0] || '').trim().includes(' ');
    const is = (k) => heard.find(([h, x]) => h === k && !(inLast && k === 'wait' && x !== tries[0]));
    // "Nova, go ahead. Thanks.": the thanks belong to the invitation.
    if (is('stop') && this.saying.line === l.id && now - (this.saying.started || now) < 2500 && /^\W*(?:(?:ok|okay|thanks|thank you|please|great|cool|shukriya|dhanyavaad|शुक्रिया|धन्यवाद)\W*)+$/iu.test(parts.slice(-1)[0])) { l.done = l.text.length; return; }
    if (is('stop')) { l.done = l.text.length; this.due = null; return this.hush('asked to stop'); }
    if (is('wait')) { l.done = l.text.length; this.due = null; if (this.saying) this.hush('asked to wait'); this.log('told to wait'); return; }
    const hit = is('question') || is('go');
    // "Nova …" was the start of a sentence about it, not an invitation. A new sentence after a
    // real one only shows that people are still talking.
    if (!hit) { const d = this.due; if (d && d.line === l) { if (parts.length <= d.parts || d.bare) this.due = null; else if (now - d.t > 60) this.due = { ...d, at: Math.max(d.at, now + 350) }; } return; }
    if (this.saying) return;
    // A moment's patience: the sentence may go on ("go ahead … after Ravi").
    const ends = /[.!?।]\s*$/.test(l.text);
    // The name alone may be the first word of something else, so it gets a little longer.
    const bare = hit[0] === 'go' && plain(hit[1]).split(' ').length < 3;
    this.due = { bare, parts: parts.length, kind: hit[0], text: hit[1], line: l, by: l.speaker, t: this.due && this.due.line === l && this.due.kind === hit[0] && hit[0] === 'go' ? this.due.t : now, at: now + (hit[0] === 'go' ? (ends ? (bare ? 450 : 250) : bare ? 950 : 400) : ends ? 500 : 900), heard: now };
  }

  // total: how many Meet says are here. In a big call only some have a picture, and which ones
  // changes all the time, so with that number a new name alone isn't somebody who just came.
  setPeople(names, total = null) {
    // Whoever left and comes back missed what was said meanwhile.
    // A picture that is off the page for a moment, or somebody still talking, hasn't left.
    const now = this.now();
    for (const n of this.people) if (!names.includes(n) && !this.left.has(n)) this.left.set(n, now);
    for (const n of names) { const at = this.left.get(n); this.left.delete(n); if (at && now - at >= 60000) this.came.delete(n); }
    let rise = 0;
    if (total !== null) {
      if (this.total !== null && total > this.total) { rise = total - this.total; if (now - this.fell < 60000) rise = Math.max(0, rise - 1); }
      if (this.total !== null && total < this.total) this.fell = now;
      this.total = total;
      if (rise) { this.rose = now - this.t0; this.joining += rise; for (const [n, at] of this.shown) if (this.joining && now - at < 10000) { this.came.delete(n); } }
    }
    this.people = names;
    this.arrive(names);
    if (rise && this.rose >= 60000) { if (this.pending) this.give('somebody new joined'); if (this.talkFrom < this.rose) this.anew(); }
    const t = sameSounding(this.name, names);
    if (t && !this.twin) this.note = `${t} has almost the same name, so I only react to “AI, go ahead”.`;
    this.twin = t;
  }

  // Everybody seen in the list or heard in the captions.
  arrive(names) {
    const t = this.now() - this.t0;
    if (this.known) for (const n of names) if (n && n !== 'Unknown speaker' && n !== this.name && !this.known.has(n) && !/\(\s*AI\s*\)/i.test(n)) this.strangers.add(n);
    // Somebody who only comes into the picture was here all along.
    const here = (n) => this.total !== null && !this.joining && !this.came.has(n);
    // A team's first call has no list yet. Whoever comes ten minutes in is asked about later.
    if (this.open && !this.known && t >= 600000 && (this.total === null || this.joining)) for (const n of names) if (n && !this.came.has(n) && n !== 'Unknown speaker' && n !== this.name && !/\(\s*AI\s*\)/i.test(n)) { this.known = new Set(this.came.keys()); this.strangers.add(n); }
    const people = names.filter((n) => n && n !== 'Unknown speaker' && n !== this.name && !/\(\s*AI\s*\)/i.test(n));
    let late = false;
    for (const n of people) if (!this.came.has(n)) { this.shown.set(n, this.now()); if (here(n)) { this.came.set(n, 0); continue; } if (this.total !== null) this.joining--; this.came.set(n, t); if (t >= 60000) late = true; }
    // Somebody this team's calls never had before: no code and no older decisions from now on.
    const fresh = this.open && this.known && people.find((n) => !this.known.has(n));
    if (fresh) {
      this.open = false; this.strangers.add(fresh); this.note = `${fresh} is new in this call, so I don’t mention code or earlier decisions.`;
    }
    // A point rests on what was said before they came, and its proof quotes it.
    if ((fresh || late) && this.pending) this.give('somebody new joined');
    // What the AI program was told before they came must not reach them through it.
    if ((fresh || late) && this.talkFrom < t) this.anew();
  }
  inside(p) { return String(p.kind || '').startsWith('clash'); }
  // Not while it's answering: closing the program then would lose that answer.
  anew() { if (this.saying && this.saying.why === 'question' && !this.saying.whole) { this.stale = true; return; } this.stale = false; this.talkFrom = Infinity; if (this.talk && this.talk.fresh) this.talk.fresh(); }

  // The hand as Meet shows it. Somebody may have lowered it.
  hand(up) {
    const p = this.pending;
    if (p && p.up && !up && p.seen && !this.saying && !this.due) { this.give('somebody lowered its hand'); return; }
    if (p && p.up && up) p.seen = true;
  }

  // ---- its own view

  recent(n = 40) { return this.lines.slice(-n); }
  // When the last person came. What it says aloud reaches everybody, so its own view rests
  // only on what everybody heard.
  newest() { const t = Math.max(0, this.rose, ...this.came.values()); return t < 60000 ? 0 : t; }
  tl(lines = this.lines) { const at = lines.filter((l) => !l.echo); return { lines: at, byId: Object.fromEntries(at.map((l) => [l.id, l])), ai: [this.name] }; }

  async tick() {
    if (this.over) return;
    const now = this.now();
    if (this.due && now >= this.due.at) { const d = this.due; this.due = null; d.line.done = d.line.text.length; return this.invited(d); }
    // The browser never answered, or its answer got lost.
    const s = this.saying;
    if (s && s.sent && now - s.sent > (s.started ? 45000 : 12000)) { this.log('the browser didn’t answer'); this.spoke({ id: s.id, what: 'stopped' }); }
    if (this.pending) this.watch(now);
    if (this.thinking || this.saying || this.due || this.off) return;
    if (!this.pending && (this.count.hands >= this.rules.hands || now - this.lastHand < this.rules.apart)) return;
    const fresh = this.lines.slice(this.thoughtTo).filter((l) => !l.me && !l.echo);
    if (fresh.length < this.rules.thinkLines || now - this.lastWord < this.rules.pause || now - this.lastThink < (this.gap || this.rules.thinkEvery) || this.count.thinks >= this.rules.thinkMax) return;
    // Small talk needs no thinking at all.
    if (!fresh.some((l) => WORK.test(l.text) || matters(l.text))) { this.thoughtTo = this.lines.length; return; }
    await this.consider(now);
  }

  async consider(now) {
    this.thinking = true; this.lastThink = now; this.count.thinks++;
    const upto = this.lines.length;
    this.thoughtTo = upto;
    this.gap = this.pending ? this.rules.thinkEvery : Math.min(this.rules.thinkRest, (this.gap || this.rules.thinkEvery) * 1.2);
    const all = this.newest();
    const lines = this.recent().filter((l) => l.t >= all);
    const text = lines.map((l) => l.text).join(' ');
    const code = this.open ? match(this.site, text) : [];
    const old = this.open ? this.olderAbout(text) : [];
    try {
      const o = await this.think(opinionPrompt(this.name, { recent: story(this.tl(lines), { brief: true }), code, older: old, raised: this.topics, pending: this.pending && this.pending.say, open: this.open }), { code, older: old, lines });
      if (this.over) return;
      if (this.pending) { if (['settled', 'moved', 'said'].includes(o && o.pending)) this.give({ settled: 'the talk settled it', moved: 'the talk moved on', said: 'somebody said it already' }[o.pending]); else if (this.pending && o && o.pending === 'keep') { this.pending.near = this.lines.length; this.pending.related = this.now(); } return; }
      const fit = this.fits(o, code, old);
      if (!fit) return;
      await this.raise(fit);
    } catch (e) {
      this.log('thinking failed: ' + e.message);
      if (['limit', 'signin', 'missing', 'unsafe'].includes(e.kind)) { this.off = e.kind; this.note = e.kind === 'limit' ? 'Your plan’s limit is reached. I keep taking notes, but I can’t raise my hand or answer.' : 'The AI program isn’t ready. I keep taking notes.'; }
    } finally { this.thinking = false; }
  }

  olderAbout(text) { const r = new Set(roots(text)); return this.older.filter((d) => { const k = roots(d.title); return k.length && k.filter((w) => r.has(w)).length >= Math.min(2, k.length); }).slice(-6).map((d) => ({ id: d.id, title: d.title, status: d.status, decided: d.change, meeting: d.meeting, date: d.date })); }

  // An opinion is worth a hand only when it stands on something real.
  fits(o, code, old) {
    if (!o || !o.raise || !['clash_code', 'clash_older', 'missing', 'simpler'].includes(o.kind)) return null;
    const say = String(o.say || '').replace(/\s+/g, ' ').trim();
    const no = (why) => { this.log(`kept to itself: ${why}`); return null; };
    if (say.length < 12 || say.split(' ').length > this.rules.words) return no('too short or too long');
    if (HUMAN.test(say) || secret(say) || orders(say).length || /https?:|[\w.]+@[\w.]+|\b\d{7,}\b/.test(say)) return no('not fit to be said aloud');
    if (!this.open && o.kind.startsWith('clash')) return no('others may be listening');
    let proof = null;
    this.spot = null;
    if (o.kind === 'clash_code') { const c = this.site && confirm(this.site, { file: o.file, line_text: o.line_text }); if (!c) return no('the code doesn’t show it'); proof = `${c.file}, line ${c.line}: ${c.text.slice(0, 160)}`; this.spot = `${c.file}, line ${c.line}`; }
    if (o.kind === 'clash_older') { const d = old.find((x) => x.id === o.older); if (!d) return no('no such decision'); proof = `${d.meeting}, ${d.date}: ${d.decided || d.title}`; }
    const all = this.newest();
    const l = findQuote(this.tl(this.lines.filter((x) => x.t >= all)), String(o.line || ''), String(o.quote || ''));
    if (!l || l.me) return no('nobody said that');
    proof = proof || `${clock(l.t)} ${l.speaker}: “${String(o.quote).trim().slice(0, 200)}”`;
    const topic = String(o.topic || '').trim().slice(0, 60) || say.slice(0, 40);
    const key = roots(topic + ' ' + say);
    if (this.topics.some((x) => share(roots(x), roots(topic)) >= 0.6 && roots(topic).length)) return no('brought up before');
    if (this.saidBy(key, 0)) return no('somebody said it already');
    return { say, topic, key, about: roots(topic), kind: o.kind, proof, chat: this.spot || proof, sure: o.sure !== false, line: l.id, said: l.t, from: this.lines.length };
  }
  saidBy(key, from) { return this.lines.slice(from).some((l) => !l.me && !l.echo && share(key, roots(l.text)) >= 0.7); }

  async raise(p) {
    // Its words are ready as sound before the hand goes up, so there's no wait afterwards.
    try { p.sound = await this.speak(p.say); p.lead = await this.speak(/[\u0900-\u097f]/.test(p.say) ? `${p.topic} पर वापस आते हुए।` : `Going back to ${p.topic}.`).catch(() => null); } catch (e) { this.log('no voice: ' + e.message); p.sound = null; }
    if (this.over || this.saidBy(p.key, p.from)) return;
    const now = this.now();
    this.gap = 0; this.count.hands++; this.lastHand = now;
    this.topics.push(p.topic);
    this.pending = { ...p, up: true, t: now, related: now, near: this.lines.length };
    this.send({ do: 'raise' });
    this.log(`hand up: ${p.topic}`);
  }
  raiseFailed() { if (this.pending) this.give('the raise hand button wasn’t found'); }

  // Nobody asked and the talk went elsewhere: the hand goes down by itself.
  watch(now) {
    const p = this.pending;
    const since = this.lines.slice(p.near).filter((l) => !l.me && !l.echo && now - l.end > 1500);
    for (const l of since) { const r = roots(l.text); if (r.some((w) => p.about.includes(w)) || r.filter((w) => p.key.includes(w)).length > 1) { p.related = l.end; p.near = this.lines.indexOf(l) + 1; } }
    const away = this.lines.slice(p.near).filter((l) => !l.me && !l.echo && roots(l.text).length > 1).length;
    if (this.saidBy(p.key, p.from)) return this.give('somebody said it already');
    if (this.due) return;
    if (away >= 6 && now - p.related > 35000) return this.give('the talk moved on');
    if (now - p.t > this.rules.up) this.give('nobody asked');
  }

  // Lowers its hand and keeps the point for the review page.
  give(why) {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    this.unsaid.push({ say: p.say, topic: p.topic, proof: p.proof, why, t: this.now() - this.t0, inside: this.inside(p), from: p.said || 0 });
    this.send({ do: 'lower' });
    this.log(`hand down: ${why}`);
  }

  // ---- speaking, only when invited

  async invited(d) {
    const now = this.now();
    const p = this.pending;
    if (d.kind === 'go' && p) {
      if (this.saidBy(p.key, p.from)) return this.give('somebody said it already');
      this.pending = null;
      const away = this.lines.slice(p.near).filter((l) => l !== d.line && !l.me && !l.echo && roots(l.text).length > 1).length;
      if (!p.sound) return this.write(p);
      const id = this.begin(d, p.say, 'hand');
      this.saying.proof = p.proof; this.saying.chat = p.chat; this.saying.inside = this.inside(p);
      this.unsaidIfCut = p;
      this.out({ do: 'say', id, clips: [...(away >= 3 && p.lead ? [p.lead] : []), p.sound], more: false });
      return;
    }
    if (this.count.answers >= this.rules.answers) { if (!this.full) { this.full = true; this.write({ say: 'I’ve answered as much as I can in one call. I’m still taking notes.' }); } return; }
    if (this.off || !this.talk) return this.sorry(d);
    this.count.answers++;
    // Who came late isn't told what was said before, by it at least.
    // With a stranger in the room, nothing from before they came is used, whoever asks.
    // Unless the call is only the team's, anybody new may be such a stranger.
    const newest = this.newest();
    const from = this.open ? Math.max(this.came.get(d.by) || 0, ...[...this.strangers].map((n) => this.came.get(n) || 0)) : newest;
    const lines = this.recent(30).filter((l) => from < 60000 || l.t >= from || l === d.line);
    const text = d.line.text.slice(-400);
    const about = text + ' ' + lines.slice(-6).map((l) => l.text).join(' ');
    if (from >= 60000 && this.talkFrom < from) this.anew();
    this.talkFrom = Math.min(this.talkFrom, ...lines.map((l) => l.t));
    const last = this.pending && this.pending.said >= newest ? { say: this.pending.say, t: now - this.t0 } : [...this.unsaid].reverse().find((u) => (this.open || !u.inside) && u.from >= newest);
    const id = this.begin(d, '', 'question');
    const hi = /[\u0900-\u097f]/.test(text);
    const slow = [setTimeout(async () => { if (n || !this.saying || this.saying.id !== id || this.saying.mute) return; const sound = await (this.checking = this.checking || {})[hi] || (this.checking[hi] = await this.speak(hi ? 'एक सेकंड।' : 'Let me check.').catch(() => null)); if (!sound || n || !this.saying || this.saying.id !== id) return; this.mine.push({ text: hi ? 'एक सेकंड।' : 'Let me check.', t: this.now(), id }); this.out({ do: 'say', id, clips: [sound], more: true }); }, this.rules.check), setTimeout(() => { if (!n && this.saying && this.saying.id === id && !this.saying.mute) { this.saying.mute = 'late'; this.out({ do: 'say', id, clips: [], more: false }); } }, this.rules.late)];
    let n = 0; let size = 0; let line = Promise.resolve(); let failed = null;
    const cut = sentences((s) => {
      const clean = s.replace(/[*_#`]/g, '').trim();
      if (!clean || HUMAN.test(clean) || secret(clean) || command(clean) || n >= 5 || size + clean.split(' ').length > this.rules.words + 10) return;
      n++; size += clean.split(' ').length;
      line = line.then(async () => { if (!this.saying || this.saying.id !== id) return; const sound = this.saying.mute ? null : await this.speak(clean).catch((e) => { this.log('no voice: ' + e.message); if (this.saying && this.saying.id === id) this.saying.mute = this.saying.mute || 'voice'; return null; }); if (!this.saying || this.saying.id !== id) return; this.saying.text += (this.saying.text ? ' ' : '') + clean; if (!this.saying.mute) this.mine.push({ text: clean, t: this.now(), id }); if (sound && !this.saying.mute) this.out({ do: 'say', id, clips: [sound], more: true }); }).catch((e) => { failed = failed || e; });
    });
    try {
      await this.talk.ask(talkPrompt({ question: text, by: d.by, recent: story(this.tl(lines), { brief: true }), code: this.open ? match(this.site, about, 5) : [], older: this.open ? this.olderAbout(about) : [], unsaid: last && now - this.t0 - last.t < 240000 ? last.say : null, open: this.open, later: from >= 60000 }), (t) => cut.add(t));
      cut.end();
    } catch (e) { failed = e; if (['limit', 'signin', 'missing'].includes(e.kind)) { this.off = e.kind; this.note = 'The AI program can’t answer right now. I keep taking notes.'; } }
    await line;
    for (const t of slow) clearTimeout(t);
    if (!this.saying || this.saying.id !== id) return;
    if (!n || (failed && !this.saying.text)) { this.log('no answer: ' + (failed ? failed.message : 'empty')); this.saying = null; return this.sorry(d); }
    if (this.saying.mute) { const { text: all } = this.saying; this.saying = null; return this.write({ say: all }); }
    this.saying.whole = true;
    this.out({ do: 'say', id, clips: [], more: false });
  }

  begin(d, text, why) {
    const id = 'V' + ++this.n;
    this.saying = { id, text, by: d.by, heard: d.heard, asked: d.t, why, line: d.line.id, sent: this.now() };
    if (text) this.mine.push({ text, t: this.now(), id });
    return id;
  }

  out(o) { if (this.saying) this.saying.sent = this.now(); this.send(o); }
  // The browser came back after a break: what it was saying is over, the hand goes up again.
  attach(send) {
    this.send = send;
    this.byKey.clear(); // a page that was loaded again numbers its rows anew
    if (this.pending) this.pending.seen = false; // Meet lowers a hand when the line drops
    if (this.saying) this.spoke({ id: this.saying.id, what: 'stopped' });
    if (this.pending) this.send({ do: 'raise' });
  }

  async sorry(d) {
    if (this.said_sorry && this.now() - this.said_sorry < 60000) return;
    this.said_sorry = this.now();
    const text = /[\u0900-\u097f]/.test(d.line.text) ? 'माफ़ कीजिए, इसका जवाब अभी मेरे पास नहीं है।' : 'Sorry, I can’t answer that right now. I’m still taking notes.';
    try { const sound = await this.speak(text); const id = this.begin(d, text, 'sorry'); this.out({ do: 'say', id, clips: [sound], more: false }); } catch { this.saying = null; this.write({ say: text }); }
  }

  // Nobody can hear it (no voice, or the host switched microphones off): the chat instead.
  write(p) { if (!this.pending) this.send({ do: 'lower' }); this.send({ do: 'chat', text: p.say + (p.chat || p.proof ? `\n${p.chat || p.proof}` : '') }); }

  // What the browser says about the speaking.
  spoke({ id, what, at }) {
    const s = this.saying;
    if (!s || s.id !== id) return;
    const now = this.now();
    if (s.mute === 'late' && what !== 'nomic') return; // the answer is still being written, for the chat
    if (what === 'started') { s.started = at || now; this.delays.push({ why: s.why, ms: s.started - s.heard }); return; }
    if (what === 'nomic' && s.why === 'question' && !s.whole) { s.mute = true; return; } // the rest is still being written
    if (what === 'nomic') { this.saying = null; if (s.text) this.write({ say: s.text, proof: s.proof, chat: s.chat }); return; }
    this.saying = null; this.quietAt = now;
    for (const m of this.mine) if (m.id === id) m.end = now;
    if (this.talk && what !== 'ended') this.talk.hush();
    this.lastHand = Math.max(this.lastHand, now - this.rules.apart / 2);
    this.lines.push({ id: 'S' + (this.lines.length + 1), kind: 'speech', t: (s.started || now) - this.t0, end: now, speaker: this.name, text: s.text, me: true, done: 0 });
    if (!this.pending) this.send({ do: 'lower' });
    if (what === 'ended' && s.proof && (this.open || !s.inside)) this.send({ do: 'chat', text: s.chat || s.proof });
    if (what !== 'ended' && s.why === 'hand' && this.unsaidIfCut) this.unsaid.push({ say: this.unsaidIfCut.say, topic: this.unsaidIfCut.topic, proof: s.proof, why: 'it was interrupted', t: now - this.t0, inside: this.inside(this.unsaidIfCut), from: this.unsaidIfCut.said || 0 });
    this.unsaidIfCut = null;
    if (this.stale) this.anew();
    this.log(`spoke: ${what}`);
  }
  hush(why) {
    if (this.talk) this.talk.hush();
    if (this.saying) { this.send({ do: 'hush' }); this.spoke({ id: this.saying.id, what: 'stopped' }); }
    if (this.pending && /stop/.test(why)) this.give(why);
  }

  // The call ended, it was removed, or the person turned it off.
  end() {
    if (this.over) return;
    if (this.pending) { const p = this.pending; this.pending = null; this.unsaid.push({ say: p.say, topic: p.topic, proof: p.proof, why: 'the call ended', t: this.now() - this.t0, inside: this.inside(p), from: p.said || 0 }); }
    if (this.talk) this.talk.close();
    this.saying = null; this.due = null; this.over = true;
  }

  // Marks its own words that came back under a person's name, so they never count as theirs.
  clean(raw) {
    const said = [...this.mine];
    for (const e of raw.entries || []) if (e.kind === 'speech' && e.speaker !== this.name && echo(e.text, said.filter((m) => { const t = Date.parse(raw.startedAt) + e.t; return t >= m.t - 1500 && t <= (m.end || m.t + 15000) + 3000; }).map((m) => m.text))) e.speaker = this.name;
    return { ...raw, ai: [this.name], unsaid: this.unsaid, spoken: { delays: this.delays, ...this.count } };
  }
}
