// Holds the second half together: saved meetings and their times, the teammate's seat in the
// call, the person's Telegram chat, and what happens by itself once a call is over.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { meetLink, openMeet, profiles } from './chrome.mjs';
import { corrected, say as sayTime, understand } from './commands.mjs';
import { ask as askEngine } from './engines.mjs';
import { plain } from './gate.mjs';
import { byName, change, dayOf, due, joins, LATE, nextStart, putJoin, starts } from './joins.mjs';
import { Seat } from './live.mjs';
import * as G from './merge.mjs';
import { OPINION, talkSystem } from './prompts.mjs';
import { readProject } from './places.mjs';
import { inspect } from './project.mjs';
import { review, summary } from './report.mjs';
import { Talk } from './talk.mjs';
import { Telegram } from './telegram.mjs';
import { canSpeak, speak, warm } from './voice.mjs';
import { audit, build, home, Meeting, olderDecisions, pictures, saveSettings, settings, sort } from './work.mjs';

const WHY = {
  denied: 'wasn’t let in, so I stopped asking.', nobody: 'wasn’t let in for ten minutes, so I stopped waiting.', removed: 'was removed from the call. I won’t join it again by myself.',
  'no-meeting': 'couldn’t join: the link doesn’t lead to a meeting any more.', check: 'couldn’t join: Google asks to check that a person is there. Please open the link once in my Chrome profile.', 'signed-out': 'couldn’t join: my Chrome profile isn’t signed in to its Google account.',
  already: 'didn’t join: my account is already in this call in another window.', name: 'didn’t stay: my Google account’s name has to end with “(AI)”, so that everyone knows. Change the name, then ask me again.',
  'no-lobby': 'couldn’t join: Meet’s page didn’t show a way in.', 'no-notice': 'left again, because I couldn’t post the notice that tells everyone I’m there.', empty: 'left, because nobody else was there any more.', 'never-came': 'left, because nobody came.', 'tab-closed': 'lost the call, because the window was closed.',
};
const many = (n, one, more) => `${n} ${n === 1 ? one : more || one + 's'}`;

export class Hub {
  // jobs.run(meeting, step, fn): the app's one work slot. uses(): which AI program does what.
  constructor({ jobs, uses, now = Date.now, open = openMeet, tick = 200, think, talk, voice = speak, log = () => {} }) {
    Object.assign(this, { jobs, uses, now, open, log, voice, thinkWith: think, talkWith: talk });
    this.seats = new Map(); this.armed = null; this.pending = null; this.last = []; this.port = 0; this.line = []; this.lines = 0;
    this.telegram = new Telegram({ onMessage: (m) => this.told(m), now });
    this.key = this.readKey();
    this.checked = this.readChecked();
    this.fast = setInterval(() => { for (const s of this.seats.values()) if (s.brain) s.brain.tick().catch((e) => this.log(e.message)); }, tick);
    this.slow = setInterval(() => this.clockwork(), 5000);
    for (const t of [this.fast, this.slow]) t.unref();
    this.telegram.start();
  }
  close() { clearInterval(this.fast); clearInterval(this.slow); this.telegram.stop(); for (const s of this.seats.values()) if (s.brain) s.brain.end(); }

  file(n) { return path.join(home(), n); }
  readKey() { try { return JSON.parse(fs.readFileSync(this.file('seat.json'), 'utf8')).key; } catch { return this.newKey(); } }
  newKey() { this.key = crypto.randomBytes(16).toString('hex'); fs.mkdirSync(home(), { recursive: true, mode: 0o700 }); fs.writeFileSync(this.file('seat.json'), JSON.stringify({ key: this.key }), { mode: 0o600 }); return this.key; }
  readChecked() { try { return Number(fs.readFileSync(this.file('clock'), 'utf8')) || this.now(); } catch { return this.now(); } }

  // ---- what the page of the app shows
  view() {
    const s = [...this.seats.values()].filter((x) => x.brain || (this.armed && x.code === this.armed.code)).pop();
    return {
      code: `${this.port}-${this.key}`, paired: !!this.metAt, profiles: profiles(), voice: canSpeak(), telegram: this.telegram.view(),
      joins: joins().map((j) => ({ ...j, next: nextStart(j, this.now()), skip: undefined, done: undefined })),
      now: this.armed ? { name: this.armed.name, status: this.armed.status || 'opening', note: (s && s.brain && s.brain.note) || '', hand: !!(s && s.brain && s.brain.pending), speaking: !!(s && s.brain && s.brain.saying), hands: s && s.brain ? s.brain.count.hands : 0 } : null,
      log: this.last.slice(-12).reverse(),
    };
  }
  // yes: what to do on a yes. A yes counts only for the line that was sent last.
  question(text, yes) { const p = this.tell(text); this.pending = { at: this.now(), yes, text, n: this.lines }; return p; }
  async tell(text) { this.lines++; this.last.push({ at: this.now(), text }); this.last = this.last.slice(-40); return this.telegram.tell(text); }

