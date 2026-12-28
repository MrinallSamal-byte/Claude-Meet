// Hears whether somebody in the call gives the teammate the word, tells it to wait or to
// stop, or only mentions it. Fixed rules, so that it takes no time and costs nothing, and so
// that it never speaks because an AI thought it might.
import { plain } from './gate.mjs';

// How captions tend to write a name they don't know.
const HEARD = { claude: ['claud', 'clod', 'clawed', 'cloud', 'clyde', 'klaud', 'claudia', 'claudes', 'क्लॉड', 'क्लाउड', 'क्लोड', 'क्लाड'] };
const near = (a, b) => {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 5) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  let j = 0; while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return Math.max(a.length, b.length) - i - j <= 1;
};
export const firstName = (name) => plain(String(name || '').replace(/\(.*?\)/g, '')).split(' ')[0] || '';
export const sameSounding = (name, people) => { const me = firstName(name); return people.filter((p) => !/\(\s*AI\s*\)/i.test(p)).find((p) => { const f = firstName(p); return f && (near(f, me) || (HEARD[me] || []).includes(f)); }) || null; };

const GO = 'go ahead|go on|go for it|please go|please speak|speak up|you (?:can |may |should )?(?:speak|go|talk|start)|speak|your turn|your thoughts?|your (?:view|opinion|take|idea|input)|the floor is yours|floor is yours|over to you|(?:you )?(?:had|have|raised|ve got) your hand (?:up|raised)|you raised your hand|your hand is up|tell us|say it|share (?:it|your|with)|what is it|what do you (?:think|say|suggest)|what would you|what s your|any (?:thoughts?|ideas?|opinion)|do you have (?:something|anything|a point)|we re listening|bolo|boliye|bol|bolna|batao|bataiye|bata|kaho|kya lagta|kya bolte|kya kehte|aap boliye|tum bolo|बोलो|बोलिए|बोलिये|बोल|बताओ|बताइए|बताइये|कहो|कहिए|क्या लगता|क्या कहते|आप बोलिए';
const WAIT = 'wait|hold on|hold that|hang on|one (?:sec|second|minute|moment)|a (?:sec|second|minute|moment)|not (?:now|yet)|in a (?:minute|moment|bit)|later|after (?:this|that|him|her|them|\\S+)|don t (?:speak|talk|go|start|say)|let (?:him|her|them|me|\\S+) finish|ruko|rukiye|ruk|baad mein|abhi nahi|ek minute|रुको|रुकिए|रुक|बाद में|अभी नहीं|एक मिनट';
const STOP = 'stop|enough|that s enough|be quiet|quiet|shut up|okay thanks|ok thanks|thanks|thank you|got it|we got it|bas|chup|shukriya|dhanyavaad|बस|चुप|शुक्रिया|धन्यवाद|रुको|रुकिए|ruko|ruk|wait|hold on|hang on';
const LEAD = '(?:(?:ok|okay|yes|yeah|yep|yup|so|and|well|alright|all right|right|hey|hi|hello|sure|please|now|haan|han|ha|accha|acha|theek hai|thik hai|arre|are|toh|to|ji|हाँ|हां|अच्छा|ठीक है|अरे|तो) )*';
// JavaScript's own word boundary knows only English letters.
const L = '[\\p{L}\\p{M}\\p{N}]';
const EDGE = `(?:(?<=${L})(?!${L})|(?<!${L})(?=${L}))`;
const memo = new Map();
const rx = (s) => { if (!memo.has(s)) memo.set(s, new RegExp(s.replaceAll('\\b', EDGE).replaceAll('@', 'zzname'), 'iu')); return memo.get(s); };

