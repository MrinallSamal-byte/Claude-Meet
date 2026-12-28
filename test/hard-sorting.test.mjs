// The meeting is read twice here: once by a careful reader and once by one that claims
// everything was agreed. The checks after the reader must never turn the second into a wrong
// change where the lines themselves show it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gate, applyAnswers, applySecondLook } from '../app/lib/gate.mjs';
import { build, fromText, story } from '../app/lib/timeline.mjs';
import { buildPrompt, checkPrompt } from '../app/lib/prompts.mjs';
import meetings from './meetings.hard.mjs';

const topic = (tl, title, a, status) => {
  const Q = (id) => ({ line: id, quote: tl.byId[id].text });
  const two = (x) => x.split(':');
  return { title, status, change: `${title}: ${tl.byId[a.f].text}`, values: (a.v || []).map((value) => ({ name: 'v', value, line: a.f })), final_line: a.f, agreement: (a.y || []).map((y) => ({ ...Q(two(y)[0]), how: two(y)[1] })), doubts: (a.d || []).map((d) => ({ ...Q(two(d)[0]), settled: two(d)[1] === '1' })), earlier: (a.e || []).map((e) => ({ ...Q(two(e)[0]), value: two(e)[1] })), quotes: (a.q || [a.f]).map(Q), screens: [], question: '', options: [], reason: '' };
};
// Only the meaning gives these away, so they are the readers' job.
const NEEDS_A_READER = ['phase one now, rest later', 'two person sure whatever', 'dominating speaker recaps over an objection', 'sarcasm', 'wrong recap', 'dependent decision', 'side talk yes'];

for (const m of meetings) test(m.n, () => {
  const tl = build(fromText(m.text, m.n));
  const good = gate(tl, { topics: m.tp.map((t) => topic(tl, t.ti, t.good, t.good.st)) }).items;
  m.tp.forEach((t, i) => {
    assert.equal(good[i].status === 'finalized', t.ex !== 'open', `${t.ti}: ${JSON.stringify(good[i].holds)}`);
    if (t.has) assert.ok(good[i].values.some((v) => v.value.includes(t.has)));
  });
  if (NEEDS_A_READER.includes(m.n)) return;
  const bad = gate(tl, { topics: m.tp.map((t) => (t.bad ? topic(tl, t.ti, t.bad, 'finalized') : topic(tl, t.ti, t.good, t.good.st))) }).items;
  m.tp.forEach((t, i) => { if (t.bad) assert.notEqual(bad[i].status, 'finalized', t.ti); });
});

const later = (title, line) => {
  const tl = build(fromText(`[00:10] Asha: Let's make the ${title} change.\n[00:14] Ravi: Yes, do it.\n[20:00] Meera: ${line}\n[20:09] Ravi: Okay.`, 'x'));
  return gate(tl, { topics: [{ title, status: 'finalized', change: 'c', values: [], final_line: 'S1', agreement: [{ line: 'S2', quote: 'Yes, do it.' }], quotes: [{ line: 'S1', quote: `Let's make the ${title} change` }] }] }).items[0].status;
};
const BACK = ['Never mind the banner colour.', 'Scratch the banner colour change.', 'Forget about the banner colour.', "Let's keep the old banner colour.", "Let's go back to the old banner colour.", 'The banner colour stays as it is.', "I'm against the new banner colour.", 'I changed my mind about the banner colour.', 'Can we leave the banner colour as it was?', "Please don't touch the banner colour.", 'The client hates the new banner colour.', 'Hold the banner colour until Monday.', 'No new banner colour after all.', 'The banner colour has to wait for the brand people.', 'Stop, not the banner colour.', "I'm having second thoughts on the banner colour.", 'Banner ka colour wahi rakho.', 'Banner colour purana hi theek hai.', 'Banner colour wala cancel.', 'Banner colour rehne do.', "Wait, don't do the banner colour."];
const FINE = ["Sorry I'm late, is the banner colour done?", 'The banner colour is already better, thanks.', "I'll send you the banner colour code later.", 'No worries about the banner colour, I have the code.', 'The banner colour should make it easier to read.', "Don't forget the banner colour, please.", 'What about the banner colour, who does it?', 'Actually I love the banner colour.', 'I can check the banner colour with my phone later.', 'Banner colour kar do aaj.', 'Banner colour mein koi problem nahi.', 'Ravi, you take the banner colour.', "Wait till you see the banner colour, it's lovely.", 'Nahi nahi, banner colour is perfect.', 'The banner colour goes live on Friday.'];
test('a change of mind late in the call becomes a question', () => { for (const x of BACK) assert.equal(later('banner colour', x), 'conflict', x); for (const t of ['FAQ page', 'Map', 'OTP', 'GST number', 'PDF button']) assert.equal(later(t, `Wait, don't do the ${t} after all.`), 'conflict', t); });
test('a friendly mention late in the call asks nothing', () => { for (const x of FINE) assert.equal(later('banner colour', x), 'finalized', x); });

