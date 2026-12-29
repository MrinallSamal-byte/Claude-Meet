// Hears whether somebody in the call gives the teammate the word, tells it to wait or to
// stop, or only mentions it. Fixed rules, so that it takes no time and costs nothing, and so
// that it never speaks because an AI thought it might.
import { plain } from './gate.mjs';

// How captions tend to write a name they don't know.
const HEARD = { claude: ['claud', 'clod', 'clawed', 'cloud', 'clyde', 'klaud', 'claudia', 'claudes', 'क्लॉड', 'क्लाउड', 'क्लोड', 'क्लाड'] };
const near = (a, b) => {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false;
  if (Math.min(a.length, b.length) === 4 && a.slice(0, 3) !== b.slice(0, 3)) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  let j = 0; while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return Math.max(a.length, b.length) - i - j <= 1;
};
// A name written in Hindi letters, spelled out: नोवा is nova.
const HI = Object.fromEntries('क:k ख:kh ग:g घ:gh च:ch छ:chh ज:j झ:jh ट:t ठ:th ड:d ढ:dh ण:n त:t थ:th द:d ध:dh न:n प:p फ:ph ब:b भ:bh म:m य:y र:r ल:l व:v श:sh ष:sh स:s ह:h अ:a आ:a इ:i ई:i उ:u ऊ:u ए:e ऐ:ai ओ:o औ:au ा:a ि:i ी:i ु:u ू:u े:e ै:ai ो:o ौ:au ॉ:o ऑ:o ं:n ँ:n'.split(' ').map((x) => x.split(':')));
const latin = (w) => (/[\u0900-\u097f]/.test(w) ? [...w].map((c) => HI[c] || '').join('') : w);
// Hindi leaves the short "a" unwritten: कवि is Kavi, अमन is Aman. So a name in Hindi letters
// becomes a pattern of the English spellings it can stand for.
const CONS = { क: '(?:ck|c|k|q)', ख: 'kh?', ग: 'g', घ: 'gh?', च: 'ch?', छ: 'ch?h?', ज: '(?:j|g|z)', झ: 'jh?', ट: 'th?', ठ: 'th?', ड: 'dh?', ढ: 'dh?', ण: 'n', त: 'th?', थ: 'th?', द: 'dh?', ध: 'dh?', न: 'n', प: 'p', फ: '(?:f|ph)', ब: 'b', भ: 'bh?', म: 'm', य: 'y?', र: 'r', ल: 'l', व: '(?:v|w)', श: '(?:sh|s)', ष: 'sh?', स: '(?:s|c)', ह: 'h?', 'ं': '(?:n|m)', 'ँ': 'n?' };
const VOW = { 'ा': '[aeo]{1,2}', 'ि': '[ieya]{1,2}', 'ी': '[ieya]{1,2}', 'ु': '[uo]{1,2}', 'ू': '[uo]{1,2}', 'े': '[aeiy]{1,2}', 'ै': '[aeiy]{1,2}', 'ो': '[oauw]{1,2}', 'ौ': '[oauw]{1,2}', 'ॉ': '[oauw]{1,2}', अ: '[aeiu]', आ: '[aeio]{1,2}', इ: '[ieya]{1,2}', ई: '[ieya]{1,2}', उ: '[uo]{1,2}', ऊ: '[uo]{1,2}', ए: '[aei]{1,2}', ऐ: '[aeiy]{1,2}', ओ: '[oau]{1,2}', औ: '[oau]{1,2}', ऑ: '[oau]{1,2}' };
const spellings = (w) => { let s = ''; const c = [...w.replace(/़/g, '')]; for (let i = 0; i < c.length; i++) { if (c[i] === 'क' && c[i + 1] === '्' && c[i + 2] === 'स') { s += '(?:x|cks|ks)'; i += 2; if (!VOW[c[i + 1]]) s += '[ae]?'; continue; } if (VOW[c[i]]) s += i && VOW[c[i - 1]] ? `(?:${VOW[c[i]]})?` : VOW[c[i]]; else if (CONS[c[i]]) { s += CONS[c[i]]; if (!VOW[c[i + 1]] && c[i + 1] !== '्' && !'ंँ'.includes(c[i])) s += '[ae]?'; } else if (c[i] !== '्') return null; } return s; };
const hindiFor = (w, me) => { if (!/^[\u0900-\u097f]{2,}$/.test(w)) return false; const s = spellings(w); return !!s && new RegExp(`^${s}$`).test(me); };
export const firstName = (name) => plain(String(name || '').replace(/\(.*?\)/g, '')).split(' ')[0] || '';
export const sameSounding = (name, people) => { const me = firstName(name); return people.filter((p) => !/\(\s*AI\s*\)/i.test(p)).find((p) => { const f = firstName(p); return f && (near(f, me) || (HEARD[me] || []).includes(f)); }) || null; };