// names: the teammate's name. handUp: whether its hand is up. twin: a person has the same name.
// Returns 'go' (say what you have), 'question' (they ask something else), 'wait', 'stop' or null.
export function hear(text, { name, handUp = false, speaking = false, twin = false } = {}) {
  let t = plain(text).replace(/['’]/g, ' ').replace(/[^\p{L}\p{M}\p{N}? ]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const asks = /[?？]\s*$/.test(String(text).trim());
  const me = firstName(name);
  if (speaking && rx(`^${LEAD}(?:${STOP})(?: ${me}| \\w+)?$`).test(t)) return 'stop';
  // Everything that can stand for the name becomes one word.
  const alone = [...(HEARD[me] || []), me].filter(Boolean);
  const words = t.split(' ');
  let said = false;
  const out = words.map((w, i) => {
    const isAI = /^(ai|एआई)$/.test(w);
    if (isAI) { said = true; return 'zzname'; }
    if (twin || !(alone.includes(w) || near(w, me))) return w;
    // "Claude Code", "Claude's", "the cloud", "cloud hosting" are things, not the teammate.
    const next = words[i + 1] || ''; const prev = words[i - 1] || '';
    if (/^(code|s|pro|max|api|plan|app|model|desktop|storage|hosting|server|servers|function|functions|backup|provider|computing|sync|account)$/.test(next) && !/^(s|account|plan)$/.test(w)) return w;
    if (/^(the|a|this|our|your|my|google|anthropic|using|use|used|with|by|via|like|in|on|to|from|of|about|than|and|or|mr|mrs|open)$/.test(prev) && !(prev === 'from' && /\bhear from$/.test(words.slice(0, i).join(' '))) && !/\b(?:hold|hang|go) on$/.test(words.slice(0, i).join(' ')) && !(prev === 'to' && /\bover to$/.test(words.slice(0, i).join(' '))) && !(prev === 'and' && i <= 2)) return w;
    said = true;
    return 'zzname';
  });
  if (!said) return null;
  t = out.join(' ').replace(/(zzname )+(?=zzname)/g, '');
  if (speaking && rx(`(?:^| )@ ${LEAD}(?:${STOP})\\b|\\b(?:${STOP}) @$`).test(t)) return 'stop';
  if (rx(`(?:^|^${LEAD}|\\b)@ ${LEAD}(?:${WAIT})(?: |$)|(?:^| )(?:${WAIT}) @(?: |$)|\\bdon t let @|\\bnot @\\b|\\b@ (?:can|will|you can|you may|please) (?:speak|go|talk|answer|start) (?:${WAIT})(?: |$)|@ (?:can|could|would) you (?:please )?(?:${WAIT})(?: |$)`).test(t) && !rx(`(?:${WAIT}).{0,20}(?:is over|is done).{0,10}(?:${GO})`).test(t)) return 'wait';
  if (rx('\\blet (?:s |us )?(?:hear|listen)(?: from| to| what)? @|\\blet @ (?:speak|go|talk|finish|answer|say)|\\bover to @|(?:^| )@ (?:can|may) (?:speak|go|talk|start)(?: (?:now|ahead|first))?$|(?:^| )@ (?:has|had|raised|has raised) (?:a |its |his |her |their )?(?:hand|point|something|question).{0,30}\\b(?:go ahead|let s hear|yes)\\b|@ ko (?:bolne|bolna)|@ को बोलने').test(t)) return 'go';
  // The name, then an invitation right behind it, or an invitation and then the name.
  if (rx(`(?:^|^${LEAD}|[^ ]+ )@ ${LEAD}(?:${GO})(?: |$)`).test(t) && !rx('\\b(?:told|tell|ask|asked|made|makes|let|if|when|did|does|can|will|would|had|says|said) @ ').test(t)) return tail(t, asks) ? 'question' : 'go';
  if (rx(`(?:${GO}) ?,? @(?: (?:please|now|ji|जी|then|yes|yeah|ok|okay))*\\s*\\??$|(?:${GO}) @ (?:please|now|ji|about|on)\\b|^${LEAD}(?:go ahead|go on|please go|speak|your turn|over to you|tell us|bolo|boliye|batao|बोलो|बोलिए|बताओ) @(?: |$)`).test(t) && !rx('\\b(?:not|don t|never) (?:\\S+ )?(?:go|speak)').test(t)) return 'go';
  // Only the name, said to it: "Claude?", "Yes, Claude."
  if (rx(`^${LEAD}@(?: ji| जी)?\\s*\\??$`).test(t)) return handUp || asks ? 'go' : null;
  // Spoken to by name and asked something: "Claude, which file has the button?"
  const after = rx(`^${LEAD}@ (.+)$`).exec(t);
  if (after && (asks || rx(`^${LEAD}(?:what|which|where|who|when|why|how|can you|could you|do you|tell|explain|check|find|remind|kya|kaun|kahan|kab|kyun|kaise|क्या|कौन|कहाँ|कहां|कब|क्यों|कैसे)\\b`).test(after[1]))) return 'question';
  const before = rx('(.+) @\\s*\\??$').exec(t);
  if (before && asks && !rx('\\b(?:use|using|about|with|for|like|by|ask|tell|need|have|want|than|is|was|called|named)$').test(before[1])) return 'question';
  return null;
}
// "Claude, what do you think about the price?" asks for something of its own when it goes on.
function tail(t, asks) { const m = /zzname (?:.*?)(?:what do you (?:think|say|suggest)|what would you|what s your \w+|tell us|any (?:thoughts?|ideas?|opinion)|batao|bataiye|kya lagta|बताओ|बताइए|क्या लगता) (?:of|about|on|for|if|how|why|where|which|do|hai |है )?(.{8,})$/u.exec(t); return !!m && (asks || m[1].split(' ').length >= 3); }

// Its own words can come back through somebody's microphone, written under their name.
const bag = (v) => plain(v).split(' ').filter((w) => w.length > 2);
export function echo(text, mine) {
  const a = bag(text);
  if (a.length < 3) return false;
  return mine.some((m) => { const b = new Set(bag(m)); return a.filter((w) => b.has(w)).length / a.length >= 0.75; });
}
