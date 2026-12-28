// A document or a simple diagram of one meeting, made when the person asks for it. Every
// point has to stand on words that were really said, or it's dropped. Kept with the meeting.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EngineError } from './engines.mjs';
import { findQuote } from './gate.mjs';
import { WRITTEN, writePrompt } from './prompts.mjs';
import { clock } from './timeline.mjs';
import { askFor, engines, plan, settings } from './work.mjs';

const s = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const arr = (v) => (Array.isArray(v) ? v : []);

export async function make(m, { want, kind = 'document' }, { say = () => {}, signal, use, wish = settings() } = {}) {
  const tl = m.timeline;
  const wanted = s(want, 600) || (kind === 'diagram' ? 'How the thing they discussed works, step by step' : 'Notes of what was discussed and decided');
  use = use || (await engines(wish)).use;
  say(kind === 'diagram' ? 'Drawing the diagram' : 'Writing the document');
  const sorted = m.sorted ? plan(m).map((d) => `${d.title}: ${d.status}. ${d.change}`).join('\n') : '';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teammate-make-'));
  let r;
  try { r = await askFor(m, use.sort, 'write', { prompt: writePrompt(tl, wanted, kind, sorted), schema: WRITTEN, cwd: dir, signal, about: { kind, tl } }, wish); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  let dropped = 0;
  const proof = (x) => { const l = findQuote(tl, s(x && x.line, 12), s(x && x.quote, 800)); if (!l) dropped++; return l && { line: l.id, at: (l.approx ? '~' : '') + clock(l.t), speaker: l.speaker, quote: s(x.quote, 800) }; };
  const out = { id: 'M' + Date.now().toString(36), kind, want: wanted, title: s(r.title, 120) || tl.title, at: new Date().toISOString() };
  if (kind === 'diagram') {
    out.steps = arr(r.steps).slice(0, 14).map((x) => { const p = proof(x); return p && s(x.label, 60) && { id: s(x.id, 12), label: s(x.label, 60), ...p }; }).filter(Boolean);
    const has = new Set(out.steps.map((x) => x.id));
    out.arrows = arr(r.arrows).filter((a) => a && has.has(s(a.from, 12)) && has.has(s(a.to, 12)) && a.from !== a.to).slice(0, 30).map((a) => ({ from: s(a.from, 12), to: s(a.to, 12), label: s(a.label, 24) }));
    if (!out.steps.length) throw new EngineError('empty', 'Nothing in this meeting could be shown as a diagram.');
  } else {
    out.parts = arr(r.parts).slice(0, 20).map((p) => ({ heading: s(p && p.heading, 120), points: arr(p && p.points).slice(0, 40).map((x) => { const q = proof(x); return q && s(x.text, 600) && { text: s(x.text, 600), ...q }; }).filter(Boolean) })).filter((p) => p.points.length);
    if (!out.parts.length) throw new EngineError('empty', 'This meeting doesn’t say enough for that document.');
  }
  out.dropped = dropped;
  m.made = [...m.made, out].slice(-40);
  return out;
}

export const unmake = (m, id) => { m.made = m.made.filter((x) => x.id !== id); };

const h = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const markdown = (d) => d.kind === 'diagram'
  ? `# ${d.title}\n\n${d.steps.map((x, i) => `${i + 1}. ${x.label} (${x.at} ${x.speaker}: “${x.quote}”)`).join('\n')}\n`
  : `# ${d.title}\n\n${d.parts.map((p) => `${p.heading ? `## ${p.heading}\n\n` : ''}${p.points.map((x) => `- ${x.text} (${x.at} ${x.speaker}: “${x.quote}”)`).join('\n')}`).join('\n\n')}\n`;

// Steps in layers, top to bottom. Written out here, so that no drawing library is needed.
export function svg(d) {
  const level = new Map(d.steps.map((x) => [x.id, 0]));
  for (let n = 0; n < d.steps.length; n++) for (const a of d.arrows) {
    const back = d.steps.findIndex((x) => x.id === a.to) < d.steps.findIndex((x) => x.id === a.from);
    if (!back && level.get(a.to) < level.get(a.from) + 1) level.set(a.to, level.get(a.from) + 1);
  }
  const rows = [];
  for (const x of d.steps) (rows[level.get(x.id)] = rows[level.get(x.id)] || []).push(x);
  const W = 190, H = 60, GX = 40, GY = 58;
  const wide = Math.max(...rows.filter(Boolean).map((r) => r.length)) * (W + GX) + GX;
  const at = new Map();
  rows.filter(Boolean).forEach((r, y) => { const left = (wide - r.length * (W + GX) + GX) / 2; r.forEach((x, i) => at.set(x.id, { x: left + i * (W + GX), y: 24 + y * (H + GY) })); });
  const high = 24 + rows.filter(Boolean).length * (H + GY) - GY + 24;
  const wrap = (t) => { const out = ['']; for (const w of t.split(' ')) { if ((out[out.length - 1] + ' ' + w).trim().length > 24 && out[out.length - 1]) out.push(w); else out[out.length - 1] = (out[out.length - 1] + ' ' + w).trim(); } return out.slice(0, 3); };
  const lines = d.arrows.map((a) => {
    const p = at.get(a.from), q = at.get(a.to);
    const down = q.y > p.y;
    const [x1, y1, x2, y2] = down ? [p.x + W / 2, p.y + H, q.x + W / 2, q.y - 7] : q.y === p.y ? [p.x + (q.x > p.x ? W : 0), p.y + H / 2, q.x + (q.x > p.x ? -7 : W + 7), q.y + H / 2] : [p.x + W, p.y + H / 2, q.x + W + 7, q.y + H / 2];
    const curve = down || q.y === p.y ? `M${x1} ${y1} C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}` : `M${x1} ${y1} C${x1 + 40} ${y1} ${x2 + 40} ${y2} ${x2} ${y2}`;
    return `<path d="${curve}" fill="none" stroke="#7b786d" stroke-width="1.5" marker-end="url(#tip)"/>${a.label ? `<text x="${(x1 + x2) / 2 + 6}" y="${(y1 + y2) / 2 + 4}" font-size="12" fill="#5b594f">${h(a.label)}</text>` : ''}`;
  }).join('');
  const boxes = d.steps.map((x) => { const p = at.get(x.id); const t = wrap(x.label); return `<g><title>${h(`${x.at} ${x.speaker}: ${x.quote}`)}</title><rect x="${p.x}" y="${p.y}" width="${W}" height="${H}" rx="10" fill="#fff" stroke="#c9c5b8"/>${t.map((line, i) => `<text x="${p.x + W / 2}" y="${p.y + H / 2 + 5 + (i - (t.length - 1) / 2) * 17}" font-size="14" text-anchor="middle" fill="#1b1b19">${h(line)}</text>`).join('')}</g>`; }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${wide} ${high}" width="${wide}" height="${high}" font-family="system-ui,sans-serif" role="img" aria-label="${h(d.title)}"><defs><marker id="tip" viewBox="0 0 8 8" refX="2" refY="4" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L8 4L0 8z" fill="#7b786d"/></marker></defs><rect width="100%" height="100%" fill="#fbfaf7"/>${lines}${boxes}</svg>`;
}
