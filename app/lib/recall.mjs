// Answers a question from the meetings saved on this computer. It only reads. Every answer
// has to rest on words that really are in a meeting, or it says it doesn't know.
import { ask as askEngine, EngineError } from './engines.mjs';
import { findQuote, words } from './gate.mjs';
import { recallPrompt, RECALL } from './prompts.mjs';
import { clock, story } from './timeline.mjs';
import { engines, Meeting, plan, settings } from './work.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX = 320000; // characters sent at most, about 80,000 tokens

const stem = (w) => w.slice(0, Math.max(4, w.length - 2));
// When everything doesn't fit, keep the lines near the question's words, with some around.
function shorten(tl, question, room) {
  const want = words(question).map(stem);
  const keep = new Set();
  tl.lines.forEach((l, i) => { const w = words(l.text || '').map(stem); if (want.some((x) => w.some((y) => y.startsWith(x) || x.startsWith(y)))) for (let k = i - 6; k <= i + 10; k++) keep.add(k); });
  const text = story({ ...tl, lines: tl.lines.filter((l, i) => keep.has(i)) });
  return text.slice(0, room);
}

export function gather(question, only) {
  const all = Meeting.list().map((m) => { try { return { m, tl: m.timeline }; } catch { return null; } }).filter((x) => x && x.tl.lines.length && (!only || only === x.m.id)).sort((a, b) => (a.tl.startedAt < b.tl.startedAt ? -1 : 1)).slice(-200);
  const full = all.map((x) => story(x.tl));
  const total = full.reduce((n, s) => n + s.length, 0);
  let left = MAX;
  const parts = [];
  for (let i = all.length - 1; i >= 0; i--) {
    const text = total <= MAX ? full[i] : shorten(all[i].tl, question, Math.min(left, 60000));
    if (!text || left <= 0) continue;
    left -= text.length;
    const sorted = all[i].m.sorted ? plan(all[i].m).map((d) => `${d.title}: ${d.status}${d.status === 'finalized' ? '. ' + d.change : ''}`).join('\n') : '';
    parts.unshift({ key: 'M' + (i + 1), id: all[i].m.id, tl: all[i].tl, text, sorted });
  }
  return { parts, meetings: all.length, whole: total <= MAX, size: MAX - left };
}

export async function recall(question, { signal, use, wish = settings(), only } = {}) {
  question = String(question || '').replace(/\s+/g, ' ').trim().slice(0, 600);
  if (!question) throw new EngineError('empty', 'Type a question first.');
  const g = gather(question, only);
  if (!g.meetings) throw new EngineError('empty', 'There are no meetings on this computer yet.');
  const none = { found: false, answer: g.whole ? 'The meetings on this computer don’t say.' : 'Nothing about this was found in the meetings on this computer.', quotes: [], replaced: [], meetings: g.meetings };
  if (!g.parts.length) return none;
  use = use || (await engines(wish)).use;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teammate-ask-'));
  let r;
  try { r = await askEngine(use.sort, 'recall', { prompt: recallPrompt(question, g.parts), schema: RECALL, cwd: dir, signal, about: { question, parts: g.parts } }, wish); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  const real = (list) => (Array.isArray(list) ? list : []).slice(0, 12).map((q) => {
    const p = g.parts.find((x) => x.key === (q && q.meeting));
    const l = p && findQuote(p.tl, String(q.line || ''), String(q.quote || ''));
    return l && { meeting: p.id, title: p.tl.title, startedAt: p.tl.startedAt, line: l.id, at: (l.approx ? '~' : '') + clock(l.t), speaker: l.speaker, quote: String(q.quote).slice(0, 600), t: l.t };
  }).filter(Boolean);
  const quotes = real(r.quotes);
  if (!r.found || !quotes.length) return none;
  return { found: true, answer: String(r.answer || '').slice(0, 3000), quotes, replaced: real(r.replaced), meetings: g.meetings, partly: !g.whole };
}
