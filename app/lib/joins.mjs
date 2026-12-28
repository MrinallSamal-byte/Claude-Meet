// The meetings the person saved, and when to join them. Times are this computer's own.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { meetLink } from './chrome.mjs';
import { plain } from './gate.mjs';
import { home } from './work.mjs';

export const LATE = 10 * 60000; // still joins this long after the start
const file = () => path.join(home(), 'joins.json');
export const joins = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return []; } };
export function saveJoins(list) { fs.mkdirSync(home(), { recursive: true, mode: 0o700 }); fs.writeFileSync(file() + '.part', JSON.stringify(list, null, 1), { mode: 0o600 }); fs.renameSync(file() + '.part', file()); }

export function putJoin(j) {
  const at = meetLink(j.link);
  if (!at) throw new Error('This isn’t a Meet link. It looks like meet.google.com/abc-defg-hij.');
  const list = joins();
  const old = list.find((x) => x.id === j.id);
  const days = Array.isArray(j.days) ? [...new Set(j.days.map(Number))].filter((d) => d >= 0 && d <= 6).sort() : [];
  const time = /^([01]?\d|2[0-3]):[0-5]\d$/.test(j.time || '') ? j.time.padStart(5, '0') : '';
  const next = { id: old ? old.id : 'J' + crypto.randomBytes(4).toString('hex'), name: String(j.name || '').replace(/\s+/g, ' ').trim().slice(0, 60) || at.code, link: at.link, code: at.code, profile: String(j.profile || '').slice(0, 80), days, time, once: typeof j.once === 'number' ? j.once : null, project: String(j.project || '').slice(0, 500), build: j.build !== false, team: !!j.team, skip: (old && old.skip) || [], done: (old && old.done) || [], ...(old && old.people && old.link === at.link ? { people: old.people, strangers: old.strangers || [] } : {}) };
  saveJoins([...list.filter((x) => x.id !== next.id), next]);
  return next;
}
export const change = (id, fn) => { const list = joins(); const j = list.find((x) => x.id === id); if (j) { fn(j); saveJoins(list); } return j; };
export const removeJoin = (id) => saveJoins(joins().filter((j) => j.id !== id));

export const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const at = (day, time) => { const [h, m] = time.split(':').map(Number); const d = new Date(day); d.setHours(h, m, 0, 0); return d.getTime(); };
// The times a meeting starts between two moments. A day is stepped by date, not by 24 hours,
// so a clock change doesn't move it.
export function starts(j, from, to) {
  const out = [];
  if (j.once && j.once >= from && j.once <= to) out.push(j.once);
  if (j.time && j.days.length) for (let d = new Date(from), n = 0; n < 9; n++) { const t = at(d, j.time); if (t > to) break; if (t >= from && j.days.includes(new Date(t).getDay()) && !j.skip.includes(dayOf(t))) out.push(t); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0); }
  return [...new Set(out)].sort((a, b) => a - b);
}
export const nextStart = (j, now = Date.now()) => starts(j, now, now + 8 * 86400000)[0] || (j.once > now ? j.once : null);

// What to do now: join these, and tell the person about those that were missed while the
// computer was off or asleep. Every start is handled once.
export function due(now, since) {
  const out = { join: [], missed: [] };
  const list = joins();
  let changed = false;
  for (const j of list) for (const t of starts(j, Math.min(since, now) - LATE, now)) {
    if (j.done.includes(t)) continue;
    j.done = [...j.done, t].slice(-20); changed = true;
    if (j.once === t) j.once = null;
    (now - t <= LATE ? out.join : out.missed).push({ ...j, start: t });
  }
  if (changed) saveJoins(list);
  return out;
}

export function byName(text) {
  const want = plain(text).split(' ').filter((w) => w && !/^(the|my|our|meeting|call|meet|standup:?)$/.test(w));
  const all = joins();
  const exact = all.filter((j) => plain(j.name) === plain(text));
  if (exact.length) return exact;
  const full = plain(text);
  return all.filter((j) => { const n = plain(j.name); const w = n.split(' '); return want.length ? want.every((x) => w.some((y) => y === x || (x.length > 3 && y.startsWith(x)))) : full && n.includes(full); });
}