  // ---- joining

  clockwork() {
    const now = this.now();
    const since = Math.max(this.checked, now - 7 * 86400000);
    const d = due(now, since);
    this.checked = now;
    try { fs.writeFileSync(this.file('clock'), String(now), { mode: 0o600 }); } catch {}
    if (d.missed.length > 1) this.tell(`I missed ${d.missed.length} meetings while this computer was off, asleep or the app was closed: ${[...new Set(d.missed.map((j) => j.name))].slice(0, 6).join(', ')}.`);
    else for (const j of d.missed) this.tell(`I missed ${j.name}, which started ${sayTime(j.start, now)}. This computer was off, asleep or the app was closed.`);
    for (const [i, j] of d.join.entries()) if (i) this.tell(`${j.name} starts at the same time as ${d.join[0].name}. I can only be in one call, so I’m going to ${d.join[0].name}.`); else this.join(j, now - j.start > 90000 ? 'late' : '');
    // Back to back: the next one starts as soon as this one is over.
    this.line = this.line.filter((j) => now - j.start < LATE);
    if (!this.busy() && this.line.length) { const j = this.line.shift(); this.join(j, now - j.start > 90000 ? 'late' : ''); }
    const a = this.armed;
    if (a && !a.met && now - a.at > 90000) { this.armed = null; this.tell(`I couldn’t join ${a.name}. Chrome opened, but my profile isn’t answering. Check that it’s the right profile, signed in, and paired with this app.`); }
    else if (a && a.lost && now - a.lost > 180000) { this.armed = null; this.tell(`${a.name}: I ${WHY['tab-closed']}`); }
  }

  busy() { return this.armed && !this.armed.over ? this.armed : null; }
  join(j, how = '') {
    const b = this.busy();
    if (b && b.code === j.code) return this.tell(`I’m already in ${j.name}.`);
    if (b && j.start) { this.line.push(j); return this.tell(`${j.name} starts now, but I’m still in ${b.name}. I go there if it’s over within ten minutes. Send “leave” to go now.`); }
    if (b) return this.tell(`I’m still in ${b.name}, so I can’t join ${j.name}. Send “leave” first, then “join ${j.name} now”.`);
    const profile = settings().seatProfile || j.profile;
    if (!profile) return this.tell(`I can’t join ${j.name} yet. Choose my Chrome profile for it on your computer first.`);
    try { this.open(profile, j.link); } catch (e) { return this.tell(`I couldn’t join ${j.name}. ${e.message}`); }
    this.armed = { ...j, at: this.now(), how, status: 'opening' };
    return null;
  }

  // ---- the browser's side

  // tab: which browser tab asks. on: it's sitting in the call already, after a break.
  hello({ code, pairing, tab = null, on = false, name }) {
    this.metAt = this.now();
    if (pairing) return { ok: true };
    // The app was closed and started again during the call. It goes on where it was.
    if (on && !this.busy()) { const j = joins().find((x) => x.code === code) || { name: code, code, link: '', profile: '' }; this.armed = { ...j, at: this.now(), met: true, told: true, status: 'listening' }; }
    let a = this.armed && this.armed.code === code ? this.armed : null;
    // Yesterday's window with the same link stays out of it.
    if (a && a.tab !== undefined && a.tab !== null && tab !== null && a.tab !== tab && !a.lost && !on) a = null;
    const id = 'T' + crypto.randomBytes(6).toString('hex');
    let kept = null;
    for (const [k, s] of this.seats) if (s.code === code && (s.tab === tab || (a && s.join === a))) { if (s.wake) s.wake(); this.seats.delete(k); if (s.brain && !s.brain.over) kept = { brain: s.brain, spend: s.spend }; }
    const s = { id, code, tab, orders: [], join: a, brain: null };
    this.seats.set(id, s);
    if (a) { a.met = true; a.lost = null; a.tab = tab; if (kept || on) a.status = 'listening'; if (kept) { s.brain = kept.brain; s.spend = kept.spend; s.brain.attach((o) => this.order(s, o)); } else if (on) { this.sit(s, name); this.order(s, { do: 'lower' }); } }
    const who = settings().owner || 'the person who invited me';
    return { seat: id, plan: { join: !!a, name: a ? a.name : '', notice: `Hi, I’m an AI teammate, here for ${who}. I save the captions, this chat and the shared screen on ${settings().owner ? who + '’s' : 'their'} computer. The words also go to an AI service that follows along and sorts them. When I raise my hand, say my name and “go ahead”. I’m quiet otherwise. Type “pause notes” here to stop the notes.` } };
  }
  async orders({ seat }) {
    const s = this.seats.get(seat);
    if (!s) return { again: true };
    if (!s.orders.length) await new Promise((r) => { const t = setTimeout(r, 20000); s.wake = () => { clearTimeout(t); r(); }; });
    s.wake = null;
    return { orders: s.orders.splice(0) };
  }
  order(s, o) { s.orders.push(o.do === 'say' ? { ...o, clips: o.clips.map((b) => b.toString('base64')) } : o); if (s.wake) s.wake(); }