const GO = 'go ahead|(?:please )?share|(?:the )?stage is yours|we (?:re|are) ready for you|(?:we (?:re|are) )?all ears|talk to us|do share|let s have it|(?:aap |tum )?bol sakt[ei](?: (?:ho|hain|hai))?|(?:the )?mic is yours|you have the (?:floor|mic|word)|feel free|jump in|shoot|fire away|let s hear it|you (?:can |may )?(?:unmute|answer)|गो अहेड|गो ऑन|यू कैन (?:स्पीक|गो|बोल)|स्पीक|योर टर्न|क्या विचार|(?:aapka |tumhara )?kya (?:vichar|khayal)|continue|please continue|carry on|you re up|you were saying|bring (?:it|that) up|go on|go for it|please go|please speak|speak up|you (?:can |may |should )?(?:speak|go|talk|start)|speak|your turn|your thoughts?|your (?:view|opinion|take|idea|input)|the floor is yours|floor is yours|over to you(?: then)?|(?:you )?(?:had|have|raised|ve got) your hand (?:up|raised)|you raised your hand|your hand is up|tell us|say it|share (?:it|your|with)|what is it|what do you (?:think|say|suggest|want to (?:say|add))|what would you|what s your|(?:anything|something) (?:to (?:add|say)|you (?:want|would like) to (?:add|say))|(?:do |would )?you (?:want|like|wish) to (?:say|add|speak)|kuch (?:bolna|kehna|kahna)|कुछ (?:बोलना|कहना)|any (?:thoughts?|ideas?|opinion)|thoughts|anything from you|do you have (?:something|anything|a point)|we re listening|bolo|boliye|bol|bolna|batao|bataiye|bata|kaho|kya lagta|kya bolte|kya kehte|aap boliye|tum bolo|बोलो|बोलिए|बोलिये|बोल|बताओ|बताइए|बताइये|कहो|कहिए|क्या लगता|क्या कहते|आप बोलिए';
const WAIT = 'wait|(?:abhi )?mat (?:bolo|boliye|bolna|bol)|abhi mat|मत बोल(?:ो|ना|िए)?|we ll come (?:back )?to you|we will come (?:back )?to you|give us (?:a|one|\\S+) (?:sec|second|minute|moment|minutes)|bear with us|just a (?:sec|second|minute|moment)|hold on|hold that|hang on|one (?:sec|second|minute|moment)|a (?:sec|second|minute|moment)|not (?:now|yet)|in a (?:minute|moment|bit)|later|after (?:this|that|him|her|them|\\S+)|don t (?:speak|talk|go|start|say)|let (?:him|her|them|me|\\S+) finish|ruko|rukiye|ruk|baad mein|abhi nahi|ek minute|रुको|रुकिए|रुक|बाद में|अभी नहीं|एक मिनट';
const STOP = 'stop(?: stop)*|never ?mind|no thanks|one (?:sec|second|minute|moment)|enough|that s enough|be quiet|quiet|shut up|okay thanks|ok thanks|thanks|thank you|got it|we got (?:it|the point|your point)|bas|chup|shukriya|dhanyavaad|बस|चुप|शुक्रिया|धन्यवाद|रुको|रुकिए|ruko|ruk|wait|hold on|hang on';
// Words that stand before a comma like a name does, and aren't one.
const NOBODY = /^(ai|ok|okay|yes|no|so|and|now|then|well|right|hey|hi|sorry|thanks|sure|please|haan|accha|wait|ji|aws|pm|am|um|umm|uh|hmm|hm|oh|ah|great|cool|perfect|nice|good|actually|anyway|listen|guys|everyone|folks|interesting|fine|before|also|but|look|true|exactly|awesome|quick|first|last|finally|great|continue|absolutely|correct|yeah|yep|yup|achha|achcha|acha|alright|thoughts|anything|question|go|maybe|because|if|when)$/;
const LEAD = '(?:(?:um|umm|uh|hmm|hm|oh|ah|great|cool|perfect|nice|good|actually|anyway|listen|guys|everyone|interesting|fine|sorry|no|ok|okay|yes|yeah|yep|yup|so|and|well|alright|all right|right|hey|hi|hello|sure|please|now|haan|han|ha|accha|acha|achha|achcha|theek hai|thik hai|arre|are|toh|to|ji|हाँ|हां|अच्छा|ठीक है|अरे|तो) )*';
// JavaScript's own word boundary knows only English letters.
const L = '[\\p{L}\\p{M}\\p{N}]';
const EDGE = `(?:(?<=${L})(?!${L})|(?<!${L})(?=${L}))`;
const memo = new Map();
const rx = (s) => { if (!memo.has(s)) memo.set(s, new RegExp(s.replaceAll('\\b', EDGE).replaceAll('@', 'zzname'), 'iu')); return memo.get(s); };

