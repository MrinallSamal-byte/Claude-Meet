// Understands the short messages the person sends from Telegram. Fixed rules, no AI: a
// message either means one clear thing, or it gets a question back.
import { meetLink } from './chrome.mjs';
import { plain } from './gate.mjs';

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const short = (w) => DAYS.findIndex((d) => d === w || (w.length >= 3 && d.startsWith(w.replace(/s$/, ''))));
export const say = (t, now = Date.now()) => { const d = new Date(t); const n = new Date(now); const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 86400000); return `${days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'on ' + d.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' })} at ${time}`; };

// { t } a moment, { time, days } a repeat, { ask } unclear, or null when no time was given.
export function when(text, now = Date.now()) {
  const s = ' ' + text.toLowerCase().replace(/[,]/g, ' ').replace(/\s+/g, ' ') + ' ';
  const inn = / in (?:about )?(an?|half an|\d{1,3}) (min(?:ute)?s?|hours?|hrs?)\b/.exec(s);
  if (inn) { const n = /^half/.test(inn[1]) ? 0.5 : /^an?$/.test(inn[1]) ? 1 : +inn[1]; return { t: now + n * (inn[2].startsWith('m') ? 60000 : 3600000) }; }
  let h = null; let m = 0; let sure = false; let word = '';
  const c = / (?:at |by |@ ?)?(\d{1,2})(?:[:.](\d{2}))? ?(a\.?m\.?|p\.?m\.?) /.exec(s) || / (?:at |by |@ ?)?(\d{1,2})[:.](\d{2}) /.exec(s) || / (?:at|by|@) ?(\d{1,2}) (?!min|hour|hr|sec|day)/.exec(s) || / (\d{1,2})(?:[:.](\d{2}))? (?:o.?clock|baje) /.exec(s);
  if (c) {
    h = +c[1]; m = +(c[2] || 0); word = c[0].trim();
    if (h > 23 || m > 59) return { ask: 'What time do you mean? For example 5 PM or 17:00.' };
    if (c[3]) { if (h < 1 || h > 12) return { ask: 'What time do you mean? For example 5 PM or 17:00.' }; h = (h % 12) + (c[3][0] === 'p' ? 12 : 0); sure = true; } else if (h > 12 || h === 0 || /^0\d/.test(c[1])) sure = true; else if (/ (?:evening|tonight|afternoon|shaam|sham|raat|dopahar) /.test(s)) { h = (h % 12) + 12; sure = true; } else if (/ (?:morning|subah) /.test(s)) { h %= 12; sure = true; }
  }
  if (/ (?:noon|midday) /.test(s) && h === null) { h = 12; sure = true; }
  const every = / (?:every ?day|daily|each day|roz) /.test(s) ? [0, 1, 2, 3, 4, 5, 6] : / (?:every weekday|weekdays|working days) /.test(s) ? [1, 2, 3, 4, 5] : null;
  const named = [...s.matchAll(/ (sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)[a-z]*(?= )/g)].map((x) => short(x[0].trim())).filter((d) => d >= 0);
  const repeat = every || (/ (?:every|each) /.test(s) && named.length ? named : / (?:mon|tues|wednes|thurs|fri|satur|sun)days /.test(s) ? named : null);
  const day = / (?:tomorrow|tmrw|kal) /.test(s) ? 1 : / (?:today|tonight|aaj) /.test(s) ? 0 : named.length && !repeat ? ((named[0] - new Date(now).getDay() + 7) % 7) : null;
  if (h === null) return repeat || (day !== null && day !== 0) ? { ask: 'At what time?' } : null;
  if (!sure) return { ask: `Do you mean ${h} ${m ? `:${String(m).padStart(2, '0')} ` : ''}AM or PM?`.replace(' :', ':'), half: { h, m, repeat, day } };
  if (repeat) return { time: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, days: [...new Set(repeat)].sort() };
  const d = new Date(now); d.setDate(d.getDate() + (day || 0)); d.setHours(h, m, 0, 0);
  // Without a day, a time that has gone means the next one only when it's clearly tomorrow's.
  if (d.getTime() < now - 60000) { if (day === null || (named.length && day === 0)) { if (now - d.getTime() < 3 * 3600000 && !named.length) return { t: d.getTime(), gone: true }; d.setDate(d.getDate() + (named.length ? 7 : 1)); } else return { t: d.getTime(), gone: true }; }
  return { t: d.getTime(), word };
}

