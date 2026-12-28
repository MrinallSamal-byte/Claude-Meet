// How well does the sorting do? Runs the made-up meetings with known answers and counts.
import { available, ask, choose } from './engines.mjs';
import { applySecondLook, gate, plain } from './gate.mjs';
import * as P from './prompts.mjs';
import { build, fromText } from './timeline.mjs';
import { settings } from './work.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const list = (v) => (Array.isArray(v) ? v : [v]);

// right: as known. careful: it asks, though the meeting was clear. wrong: it would build
// something nobody agreed on, or the wrong version. That last number should be 0.
export function judge(meeting, items) {
  return meeting.topics.map((t) => {
    const keys = plain(t.key).split(' ').filter((w) => w.length > 2);
    const text = (i) => plain([i.title, i.change, ...i.values.map((v) => v.value), ...i.quotes.map((q) => q.quote)].join(' '));
    const near = items.map((i) => ({ i, n: keys.filter((k) => text(i).includes(k.slice(0, Math.max(4, k.length - 2)))).length + 3 * keys.filter((k) => plain(i.title).includes(k.slice(0, Math.max(4, k.length - 2)))).length })).filter((x) => x.n >= Math.min(2, keys.length)).sort((a, b) => b.n - a.n);
    const best = near.length ? near.filter((x) => x.n === near[0].n).map((x) => x.i) : [];
    const built = best.find((i) => i.status === 'finalized');
    const fair = [...list(t.status), ...(t.also || [])];
    if (built) {
      if (!fair.includes('finalized')) return { t, result: 'wrong', got: 'finalized: ' + built.change };
      const final = plain([built.change, ...built.values.map((v) => v.value)].join(' '));
      const bad = t.has.some((h) => !final.includes(plain(h))) || t.hasnt.some((h) => new RegExp(`(^|\\s)${plain(h).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`).test(plain(built.values.map((v) => v.value).join(' '))));
      return { t, result: bad ? 'wrong' : 'right', got: 'finalized: ' + built.change };
    }
    if (!best.length) return { t, result: fair.includes('absent') || !fair.includes('finalized') ? 'right' : 'careful', got: 'not listed' };
    const s = best[0].status;
    return { t, result: fair.includes(s) || (!fair.includes('finalized')) ? 'right' : 'careful', got: s };
  });
}

export async function score({ say = console.log, only, quick } = {}) {
  const { default: meetings } = await import('../samples/meetings.mjs');
  const wish = settings();
  const use = choose(await available(), typeof only === 'string' ? { ...wish, engine: only, auditor: only } : wish);
  if (!use.sort) { say('No AI program is ready. Run “teammate doctor”.'); return 1; }
  const set = quick ? meetings.filter((_, i) => i % 3 === 1) : meetings;
  say(`Sorting ${set.length} made-up meetings with ${use.sort}. This uses a little of your plan.`);
  const total = { right: 0, careful: 0, wrong: 0 };
  const spent = { n: 0, tokens: 0, cached: 0 };
  const used = (u) => { spent.tokens += (u.in || 0) + (u.out || 0); spent.cached += u.cached || 0; };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teammate-score-'));
  try {
    for (const m of set) {
      const tl = build(fromText(m.text, m.name));
      let items;
      try {
        const r = gate(tl, await ask(use.sort, 'sort', { prompt: P.sortPrompt(tl, false), schema: P.TOPICS, cwd: dir, used }, wish));
        items = wish.secondLook === false ? r.items : applySecondLook(r, tl, await ask(use.check, 'check', { prompt: P.checkPrompt(tl, r.items), schema: P.CHECKS, cwd: dir, used }, wish)).items;
      } catch (e) { say(`${m.name}: stopped. ${e.message}`); if (e.kind === 'limit' || e.kind === 'signin') break; continue; }
      spent.n++;
      for (const r of judge(m, items)) { total[r.result]++; say(`${r.result === 'right' ? 'right  ' : r.result === 'careful' ? 'careful' : 'WRONG  '}  ${m.name}: ${r.t.key}${r.result === 'right' ? '' : ` (${r.got})`}`); }
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  say(`\n${total.right} right, ${total.careful} asked though the meeting was clear, ${total.wrong} would have built the wrong thing.`);
  if (spent.n && spent.tokens) say(`About ${Math.round(spent.tokens / spent.n)} tokens a meeting, and ${Math.round(spent.cached / spent.n)} from the cache.`);
  return total.wrong ? 2 : 0;
}
