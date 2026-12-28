// The real app with the stand-in AI program and this computer's own voice, for the browser test.
import { putJoin } from '../../app/lib/joins.mjs';
import { serve } from '../../app/lib/server.mjs';
import { saveSettings } from '../../app/lib/work.mjs';
saveSettings({ seatProfile: 'Profile 2', owner: 'Jay', secondLook: false });
const j = putJoin({ name: 'Bakery', link: 'https://meet.google.com/abc-defg-hij', profile: 'Profile 2' });
const s = await serve({ hub: { log: (t) => console.log('LOG ' + t) } });
console.log('READY ' + JSON.stringify({ code: s.hub.view().code }));
process.stdin.setEncoding('utf8').on('data', async (d) => {
  for (const c of d.split('\n').filter(Boolean)) {
    if (c === 'join') { await s.hub.join(j); console.log('OPENED'); }
    if (c === 'rules') for (const x of s.hub.seats.values()) if (x.brain) Object.assign(x.brain.rules, { thinkEvery: 500, pause: 900 });
    if (c === 'view') { const b = [...s.hub.seats.values()].map((x) => x.brain).filter(Boolean).pop(); console.log('VIEW ' + JSON.stringify({ now: s.hub.view().now, said: s.hub.last.map((x) => x.text), delays: b && b.delays, unsaid: b && b.unsaid, seats: s.hub.seats.size })); }
  }
});
