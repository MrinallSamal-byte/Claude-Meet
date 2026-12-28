// Prepared answers for the sample meeting, so that the demo runs with no AI and no sign-in.
// Written by hand. It shows what the app does, not how well an AI sorts.
import fs from 'node:fs';
import path from 'node:path';

const q = (line, quote, how = 'said_yes') => ({ line, quote, how });
const topic = (title, status, o) => ({ title, status, change: '', values: [], final_line: '', agreement: [], doubts: [], earlier: [], quotes: [], before: { id: '', how: '' }, place: { words: '', page: '', part: '', visible: [], address: '' }, screens: [], question: '', options: [], reason: '', ...o });

export const topics = [
  topic('Home page headline', 'finalized', { change: 'Change the home page headline to “Baked before sunrise”.', place: { words: 'the headline', page: 'home', part: 'headline', visible: ['Welcome to our bakery'], address: 'localhost' }, values: [{ name: 'headline', value: 'Baked before sunrise', line: 'C4' }], final_line: 'S37', agreement: [q('S38', "Yes, let's use that instead.")], earlier: [{ line: 'S3', quote: "I'd change it to Fresh bread, baked daily.", value: 'Fresh bread, baked daily' }], quotes: [q('S37', "The new boxes say Baked before sunrise. I'd rather have the same line on the site."), q('C4', 'Baked before sunrise')], screens: ['P1'], reason: 'Asha replaced the first idea near the end and Meera agreed.' }),
  topic('Sourdough price', 'finalized', { change: 'Change the sourdough loaf price to ₹279.', place: { words: 'the sourdough price', page: 'home', part: 'price', visible: ['sourdough'], address: '' }, values: [{ name: 'price', value: '₹279', line: 'C1' }], final_line: 'S8', agreement: [q('S9', "279 works, I'll update it.")], earlier: [{ line: 'S6', quote: 'Can we make it 299?', value: '299' }], quotes: [q('S8', 'Then 279. I can live with 279.'), q('C1', 'Sourdough loaf: ₹279')], reason: 'They settled on 279 after 299 was turned down.' }),
  topic('Order button colour', 'finalized', { change: 'Change the colour of the order button from blue to #1A7F5A.', place: { words: 'the blue button here', page: 'home', part: 'order button', visible: ['Order now'], address: 'localhost' }, values: [{ name: 'colour', value: '#1A7F5A', line: 'C2' }], final_line: 'C2', agreement: [q('S12', 'Got it, the order button becomes that green.'), q('S13', 'Nice, yes please.')], quotes: [q('S10', "See the blue button here? I'd change that one to our green."), q('C2', '#1A7F5A')], screens: ['P1'], reason: 'Meera gave the exact colour, and Ravi and Asha agreed.' }),
  topic('Opening hours in the footer', 'finalized', { change: 'Change the opening hours at the bottom of the page to “Open 7 AM to 9 PM”.', place: { words: 'the hours at the bottom', page: 'home', part: 'footer', visible: ['Open 9 AM to 6 PM'], address: '' }, values: [{ name: 'hours', value: 'Open 7 AM to 9 PM', line: 'S32' }], final_line: 'S32', agreement: [q('S33', "Exactly, that's it.")], quotes: [q('S31', 'We open at 7 AM and close at 9 PM now.'), q('S32', 'So it should say Open 7 AM to 9 PM?')], reason: 'Asha confirmed the exact text.' }),
  topic('Free delivery above 999', 'deferred', { change: 'Free delivery for orders above 999.', values: [{ name: 'threshold', value: '999', line: 'S17' }], quotes: [q('S17', 'I also want free delivery for orders above 999.'), q('S39', "hold that for now. I need to check the numbers with my accountant first.")], reason: 'It was agreed first, then Asha put it on hold.' }),
  topic('Dark mode', 'deferred', { change: 'Add a dark mode.', quotes: [q('S21', "Later. Let's do that after the new year, next sprint maybe.")], reason: 'Moved to the next sprint.' }),
  topic('Chatbot', 'rejected', { change: 'Add a chatbot for allergy questions.', quotes: [q('S15', 'No, no chatbot.')], reason: 'Asha said no.' }),
  topic('Loyalty card', 'brainstorm', { change: 'A loyalty card, ten loaves and one free.', quotes: [q('S27', 'It could be fun to have a loyalty card some day.')], reason: 'An idea for some day. Nobody took it up.' }),
  topic('Renaming the shop', 'brainstorm', { change: 'Rename the shop to Breaking Bread.', values: [{ name: 'name', value: 'Breaking Bread', line: 'S34' }], quotes: [q('S34', 'We should rename the shop to Breaking Bread, haha.')], reason: 'A joke.' }),
  topic('Delivery distance', 'conflict', { change: 'How far the shop delivers.', quotes: [q('S24', 'It should be eight.'), q('S25', "Eight won't work with one scooter.")], question: 'How far should the shop deliver?', options: ['Keep 5 km', 'Change it to 8 km'], reason: 'Asha and Ravi disagreed, and Asha wanted to think about it.' }),
  topic('Newsletter popup', 'conflict', { change: 'A newsletter popup on arrival.', quotes: [q('S29', 'Should we show a newsletter popup when people arrive?')], question: 'Do you want a newsletter popup when people arrive?', options: ['Add the popup', 'No popup'], no_change: 'No popup', reason: 'Nobody really answered.' }),
];