  events({ seat, words, spoke, state, raiseFailed, status, detail, name }) {
    const s = this.seats.get(seat);
    if (!s) return { again: true };
    const b = s.brain;
    if (b) {
      for (const w of words || []) { if (typeof w.text !== 'string') continue; if (w.chat) b.typed({ speaker: String(w.speaker), text: w.text }); else b.words({ key: String(w.key), speaker: String(w.speaker || ''), text: w.text, from: Number(w.from) || 0, had: Number(w.had) || 0 }); }
      if (spoke) b.spoke(spoke);
      if (raiseFailed) b.raiseFailed();
      if (state) { if (Array.isArray(state.people)) b.setPeople(state.people.map(String), Number.isInteger(state.total) ? state.total : null); b.hand(!!state.hand); }
    }
    if (status) this.status(s, String(status), name || detail);
    return {};
  }

  status(s, what, name) {
    const a = s.join;
    if (!a) return;
    a.status = what;
    if (what === 'asking') return this.tell(`I’m at the door of ${a.name}. Somebody in the call has to let me in.`);
    if (what === 'joining') return;
    if (what === 'joined') return;
    if (what === 'listening') { if (!s.brain) this.sit(s, name); if (!a.told) { a.told = true; this.tell(`I’m in ${a.name}${a.how === 'late' ? ', a little late' : ''}, and everyone was told.`); } return; }
    if (what === 'tab-closed') { a.lost = this.now(); return; }
    if (s.brain && ['gone', 'left', 'removed', 'empty', 'never-came'].includes(what)) { s.brain.end(); }
    a.over = true;
    if (this.armed === a) this.armed = null;
    if (what === 'left') return;
    if (what === 'gone') return this.tell(`${a.name}: I’m no longer in the call. I don’t go back by myself.`);
    return this.tell(`${a.name}: I ${WHY[what] || 'couldn’t join.'}`);
  }

  // ---- in the call

