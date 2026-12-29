// What a typed answer on the review page means. Leaving something out by mistake costs one
// press on "Put it back", building something unwanted costs trust, so in doubt it's a no or
// it's asked again.
import { plain } from './gate.mjs';

const NO = new Set("no nope nah nahi nahin nhi n not neither none never dont cancel skip drop leave ignore later wait hold undecided baad nothing remove mat stop without against scrap reject rejected next chhodo chodo chhod chod rehne chhado नहीं मत बाद रहने छोड़ छोड़ो ना".split(' '));
const FILL = new Set("thanks thank you please going ahead go with me ask will actually done today time another some week month sprint release version quarter banao banana dekhenge dekhte karenge isko usko weve havent hasnt wont wasnt isnt arent didnt because pls ji sir just ok okay well sorry of them these those it this that one ones all at any anymore more changes needed need required necessary want wanted we i do does its yet now sure for the a is as was were how same way stay stays current existing old lets us off build make change add out out: from list alone maybe be been should shouldnt bother anything either both keep karo karna kar abhi mein me hai chahiye chahie zaroorat jarurat ki koi do de dena rakho rakhna then so to into in decide decided know idea yeh ye ise isko चाहिए अभी में करो करना दो दीजिए जरूरत ज़रूरत की कोई है इसे यह".split(' '));
const PLAIN = /^(?:no|nope|nah|nahi|nahin|nhi|n|नहीं)(?: (?:thanks|thank you|ji|please|जी))*$/u;
const YES = /^(?:(?:yes|yep|yeah|yup|y|ok|okay|sure|haan|han|ha|ji|हाँ|हां|जी|please|pls|correct|agreed|right|fine|good|perfect|thats|that is|its|right|theek hai|thik hai|ठीक है|kar do|kardo|करो|कर दो|build it|build this|do it|do that|do this|go ahead|as agreed)(?: |$))+$/u;
const THUMB = /^(?:👍|👌|✅|✔️?|💯|🙏)[\u{1F3FB}-\u{1F3FF}\uFE0F\s]*$/u;
const DOWN = /^(?:👎|❌|🚫|✋|⛔|✖️?|❎)[\u{1F3FB}-\u{1F3FF}\uFE0F\s]*$/u;

// "I'll ask Priya", "pending", "check with the client first": no answer yet. But "ask for the
// phone number too" is one.
const WHO = "(?:with|first|later|it|this|that|again|once|him|her|them|my|about|and (?:tell|let|get|come)|(?:the|our) (?:client|team|boss|owner|designer|customer|manager|others))";
const LATER = 'pending|tbd|to be (?:decided|discussed|confirmed)';
const FIND = 'ask|check|confirm|discuss|talk|think';
const OPEN = new RegExp(`^(?:(?:ok|okay|hmm|well|wait|yes|so) )*(?:(?:(?:i|we|let|lets|let us) )?(?:me |ll |ill |will |have to |need to |must |should |want to |am going to |going to |gonna )+(?:(?:${FIND})(?: ${WHO}(?: .*)?| (?!for |if |the |a |to )[\\p{L}]+(?: (?:first|later|about it|tomorrow|today|and .*))?)?|find out|get back(?: to you)?)|(?:ask|check|confirm|discuss|talk) (?:with(?! an? )|to(?= \\p{L}+(?: (?:first|later|about it))?$)|first|later|him|her|them|my (?:boss|client|team|wife|husband|partner|manager)|(?:the|our) (?:client|team|boss|owner|designer|customer|manager|others))(?: .*)?|ask (?!for |if |the |a |to |twice|again)[\\p{L}]+(?: (?:first|later|about it|and .*))?|(?:its |it is |still |this is )*(?:${LATER})(?: (?:with|from|on|by|until|till|for) .{0,40})?|(?:its |it is |this is )?still open|(?:discuss|decide) (?:it |this |that )?(?:next|in|on|at|tomorrow|with|together).*|no idea|dunno|idk|pata nahi|p(?:oo|u)chh? ?(?:na|ta|ti|ke|kar|lu)\\b.*)$`, 'u');

export const inOrder = (options, suggest) => [...(options || [])].sort((x, y) => (y === suggest) - (x === suggest));