// names: the teammate's name. handUp: whether its hand is up. twin: a person has the same name.
// Returns 'go' (say what you have), 'question' (they ask something else), 'wait', 'stop' or null.
export function hear(text, o) {
  const said = first(text, o);
  if (said) return said;
  // "Before we close, Nova, anything from you?": the name in the middle, set apart by commas.
  const me = firstName(o.name);
  const m = new RegExp(`[,.]\\s*(${me})\\s*,\\s*(.{4,})$`, 'iu').exec(String(text));
  return m && !o.twin && !o.speaking ? first(`${m[1]}, ${m[2]}`, o) : null;
}
function first(text, { name, handUp = false, speaking = false, twin = false, people = [] } = {}) {
  // Sorry for a wait that is over, or a "hold on" that ends in an invitation.
  text = String(text).replace(/\b(?:sorry (?:for|about) (?:the|that|making you) wait|thanks for waiting|sorry to keep you waiting)\b/gi, 'ok').replace(/^\s*(?:hold on|hang on|wait|one (?:sec|second|moment|minute))[.!]\s+(?=\S)/i, '');
  const flat = (x) => plain(x).replace(/['’]/g, ' ').replace(/[^\p{L}\p{M}\p{N}? ]+/gu, ' ').replace(/\s+/g, ' ').trim();
  // "Let the AI speak", "our AI friend has raised a hand"
  if (!twin) text = String(text).replace(/\b(let|hear from) (?:the|our) AI(?: friend| teammate| bot)?(?= (?:speak|talk|go|finish|say)\b|\W*$)/i, (_, w) => `${w} ${firstName(name)}`).replace(/\b(?:the|our) AI(?: friend| teammate| bot)?(?= (?:has |have )?(?:raised|put up|got its hand|has (?:a|its) hand))/i, firstName(name)[0].toUpperCase() + firstName(name).slice(1));
  let t = flat(text);
  let asks = /[?？]\s*$/.test(String(text).trim());
  const me = firstName(name);
  if (speaking && rx(`^${LEAD}(?:${STOP})(?: ${me}| \\w+)?$`).test(t)) return 'stop';
  // Everything that can stand for the name becomes one word.
  const strong = (w) => w === me || near(latin(w), me) || hindiFor(w, me);
  const weak = (w) => (HEARD[me] || []).includes(w);
  const isMe = (w) => !twin && (strong(w) || weak(w));
  const others = new Set(people.filter((p) => !/\(\s*AI\s*\)/i.test(p)).map(firstName).filter((x) => x && !strong(x)));
  let sure = false; // the name itself, not a word that captions often write for it
  let called = false; // said to it: "…, Claude?"
  let said = false;
  let theirs = false; // the word goes to somebody else in the same breath
  const parts = [];
  const breaks = []; // where a new sentence starts
  for (const one of String(text).match(/[^.!?？।]+[.!?？।]*/g) || []) {
    // Names of other people it's said to: "Ravi, …", "…, Ravi?", or anybody known to be here.
    const vocative = [/^\s*(?:(?:ok|okay|yes|so|and|now|then|well|right|hey|hi|alright|sure|please|haan|accha),?\s+)*(\p{Lu}[\p{L}\p{M}]+),/iu.exec(one), ...[...one.matchAll(/,\s*(?:and |or )?(\p{Lu}[\p{L}\p{M}]+)\s*(?=[,.!?]|$)/gu)].filter((m, i, all) => others.has(plain(m[1])) || (all.length === 1 && !new RegExp(`^\\s*${LEAD}${me}\\b`, 'iu').test(one.replace(/,/g, ''))))].filter(Boolean).map((m) => m[1]).filter((w) => /^\p{Lu}/u.test(w)).map((w) => plain(w)).filter((w) => !isMe(w) && !NOBODY.test(w));
    const words = flat(one).split(' ').filter(Boolean);
    const has = words.some((w) => isMe(w) || /^(ai|एआई)$/.test(w));
    const other = vocative.length > 0 || words.some((w, i) => others.has(w) && (i === 0 || i === words.length - 1));
    if (!has && other) break; // from here on it's about somebody else
    // "Thanks, Claude." closes what it said. What follows is for the others.
    if (has && rx(`^${LEAD}(?:thanks|thank you|thanks a lot|good point|nice|great|perfect|shukriya|dhanyavaad|शुक्रिया|धन्यवाद) \\S+$`).test(words.join(' ')) && isMe(words.at(-1))) continue;
    asks = /[?？]\s*$/.test(one.trim());
    if (vocative.length) theirs = true;
    const cap = one.match(/\p{Lu}[\p{L}\p{M}]+/gu) || [];
    if (parts.length) breaks.push(parts.length);
    parts.push(...words.map((w, i) => {
      const next = words[i + 1] || ''; const prev = words[i - 1] || ''; const head = words.slice(0, i).join(' ');
      const start = rx(`^${LEAD}$`).test(head ? head + ' ' : '');
      const comma = new RegExp(`,\\s*${w}\\W*$`, 'iu').test(one);
      if (/^(ai|एआई)$/.test(w)) { if (!start && !comma && !rx(`(?:${GO}|${WAIT}|${STOP}|over to|hear from|let)$`).test(head)) return w; if (prev === 'let' && !/^(speak|talk|finish|go)$/.test(next)) return w; said = sure = true; called = called || comma || start; return 'zzname'; }
      if (!isMe(w)) return others.has(w) || (i > 0 && !NOBODY.test(w) && cap.some((c) => plain(c) === w) && rx(`(?:${GO})$`).test(head)) ? 'zzother' : w;
      // "Claude Code", "Claude's", "the cloud", "cloud hosting" are things, not the teammate.
      if (next === 's' && (words[i + 2] === 'hand' || (/^(?:opinion|view|take|thoughts?|idea|point|input)$/.test(words[i + 2] || '') && /(?:hear|what s|what is|get)$/.test(head)))) { said = sure = true; return 'zzname'; }
      if (/^(code|s|pro|max|api|plan|app|model|desktop|storage|hosting|server|servers|function|functions|backup|provider|computing|sync|account)$/.test(next) && !/^(s|account|plan)$/.test(w)) return w;
      if (/^(the|a|this|our|your|my|their|new|google|anthropic|using|use|used|with|by|via|like|in|on|to|from|of|about|than|and|or|mr|mrs|open|mention|try|invited|for)$/.test(prev) && !comma && !(prev === 'for' && /\bquestion for$/.test(head)) && !(prev === 'from' && /\b(?:anything|something) from$/.test(head)) && !(prev === 'to' && /\b(?:floor|mic|word) (?:over )?to$/.test(head)) && !(prev === 'from' && /\bhear (?:it )?from$/.test(head)) && !/\b(?:hold|hang|go) on$/.test(head) && !(prev === 'to' && /\bover to$/.test(head)) && !(prev === 'and' && i <= 2)) return w;
      said = true; if (strong(w)) sure = true; if (comma || start) called = true;
      return 'zzname';
    }));
  }
  if (!said) return null;
  t = parts.join(' ').replace(/(zzname )+(?=zzname)/g, '');
  if (speaking && rx(`(?:^| )@ ${LEAD}(?:${STOP})\\b|\\b(?:${STOP}) @$`).test(t)) return 'stop';
  const apart = parts.map((w, i) => (breaks.includes(i) ? 'zzend ' : '') + w).join(' ');
  if ((rx(`(?:^|^${LEAD}|\\b)@ ${LEAD}(?:${WAIT})(?: |$)|\\bdon t let @|\\bnot @\\b|\\b@ (?:can|will|you can|you may|please) (?:speak|go|talk|answer|start) (?:${WAIT})(?: |$)|@ (?:can|could|would) you (?:please )?(?:${WAIT})(?: |$)`).test(t) || rx(`(?:^| )(?:${WAIT}) @(?: |$)`).test(apart)) && !rx(`(?:${WAIT}).{0,20}(?:is over|is done).{0,10}(?:${GO})`).test(t)) return 'wait';
  if (theirs || rx(`(?:${GO}) (?:please )?zzother`).test(t)) return null;
  if (!sure && /\blet zzname go$/.test(t)) return null;
  // Told how it works, not told to speak: "when I say Nova go ahead it talks".
  if (rx('\\b(?:when|if|whenever) (?:i|you|we|someone|somebody|anyone) (?:say|says|said|type|types)\\b|\\byou (?:have to |need to |just |should )?say (?:go ahead|@|its name)').test(t)) return null;
  // The word is given and taken back, or given for later, in one breath.
  if (rx('@ .*\\b(?:actually no|no wait|wait no|no no|oh no|let me (?:just |first |quickly )?(?:finish|show|say|explain|check)|actually (?:forget (?:it|that)|never ?mind|not now|wait|later)|(?:uh|um|no|sorry|ok) forget it)\\b').test(t)) return 'wait';
  if (!/\bnow that\b/.test(t) && rx('(?:^|[^ ]+ )(?:when|once|as soon as|after|jab) (?!you\\b|@)(?:\\S+ ){1,4}?(?:done|back|finish|finished|finishes|through|ready|(?:khatam|ho) (?:ho )?(?:jaye|jaaye|jae|jaega|gaya))\\b').test(t)) return 'wait';
  if (rx(`(?:${GO}|go|speak|talk|start|answer) (?:right )?(?:after|once|when) (?!you\\b)\\S`).test(t) && rx('@ (?:please )?(?:you |go |feel |can |may )').test(t)) return 'wait';
  // Thanked. What follows is for everybody.
  if (rx(`^${LEAD}@ (?:thank you|thanks|noted|understood|agreed|(?:that )?makes sense|good point|(?:okay |ok |alright )?got it|that s (?:all|enough|it))\\b`).test(t)) return null;
  // "Nova will note it", said beside an invitation to somebody else.
  if (rx('@ (?:will|is|has|won t|does|can|only|s) ').test(t) && rx(`^${LEAD}(?:go ahead|go on|speak) @ (?:will|is|has|won t|does|only|can(?! (?:speak|go|talk)))`).test(t)) return null;
  if (rx(`^${LEAD}(?:go ahead|go on|speak) @ (?:will|is|won t|does|only) `).test(t)) return null;
  if (asks && rx('\\b(?:you all|all of you|you guys|everyone|everybody|aap log|sab log)$|\\byou all think\\b').test(t)) return null;
  if (rx('\\bgive @ (?:a (?:chance|turn)|the (?:floor|mic|word))|@ ko (?:kuch )?(?:bolna|kehna|kahna|bolne)|(?:floor|mic|word) (?:over )?to @|hear it from @|@ s (?:opinion|view|take|thoughts?|idea|point|input)\\b|(?:anything|something) from @|does @ have (?:any|something)|@ wants to (?:say|add|speak|talk).{0,30}\\b(?:let (?:her|him|them|it) (?:talk|speak|go)|go ahead|yes)|\\blet (?:her|him|them|it) (?:talk|speak|finish).{0,20}@ has|@ s hand (?:is )?(?:up|raised).{0,30}(?:go ahead|yes|let s hear|speak|please)').test(t)) return 'go';
  if (rx('\\bwhat does @ (?:think|say|suggest|have to say)').test(t)) return handUp ? 'go' : 'question';
  if (asks && rx(`^${LEAD}(?:can|could) @ (?:please )?(?:tell|say|explain|answer|check|share|look)\\b|(?:question for|question for you|ask) @ (?:what|which|where|when|why|how|who|is|are|can|does|do)\\b`).test(t)) return 'question';
  if (rx(`^${LEAD}@ (?:or|vs|versus) `).test(t)) return null;
  if (rx('^(?:\\S+ ){0,3}(?:hear|listen to) (?:from )?@(?: on (?:this|that)(?: one)?| (?:now|first|please))?$|\\bhear what @ (?:thinks|has to say|wants to say|has)\\b').test(t) && !rx('\\b(?:don t|not|never|did|didn t|later)\\b').test(t)) return 'go';
  if (rx('\\blet (?:s |us )?(?:hear|listen)(?: from| to| what)? @|\\blet @ (?:speak|go|talk|finish|answer|say)|\\bover to @|(?:^| )@ (?:can|may) (?:speak|go|talk|start)(?: (?:now|ahead|first))?$|(?:^| )@ (?:has|had|raised|has raised) (?:a |its |his |her |their )?(?:hand|point|something|question).{0,30}\\b(?:go ahead|let s hear|yes|what is it)\\b|@ ko (?:bolne|bolna)|@ को बोलने').test(t)) return 'go';
  // The name, then an invitation right behind it, or an invitation and then the name.
  if (rx(`(?:^|^${LEAD}|[^ ]+ )@ ${LEAD}(?:${GO})(?: |$)`).test(t) && !rx('\\b(?:told|tell|ask|asked|made|makes|let|if|when|did|does|can|will|would|had|says|said|trust|it|called|named) @ ').test(t)) return tail(t, asks) ? 'question' : 'go';
  if (rx(`(?:${GO}) ?,? @(?: (?:please|now|ji|जी|then|yes|yeah|ok|okay))*\\s*\\??$|(?:${GO}) @ (?:please|now|ji|about|on)\\b|^${LEAD}(?:go ahead|go on|please go|speak|your turn|over to you|tell us|bolo|boliye|batao|बोलो|बोलिए|बताओ) @(?: |$)`).test(t) && !rx('\\b(?:not|don t|never) (?:\\S+ )?(?:go|speak)').test(t)) return 'go';
  // "Nova, we have a minute, go ahead": a few words in between.
  if (handUp && rx(`^${LEAD}@ .{3,60} (?:go ahead|please go on|you can (?:go|speak)|go for it|what is it|batao|boliye|bolo)$`).test(t) && !rx('\\b(?:not|don t|never|no|wait|later|before|after|when|once|until|if|told|tell|said|says|will|everyone|everybody|we can|let s)\\b').test(t.replace(/^.*?zzname/, ''))) return 'go';
  // Only the name, said to it: "Claude?", "Yes, Claude."
  if (rx(`^${LEAD}@(?: ji| जी| please)?\\s*\\??$`).test(t)) return handUp || asks ? 'go' : null;
  // Spoken to by name and asked something: "Claude, which file has the button?"
  const after = rx(`^${LEAD}@ (.+)$`).exec(t);
  if (!sure && !(after && rx('^(?:what|which|where|when|why|how|can you|could you|do you|will you|kya|kaun|kahan|kab|kyun|kaise)\\b').test(after[1]))) return null;
  // Captions may leave the question mark out: "Claude, is the price the same?"
  if (after && called && new RegExp(`(?:${me}|ai)\\s*,`, 'iu').test(String(text)) && rx('^(?:is|are|was|were|does|did|do|should|shall|has|have|will|would) (?:the|this|that|it|we|our|there|they|anyone|you|everything)\\b').test(after[1])) return 'question';
  // "Nova has some notes", with no comma and no pause: somebody talks about it.
  if (after && !new RegExp(`(?:${me}|ai)\\s*[,.!]`, 'iu').test(String(text)) && (rx(`(?: right| yes| no| okay| ok| theek hai| na| (?:didn|isn|doesn|hasn|won|wasn) t it)\\s*\\??$`).test(t) && rx('^(?:is|was|has|had|will|can|does|did|heard) ').test(after[1]) || rx('^(?:isn|wasn|doesn|hasn|won|can|didn|couldn) t (?!the |this |that |it |we |our |you )').test(after[1]) || rx('^(?!this |yes |which |whose |does |is |was |has |us |as )\\S{3,}(?:s|ed) ').test(after[1]) || /^(?:wala|ne|ko|se|ka|ki|ke) /.test(after[1]) || rx('^does ').test(after[1]) && rx(`^(?:and|so|then) `).test(t) || rx('^(?:is|was|has|had|will|can|could|should|would|might|does|did|said|says|thinks?|knows?|(?!this |yes |which |whose |does |is |was |has )\\S{2,}(?:s|ed)|heard|wrote|ne|ko|se|ka|ki|ke|wala|sab|bhi|toh|kar|bana) (?!the |this |that |it |we |our |there |they |you |anyone )').test(after[1] + ' '))) return null;
  if (after && (asks || rx(`^${LEAD}(?:what|which|where|who|when|why|how|can you|could you|do you|do we|did we|have we|should we|does (?:the|this|it)|is there|are there|tell|explain|check|find|remind|read|summari[sz]e|repeat|list|kya|kaun|kahan|kab|kyun|kaise|क्या|कौन|कहाँ|कहां|कब|क्यों|कैसे)\\b`).test(after[1]))) return 'question';
  const before = rx('(.+) @\\s*\\??$').exec(t);
  if (before && asks && (called || rx('^(?:\\S+ )?(?:what|which|where|when|why|how|can you|could you)\\b').test(before[1])) && !rx('\\b(?:use|using|about|with|for|like|by|ask|tell|need|have|want|than|is|was|called|named)$').test(before[1])) return 'question';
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