const spots = {
  'Home page headline': { places: [['src/content.json', '"headline": "Welcome to our bakery",', 'the headline text']], how: 'Texts live in src/content.json. The page picks them up by itself.' },
  'Sourdough price': { places: [['src/prices.mjs', 'export const prices = { sourdough: 249, focaccia: 199, croissant: 90 };', 'the price list'], ['test/site.test.mjs', "test('sourdough price', () => assert.equal(label('sourdough'), '₹249'));", 'the test for this price']], how: 'Change the number in the price list and the test that checks it.' },
  'Order button colour': { places: [['src/style.css', ':root { --button: #2255cc; --ink: #222222; }', 'the button colour']], how: 'The button takes its colour from the --button variable, so change it there.' },
  'Opening hours in the footer': { places: [['src/content.json', '"hours": "Open 9 AM to 6 PM",', 'the opening hours']], how: 'Texts live in src/content.json.' },
  'Delivery distance': { places: [['src/delivery.mjs', 'export const RADIUS_KM = 5;', 'the delivery distance']], how: 'Change the constant. The fee rule already uses it.' },
};

const edits = {
  'Home page headline': [['src/content.json', 'Welcome to our bakery', 'Baked before sunrise']],
  'Sourdough price': [['src/prices.mjs', 'sourdough: 249', 'sourdough: 279'], ['test/site.test.mjs', '₹249', '₹279']],
  'Order button colour': [['src/style.css', '#2255cc', '#1A7F5A']],
  'Opening hours in the footer': [['src/content.json', 'Open 9 AM to 6 PM', 'Open 7 AM to 9 PM']],
  'Delivery distance': [['src/delivery.mjs', 'RADIUS_KM = 5', 'RADIUS_KM = 8']],
};

export { spots };