// kind: 'option' (text is that option), 'no' (hard: leave it out whatever was asked),
// 'yes', 'text' (words for the builder), 'open' (they'll find out first) or 'unclear'.
export function readReply(raw, { options = [], suggest = '', none = '', question = '' } = {}) {
  const text = String(raw || '').replace(/[’‘]/g, "'").trim();
  const flat = (v) => plain(String(v).replace(/[’‘']/g, ''));
  const list = inOrder(options, suggest);
  const pick = (o) => (o === none ? { kind: 'no', hard: true, text: o } : { kind: 'option', text: o });
  if (!text) return { kind: 'unclear', text };
  if (DOWN.test(text)) return { kind: 'no', hard: false, text };
  if (!/[\p{L}\p{N}]/u.test(text)) return THUMB.test(text) ? { kind: 'yes', text } : { kind: 'unclear', text };
  const p = flat(text).replace(/ (?:please|pls)$/, '');
  const same = list.filter((o) => flat(o) === p);
  if (same.length) return pick(same[0]);
  if (OPEN.test(p.replace(/[.,!]/g, ' ').replace(/\s+/g, ' ').trim())) return { kind: 'open', text };
  // "Remove it" answers "remove or keep?". Only without such a question does it mean: leave it out.
  if (/^(?:(?:yes|ok|okay|please|just) )*(?:remove|delete|hide|drop)(?: (?:it|that|this|them))?$/.test(p.replace(/[.,!]/g, ''))) {
    const own = list.filter((o) => /^(?:yes,? )?(?:remove|delete|hide|drop|take)\b/i.test(o));
    if (own.length) return own.length === 1 ? pick(own[0]) : { kind: 'unclear', text };
    if (/\b(?:remov|delet|hid|drop)\w*/i.test(question)) return { kind: 'text', text };
  }
  const w = p.replace(/[.,!]/g, ' ').split(/\s+/).filter(Boolean);
  const holds = (o, v) => new RegExp(`(?<![\\p{L}\\p{N}.])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(o);
  // "2": the one that says 2, or else the second one.
  const c = p.replace(/^(?:(?:yes|ok|okay|i|id|i d|we|prefer|like|want|would|go|lets|with|take|use|choose|pick|maybe|then) )+/, '').replace(/ (?:karo|kar do|then|is better|is fine|is good)$/, '');
  const n = /^(?:the |option |number |no\.? |#)*(\d{1,3})(?: (?:one|option|wala|wali|वाला|वाली))?$/.exec(c);
  if (n && list.length > 1) {
    const with_ = /^(?:option|number|no|#)/.test(c) ? [] : list.filter((o) => holds(o, n[1]));
    if (with_.length === 1) return pick(with_[0]);
    if (with_.length > 1) return { kind: 'unclear', text };
    return list[+n[1] - 1] ? pick(list[+n[1] - 1]) : { kind: 'text', text };
  }
  const abc = /^(?:option )?([abcd])$/.exec(c);
  if (abc && list['abcd'.indexOf(abc[1])]) return pick(list['abcd'.indexOf(abc[1])]);
  const nth = /^(?:the |option |number )*(?:(first|1st|pehla|pehli|former|पहला|पहली)|(second|2nd|doosra|doosri|dusra|dusri|दूसरा|दूसरी)|(third|3rd|teesra|teesri|तीसरा)|(last|latter|aakhri))(?: (?:one|option|wala|wali|वाला|वाली))?$/.exec(c);
  if (nth && list.length > 1) { const k = nth[1] ? 0 : nth[2] ? 1 : nth[3] ? 2 : list.length - 1; return list[k] ? pick(list[k]) : { kind: 'unclear', text }; }
  if (w.some((x) => NO.has(x)) && w.every((x) => NO.has(x) || FILL.has(x)) || /^(?:(?:just |please )*(?:keep|leave) .{0,12}as (?:it )?(?:is|was)|on hold|hold|(?:keep|leave) (?:the |it )?(?:current|existing|old|same)(?: one| way)?)$/.test(p)) {
    const own = PLAIN.test(p) ? list.filter((o) => /^(?:no|nahi|नहीं)(?![\p{L}])/iu.test(o)) : [];
    return own.length === 1 ? pick(own[0]) : { kind: 'no', hard: !PLAIN.test(p), text };
  }
  if (YES.test(p)) { const own = list.filter((o) => /^(?:yes|haan|हाँ|हां)(?![\p{L}])/iu.test(o)); return own.length === 1 ? pick(own[0]) : { kind: 'yes', text }; }
  // A few words that stand in one option only: "the footer".
  const said = p.replace(/^(?:the|in the|on the|at the) /, '');
  if (w.length <= 4 && said.length > 2) { const fit = list.filter((o) => holds(flat(o), said)); if (fit.length === 1) return pick(fit[0]); }
  return { kind: 'text', text };
}
