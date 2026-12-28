// Who gives it the word, who only talks about it. Every sentence with the right answer.
import assert from 'node:assert';
import test from 'node:test';
import { echo, hear, sameSounding } from '../app/lib/invite.mjs';

const up = { name: 'Claude (AI)', handUp: true };
const down = { name: 'Claude (AI)', handUp: false };
const cases = {
  go: ['OK Claude, go ahead.', 'okay claude you speak', 'Claude, go ahead', 'Go ahead, Claude.', 'Yes Claude?', 'Claude?', 'Ok cloud go ahead', 'Clod, you have your hand up.', 'Claude you had your hand up, what is it', 'Let’s hear from Claude.', 'Let Claude speak.', 'What do you think, Claude?', 'Claude, what do you think?', 'Over to you, Claude', 'Claude your turn', 'haan Claude bolo', 'Claude boliye', 'Claude, batao', 'accha Claude, tum bolo', 'हाँ क्लॉड, बोलो', 'क्लॉड बोलिए', 'Alright Claude, please go ahead', 'Claude can speak now', 'AI, go ahead.', 'Yeah okay Claude, tell us', 'So Claude, any thoughts?', 'Claude has its hand up, go ahead.', 'I think we are done here. OK Claude, go ahead.', 'Claude, we’re listening', 'Klaud, your thoughts?', 'Clyde go on', 'Claude, speak', 'claude kya lagta hai', 'yes go ahead Claude we have two minutes', 'oh Claude raised a hand, yes go ahead', 'Claude ko bolne do', 'चलो क्लॉड बताओ', 'ok claude your turn but keep it short'],
  question: ['Claude, which file has the order button?', 'Claude, what did we decide about the price last week?', 'Claude, can you check how many pages use this?', 'Where is the footer text, Claude?', 'Claude, what do you think about moving the button to the top?', 'Hey Claude, how long would that take?', 'Claude, kya yeh button do jagah hai?', 'Ok Claude, is the header shared by all pages?', 'Claude do you know where the logo is'],
  wait: ['Claude, wait a second.', 'Hold on, Claude.', 'Claude, not now.', 'One minute Claude', 'Claude, later please', 'Claude ruko', 'Not yet, Claude', 'Claude, hang on, let Ravi finish', 'Claude don’t speak yet', 'Claude, ek minute', 'क्लॉड, रुको', 'Claude you can speak after Ravi', 'don’t let Claude speak now', 'hey Claude can you wait a second', 'ok claude you can go after this topic'],
  none: ['Claude is a good product.', 'We could use Claude for that.', 'I asked Claude yesterday and it said no.', 'The Claude Code plan is enough.', 'Go ahead, Ravi.', 'What do you think, Meera?', 'Claude’s answer was wrong.', 'Let’s move it to the cloud.', 'The cloud storage bill went up.', 'I think Claude can do that by itself later.', 'Did Claude write this?', 'OK, go ahead.', 'You have your hand up, Asha.', 'With Claude we save a lot of time.', 'Claude said the button is shared.', 'Tell Claude to speak less next time', 'What if Claude goes ahead and changes it?', 'Can we ask Claude to do it?', 'our cloud server is slow, what do you think', 'Is it like Claude?', 'AI is changing everything.', 'We need an AI for that.', 'So the plan is Claude plus a designer', 'I use cloud, you speak first Ravi', 'Go ahead and ask Claude', 'go ahead with Claude', 'Claude you were wrong there', 'claude ne bola tha ki do jagah hai', 'क्लॉड का जवाब सही था', 'Claude is the best tool for it', 'Claude will do it after the call'],
};
for (const [want, list] of Object.entries(cases)) test(`${want}: ${list.length} sentences`, () => {
  const bad = list.filter((s) => hear(s, want === 'none' ? up : want === 'question' ? down : up) !== (want === 'none' ? null : want)).map((s) => `${s} -> ${hear(s, up)}`);
  assert.deepEqual(bad, []);
});
test('only its name does nothing when its hand is down', () => { assert.equal(hear('Yes, Claude.', down), null); assert.equal(hear('Claude.', down), null); });
test('stop words count while it speaks', () => {
  for (const s of ['Stop.', 'Claude, stop', 'okay thanks Claude', 'ok ok bas', 'Thank you Claude', 'wait wait', 'Ruko', 'बस', 'Claude thanks, got it']) assert.equal(hear(s, { ...up, speaking: true }), 'stop', s);
  assert.equal(hear('Stop.', up), null);
});
test('a person with the same name: only “AI” reaches it', () => {
  assert.equal(sameSounding('Claude (AI)', ['Claude Martin', 'Asha Rao']), 'Claude Martin'); assert.equal(sameSounding('Claude (AI)', ['Asha Rao', 'Claude (AI)']), null); assert.equal(sameSounding('Mira (AI)', ['Meera']), null);
  assert.equal(hear('Go ahead, Claude.', { ...up, twin: true }), null); assert.equal(hear('AI, go ahead.', { ...up, twin: true }), 'go');
});
test('another name works too', () => { assert.equal(hear('Okay Nova, go ahead', { name: 'Nova (AI)', handUp: true }), 'go'); assert.equal(hear('Go ahead, Claude.', { name: 'Nova (AI)', handUp: true }), null); });
test('its own voice under someone else’s name is recognised', () => {
  const mine = ['The same button is also on the contact page, so changing it here changes both.'];
  assert.equal(echo('same button is also on the contact page so changing it', mine), true); assert.equal(echo('Then change both of them please', mine), false); assert.equal(echo('yes both', mine), false);
});
test('the word goes to somebody else, or its name is only talked about', () => {
  for (const s of ['Thanks Claude. Go ahead, Ravi.', 'Thanks Claude. Ravi, go ahead.', 'Good point Claude. What do you think, Ravi?', 'Okay Claude, thanks. Ravi, your turn.', 'That was Claude. Over to you, Ravi.', 'Claude is right. Ravi, what do you think?', 'Claude is right, go ahead Ravi', 'Should the page mention Claude?', 'Did you try Claude?', 'Is the model behind it Claude?', 'Who invited Claude?', 'Is Claude listening?', 'Does that work for you, or for Claude?', 'Should this page mention AI?', 'Do we need AI?', 'Let AI answer the customer emails', 'So the headline says AI, go ahead and change it', 'What is the cloud?', 'Where do we host it, AWS or Google Cloud?', 'Cloud, is that the hosting page?', 'So cloud, what do you think, Ravi, AWS or Azure?', 'move the site to a new cloud?', 'Let cloud go', 'Claude said that. Okay Meera, go ahead.']) for (const o of [up, down]) assert.equal(hear(s, o), null, s);
});
test('more ways to give it the word, and a name in Hindi letters', () => {
  for (const s of ['Claude, anything to add?', 'Yes Claude, what do you want to say?', 'Claude do you want to add something?', 'Claude kuch bolna hai?']) assert.equal(hear(s, up), 'go', s);
  for (const s of ['नोवा, आप बोलिए।', 'Novah, go ahead.']) assert.equal(hear(s, { name: 'Nova (AI)', handUp: true }), 'go', s);
  assert.equal(hear('Claude, is the price the same everywhere', down), 'question');
  for (const s of ['Never mind Claude', 'No thanks Claude', 'Sorry, wait', 'One second', 'Stop stop stop']) assert.equal(hear(s, { ...up, speaking: true }), 'stop', s);
});
