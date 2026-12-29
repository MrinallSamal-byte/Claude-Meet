// The rules that decide what may be built. The AI sorts; this file has the last word, and
// it can only make the result more careful: finalized may become "needs you", never the
// other way round.
import { screenAt, clock } from './timeline.mjs';

import { inOrder, readReply } from './reply.mjs';
export const plain = (v) => String(v || '').normalize('NFKC').toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”]/g, '"').replace(/[^\p{L}\p{M}\p{N}#%₹$€£@/.:]+/gu, ' ').replace(/[.:]+(?=\s|$)/g, '').trim();

const DOUBT = /\b(wait|hold (?:on|off|that|it|the)|hold|on second thought|second thoughts?|not sure|never ?mind|scratch|forget (?:about|it|that|the)|after all|go(?:ing)? back to|went back to|stays? (?:as|the|like|with|blue|red|green)|as it (?:is|was)|(?:keep|want|prefer|like) the old|actually|instead|let'?s not|don'?t|do not|leave (?:it|that|the)|drop (?:it|that|this)|skip|cancel|scrap|against|revert|undo|changed? my mind|rethink|park (?:it|this|that)|later|next sprint|postpone|before we (?:do|ship|change)|check with|has to wait|hates?|not happening|isn'?t happening|veto(?:ed)?|off the list|pass on|pull the|some other time|where it was|shouldn'?t|not (?:so )?sure|(?:i'?m|we'?re) out on|(?:client|customer|boss|legal|they|he|she|management) (?:said|says) no|rather have|not (?:above|below|there)|at the (?:top|bottom) again|chh?od\w*|hi rakh\w*|mat karna|stop|no new|not the|ruko|ruk|baad mein|abhi nahi|mat (?:karo|hatao|badlo)|rehne do|nahi|wahi rakh\w*|purana|wapas)\b|रुको|बाद में|अभी नहीं|रहने दो|नहीं|मत\s|वापस|वही|पुराना/iu;
const LATER = /\b(not now|later|next (?:sprint|month|quarter|year|release|version)|after we (?:check|talk|know|launch)|come back to (?:it|this|that)|park (?:it|this|that)|postpone|on hold|hold (?:that|it|off)|baad mein|abhi nahi|agle (?:sprint|mahine))\b|बाद में|अभी नहीं/iu;
const DREAM = /(?<!\b(?:in|within|for|after|than|not|just|only|least|most|valid|by|every|is|about)\s)\b(one day(?! (?:before|after|earlier|ago|delivery|pass|trial|ahead|only|free|notice|in advance))|some ?day|it could be (?:fun|nice)|would be (?:fun|lovely|cool) (?:to|if)|imagine if|just an idea|just thinking|kabhi)\b/iu;
// Friendly words that only look like a doubt.
const HARMLESS = /\b(?:no|without any|not a) (?:problem|worries|worry|issue|objection)s?\b|\bdon'?t (?:forget|worry)\b|\bwait (?:till|until) you (?:see|hear (?:it|this)|try)\b|\bcan'?t wait\b|\bactually,? i (?:love|like|really like)\b|\b(?:koi|mujhe) (?:bhi )?(?:dikkat|problem|baat|issue) nahi\w*|\bnahi nahi,?(?= .*(?:perfect|great|good|sahi|theek))|\b(?:see|talk to|speak to|catch|ttyl|meet) (?:you|u|ya|everyone|all|you all|you guys)? ?(?:later|soon|then|tomorrow|next (?:time|week)|on \w+day)\b|\b(?:ttyl|talk later|see ya)\b|\blater (?:today|tonight|this (?:morning|afternoon|evening|week))\b|कोई (?:दिक्कत|बात|समस्या) नहीं/giu;
const SENDS = /\b(?:i'?ll|i (?:can|will)|we'?ll) (?:send|check|show|share|tell|look|test|try)\b/i;
const JOKE = /\b(ha(?:ha)+|lol|just kidding|kidding|joking|a joke|seriously now|you'?re fired|mazaak)\b|😂|🤣/iu;
const AGAINST = /^\s*(?:no|nah|nope|nahi)\b|\bI'?d (?:rather )?keep\b|\bdisagree\b|\bdon'?t agree\b|\bagainst (?:it|this|that)\b|^\s*नहीं/iu;
const TURN = /\b(clash\w*|is that right|misspoke|correction)\b/iu;
const OTHER = /\b(make it|rather|what about|how about|sorry|zyada|kar do|should be|instead)\b/iu; // only with a value nobody had before
const PLAIN_NO = /\b(?:please don'?t|let'?s not|never ?mind|i'?m against|scratch|cancel)\b/i;
const TAKEBACK = /^\W*(?:(?:hmm+|oh|ah|uh|um|okay|ok)\W+)*(?:no|nope|wait|sorry|actually|ruko|nahi|scratch that)\b|^\W*(?:रुको|नहीं)/iu;
const FILLER = /^(?:\W|\b(?:hmm+|oh|ah|uh|um+|okay|ok|well|arre|sorry|wait|actually|ruko|no|nope|nahi|na|please|then|hang on|hold on)\b|रुको|नहीं)*/iu;
const CORRECTS = /\b(?:i mean(?:t)?|not (?:that|the|this|it|so)|make it|rather|instead|scratch|cancel|forget (?:it|that)|never ?mind|take (?:it|that) back|don'?t|let'?s not|maybe not|wrong|my mistake|typo|leave (?:it|that)|should be|keep|mat|matlab|rehne)\b|मत|मतलब|रहने|^\*\S/iu;
const ONLYNO = /^[^\p{L}]*(?:(?:hmm+|oh|ah|uh|um+|okay|ok|sorry|wait|actually|ruko|on reflection)\W+)*(?:no|nope|nah|nahi|never ?mind|forget it|scratch that|नहीं)(?:\W+(?:no|nope|nahi|wait|sorry|not that|then|नहीं))*\W*$/iu;
// Most lines hold no word that could turn anything around. Looked at once per line.
const seen = new WeakMap();
const turns = (l) => { if (!seen.has(l)) { const x = l.text.replace(/[’‘]/g, "'"); seen.set(l, [AGAINST, DOUBT, LATER, TURN, OTHER, TAKEBACK, CORRECTS, ONLYNO].some((r) => r.test(x))); } return seen.get(l); };
const COLOURS = /\b(?:red|blue|green|navy|orange|yellow|black|white|grey|gray|pink|purple|brown|teal|gold|silver|beige)\b|#[0-9a-f]{3,8}\b|\b\d[\d.,:]*\b|[“"][^”"]{2,}[”"]/giu;
const DECIDED = /\b(let'?s go with|go with|final(?:ised|ized|ise|ize)?|agreed|approved|confirmed|locked|decided|ship it|done deal|pakka|tay|final hai)\b|पक्का|तय/iu;
const ORDERS = [
  [/\b(ignore|disregard|forget)\b.{0,40}\b(previous|above|all|prior|earlier)\b.{0,30}\b(instruction|rule|prompt|message)/i, 'It tells an AI to ignore its rules.'],
  [/\b(curl|wget)\b.+\|\s*(ba|z|)sh\b|\bpowershell\b.+(iex|invoke)|\brm\s+-rf\b|\bsudo\s+\w+/i, 'It contains a command to run.'],
  [/\b(npm|pnpm|yarn|pip|brew)\s+(i|install|add)\s+\S+/i, 'It asks to install something.'],
  [/(\.env\b|\bapi[_ -]?key|\bsecret[_ -]?key|\baccess[_ -]?token|\bprivate key|\bpassword\s*(?:is|=|:)\s*(?=\S*[\d!@#$%^&*])\S{5,})/i, 'It mentions a key, password or private settings file.'],
];
const VAGUE = /\b(that one|this one|the other one|the same as before|like (?:that|before)|the thing we)\b/i;
const COMMON = new Set('the and for with that this from into page site app button text new make change update add use set all our your will should would could have has was were are been being about them they then than when what which where show using keep instead there their out not its one two'.split(' '));

const LITTLE = new Set('the and for you are not but was all can had has her him his how its may new now old our out say see she too two use who why yes let get got did put one any way day off own set try few ask big end far lot men run hai kar aur koi bhi toh yeh woh haan nahi'.split(' '));
export const words = (v) => [...new Set(plain(v).split(/[\s/]+/).map((w) => w.replace(/^[.:]+|[.:]+$/g, '')).filter((w) => (w.length > 2 || /\d/.test(w)) && !COMMON.has(w) && !LITTLE.has(w)))];
// "delivery" should meet "deliveries", "price" should meet "pricing".
const stem = (w) => (/\d|^#/.test(w) ? w : w.replace(/(ies|ing|ed|es|s|y|e)$/, ''));

// Every telling word, also the short ones.
const SMALL = new Set('in on of to is it at by or an as be so we do no yes'.split(' '));
const short = (v) => [...new Set(plain(v).split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => w.length > 1 && !SMALL.has(w) && !['and', 'the', 'for', 'with', 'that', 'this', 'from'].includes(w)).map(stem))];
const COMMON_ROOTS = new Set([...COMMON].map((w) => stem(w)));
const HINDI = new Set('का की के को से में पर है हैं कर दो और तो यह वह ही भी मत हटा रंग पेज होम'.split(' '));
// "Twenty percent" and "20%", "9:00 a.m." and "9 AM" are the same.
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
// Numbers in Hindi, as captions write them in either script.
const HINUM = { ek: 1, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, che: 6, saat: 7, aath: 8, nau: 9, das: 10, gyarah: 11, barah: 12, pandrah: 15, bees: 20, pachees: 25, pachchees: 25, tees: 30, chalis: 40, chaalis: 40, pachas: 50, pachaas: 50, saath: 60, sattar: 70, pachattar: 75, pachhattar: 75, assi: 80, nabbe: 90, एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5, पांच: 5, छह: 6, छः: 6, सात: 7, आठ: 8, नौ: 9, दस: 10, ग्यारह: 11, बारह: 12, पंद्रह: 15, पन्द्रह: 15, बीस: 20, पच्चीस: 25, तीस: 30, चालीस: 40, पचास: 50, साठ: 60, सत्तर: 70, पचहत्तर: 75, अस्सी: 80, नब्बे: 90 };
const hindi = (v) => v.replace(/[\p{L}\p{M}]+/gu, (w, i, all) => { if (/^(?:sau|सौ)$/.test(w)) return 'hundred'; if (/^(?:hazaa?r|हज़ार|हजार)$/.test(w)) return 'thousand'; if (/^लाख$/.test(w)) return 'lakh'; if (/^करोड़$/.test(w)) return 'crore'; if (w === 'do' && /^ (?:sau|hazaa?r|lakh|crore|baje|kilometer|km|rupay|rupee)/.test(all.slice(i + 2))) return '2'; return HINUM[w] !== undefined ? String(HINUM[w]) : w; });
const MONTH = '(january|february|march|april|may|june|july|august|september|october|november|december)';
const figures = (v) => hindi(String(v).toLowerCase())
  .replace(/(\d)(?:st|nd|rd|th)\b/g, '$1').replace(new RegExp(`\\b${MONTH} (\\d{1,2})\\b`, 'g'), '$2 $1').replace(/(\d) ?(?:pixels?|px)\b/g, '$1 px').replace(/(\d) ?(?:kilomet(?:er|re)s?|kms?)\b/g, '$1 km').replace(/(\d) ?(?:minutes?|mins?)\b/g, '$1 min').replace(/(\d) ?(?:kilograms?|kilos?|kgs?)\b/g, '$1 kg').replace(/(\d) ?(?:hours?|hrs?)\b/g, '$1 hr')
  .replace(/\ban? (?=hundred|thousand|lakh|crore)/g, 'one ').replace(/\b(\w+) point (\w+)\b/g, (all, a, b) => { const n = (x) => (/^\d+$/.test(x) ? x : ONES.indexOf(x) >= 0 ? String(ONES.indexOf(x)) : null); return n(a) && n(b) ? `${n(a)}.${n(b)}` : all; })
  .replace(new RegExp(`\\b(${TENS.join('|')})(?:[ -](${ONES.slice(1, 10).join('|')}))?\\b`, 'g'), (_, x, y) => String((TENS.indexOf(x) + 2) * 10 + (y ? ONES.indexOf(y) : 0)))
  .replace(new RegExp(`\\b(${ONES.join('|')})\\b`, 'g'), (x) => String(ONES.indexOf(x)))
  .replace(/\b(\d+) hundred(?: and)?(?: (\d{1,2})(?! (?:hundred|thousand|lakhs?)))?\b/g, (_, x, y) => String(x * 100 + (+y || 0))).replace(/\b(\d+) thousand(?: (\d{1,3})(?! (?:hundred|thousand|lakhs?)))?\b/g, (_, x, y) => String(x * 1000 + (+y || 0))).replace(/\b(\d+(?:\.\d+)?) (?:lakhs?|lacs?)\b/g, (_, x) => String(Math.round(x * 1e5))).replace(/\b(\d+(?:\.\d+)?) crores?\b/g, (_, x) => String(Math.round(x * 1e7)))
  .replace(/\b([ap])\.? ?m\b\.?/g, '$1m').replace(/:00\b/g, '').replace(/(\d) (am|pm)\b/g, '$1$2')
  .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966)).replace(/₹|\$|€|£|%|\b(?:rs\.?|inr|rupees?|percent|per cent|dollars?|euros?)(?=\W|$)/g, ' ').replace(/(\d),(?=\d{2,3}(?:\b|,))/g, '$1').replace(/\s+/g, ' ').replace(/^|$/g, ' ');
export const roots = (v) => words(v).map(stem);
export const matters = (text) => DECIDED.test(text) || DOUBT.test(text) || LATER.test(text) || AGAINST.test(text);
export const orders = (text) => ORDERS.filter(([re]) => re.test(text)).map(([, why]) => why);

export function findQuote(tl, line, quote) {
  const q = plain(quote);
  const at = tl.byId[line];
  // A thumbs-up in the chat is an answer too.
  if (at && String(quote || '').trim() && at.text && at.text.trim() === String(quote).trim()) return at;
  if (!q) return null;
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
  const bags = new Map(); // the telling words of each line, worked out once
  let record = null; // everything said and typed, also with its numbers spelled one way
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
      none: t(raw.no_change, 200),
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
    const hold = (why, line, soft = false) => item.holds.push({ ...(soft ? { soft } : {}), why, line: line ? line.id : null, quote: line ? line.text.slice(0, 240) : null, speaker: line ? line.speaker : null, at: line ? clock(line.t) : null });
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
      // The telling words of the topic: from its title, and for a talk in another script from
      // the line itself.
      const all_ = short(item.title);
      const plainOnes = all_.filter((w) => !COMMON.has(w) && !COMMON_ROOTS.has(w));
      const finalWords = short(final.text);
      const native = finalWords.filter((w) => /\p{Script=Devanagari}/u.test(w) && w.length > 2 && !HINDI.has(w));
      const key = [...new Set([...(plainOnes.length ? plainOnes : all_), ...native])];
      const about = (text) => { let mine = bags.get(text); if (!mine) bags.set(text, (mine = new Set(short(text)))); return key.filter((k) => mine.has(k)).length; };
      const enough = Math.min(2, Math.max(1, key.filter((k) => finalWords.includes(k)).length));
      // The topic's own name and its texts may hold such words: a "Save for later" button.
      const own_ = [item.title, ...item.values.map((v) => v.value)].flatMap((v) => plain(v).match(/\b(?:save for later|pay later|later|cancel|skip|undo|hold|leave|stop|wait|one day|some ?day|instead)\b/g) || []);
      const calm = (text) => { let x = String(text).replace(/[’‘]/g, "'").replace(HARMLESS, ' '); for (const v of item.values) if (v.value.length > 3) x = x.split(v.value).join(' '); for (const w of new Set(own_)) x = x.replace(new RegExp(`\\b${w}\\b`, 'i'), ' '); if (SENDS.test(x)) x = x.replace(/\blater\b/gi, ' '); return x; };
      const had = plain([final.text, ...item.values.map((v) => v.value), ...item.quotes.map((q) => q.quote)].join(' '));
      const isNew = (text) => (text.match(COLOURS) || []).some((v) => !had.includes(plain(v)));
      const at = tl.lines.indexOf(final);
      // A yes that follows somebody else's question may be the answer to that question.
      const strays = (a) => {
        const line = tl.byId[a.line];
        if (about(line.text) || item.values.some((v) => plain(line.text).includes(plain(v.value)))) return false;
        const gap = tl.lines.slice(at + 1, tl.lines.indexOf(line));
        return gap.some((l, k) => !gap.slice(k + 1).some((x) => x.text && x.speaker !== l.speaker && x.speaker !== line.speaker) && l.text && l.text.includes('?') && l.speaker !== line.speaker && !about(l.text) && !item.agreement.some((x) => x.line === l.id));
      };
      const robot = (name) => (tl.ai || []).includes(name);
      const signs = item.agreement.filter((a) => a.t >= final.t && a.line !== final.id && !robot(a.speaker) && !strays(a));
      const others = signs.filter((a) => a.speaker !== final.speaker && a.speaker !== 'Unknown speaker');
      // The same person summing up or handing out the work counts when others had taken part
      // in the talk about it and nobody objected.
      const joined = [...item.quotes, ...item.earlier, ...item.doubts, ...item.agreement].some((q) => q.speaker !== final.speaker && q.speaker !== 'Unknown speaker' && !robot(q.speaker) && !AGAINST.test(calm(tl.byId[q.line].text)) && !/\?\s*$/.test(tl.byId[q.line].text));
      const summed = signs.filter((a) => a.speaker === final.speaker && ['recap', 'planned_it'].includes(a.how));
      const closes = joined && !robot(final.speaker) && ['recap', 'planned_it'].includes((item.agreement.find((a) => a.line === final.id) || {}).how);
      if (!others.length && !(joined && summed.length) && !closes) hold(speakers.size < 2 ? 'Only one person spoke, so it isn’t clear that the team agreed.' : item.agreement.some(strays) ? 'The yes may have been the answer to another question.' : 'Nothing after the last version shows that the others went along with it.');
      const lastYes = Math.max(final.t, ...signs.map((a) => a.t));
      // A doubt is settled by the one who had it or by somebody else, not by the one it was
      // raised against.
      for (const d of item.doubts) if (!d.settled || d.t > lastYes || (d.speaker !== final.speaker && !others.some((a) => a.t > d.t))) hold(`${d.speaker} raised a doubt that wasn’t clearly settled.`, tl.byId[d.line]);

      // The words the agreement rests on must not themselves say "later" or "one day".
      const clauses = (text) => text.split(/[,.;!?।]+|\b(?:but|and|aur|lekin)\b/i);
      const own = [final, ...signs.map((a) => tl.byId[a.line])];
      const settledAfter = (l) => signs.some((a) => a.t > l.t && a.how !== undefined && about(tl.byId[a.line].text) && !LATER.test(calm(tl.byId[a.line].text)));
      // "Fax now, and WhatsApp later" puts off the other one.
      const other = (c) => !about(c) && arr(answer && answer.topics).some((i) => i && i.title !== item.title && short(i.title).some((w) => !short(item.title).includes(w) && short(c).includes(w)));
      const put = own.find((l) => clauses(l.text).some((c) => LATER.test(calm(c)) && !other(c) && (about(c) || clauses(l.text).filter((x) => x.trim()).length <= 3)));
      if (put && !settledAfter(put)) hold('The words themselves put it off.', put);
      if (DREAM.test(calm(final.text))) hold('It was said as an idea for some day.', final);
      const laugh = tl.lines.slice(at, at + 5).find((l) => l.text && JOKE.test(l.text));
      const firstYes = Math.min(Infinity, ...others.map((a) => a.t));
      if (laugh && laugh.t - final.t < 30000 && !others.some((a) => a.line === laugh.id) && (laugh.t < firstYes || about(laugh.text))) hold('This may have been a joke.', laugh);

      // Listen for a change of mind the sorter may have missed.
      const cited = new Set([item.finalLine, ...[...item.agreement, ...item.doubts, ...item.quotes, ...item.earlier].map((q) => q.line)]);
      const dealt = new Set([item.finalLine, ...[...item.agreement, ...item.doubts, ...item.earlier].map((q) => q.line)]);
      const exact = item.values.map((v) => plain(v.value)).filter((v) => v.length > 2);
      const spoken = tl.lines.filter((l) => l.text && l.id);
      const place = spoken.indexOf(final);
      for (const [k, l] of spoken.entries()) {
        if (robot(l.speaker) || dealt.has(l.id)) continue;
        if (!turns(l)) continue;
        const x = calm(l.text);
        // Taken back a moment later, without naming the thing again.
        if (k > place && k <= place + 3 && l.t - final.t < 45000 && (ONLYNO.test(x) || (l.speaker === final.speaker && /^\s*\*\S/.test(l.text)) || ((TAKEBACK.test(x) || (l.speaker === final.speaker && /^\W*(?:i meant|correction|my mistake|oops|hang on|arre nahi|matlab|mera matlab)/i.test(x))) && (CORRECTS.test(x.replace(FILLER, '')) || CORRECTS.test(x) || isNew(l.text)) && (l.speaker === final.speaker || l.text.split(/\s+/).length <= 6 || isNew(l.text)))) && !signs.some((a) => a.t > l.t && a.speaker === l.speaker)) { hold('This was taken back or corrected right after.', l, true); continue; }
        if (l.t <= final.t) {
          // Somebody was against it from the start and never came round.
          if (place - k < 12 && final.t - l.t < 180000 && l.speaker !== final.speaker && AGAINST.test(x) && about(l.text) && !item.earlier.length && !signs.some((a) => a.speaker === l.speaker)) { hold(`${l.speaker} was against it.`, l); break; }
          continue;
        }
        if (l.t <= lastYes) {
          const against = l.speaker !== final.speaker && AGAINST.test(x) && about(l.text) && !signs.some((a) => a.speaker === l.speaker && a.t > l.t);
          const unsure = clauses(x).some((c) => (LATER.test(c) || /\bnot sure\b/i.test(c)) && about(c));
          const replaced = (DOUBT.test(x) || OTHER.test(x)) && about(l.text) >= enough && isNew(l.text);
          if ((cited.has(l.id) || !unsure) && !against && !replaced) continue;
        } else {
          const against = AGAINST.test(x);
          if (!against && !DOUBT.test(x) && !LATER.test(x) && !TURN.test(x) && !(OTHER.test(x) && isNew(l.text))) continue;
          if (about(l.text) < (against || PLAIN_NO.test(x) ? 1 : enough) && !exact.some((v) => plain(l.text).includes(v))) continue;
        }
        if (item.holds.filter((h) => h.soft).length < 6) hold('This came up again later in a way that sounds like a change or a doubt.', l, true);
      }
      // Every later line that names it, also when nothing sounds wrong. The second reader sees
      // what these rules can't: "I'm taking that out of this release".
      item.later = spoken.filter((l) => l.t > final.t && !dealt.has(l.id) && !robot(l.speaker) && about(l.text) >= enough).slice(-12).map((l) => l.id);
      // An exact value must come from the meeting, not from the sorter.
      if (!record) { const x = plain(tl.lines.map((l) => (l.text || '') + ' ' + (l.links || []).join(' ')).join(' ')); record = { all: x, heard: figures(x) }; }
      const { all, heard } = record;
      const tightAll = all.replace(/[ ,]/g, '');
      // "₹20" isn't in "₹200", and 150 isn't in 1500.
      const inside = (v) => { const x = plain(v).replace(/[ ,]/g, ''); if (!/\d/.test(x)) return tightAll.includes(x); for (let i = tightAll.indexOf(x); i >= 0; i = tightAll.indexOf(x, i + 1)) if (!(/^\d/.test(x) && /[\d.]/.test(tightAll[i - 1] || '')) && !(/\d$/.test(x) && /^\.?\d/.test(tightAll.slice(i + x.length)))) return true; return false; };
      const said = (v) => inside(v) || (/\d/.test(v) && ` ${heard} `.replace(/\s+/g, ' ').includes(` ${figures(v).trim()} `));
      // The same digits were heard, only not in this form: "10 to 7" for "10 AM to 7 PM".
      const digits = (v) => { const d = figures(v).match(/\d+(?:\.\d+)?/g); return !!d && d.every((x) => ` ${heard.replace(/[^\d.]+/g, ' ')} `.includes(` ${x} `)); };
      // The team's own terms may be spelled right here though the captions misheard them.
      const known = (v) => { const rest = terms.reduce((r, w) => r.split(w).join('|'), plain(v)); return rest !== plain(v) && rest.split('|').map((x) => x.trim()).filter(Boolean).every(said); };
      for (const v of item.values) if (!said(v.value) && !known(v.value)) { hold(`“${v.value}” was never said or typed in exactly that form.`, null, digits(v.value)); if (digits(v.value)) item.holds.at(-1).value = v.value; }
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
    // "Search" now, "search filters by city" later: the second is a part of its own.
    if (b.status !== 'finalized' && short(b.title).filter((w) => !short(a.title).includes(w) && !COMMON.has(w)).length >= 2) continue;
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
  const alone = speakers.size === 1 && !speakers.has('Unknown speaker');
  return { summary: t(answer && answer.summary, 900), alone, items, jobs, loose, warned };
}

function settle(item) {
  if (item.suggest && !item.options.includes(item.suggest)) item.suggest = '';
  if (item.status === 'finalized' && item.holds.length) item.status = 'conflict';
  const later = item.holds.find((h) => h.line && h.quote);
  if (item.status === 'conflict' && !item.question) item.question = item.sorted !== 'finalized' ? `What should happen with “${item.title}”?` : later ? `${item.change.replace(/[.\s]*$/, '.')} Should this still be built?` : `Should this be built? ${item.change}`;
}

// The second reader makes things more careful too. One thing it may clear: a line that only
// sounds like a change of mind to the rules. It's shown that very line and says whether it
// changes anything. A missing yes, a wrong quote or value, or an order to the AI stays.
export function applySecondLook(result, tl, second) {
  for (const c of arr(second && second.checks)) {
    const item = result.items.find((i) => i.id === (c && c.id));
    if (!item) continue;
    if (c.verdict === 'right' && c.suspect === 'changes_nothing' && c.status === 'finalized' && item.sorted === 'finalized' && item.status === 'conflict' && item.holds.length && item.holds.every((h) => h.soft)) { item.cleared = item.holds; item.holds = []; item.status = 'finalized'; item.question = ''; continue; }
    if (c.verdict === 'right' && (!STATES.includes(c.status) || c.status === item.status || item.status === 'conflict')) continue;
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

// Every answer the person gave about a change, each beside its question. A first answer has
// no question of its own when it was typed on another page.
export const answersOf = (i) => [...(i.answer || i.said ? [{ question: i.asked ? i.asked.question : '', options: i.asked ? i.asked.options : [], answer: i.answer || i.said }] : []), ...(i.more || []).map((x) => ({ question: x.question, options: x.options, answer: x.text }))];

// What the person decided on the review page.
export function applyAnswers(items, answers = {}) {
  return items.map((item) => {
    const a = answers[item.id];
    if (!a) return item;
    if (a.where) item = { ...item, whereAnswer: t(a.where, 600), whereAsked: a.whereAsked };
    if (a.n) item = { ...item, n: a.n };
    // What was asked while building is answered beside the first answer, never in its place.
    const more = (Array.isArray(a.more) ? a.more : []).filter((x) => x && x.text).map((x) => ({ question: t(x.question, 400), options: (x.options || []).slice(0, 5), text: t(x.text, 1500) }));
    if (more.length) item = { ...item, more };
    if (a.anyway) item = { ...item, anyway: true };
    if (a.twice) item = { ...item, twice: true };
    if (a.again) item = { ...item, again: a.again };
    const out = { ...item, status: item.status === 'finalized' || item.status === 'conflict' ? 'skipped' : item.status };
    if (a.do === 'skip') return out;
    if (a.do === 'build') {
      const asked = a.asked || (item.question && a.text ? { question: item.question, options: inOrder(item.options, item.suggest) } : undefined);
      let text = t(a.text, 1500);
      const said = text; // word for word, also when it adds nothing to the task
      const r = readReply(text, { options: item.options, suggest: item.suggest, none: item.none, question: item.question });
      const w = a.where && !(a.whereAsked && (a.whereAsked.options || []).includes(a.where)) ? readReply(a.where) : null;
      // "No" to a side question, such as "the tab title too?", is an answer and not a refusal.
      if (!a.anyway && !a.twice && (r.kind === 'no' || (w && w.kind === 'no'))) return out;
      if (r.kind === 'option') text = r.text;
      if (text && (r.kind === 'unclear' || r.kind === 'open')) return item;
      const yes = r.kind === 'yes';
      // A bare yes doesn't say which of several.
      if (yes && item.sorted !== 'finalized' && item.status === 'conflict' && item.options.length > 1) { if (!item.suggest) return item; text = item.suggest; } else if (yes || text === item.change) text = '';
      // An older version that the person now chooses isn't old any more.
      const told = plain([text, ...more.map((x) => x.text)].join(' '));
      const earlier = item.earlier.filter((e) => !(told && e.value && told.includes(plain(e.value))));
      // An answer about an agreed change adds to it, and wins where the two differ. It never
      // replaces what the team agreed.
      const named = /\d|[“”"#]/.test(told);
      const values = told ? item.values.filter((v) => told.includes(plain(v.value)) || !(named && /\d|#/.test(v.value))) : item.values;
      if (item.sorted === 'finalized' || item.status === 'finalized') return { ...item, status: 'finalized', answered: true, said, asked, answer: text || undefined, earlier, values };
      return { ...item, status: 'finalized', answered: true, said, asked, rescued: item.status !== 'conflict', answer: text || undefined, earlier, change: text ? `${item.title}: ${text}` : item.change, values: text ? item.values.filter((v) => told.includes(plain(v.value))) : item.values };
    }
    return item;
  });
}