const bare = (t) => t.replace(/https?:\/\/\S+|meet\.google\.com\/\S+/gi, ' ').replace(/\b(?:at|by|@) ?\d{1,2}(?:[:.]\d{2})? ?(?:a\.?m\.?|p\.?m\.?)?(?=\s|$|,)/gi, ' ').replace(/\b\d{1,2}(?:[:.]\d{2})? ?(?:a\.?m\.?|p\.?m\.?|baje|o.?clock)(?=\s|$|,)/gi, ' ').replace(/\b\d{1,2}[:.]\d{2}\b/g, ' ').replace(/\bin (?:about )?(?:an?|half an|\d+) (?:min(?:ute)?s?|hours?|hrs?)\b/gi, ' ').replace(/\b(?:every ?day|daily|every|each|weekdays?|on|today|tonight|tomorrow|kal|aaj|evening|morning|afternoon|shaam|subah|noon|(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:days?)?|please|now|right now|abhi|the|my|our|meeting|meet|call|link|this|and|with|for me)\b/gi, ' ').replace(/[,.!?]+/g, ' ').replace(/\s+/g, ' ').trim();

export function understand(text, now = Date.now()) {
  const raw = String(text || '').trim();
  const t = plain(raw).replace(/\b(don|doesn|isn|can|what) (t|s)\b/g, "$1'$2");
  if (!t) return { do: 'unknown' };
  const start = /^\/start(?:@\w+)?(?:\s+(\S+))?$/i.exec(raw);
  if (start) return { do: 'start', code: start[1] || '' };
  if (/^\/?(?:help|commands|what can you do)$/.test(t)) return { do: 'help' };
  if (/^(?:yes|yes please|y|yeah|yep|haan|han|ok|okay|sure|go ahead|do it|confirm|theek hai|हाँ|हां)$/.test(t)) return { do: 'yes' };
  if (/^(?:no|n|nope|nahi|cancel|don't|never mind|नहीं)$/.test(t)) return { do: 'no' };
  if (/^\d{1,2}$/.test(t)) return { do: 'pick', n: +t };
  if (/^(?:am|a\.m|pm|p\.m|morning|evening)$/.test(t)) return { do: 'half', pm: /^(?:p|evening)/.test(t) };
  const neg = /\b(?:don'?t|do not|never|not)\b/.test(t);
  if (/\bundo\b.*\bmerge\b|\brevert\b.*\bmerge\b|^undo it$/.test(t)) return neg ? { do: 'unknown' } : { do: 'unmerge', name: bare(raw).replace(/\b(?:undo|revert|merge|it|of|from|in|into|main)\b/gi, ' ').replace(/\s+/g, ' ').trim() };
  if (neg && /\bmerge\b/.test(t)) return { do: 'nomerge' };
  if (/^(?:please |ok |okay |now )*(?:merge|ship)\b/.test(t) || /\bmerge (?:it|this|that|them)\b/.test(t)) return neg ? { do: 'nomerge' } : { do: 'merge', name: bare(raw).replace(/\b(?:merge|ship|it|them|that|changes?|branch|into|in|to|main|master|ok|okay|now|from|of|to)\b/gi, ' ').replace(/\s+/g, ' ').trim() };
  if (/^(?:please )?(?:leave|exit|get out|nikal jao|come out)\b/.test(t)) return neg ? { do: 'unknown' } : { do: 'leave' };
  if (/^\/?(?:status|where are you|are you in|what s happening|kahan ho)\b/.test(t.replace(/'/g, ' '))) return { do: 'status' };
  if (/^\/?(?:list|meetings|my meetings|what s saved|schedule)$/.test(t.replace(/'/g, ' '))) return { do: 'list' };
  if (/^(?:please )?(?:skip|don'?t join|do not join|mat join)\b/.test(t)) { const w = when(raw, now); return { do: 'skip', name: bare(raw).replace(/\b(?:skip|don'?t|do|not|join|mat|'?s|it)\b/gi, ' ').replace(/\s+/g, ' ').trim(), day: / (?:tomorrow|kal) /.test(` ${t} `) ? 1 : 0, w }; }
  if (/\bjoin\b|\bja(?:o|kar)\b.*\bmeet/.test(t) || (meetLink(raw) && !/^\/?\w+$/.test(t))) {
    if (neg) return { do: 'unknown' };
    if (!meetLink(raw) && /https?:\/\/|\bwww\.|\b[\w-]+\.(?:com|us|in|app|net|org|io)\b/i.test(raw)) return { do: 'badlink' };
    const w = when(raw, now);
    const name = bare(raw.replace(/\bjoin\b/i, ' ')).replace(/^(?:can you|could you|you|bot|it|to)\b/i, '').trim();
    return { do: 'join', link: meetLink(raw), many: (raw.match(/meet\.google\.com\/[a-z]{3}-/gi) || []).length > 1, name, when: w, now: !w && (/\b(?:now|abhi|right away)\b/.test(t) || !!meetLink(raw)) };
  }
  return { do: 'unknown' };
}
