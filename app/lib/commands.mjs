// Understands the short messages the person sends from Telegram. Fixed rules, no AI: a
// message either means one clear thing, or it gets a question back.
import { meetLink } from './chrome.mjs';
import { plain } from './gate.mjs';

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const short = (w) => DAYS.findIndex((d) => d === w || (w.length >= 3 && d.startsWith(w.replace(/s$/, ''))));
export const say = (t, now = Date.now()) => { const d = new Date(t); const n = new Date(now); const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 86400000); return `${days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'on ' + d.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' })} at ${time}`; };

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const M = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
// Everyday slips of the thumb. Left alone, "skip it tomorow" would be about today.
const SLIPS = [[/\b(?:tom+or+ow?|tom+arr?ow?|tomorrw|tomrw|tomorro|tmo?r+ow|2mor+ow?)\b/gi, 'tomorrow'], [/\b(?:todya|tdy|2day)\b/gi, 'today'], [/\b(?:monady|mondya|moday)\b/gi, 'monday'], [/\b(?:tueday|tusday|teusday|tuesady)\b/gi, 'tuesday'], [/\b(?:wensday|wednsday|wedensday|wendsday)\b/gi, 'wednesday'], [/\b(?:thrusday|thurday|thusday|thirsday|thursady)\b/gi, 'thursday'], [/\b(?:friady|firday|fridy|frday|firady)\b/gi, 'friday'], [/\b(?:satuday|saterday|satrday|staurday)\b/gi, 'saturday'], [/\b(?:sunady|sudnay|sundy)\b/gi, 'sunday']];
const midnight = (now, add = 0) => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add); };
// The day somebody means: { d } its midnight, { ask } unclear, or null when none was named.
export function dayIn(text, now = Date.now()) {
  const s = ' ' + text.toLowerCase().replace(/[,·⋅•\n]+|[.!?;:]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ') + ' ';
  if (/ (?:day after tomorrow|parso|parson|parsoon) /.test(s)) return { d: midnight(now, 2) };
  if (/ (?:tomorrow|tmrw|tmr|kal) /.test(s)) return { d: midnight(now, 1) };
  const m = new RegExp(` (\\d{1,2})(?:st|nd|rd|th)? (?:of )?${M}(?= )`).exec(s) || new RegExp(` ${M} (\\d{1,2})(?:st|nd|rd|th)?(?![:.\\d])(?= )`).exec(s);
  if (m) {
    const n = +(/^\d/.test(m[1]) ? m[1] : m[2]); const mo = MONTHS.indexOf((/^\d/.test(m[1]) ? m[2] : m[1]).slice(0, 3));
    const y = new Date(now).getFullYear(); let d = new Date(y, mo, n);
    if (d.getMonth() !== mo) return { ask: 'That day doesn’t exist. Which day do you mean?' };
    if (d < midnight(now, -30)) d = new Date(y + 1, mo, n); // "5 January", said in December
    return { d };
  }
  if (/ (?:today|tonight|aaj) /.test(s)) return { d: midnight(now), tonight: / (?:tonight|raat) /.test(s) };
  const named = / (?:next |this |on |coming )*(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|sday|nesday|rsday|urday)?(?= )/.exec(s);
  if (named) { const k = (short(named[1]) - new Date(now).getDay() + 7) % 7; return { d: midnight(now, k || (/ next /.test(named[0]) ? 7 : 0)), named: true, today: k === 0 && !/ next /.test(named[0]) }; }
  if (/ (?:week ?end|month end) | on (?:the )?\d{1,2} (?![ap]\.?m)| \d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})? | \d{1,2}(?:st|nd|rd|th) | (?:next|this|in \S+) (?:week|month|year)s? | in \d+ days? /.test(s)) return { ask: 'Which day do you mean? Write it like “tomorrow”, “Friday” or “5 January”.' };
  return null;
}
// { t } a moment, { time, days } a repeat, { ask } unclear, or null when no time was given.
export function when(text, now = Date.now()) {
  let s = ' ' + text.toLowerCase().replace(/https?:\/\/\S+/g, ' ').replace(/time zone:/g, 'time zone').replace(/[,·⋅•\n]+|[.!?;:]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').replace(/half past (\d{1,2})/g, '$1:30').replace(/quarter past (\d{1,2})/g, '$1:15').replace(/quarter to (\d{1,2})/g, (_, h) => `${+h === 1 ? 12 : h - 1}:45`).replace(/\bat ([01]\d|2[0-3])([0-5]\d)\b/g, 'at $1:$2') + ' ';
  const zone = /time zone:? ?([a-z]+\/[a-z_/]+)/.exec(s);
  if (zone) { const here = Intl.DateTimeFormat().resolvedOptions().timeZone.toLowerCase(); const off = (z) => { try { return new Date(now).toLocaleString('en-US', { timeZone: z }); } catch { return null; } }; if (off(zone[1]) !== off(here)) return { ask: 'That invitation is in another time zone. What time is it on your computer’s clock?' }; s = s.replace(zone[0], ' '); }
  if (/ (?:every|each) (?:\d+|other|two|three|second|alternate) | (?:fortnight|biweekly|monthly|every month)/.test(s)) return { ask: 'I can repeat a meeting on days of the week only. For example “every Monday at 5 PM”.' };
  // India's own zone, said on a computer set to it, says nothing new.
  if (/^asia\/(?:kolkata|calcutta)$/i.test(Intl.DateTimeFormat().resolvedOptions().timeZone)) s = s.replace(/ ist(?= )/g, '');
  if (/\d ?(?:a\.?m\.?|p\.?m\.?)? (?:e[sd]t|p[sd]t|c[sd]t|m[sd]t|gmt|utc|cet|cest|bst|[ap]est|sgt|jst|ist)\b/.test(s)) return { ask: 'What time is that on your computer’s clock? I go by that one.' };
  if (/ (?:except|but not|other than) /.test(s)) return { ask: 'Name the days I should join. For example “every Monday, Tuesday and Friday at 9 AM”.' };
  const inn = / (?:in|after) (?:about )?(an?|half an|\d{1,3}) (min(?:ute)?s?|hours?|hrs?)\b/.exec(s) || / (\d{1,3}) (min(?:ute)?s?|ghante|hours?) (?:me|mein|baad|later) /.exec(s);
  if (inn) { const n = /^half/.test(inn[1]) ? 0.5 : /^an?$/.test(inn[1]) ? 1 : +inn[1]; return { t: now + n * (/^m/.test(inn[2]) ? 60000 : 3600000) }; }
  // "5:00 – 5:30pm" and "from 5 to 6 pm": it starts at the first one.
  s = s.replace(/ (?:from )?(\d{1,2}(?:[:.]\d{2})?) ?(a\.?m\.?|p\.?m\.?)? ?(?:[-–—]|to|till|until) ?(\d{1,2}(?:[:.]\d{2})?) ?(a\.?m\.?|p\.?m\.?)?(?= )/, (all, a, x, b, y) => (!x && !y && !/[:.]/.test(a) ? all : ` at ${a} ${x || (y && !(+a.split(/[:.]/)[0] > +b.split(/[:.]/)[0] && +a.split(/[:.]/)[0] !== 12) ? y : y ? (y[0] === 'p' ? 'am' : 'pm') : '')} `)).replace(/ +/g, ' ');
  if (/ not (?:at )?\d/.test(s)) return { ask: 'Which time is right? Send just that one.' };
  if ((s.match(/ \d{1,2}(?:[:.]\d{2})? ?[ap]\.?m\.?(?= )/g) || []).length > 1) return { ask: 'One meeting and one time in a message, please.', bad: true };
  let h = null; let m = 0; let sure = false;
  const c = / (?:at |by |@ ?)?(\d{1,2})(?:[:.](\d{2}))? ?(a\.?m\.?|p\.?m\.?) /.exec(s) || / (?:at |by |@ ?)?(\d{1,2})[:.](\d{2}) /.exec(s) || / (?:at|by|@) ?(\d{1,2}) (?!min|hour|hr|sec|day)/.exec(s) || / (\d{1,2})(?:[:.](\d{2}))? (?:o.?clock|baje) /.exec(s) || (dayIn(s, now) ? / (?:tomorrow|tmrw|tmr|kal|today|aaj|day) (\d{1,2}) $/.exec(s) : null);
  if (c) {
    h = +c[1]; m = +(c[2] || 0);
    if (h > 23 || m > 59) return { ask: 'What time do you mean? For example 5 PM or 17:00.', bad: true };
    if (c[3]) { if (h < 1 || h > 12) return { ask: 'What time do you mean? For example 5 PM or 17:00.', bad: true }; h = (h % 12) + (c[3][0] === 'p' ? 12 : 0); sure = true; } else if (h > 12 || h === 0 || /^0\d/.test(c[1])) sure = true; else if (/ (?:evening|tonight|afternoon|shaam|sham|raat|dopahar|pm) /.test(s)) { h = (h % 12) + (h === 12 && / (?:tonight|raat) /.test(s) ? 0 : 12); sure = true; } else if (/ (?:morning|subah|am) /.test(s)) { h %= 12; sure = true; }
  }
  if (/ (?:noon|midday) /.test(s) && h === null) { h = 12; sure = true; }
  if (/ midnight /.test(s) && h === null) { h = 0; sure = true; }
  const every = / (?:every ?day|daily|each day|roz) /.test(s) ? [0, 1, 2, 3, 4, 5, 6] : / (?:every weekday|weekdays|working days) /.test(s) ? [1, 2, 3, 4, 5] : null;
  const named = [...s.matchAll(/ (sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)[a-z]*(?= )/g)].map((x) => short(x[0].trim())).filter((d) => d >= 0);
  const repeat = every || (/ (?:every|each) /.test(s) && named.length ? named : / (?:mon|tues|wednes|thurs|fri|satur|sun)days /.test(s) ? named : null);
  if (!repeat && new Set(named).size > 1) return { ask: 'Every week on those days? Write it like “every Monday and Friday at 9 AM”.' };
  if (/ (?:till|until|through|upto) (?:the )?(?:tomorrow|next|end|sun|mon|tue|wed|thu|fri|sat|week)/.test(s)) return { ask: 'I can join once, or every week on the same days. For example “every Monday and Friday at 9 AM”.' };
  const day = repeat ? null : dayIn(s, now);
  if (day && day.ask) return day;
  if (h === null) return repeat || (day && (day.d > midnight(now) || day.named)) ? { ask: 'At what time?' } : null;
  if (!sure) return { ask: `Do you mean ${h}${m ? `:${String(m).padStart(2, '0')}` : ''} AM or PM?` };
  if (repeat) return { time: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, days: [...new Set(repeat)].sort() };
  const d = new Date(day ? day.d : now); d.setHours(h, m, 0, 0);
  if (day && day.tonight && h < 5) d.setDate(d.getDate() + 1);
  // Without a day, a time that has gone means the next one only when it's clearly tomorrow's.
  if (d.getTime() < now - 60000) { if (day && day.today) d.setDate(d.getDate() + 7); else if (!day && now - d.getTime() >= 3 * 3600000) d.setDate(d.getDate() + 1); else return { t: d.getTime(), gone: true }; }
  return { t: d.getTime() };
}

const NO = /(?<![\p{L}\p{M}\p{N}'])(?:don'?t|do not|never|not|no|nope|n|mt|mat|na|nah|nahi|nahin|nhi|nai|cannot|can'?t|won'?t|shouldn'?t|isn'?t|didn'?t|instead|नहीं|मत|ना|न)(?![\p{L}\p{M}\p{N}'])/iu;
const JOIN = /\b(?:join|jion|joi|joim)\b/;
const SOON = /\b(?:later|after|when|once|if|next|evening|tonight|night|morning|afternoon|noon|midnight|soon|baad|phir|until|till|weekend|eod|shaam|sham|subah|raat|today|week|month)\b/;
const TALK = /\b(?:did|has|have (?:you|they|we)|he|she|they|we|when|should|shall|i will|i'?ll|would|can i|myself|wait|before|how|why|is it|until|unless|conflicts?|failed|request)\b/;
const MERGE_WORDS = new Set("merge ship it them that this these those the a my change changes into in to main mian master ok okay yes yeah yep haan ji now abhi please pls plz and all both verified checked i i've ive ve have done looks look good fine great perfect everything kar karo kardo krdo do go ahead of from for on bhai bro hey hi bot can could will would you just so then lgtm approved ab isko ise usko ko mein me thanks thank".split(' '));
const rest = (t, set) => t.split(/\s+/).filter((w) => w && !set.has(w) && !/^\w*br?an?ch\w*$/.test(w)).join(' ');
const bare = (t) => t.replace(/[!?;,]+|\.(?=\s|$)/g, ' ').replace(new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)? (?:of )?${M}\\b|\\b${M} \\d{1,2}(?:st|nd|rd|th)?\\b`, 'gi'), ' ').replace(/time zone:.*/i, ' ').replace(/video call link:?/i, ' ').replace(/\d{1,2}(?:[:.]\d{2})? ?(?:[ap]\.?m\.?)? ?[-–—] ?\d{1,2}(?:[:.]\d{2})? ?(?:[ap]\.?m\.?)?/gi, ' ').replace(/https?:\/\/\S+|meet\.google\.com\/\S+/gi, ' ').replace(/\b(?:at|by|@) ?\d{1,2}(?:[:.]\d{2})? ?(?:a\.?m\.?|p\.?m\.?)?(?=\s|$|,)/gi, ' ').replace(/\b\d{1,2}(?:[:.]\d{2})? ?(?:a\.?m\.?|p\.?m\.?|baje|o.?clock)(?=\s|$|,)/gi, ' ').replace(/\b\d{1,2}[:.]\d{2}\b/g, ' ').replace(/\bin (?:about )?(?:an?|half an|\d+) (?:min(?:ute)?s?|hours?|hrs?)\b/gi, ' ').replace(/\b(?:every ?day|daily|every|each|weekdays?|on|today|tonight|tomorrow|tmrw|tmr|kal|aaj|raat|rn|ist|bro|pls|plz|kar|karo|kardo|krdo|do|lo|ko|ka|ke|ki|me|mein|half past|quarter past|quarter to|after \d+ min(?:ute)?s?|google|joining info|evening|morning|afternoon|shaam|subah|noon|midnight|day after|next|coming|from|till|until|to|[ap]\.?m\.?|hey|hi|hello|bot|can|could|will|would|you|us|go|into|then|again|ok|okay|just|need|want|i|parso|lena|dena|ja|jao|should|must|have|ho|hai|(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:days?)?|please|now|right now|abhi|the|my|our|meeting|meet|call|link|this|and|with|for me)\b/gi, ' ').replace(/\bfrom \d{1,2} (?:to|till|until) \d{1,2}\b/gi, ' ').replace(/(^|\s)['’]s?(?=\s|$)/g, ' ').replace(/[,.!?·⋅•]+/g, ' ').replace(/\s+/g, ' ').trim();

// names: the saved meetings. One of them inside the message is taken as the name first, so
// that "join Friday demo at 5 PM" isn't read as a day.
export function understand(text, now = Date.now(), names = []) {
  const whole = String(text || '').trim();
  let raw = whole;
  let known = '';
  if (/\b(?:join|skip|cancel|leave|no)\b/i.test(raw)) for (const n of [...names].sort((a, b) => b.length - a.length)) {
    const at = raw.toLowerCase().indexOf(n.toLowerCase());
    if (at < 0 || !n || /[\p{L}\p{N}]/u.test(raw[at - 1] || '') || /[\p{L}\p{N}]/u.test(raw[at + n.length] || '')) continue;
    known = n; raw = (raw.slice(0, at) + ' ' + raw.slice(at + n.length)).replace(/\s+/g, ' ').trim(); break;
  }
  // Or by the words that belong to one saved meeting only.
  let two = false;
  if (!known && !meetLink(raw) && !/^\W*(?:merge|undo|revert)\b/i.test(raw)) {
    const said = plain(raw.replace(/https?:\/\/\S+/g, ' ')).split(/[^\p{L}\p{M}\p{N}]+/u);
    const own = (n) => plain(n).split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 2 && !/^(?:the|and|call|meeting|meet|weekly|daily|review|team|with|for|sync|today|tomorrow|join|skip|leave|status|merge|list|help)$/.test(w) && short(w) < 0);
    const hit = names.filter((n) => own(n).some((w) => said.includes(w)));
    if (hit.length === 1) { known = hit[0]; const w = own(known); raw = raw.split(/(\s+)/).filter((x) => !w.includes(plain(x).replace(/[^\p{L}\p{M}\p{N}]/gu, ''))).join('').trim() || known; }
    two = hit.length > 1 && !hit.some((a) => hit.every((b) => own(a).some((w) => own(b).includes(w)))); // two different ones, not two alike
  }
  // A thumb is a yes only when it's the whole message.
  if (/^\s*(?:👍|👌|✅)[\u{1F3FB}-\u{1F3FF}\uFE0F]?\s*$/u.test(whole)) return { do: 'yes' };
  for (const [slip, w] of SLIPS) if (!meetLink(raw)) raw = raw.replace(slip, w);
  const t = plain(raw).replace(/\b(don|doesn|isn|can|what|won) (t|s)\b/g, "$1'$2").replace(/(\d ?[ap])\.m\b/g, '$1m');
  const you = /\b(?:can|could|will|would|should|must) you\b|\byou (?:can|could|will|should|must|have to)\b/g;
  // A question is never an order, unless it's a polite one.
  const asks = (/\?\W*$/.test(whole) && !/^(?:(?:please|pls|plz|hey|hi|hello|ok|okay|now|yes|bot|and|so)\s+)*(?:can|could|will|would) you\b/.test(t)) || /^(?:should|shall|did|does|do you|why|when|what|who|how|is|are|am|was|were|have|has|had|may|might|kya|kab|kyun?)\b/.test(t);
  const neg = NO.test(t);
  const timed_ = () => !!(when(raw, now) || dayIn(raw, now)) || SOON.test(t);
  if (known && t === 'cancel') return { do: 'skip', name: known, on: midnight(now).getTime() };
  if (!t) return { do: 'unknown' };
  const start = /^\/start(?:@\w+)?(?:\s+(\S+))?$/i.exec(raw);
  if (start) return { do: 'start', code: start[1] || '' };
  if (/^\/?(?:help|help me|commands|hi|hello|hey|what can you do)$/.test(t)) return { do: 'help' };
  if (/^(?:yes|yes please|yes go ahead|y|yeah|yep|yup|ya|haan|han|ok|okay|sure|go ahead|do it|confirm|theek hai|हाँ|हां)$/.test(t)) return asks ? { do: 'unknown' } : { do: 'yes' };
  if (/^(?:no|n|nope|nahi|cancel|cancel it|cancel that|no thanks|not now|don't|never mind|नहीं)$/.test(t)) return { do: 'no' };
  if (/^\d{1,2}$/.test(t)) return { do: 'pick', n: +t };
  if (/^(?:am|a\.m|pm|p\.m|morning|evening)$/.test(t)) return { do: 'half', pm: /^(?:p|evening)/.test(t) };
  if (/^(?:thanks|thank you|thx|shukriya|dhanyavaad|great|nice)$/.test(t)) return { do: 'thanks' };
  if (/^(?:undo|undo that|revert|revert it)$/.test(t)) return { do: 'undo' };
  if (/\bundo\b.*\bmerge\b|\brevert\b.*\bmerge\b|\bunmerge\b|^undo it$/.test(t)) return asks || neg || timed_() ? { do: 'nounmerge' } : { do: 'unmerge', name: rest(t.replace(/\b(?:undo|revert|unmerge)\b/g, ' '), MERGE_WORDS) };
  if (/\bmerge\b/.test(t) && /\b(?:leave|join|skip)\b/.test(t)) return { do: 'onething' };
  if (/^(?:mrege|merg|marge|mege|meger|mearge)(?: it)?$/.test(t)) return asks ? { do: 'nomerge' } : { do: 'merge', name: '' };
  if (/\bmerged?\b|^(?:please |ok |okay |now )*ship\b/.test(t)) {
    // Talk about merging isn't an order to merge.
    if (asks || neg || /\b(?:cancel|stop|abort)\b/.test(t) || TALK.test(t.replace(you, ' ')) || /\bmerged\b|\bkya\b|\bmerge (?:is |was )?(?:done|complete|ho ?gaya|hua|ho ?gya|karna|karni)\b/.test(t)) return { do: 'nomerge' };
    if (timed_()) return { do: 'mergelater' };
    return { do: 'merge', name: rest(t, MERGE_WORDS) };
  }
  const out = /^(?:(?:please|pls|plz|ok|okay|now|abhi|ab)\s+)*\/?(?:stop|quit|leave|exit|get out|come out|nikal jao|nikal)\b(?! joining)/;
  if (out.test(t)) {
    const more = t.replace(out, ' ').replace(/\b(?:the|this|now|right now|right away|call|meeting|meet|please|pls|abhi|from|of|kar|karo|do|jao|bot|ok)\b/g, ' ').trim();
    if (asks || neg) return { do: 'unknown' };
    if (more && (timed_() || /\b\d/.test(more))) return { do: 'leavelater' };
    return more ? { do: 'unknown' } : { do: 'leave' };
  }
  if (/^\/?(?:status|where are you|where r u|where are u|are you in|what s happening|kahan ho)\b/.test(t.replace(/'/g, ' '))) return { do: 'status' };
  if (/^\/?(?:list|meetings|my meetings|what s saved|schedule)$/.test(t.replace(/'/g, ' '))) return { do: 'list' };
  const moved = known && /\b(?:moved|shifted|postponed|preponed|pushed|rescheduled|now at|is at)\b/.test(t) && !asks && !neg && !/\b(?:might|may|maybe|if)\b/.test(t) ? when(raw, now) : null;
  if (moved && (moved.t || moved.ask) && !moved.gone) return { do: 'join', name: known, when: moved, link: null, now: false };
  if (known && /^(?:change|move|shift|reschedule)\b/.test(t)) return { do: 'change', name: known };
  if (/^(?:stop joining|remove|delete|forget)\b/.test(t)) return { do: 'remove', name: known };
  if (two && /\b(?:join|skip|cancel)\b/.test(t)) return { do: 'onething' };
  const lead = '^(?:(?:please|pls|plz|ok|okay|and|so|then|hey|hi|bot)\\s+)*';
  const day = dayIn(raw, now);
  const notToday = /^no\b/.test(t) && !/\b(?:join|skip)\b/.test(t) && !/\d/.test(t) && (known || /\b(?:meetings?|calls?)\b/.test(t));
  if (new RegExp(`${lead}(?:skip|don'?t join|do not join|mat join|no need to join|cancel(?! it$))\\b`).test(t) || /\bskip (?:kar|kr)\w*\b|\bmat (?:aana|ana|jaana|jana|join)\b/.test(t) || notToday) {
    if (asks) return { do: 'unknown' };
    if (meetLink(raw)) return { do: 'skip', name: '', link: meetLink(raw), on: (day && day.d ? day.d : midnight(now)).getTime(), ask: day && day.ask };
    const several = new Set([...` ${t} `.matchAll(/ (sun|mon|tues?|wed|thu(?:rs)?|fri|sat)(?:day|nesday|urday)?s?(?= )/g)].map((x) => x[1])).size > 1 || /\b(?:till|until|through|tak|week|month|every|always)\b/.test(t);
    const left = bare(raw).replace(/\b(?:skip|cancel|don'?t|do|not|no|need|join|mat|aana|ana|jaana|jana|krna|karna|'?s|it|all|meetings?|calls?)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    return { do: 'skip', name: known || left, unsure: !!known && !!left, on: (day && day.d ? day.d : midnight(now)).getTime(), ask: several ? 'I skip one day at a time. For example “skip tomorrow”.' : day && day.ask };
  }
  // A saved name with a time, and nothing else, is a booking too.
  const timed = known && !JOIN.test(t) && !asks && !neg && !/\b(?:will|would|can|could|should|you|us|is|are|was|call|calls|with|for|and|to|if|when|after)\b/.test(t) && !bare(raw) ? when(raw, now) : null;
  if (JOIN.test(t) || /\bja(?:o|kar)\b.*\bmeet/.test(t) || (timed && (timed.t || timed.time) && !timed.gone) || (meetLink(raw) && !/^\/?\w+$/.test(t))) {
    const said = t.replace(/\bi (?:want|need|would like) you to\b/g, ' ').replace(you, ' ');
    if (asks || neg || (JOIN.test(t) && /\b(?:he|she|they|we|i|i'?ll|i'?m|will|is|are|was|were|has|might|may|must|should|if|unless|when|once)\b|\bafter (?!\d|an?\b|half)/.test(said.slice(0, said.search(JOIN)) + ' ' + (/\b(?:if|unless|when|once)\b.*/.exec(said) || [''])[0]))) return { do: 'unknown' };
    if (!meetLink(raw) && /https?:\/\/|\bwww\.|\b[\w-]+\.(?:com|us|in|app|net|org|io)\b/i.test(raw)) return { do: 'badlink' };
    const w = when(raw, now);
    const left = bare(raw.replace(/\b(?:join|jion|joi|joim)\b/i, ' ')).replace(/^(?:can you|could you|you|bot|it|to)\b/i, '').trim();
    return { do: 'join', link: meetLink(raw), many: (raw.match(/meet\.google\.com\/[a-z]{3}-/gi) || []).length > 1, name: known || left, unsure: !!known && !!left, when: w, now: !w && (/\b(?:now|abhi|rn|right away)\b/.test(t) || (!!meetLink(raw) && /\bjoin\b/.test(t))) };
  }
  return { do: 'unknown' };
}