export const engine = {
  id: 'prepared',
  name: 'Prepared answers',
  models: {},
  async ask(job) {
    await new Promise((r) => setTimeout(r, Number(process.env.MEET_TEAMMATE_DEMO_WAIT ?? 700)));
    if (job.step === 'recall') {
      const p = job.about.parts[0];
      const price = /price|cost|sourdough|loaf/i.test(job.about.question);
      return price ? { found: true, answer: 'The sourdough loaf is ₹279. Asha first asked for 299, and they settled on 279.', quotes: [{ meeting: p.key, line: 'S8', quote: 'Then 279. I can live with 279.' }, { meeting: p.key, line: 'S9', quote: "279 works, I'll update it." }], replaced: [{ meeting: p.key, line: 'S6', quote: 'Can we make it 299?' }] } : { found: false, answer: '', quotes: [], replaced: [] };
    }
    if (job.step === 'sort') return { summary: 'The team went through the bakery site before the new year. They agreed on a new headline, the sourdough price, the button colour and the opening hours. Free delivery waits for the accountant, and the delivery distance is still open.', topics: structuredClone(topics), jobs: [{ what: 'Check the free delivery numbers with the accountant', who: 'Asha', when: '', line: 'S39', quote: 'I need to check the numbers with my accountant first.' }] };
    if (job.step === 'write') return job.about.kind === 'diagram'
      ? { title: 'From order to door', parts: [], steps: [{ id: 'a', label: 'Someone presses Order now', line: 'S10', quote: 'See the blue button here?' }, { id: 'b', label: 'Is it within the distance?', line: 'S24', quote: 'It should be eight.' }, { id: 'c', label: 'The scooter brings it', line: 'S25', quote: "Eight won't work with one scooter." }], arrows: [{ from: 'a', to: 'b', label: '' }, { from: 'b', to: 'c', label: 'yes' }] }
      : { title: 'Notes for the bakery site', parts: [{ heading: 'Decided', points: [{ text: 'The sourdough loaf becomes ₹279.', line: 'S8', quote: 'Then 279. I can live with 279.' }, { text: 'The headline becomes “Baked before sunrise”.', line: 'S38', quote: "Yes, let's use that instead." }] }, { heading: 'Waiting', points: [{ text: 'Free delivery above 999, until Asha has asked the accountant.', line: 'S39', quote: 'I need to check the numbers with my accountant first.' }] }], steps: [], arrows: [] };
    if (job.step === 'check') return { checks: topics.map((t, i) => ({ id: 'D' + (i + 1), verdict: 'right', status: t.status, line: '', why: '' })), missed: [] };
    if (job.step === 'locate') return { items: job.about.items.map((i) => { const s = spots[i.title]; return { id: i.id, sure: !!s, places: s ? s.places.map(([file, line_text, what]) => ({ file, line_text, what })) : [], how: s ? s.how : '', question: s ? '' : 'The demo has no prepared place for this one.', options: [] }; }) };
    if (job.step === 'build') {
      if (job.about.adjust) return { status: 'unclear', summary: '', affects: '', question: 'The demo can’t adjust changes. With Claude Code or Antigravity it would be done now.' };
      const todo = edits[job.about.title];
      const no = /^(no|keep)\b/i.test(job.about.answer || '');
      if (!todo || no) return { status: no ? 'already' : 'unclear', summary: no ? 'Nothing had to change.' : '', question: 'The demo has no prepared change for this. With Claude Code or Antigravity it would be built now.' };
      for (const [file, from, to] of todo) {
        const f = path.join(job.cwd, file);
        fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(from, to));
      }
      return { status: 'done', summary: { 'Order button colour': 'The order button is green now.', 'Sourdough price': 'The sourdough loaf shows ₹279, and the test for it checks the new price.' }[job.about.title] || `The page now says it as agreed.`, affects: { 'Order button colour': 'Other buttons that use the same colour change too.' }[job.about.title] || '', question: '' };
    }
    const { built, left, added } = job.about;
    return {
      items: built.map((i) => { const files = (edits[i.title] || []).map((e) => e[2]); const l = added.find((a) => files.some((x) => a.text.includes(x))); return { id: i.id, verdict: l ? 'done' : 'missing', file: l ? l.file : '', added_line: l ? l.text : '', note: '' }; }),
      left_out: left.map((i) => ({ id: i.id, verdict: 'absent', file: '', added_line: '', note: '' })),
      extras: [],
    };
  },
};
