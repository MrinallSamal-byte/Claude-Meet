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
// When everything doesn't fit, keep the lines that share the question's rarer words first,
// with some lines around each, until the room is used up.
function shorten(tl, question, room) {
  const want = words(question).map(stem);
  const found = tl.lines.map((l) => { const w = words(l.text || '').map(stem); return want.filter((x) => w.some((y) => y.startsWith(x) || x.startsWith(y))); });
  const often = {};
  for (const f of found) for (const w of f) often[w] = (often[w] || 0) + 1;
  const best = found.map((f, i) => ({ i, score: f.reduce((n, w) => n + 1 / often[w], 0) })).filter((x) => x.score).sort((a, b) => b.score - a.score);
  const keep = new Set();
  let size = 0;
  for (const { i } of best) {
    if (size > room) break;
    for (let k = Math.max(0, i - 6); k <= Math.min(tl.lines.length - 1, i + 10); k++) if (!keep.has(tl.lines[k])) { keep.add(tl.lines[k]); size += (tl.lines[k].text || '').length + 24; }
  }
  return keep.size ? story(tl, { brief: true, only: keep }) : '';
}

export function gather(question, only) {
  const all = Meeting.list().map((m) => { try { return { m, tl: m.timeline }; } catch { return null; } }).filter((x) => x && x.tl.lines.length && (!only || only === x.m.id)).sort((a, b) => (a.tl.startedAt < b.tl.startedAt ? -1 : 1)).slice(-200);
  const full = all.map((x) => story(x.tl, { brief: true }));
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