  async sit(s, name) {
    const a = s.join;
    const me = name && /\(\s*AI\s*\)/i.test(name) ? name : settings().seatName || 'Teammate (AI)';
    const id = this.uses().sort;
    const spend = { in: 0, cached: 0, out: 0, known: 0, calls: 0 };
    const used = (u) => { spend.calls++; if (!u) return; spend.in += u.in || u.input_tokens || 0; spend.cached += u.cached || u.cache_read_input_tokens || 0; spend.out += u.out || u.output_tokens || 0; spend.known++; };
    const older = olderDecisions({ id: '', timeline: { title: a.name, people: [], startedAt: new Date(this.now()).toISOString() } });
    s.spend = spend;
    s.brain = new Seat({
      name: me, now: this.now, open: a.team, known: a.people || null, older, log: (t) => this.log(t), send: (o) => this.order(s, o), speak: this.voice,
      think: this.thinkWith || (async (prompt) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teammate-think-')); try { return await askEngine(id, 'opinion', { prompt, schema: OPINION, cwd: dir, timeout: 60000, used }, settings()); } finally { fs.rmSync(dir, { recursive: true, force: true }); } }),
      talk: this.talkWith || new Talk(id, talkSystem(me), { used }),
    });
    if (s.brain.talk.open) try { s.brain.talk.open(); } catch {}
    if (this.voice === speak) warm();
    if (a.project && a.team) { try { const p = await inspect(a.project); if (p.ok) s.brain.site = await readProject(p.root); } catch {} }
  }

  // The finished meeting, handed over by the browser. The rest happens by itself.
  async meeting(raw) {
    const s = [...this.seats.values()].reverse().find((x) => x.brain && raw && x.code === raw.code);
    const j = (s && s.join) || joins().find((x) => x.code === (raw && raw.code));
    if (s) { s.brain.end(); raw = s.brain.clean(raw); }
    if (j && !raw.title) raw.title = j.name;
    if (j && j.id && j.team && s && s.brain) change(j.id, (x) => { x.people = [...new Set([...(x.people || []), ...s.brain.came.keys()])].filter((n) => n !== s.brain.name && n !== 'Unknown speaker' && !s.brain.strangers.has(n)).slice(-60); x.strangers = [...new Set([...(x.strangers || []), ...s.brain.strangers])].filter((n) => !x.people.includes(n)).slice(-20); });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teammate-in-'));
    let m;
    try { const f = path.join(dir, 'x.meeting.json'); fs.writeFileSync(f, JSON.stringify(raw)); m = Meeting.open(f); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    if (s && s.spend && s.spend.calls) m.spend('during the call', this.uses().sort, { ...s.spend, known: s.spend.known === s.spend.calls });
    if (j) { if (this.armed && this.armed.code === j.code) this.armed = null; this.after(m, j); }
    return { id: m.id };
  }

  async after(m, j) {
    const name = j.name;
    if (!m.timeline.lines.some((l) => l.text && l.id)) return this.tell(`${name} is over. Nobody’s words were captured, so there’s nothing to sort.`);
    if (!this.uses().sort) return this.tell(`${name} is over and saved. No AI program is ready, so open the app to go on.`);
    const err = await this.jobs.run(m, 'after', async (o) => {
      await sort(m, o);
      if (!j.project || !j.build || !j.team || !review(m).open.some((i) => i.kind === 'ready')) return;
      await build(m, j.project, o); await audit(m, o); await pictures(m, o);
    });
    const v = m.sorted ? review(m) : null;
    if (!v) return this.tell(`${name} is over and saved. ${err && err.kind === 'limit' ? 'Your plan’s limit is reached, so I couldn’t sort it yet.' : 'I couldn’t sort it.'} Open the app to go on.`);
    const s = summary(m);
    const asks = v.open.filter((i) => !['ready', 'waiting'].includes(i.kind)).length;
    const parts = [s.built ? `${many(s.built, 'change')} ready on a separate branch${s.look ? `, ${s.look} to look at closely` : ''}` : v.open.some((i) => i.kind === 'ready') ? `${many(v.open.filter((i) => i.kind === 'ready').length, 'agreed change')} not built yet` : 'nothing to build', asks ? `${many(asks, 'question')} waiting for you` : ''].filter(Boolean);
    return this.tell(`${name} is ready to review on your computer: ${parts.join(', ')}.${err ? (err.kind === 'limit' ? ' Your plan’s limit was reached on the way. Finished work is kept.' : ' One step didn’t finish. The review page says why.') : ''}`);
  }

  // ---- the person's messages

  async told({ text, passed, late, sent }) {
    const now = this.now();
    if (passed) return this.tell('That’s a forwarded message, so I don’t act on it. Write it yourself if you want it done.');
    const names = joins().map((j) => j.name);
    let u = understand(text, sent || now, names);
    const p = this.pending && now - this.pending.at < 10 * 60000 ? this.pending : null;
    if (p && /^\s*leave it\W*$/i.test(text)) u = { do: 'no' };
    // "No, 6 PM", "make it Friday": the booking just made, with only that part changed.
    const last = p && p.booked && (p.n === this.lines || /^\s*(?:no|nope|nahi|not that)\b/i.test(text)) ? corrected(text, sent || now, p.booked.when) : null;
    if (last) { if (last.ask) return this.tell(last.ask); if (last.gone) return this.tell('That time has passed already.'); this.pending = null; p.undo(true); const j = joins().find((x) => x.id === p.booked.id); if (j) return this.book(j, last, now); }
    // "Don't join", "forget it", "not today" right after a booking is about that one alone.
    if (p && p.booked && p.n === this.lines) {
      const no = /^\W*(?:(?:no|ok|okay|sorry|actually|please|pls)\W+)*(?:forget (?:it|that|about it)|not (?:today|tomorrow|now)|nvm|no need|not needed|drop it|never ?mind|remove (?:it|that)|delete (?:it|that)|don['’]?t(?: (?:join|come|go|do))?(?: (?:it|that|there|today))?|mat (?:jao|jana|aana|ana|karo)|rehne do|chhodo)\W*$/i.test(text) || (u.do === 'skip' && !u.name && !u.link && !u.ask && !u.day && !(u.it && p.booked.when.time));
      const same = u.do === 'skip' && u.day && !u.name && !u.link && !u.ask && p.booked.when.t && dayOf(u.on) === dayOf(p.booked.when.t);
      const j = (no || same) && joins().find((x) => x.id === p.booked.id);
      if (j) u = p.booked.when.t ? { do: 'skip', name: j.name, on: p.booked.when.t } : { do: 'no' };
    }
    // "Which one?" may be answered with a name.
    if (p && p.list && !['pick', 'yes', 'no'].includes(u.do)) { const w = plain(text).split(/[^\p{L}\p{M}\p{N}]+/u).filter((x) => x && !/^(?:the|one|please|pls|join|merge|undo|it)$/.test(x)); const hit = w.length ? p.list.filter((x) => { const l = plain(p.label(x)).split(/[^\p{L}\p{M}\p{N}]+/u); return w.every((y) => l.includes(y)); }) : []; if (hit.length === 1) { this.pending = null; return p.pick(hit[0]); } }
    if (p && p.undo && p.n === this.lines && !p.booked && /^\W*(?:(?:no|ok|okay|sorry|actually|please|wait)\W+)*join (?:it |that |them )?(?:after all|anyway|then)?\W*$/i.test(text)) u = { do: 'no' };
    if (u.do === 'undo') u = p && p.undo ? { do: 'no' } : u;
    // An answer to its own question: "When should I join?", "at 5 PM".
    if (p && p.more && ['unknown', 'half', 'pick'].includes(u.do)) { text = `${p.more} ${u.do === 'pick' ? 'at ' + text : text}`; u = understand(text, sent || now, names); }
    if (!['yes', 'no', 'pick', 'unknown', 'thanks'].includes(u.do)) this.pending = null; // a question stays open when the reply made no sense
    this.asked = text;
    if (late && (['yes', 'pick', 'merge', 'unmerge', 'leave'].includes(u.do) || (u.do === 'join' && !(u.when && (u.when.t > now || u.when.time))))) return this.tell(`This message from ${new Date(sent).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} only reached me now, so I didn’t act on it. Send it again if you still want it.`);
    switch (u.do) {
      case 'start': return this.tell('We’re paired already. Send “help” to see what I understand.');
      case 'help': return this.tell('You can say:\n• join standup at 5 PM\n• join https://meet.google.com/… now\n• join standup every weekday at 10:30 AM\n• skip today\n• leave\n• status\n• list\n• merge it (after you’ve checked the changes)\n• undo the merge');
      case 'no': this.pending = null; if (p && p.undo && p.n === this.lines) return p.undo(); return this.tell(p && !p.undo ? 'Okay, I leave it.' : 'There’s nothing to cancel. To miss a saved meeting once, send “skip today”.');
      case 'yes': if (!p || !p.yes) return this.tell('There’s nothing waiting for a yes.'); if (p.n !== this.lines) { this.question(p.text, p.yes); return; } this.pending = null; return p.yes();
      case 'pick': if (!p || !p.list || !p.list[u.n - 1]) return this.tell('I’m not sure what that number belongs to.'); this.pending = null; return p.pick(p.list[u.n - 1]);
      case 'half': return this.tell('I’m not sure what that belongs to.');
      case 'thanks': return null;
      case 'mergeask': { const l = G.waiting(); if (!l.length) return this.tell('There’s nothing to merge.'); if (l.length > 1) return this.choose(l, (m) => this.label(m), (m) => this.mergeOne(m)); return this.question(`Should I merge ${this.label(l[0])}, into ${l[0].run.baseBranch}, now? Send yes or no.`, () => this.mergeOne(l[0])); }
      case 'unmergeask': return this.unmerge('?');
      case 'nounmerge': return this.tell('Nothing is undone. Send “undo the merge” when you want that.');
      case 'leavelater': return this.tell('I leave right away or not at all. Send “leave” when you want me to go.');
      case 'undo': return this.tell('Send “undo the merge” to take the last merge back.');
      case 'onething': return this.tell('One thing at a time, please.');
      case 'change': return this.tell(`Change the time of ${u.name} in the app, under Settings. For one time only, send “join ${u.name} at 6 PM”.`);
      case 'remove': return this.tell(`Remove ${u.name || 'a meeting'} in the app, under Settings. To miss it once, send “skip today”.`);
      case 'mergelater': return this.tell('I merge right away or not at all. Send “merge it” when you want it.');
      case 'list': { const l = joins(); return this.tell(l.length ? l.map((j) => { const n = nextStart(j, now); return `• ${j.name}${n ? `, ${sayTime(n, now)}` : ', no time set'}`; }).join('\n') : 'No meetings are saved yet. Send me a Meet link with a time, or save one in the app.'); }
      case 'status': { const b = this.busy(); const n = joins().map((j) => [nextStart(j, now), j]).filter(([t]) => t).sort((x, y) => x[0] - y[0])[0]; return this.tell(b ? (b.status === 'listening' ? `I’m in ${b.name}.` : b.status === 'asking' ? `I’m waiting to be let in to ${b.name}.` : `I’m on my way into ${b.name}.`) : `I’m not in a call.${n ? ` Next is ${n[1].name}, ${sayTime(n[0], now)}.` : ''}${this.jobs.busy() ? ' I’m working on a finished meeting right now.' : ''}`); }
      case 'leave': { const b = this.busy(); if (!b) return this.tell('I’m not in a call.'); if (u.name && plain(u.name) !== plain(b.name)) return this.tell(`I’m in ${b.name}, not in ${u.name}. Send “leave” to leave ${b.name}, or “skip ${u.name}” to miss that one.`); const s = [...this.seats.values()].reverse().find((x) => x.join === b); if (s) this.order(s, { do: 'leave' }); if (!s || !s.brain) { b.over = true; this.armed = null; } return this.tell(`Leaving ${b.name}.`); }
      case 'badlink': return this.tell('I can only join Google Meet links, like https://meet.google.com/abc-defg-hij.');
      case 'skip': return this.skip(u, now);
      case 'join': return this.joinBy(u, now);
      case 'merge': return this.merge(u.name);
      case 'unmerge': return this.unmerge(u.name);
      case 'nomerge': return this.tell('Nothing is merged. Send “merge it” when you want it.');
      default: return this.tell('I didn’t understand that. Send “help” to see what I understand.');
    }
  }

  choose(list, name, then) {
    if (list.length > 9) return this.tell(`${list.length} fit. Add the name.`);
    this.pending = { at: this.now(), list, pick: then, label: name };
    return this.tell(`Which one?\n${list.map((x, i) => `${i + 1}. ${name(x)}`).join('\n')}\nSend the number.`);
  }

  joinBy(u, now) {
    if (u.many) return this.tell('One link at a time, please.');
    const ask = (q) => { this.pending = { at: this.now(), more: this.asked }; return this.tell(q); };
    if (u.when && u.when.ask) { if (u.when.bad) return this.tell(u.when.ask); return ask(u.when.ask); }
    if (u.unsure && !(u.when && u.when.gone)) return this.question(`Should I join ${u.name}${u.when ? (u.when.time ? ', repeating' : ` ${sayTime(u.when.t, now)}`) : ' now'}? Send yes or no.`, () => this.joinBy({ ...u, unsure: false, now: !u.when }, this.now()));
    if (u.link && !u.when && !u.now) return ask('Now, or at what time?');
    if (u.when && u.when.gone) return this.tell(`That time has passed already. Send “join ${u.name || 'it'} now” if the call is still on.`);
    let j;
    if (u.link) { j = joins().find((x) => x.code === u.link.code); if (!j) { const profile = settings().seatProfile || (joins()[0] || {}).profile || ''; if (!profile) return this.tell('I have no account to join with yet. Choose my Chrome profile in the app on your computer first.'); const p = settings().projects || []; j = putJoin({ name: u.name || u.link.code, link: u.link.link, profile, project: p.length === 1 ? p[0] : '' }); } } else {
      const found = u.name ? byName(u.name) : joins();
      if (!found.length) return this.tell(joins().length ? `I don’t know a meeting called “${u.name}”. Send “list” to see the saved ones, or send me its link.` : 'No meetings are saved yet. Send me the Meet link.');
      if (found.length > 1) return this.choose(found, (x) => x.name, (x) => { this.asked = `join ${x.name}`; return this.joinBy({ ...u, name: x.name, link: { code: x.code, link: x.link } }, now); });
      j = found[0];
    }
    if (u.when && (u.when.time || u.when.t > now + 30000)) return this.book(j, u.when, now);
    if (!u.when && !u.now) { const n = nextStart(j, now); if (n) return this.tell(`I’m set to join ${j.name} ${sayTime(n, now)}. Send “join ${j.name} now” if you want me there right away.`); return ask(`When should I join ${j.name}? For example “at 5 PM”, or “now”.`); }
    const said = this.join(j);
    return said || this.tell(`On my way into ${j.name}.`);
  }

  // Saves when to join, and stays ready for "no" or "6 PM instead".
  book(j, when, now) {
    const was = { time: j.time, days: j.days, once: j.once, skip: j.skip };
    this.about = { id: j.id, on: when.t || null, at: now };
    const n = when.time ? 0 : when.t;
    change(j.id, (x) => { if (when.time) { x.time = when.time; x.days = when.days; } else { x.once = when.t; x.skip = x.skip.filter((d) => d !== dayOf(when.t)); } });
    const next = n || nextStart(joins().find((x) => x.id === j.id), now);
    const what = when.time ? 'at those times' : sayTime(when.t, now);
    this.pending = { at: this.now(), n: this.lines + 1, booked: { id: j.id, when }, undo: (quiet) => { change(j.id, (x) => Object.assign(x, was)); if (quiet) return null; const x = nextStart(joins().find((y) => y.id === j.id) || j, now); return this.tell(`Okay, I won’t join ${j.name} ${what}.${x ? ` I still join it ${sayTime(x, now)}, as before.` : ''}`); } };
    return this.tell(when.time ? `Saved. I join ${j.name} ${sayTime(next, now)} next, and every time after that. This computer has to be on and awake then.` : `I’ll join ${j.name} ${sayTime(when.t, now)}. This computer has to be on and awake then.`);
  }

  skip(u, now) {
    // "Skip it": the one we just talked about.
    if (u.it) { const a = this.about && now - this.about.at < 30 * 60000 ? this.about : null; const j = a && joins().find((x) => x.id === a.id); if (j) u = { ...u, name: j.name, on: a.on || (nextStart(j, now) || u.on), it: false }; else if (joins().filter((x) => starts(x, now - 600000, now + 24 * 3600000).length).length > 1) return this.tell('Which one? For example “skip standup”, or “skip today” for all of them.'); }
    if (u.ask) return this.tell(u.ask);
    const key = dayOf(u.on);
    if (key < dayOf(now)) return this.tell('That message was about a day that’s over.');
    const word = sayTime(u.on, now).replace(/ at .*/, '');
    const full = word.startsWith('on ') ? word : `${word}, ${new Date(u.on).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}`;
    const from = key === dayOf(now) ? now - 600000 : u.on;
    const on = (j) => starts(j, from, u.on + 26 * 3600000).some((t) => dayOf(t) === key);
    const named = u.link ? joins().filter((x) => x.code === u.link.code) : u.name ? byName(u.name) : joins();
    if (u.link && !named.length) return this.tell('That link isn’t one of the saved meetings, so I wasn’t going to join it.');
    if (u.unsure) return this.question(`Should I skip ${u.name} ${full}? Send yes or no.`, () => this.skip({ ...u, unsure: false }, this.now()));
    const list = named.filter(on);
    if (!list.length) return this.tell(u.name && !named.length ? `I don’t know a meeting called “${u.name}”.` : `Nothing is planned ${word === 'today' ? 'for the rest of today' : word}.`);
    const was = list.map((j) => [j.id, j.once, j.skip]);
    this.pending = { at: this.now(), n: this.lines + 1, undo: () => { for (const [id, once, skip] of was) change(id, (x) => Object.assign(x, { once, skip })); return this.tell(`Okay, I join ${list.map((j) => j.name).join(' and ')} ${word} after all.`); } };
    for (const j of list) change(j.id, (x) => { if (x.once && dayOf(x.once) === key) x.once = null; x.skip = [...x.skip.filter((d) => d >= dayOf(now - 86400000)), key]; });
    return this.tell(`Okay, I skip ${list.map((j) => j.name).join(' and ')} ${full}.`);
  }

  // ---- merging, on the person's word only

  label(m) { return `${m.run.project}: ${many(G.changesOn(m), 'change')} from ${m.timeline.title}`; }
  pickFrom(list, name) { const w = plain(name || '').split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean); return w.length ? list.filter((m) => { const t = plain(`${m.run.project} ${m.run.branch} ${m.timeline.title}`).split(/[^\p{L}\p{M}\p{N}]+/u); return w.every((x) => t.includes(x)); }) : list; }
  merge(name) {
    const all = G.waiting();
    const list = this.pickFrom(all, name);
    if (!list.length) { const last = G.mergedOnes()[0]; return this.tell(all.length ? `No branch matches “${name}”, so nothing is merged. Waiting: ${all.map((m) => this.label(m)).join('; ')}.` : last && this.now() - Date.parse(G.lastMerge(last.run).at) < 3600000 ? `That’s merged already: ${this.label(last)}.` : 'There’s nothing to merge.'); }
    const marked = list.filter((m) => m.run.checked && m.run.checked.commit === m.run.head);
    if (list.length > 1 && marked.length !== 1) return this.choose(list, (m) => `${this.label(m)}${m.run.checked ? '' : ' (not checked yet)'}`, (m) => this.mergeOne(m));
    return this.mergeOne(marked.length === 1 ? marked[0] : list[0]);
  }
  async mergeOne(m, publishOk = false) {
    if (this.jobs.busy()) return this.tell('I’m in the middle of something else. Send it again when I’m done.');
    const r = m.run;
    let done = null;
    if (r.checked && r.checked.commit === r.head && (publishOk || !G.publishes(r.root, r.baseBranch))) await this.tell(`Merging ${r.branch} into ${r.baseBranch} of ${r.project}, ${many(G.changesOn(m), 'change')}. I test it first.`);
    const e = await this.jobs.run(m, 'merge', async (o) => { done = await G.merge(m, { ...o, publishOk }); });
    if (!e) return this.tell(done.already ? `That’s in ${done.into} already.` : `Merged into ${done.into}${done.remote ? ' and sent online' : '. This project has no online copy, so it’s on this computer only'}. ${many(done.changes, 'change')}, all checks passed${done.failedBefore && done.failedBefore.length ? ` except ${done.failedBefore.join(' and ')}, which failed before too` : ''}.${done.behind && done.remote ? ` Your own folder is one step behind, so pull when you like.` : ''} Send “undo the merge” to take it back.`);
    if (e.kind === 'publish') return this.question(`${this.label(m)}, into ${r.baseBranch}. ${e.message} Should I go ahead? Send yes or no.`, () => this.mergeOne(m, true));
    if (e.kind === 'protected') return this.question(`${e.message} Should I send the branch and open a request for review instead? Send yes or no.`, () => this.request(m));
    if (['unchecked', 'stale'].includes(e.kind)) return this.tell(`Not merged. ${e.message}`);
    return this.tell(e.kind === 'stopped' ? 'Stopped. Nothing was merged.' : e.message);
  }
  async request(m) {
    let r = null;
    const e = await this.jobs.run(m, 'merge', async (o) => { r = await G.request(m, o); });
    if (e) return this.tell(e.message);
    return this.tell(r.opened ? `The request is open: ${r.url}` : r.url ? `The branch is online. Open the request here: ${r.url}` : `The branch ${r.branch} is online. Open the request on your project’s site.`);
  }
  unmerge(name) {
    const all = G.mergedOnes();
    if (!all.length) return this.tell('There’s no merge of mine to undo.');
    const list = this.pickFrom(all, name);
    // Something was said beside it: the last one is meant, most likely, and one word settles it.
    if (!list.length) return this.question(`Should I undo the last merge, ${this.label(all[0])}? Send yes or no.`, () => this.unmergeOne(all[0]));
    if (name && list.length > 1) return this.choose(list, (m) => this.label(m), (m) => this.unmergeOne(m));
    return this.unmergeOne(list[0]); // the latest one
  }
  async unmergeOne(m, publishOk = false) {
    if (this.jobs.busy()) return this.tell('I’m in the middle of something else. Send it again when I’m done.');
    let done = null;
    const e = await this.jobs.run(m, 'merge', async (o) => { done = await G.undoMerge(m, { ...o, publishOk }); });
    if (!e) return this.tell(`Undone on ${done.into}: ${this.label(m)}. The branch is still there.`);
    if (e.kind === 'publish') return this.question(`${this.label(m)}. ${e.message} Should I undo it? Send yes or no.`, () => this.unmergeOne(m, true));
    return this.tell(e.message);
  }
}
