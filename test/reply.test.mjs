// Typed answers: what counts as a yes, a no, one of the choices, or words for the builder.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readReply } from '../app/lib/reply.mjs';

const kind = (s, o) => readReply(s, o).kind;
const pick = (s, options, suggest) => { const r = readReply(s, { options, suggest }); return r.kind === 'option' ? r.text : r.kind; };
test('refusals and "later" in many words', () => {
  for (const s of 'no|neither|none of these|not needed|leave it as is|keep the current one|let’s wait|not sure yet|on hold|next month|ask me later|we will decide next week|scrap it|no changes|nahi chahiye|abhi mat karo|baad mein|mat banao|chhodo|नहीं चाहिए|👎|❌'.split('|')) assert.equal(kind(s), 'no', s);
});
test('an instruction stays an instruction', () => {
  for (const s of 'no border|not 499 but 599|leave 20 pixels|don’t show it on phones|leave the title out|not in the footer|keep the old price|remove the border|next page button|yes and make it bold|no but smaller'.split('|')) assert.equal(kind(s), 'text', s);
});
test('yes, and what only looks like it', () => {
  for (const s of 'yes|haan kar do|theek hai|👍|👍🏽|✅|ok do it|हाँ'.split('|')) assert.equal(kind(s), 'yes', s);
  for (const s of '?|...|🤔'.split('|')) assert.equal(kind(s), 'unclear', s);
});
test('one of the choices', () => {
  assert.equal(pick('2', ['2 on phones', '3 on phones', '4 on phones']), '2 on phones'); assert.equal(pick('3', ['2 km', '3 km', '5 km']), '3 km'); assert.equal(pick('2', ['Left', 'Right']), 'Right');
  assert.equal(pick('Right', ['Left', 'Right']), 'Right'); assert.equal(pick('OK', ['OK', 'Got it']), 'OK'); assert.equal(pick('the first one', ['Green', 'Orange'], 'Orange'), 'Orange', 'as shown on the page');
  assert.equal(pick('go with the second one', ['A week', 'Two weeks']), 'Two weeks'); assert.equal(pick('B', ['A week', 'Two weeks']), 'Two weeks'); assert.equal(pick('दूसरा वाला', ['A week', 'Two weeks']), 'Two weeks');
  assert.equal(pick('No', ['Yes, on phones', 'No, only on computers']), 'No, only on computers'); assert.equal(readReply('leave checkout as it is', { options: ['Leave checkout as it is'], none: 'Leave checkout as it is' }).kind, 'no');
});