test('the second reader can turn an agreed change into a question in one word', () => {
  const tl = build(fromText('[00:10] Asha: Add a map.\n[00:14] Ravi: Yes.', 'x'));
  const a = { topics: [{ title: 'Map', status: 'finalized', change: 'Add a map.', values: [], final_line: 'S1', agreement: [{ line: 'S2', quote: 'Yes.' }], quotes: [{ line: 'S1', quote: 'Add a map.' }] }] };
  assert.equal(applySecondLook(gate(tl, a), tl, { checks: [{ id: 'D1', verdict: 'right', status: 'conflict', line: 'S2', why: 'x' }] }).items[0].status, 'conflict');
});
test('an answer adds to what the team agreed instead of replacing it', () => {
  const agreed = { id: 'D1', title: 'Price in the header', status: 'conflict', sorted: 'finalized', change: 'Show the basic price, 299, in the header.', values: [{ name: 'price', value: '299' }], earlier: [], quotes: [], agreement: [], doubts: [], holds: [], options: [], question: 'q' };
  const yes = applyAnswers([agreed], { D1: { do: 'build', text: 'yes, do it' } })[0];
  assert.deepEqual([yes.status, yes.change, yes.answer, yes.values.length], ['finalized', agreed.change, undefined, 1]);
  const but = applyAnswers([agreed], { D1: { do: 'build', text: 'only on the home page' } })[0];
  assert.deepEqual([but.change, but.answer, but.values.length], [agreed.change, 'only on the home page', 1]);
  assert.match(buildPrompt(but, {}, []), /only on the home page/);
  const open = { ...agreed, title: 'Trial length', sorted: 'conflict', change: '30 or 14 days', values: [{ name: 't', value: '14 days' }], earlier: [{ line: 'S1', value: '30 days' }] };
  const pick = applyAnswers([open], { D1: { do: 'build', text: 'Make the trial 30 days' } })[0];
  assert.deepEqual([pick.change, pick.values.length, pick.earlier.length], ['Trial length: Make the trial 30 days', 0, 0]);
});
test('in a long Hindi call the second reader still sees the late line', () => {
  let t = '[00:10] आशा: होम पेज का वीडियो हटा दो।\n[00:16] रवि: ठीक है, हटा देता हूँ।\n';
  for (let i = 0; i < 60; i++) t += `[${String(2 + (i % 50)).padStart(2, '0')}:00] मीरा: कल बहुत लोग आए थे नंबर ${i}\n`;
  t += '[55:00] आशा: वीडियो वापस लगा दो, वही अच्छा था।\n[55:06] रवि: ठीक है।\n';
  const tl = build(fromText(t, 'x'));
  const r = gate(tl, { topics: [{ title: 'Home page video', status: 'finalized', change: 'Remove the video.', values: [], final_line: 'S1', agreement: [{ line: 'S2', quote: tl.byId.S2.text }], quotes: [{ line: 'S1', quote: tl.byId.S1.text }] }] });
  assert.equal(r.items[0].status, 'conflict');
  assert.ok(checkPrompt(tl, r.items).includes('वापस लगा दो'));
});
test('subtitle files and spoken yes and no are read', () => {
  assert.equal(build(fromText('WEBVTT\n\n1\n00:00:02.000 --> 00:00:05.000\nAsha: Make the price 299.\n\n2\n00:00:06.000 --> 00:00:08.000\n<v Ravi>Yes, 299.</v>\n', 'z')).lines.filter((l) => l.kind === 'speech').map((l) => l.speaker + ':' + l.text).join('|'), 'Asha:Make the price 299.|Ravi:Yes, 299.');
  const s = story(build(fromText('[00:01] A: Remove it?\n[00:03] B: Uh-uh.\n[00:05] C: Mm-hmm.\n[00:06] D: Uhm.', 'x')), { brief: true });
  assert.ok(s.includes('Uh-uh') && s.includes('Mm-hmm') && !s.includes('Uhm'));
});
