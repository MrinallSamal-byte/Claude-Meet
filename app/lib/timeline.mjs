// Reads a meeting file and turns it into one numbered story: S = speech, C = chat,
// P = picture of the shared screen, N = note added after the call.
import fs from 'node:fs';

export const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${p(Math.floor(s / 60))}:${p(s % 60)}`;
};

const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').slice(0, max) : '');

// Long turns are cut into sentences, each with the time it was said, so that a quote points
// at the right moment.
function sentences(entry) {
  const text = entry.text;
  if (text.length < 160) return [{ text, t: entry.t }];
  const cuts = [];
  let from = 0;
  for (const m of text.matchAll(/[.?!।]+(?=\s)/g)) {
    const end = m.index + m[0].length;
    if (end - from >= 40) { cuts.push([from, end]); from = end; }
  }
  if (from < text.length) cuts.push([from, text.length]);
  const marks = Array.isArray(entry.marks) ? entry.marks : [[0, entry.t]];
  return cuts.flatMap(([a, b]) => {
    const parts = [];
    for (let i = a; i < b; ) {
      let j = Math.min(b, i + 400);
      if (j < b) j = Math.max(i + 1, text.lastIndexOf(' ', j)) || j;
      parts.push([i, j]);
      i = j;
    }
    return parts;
  }).map(([a, b]) => ({ text: text.slice(a, b).trim(), t: (marks.filter((m) => m[0] <= a + 1).pop() || marks[0])[1] })).filter((s) => s.text);
}

export function build(raw, names = {}) {
  if (!raw || raw.format !== 'meet-teammate/1' || !Array.isArray(raw.entries)) throw new Error('This isn’t a Meet Teammate meeting file.');
  const self = str(raw.selfName, 80);
  const name = (v) => { const n = str(v, 80).trim(); const real = n === 'You' && self ? self : n || 'Unknown speaker'; return Object.hasOwn(names, real) && str(names[real], 80).trim() ? str(names[real], 80).trim() : real; };
  const lines = [];
  for (const e of raw.entries.slice(0, 50000)) {
    if (!e || typeof e.t !== 'number' || !Number.isFinite(e.t)) continue;
    if (e.kind === 'speech') for (const s of sentences({ ...e, text: str(e.text, 100000).trim() })) if (s.text) lines.push({ kind: 'speech', t: s.t, speaker: name(e.speaker), text: s.text });
    if (e.kind === 'chat' || e.kind === 'note') {
      const links = (Array.isArray(e.links) ? e.links : []).map((l) => str(l, 500)).filter((l) => /^https?:\/\//.test(l));
      const text = str(e.text, 8000).trim();
      if (text) lines.push({ kind: e.kind, t: e.t, speaker: name(e.speaker), text, links: links.filter((l) => !text.includes(l)), approx: !!e.approx });
    }
    if (e.kind === 'screen' && raw.pictures && Object.hasOwn(raw.pictures, e.image)) lines.push({ kind: 'screen', t: e.t, speaker: e.speaker ? name(e.speaker) : '', image: str(e.image, 20), back: !!e.back });
    if (e.kind === 'event') lines.push({ kind: 'event', t: e.t, text: str(e.text, 200) });
  }
  lines.sort((a, b) => a.t - b.t);
  const n = { S: 0, C: 0, N: 0 };
  const seen = new Map();
  for (const l of lines) {
    if (l.kind === 'screen') { if (!seen.has(l.image)) seen.set(l.image, 'P' + (seen.size + 1)); l.id = seen.get(l.image); }
    else if (l.kind !== 'event') { const k = l.kind === 'speech' ? 'S' : l.kind === 'chat' ? 'C' : 'N'; l.id = k + ++n[k]; }
  }
  const pictures = {};
  for (const [image, id] of seen) {
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(raw.pictures[image].data || '');
    if (m) pictures[id] = { type: m[1], base64: m[2] };
  }
  return {
    id: str(raw.id, 120).replace(/[^\w.-]/g, '_').replace(/^\.+/, '') || 'meeting',
    title: str(raw.title, 120) || (raw.code ? 'Meeting ' + str(raw.code, 20) : 'Meeting'),
    startedAt: str(raw.startedAt, 40),
    heard: [...new Set(raw.entries.map((e) => (e && ['speech', 'chat'].includes(e.kind) ? str(e.speaker, 80).trim() : '')).filter(Boolean).map((n) => (n === 'You' && self ? self : n)))],
    people: [...new Set(lines.map((l) => l.speaker).filter((s) => s && s !== 'Unknown speaker'))],
    // The teammate itself and other assistants. What they say is never anyone's agreement.
    ai: [...new Set(lines.map((l) => l.speaker).filter((x) => x && (/\(\s*AI\s*\)|note[- ]?taker|\bfireflies\b|\botter(?:\.ai|pilot)\b|\bread\.ai\b|\btl;?dv\b|\bfathom\b|\bmeetgeek\b|\bfellow\.app\b|\bnotebot\b/i.test(x) || (Array.isArray(raw.ai) && raw.ai.includes(x)))))],
    unsaid: (Array.isArray(raw.unsaid) ? raw.unsaid : []).slice(0, 30).map((u) => ({ say: str(u && u.say, 600), topic: str(u && u.topic, 80), proof: str(u && u.proof, 400), why: str(u && u.why, 80), at: clock(Number(u && u.t) || 0) })).filter((u) => u.say),
    told: raw.notice && raw.notice.how ? raw.notice.how : null,
    lines,
    pictures,
    byId: Object.fromEntries(lines.filter((l) => l.id && l.kind !== 'screen').map((l) => [l.id, l])),
  };
}

// A plain text transcript works too: "[04:31] Asha: words" or "Asha: words", and
// "[05:02] Ravi (chat): words".
export function fromText(text, title) {
  const entries = [];
  let t = 0;
  // Subtitle files: the time stands on a line of its own before the words.
  if (/^\uFEFF?WEBVTT|^\s*(?:\d+\s*\n)?\s*\d\d:\d\d[:.,\d]*\s+-->/.test(text)) {
    const at = (x) => { const m = /(?:(\d+):)?(\d{1,2}):(\d{2})/.exec(x); return `[${m[1] || '0'}:${m[2]}:${m[3]}] `; };
    text = text.replace(/\r/g, '').split(/\n{2,}/).flatMap((b) => {
      const all = b.split('\n');
      const k = all.findIndex((l) => l.includes('-->'));
      if (k < 0) return [];
      let who = '';
      return all.slice(k + 1).map((l) => { const v = /^<v(?:\.[^ >]*)? ([^>]+)>/.exec(l); if (v) who = v[1].trim(); const w = l.replace(/<[^>]*>/g, '').trim(); return w && (v ? at(all[k]) + who + ': ' + w : /^[^:]{1,60}: /.test(w) ? at(all[k]) + w : w); }).filter(Boolean);
    }).join('\n');
  }
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:[-*]\s*)?(?:\[?(?:(\d+):)?(\d{1,2}):(\d{2})\]?\s*)?([^:\[\]]{1,60}?)(\s*\((?:in )?chat\))?\s*:\s+(.+)$/.exec(line);
    if (!m) { if (line.trim() && entries.length) entries[entries.length - 1].text += ' ' + line.trim(); continue; }
    t = m[2] !== undefined ? ((+m[1] || 0) * 3600 + +m[2] * 60 + +m[3]) * 1000 : t + 4000;
    entries.push({ kind: m[5] ? 'chat' : 'speech', t, speaker: m[4].trim(), text: m[6].trim(), links: m[6].match(/https?:\/\/\S+/g) || [] });
  }
  if (!entries.length) throw new Error('No “Name: words” lines were found in this file.');
  return { format: 'meet-teammate/1', id: title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/[^\w-]/g, ''), title, startedAt: '', entries, pictures: {} };
}

export function load(file) {
  if (fs.statSync(file).size > 300e6) throw new Error('This file is too large to be a meeting.');
  const text = fs.readFileSync(file, 'utf8');
  const title = file.split(/[\\/]/).pop().replace(/\.(meeting\.json|json|txt|md|vtt)$/i, '');
  return /\.json$/i.test(file) ? JSON.parse(text) : fromText(text, title);
}

const NOISE = /^(?!u+h+[- ]u+h+\b|m+[- ]h?m+\b)(?:(?:u+m+|u+h+|e+r+|h+m+|m+|a+h+)[\s.,…!?-]*)+$/i;

// brief: for the AI. The time stands on a line of its own every two minutes instead of on
// every line, and sounds that aren't words are left out. The line numbers stay the same.
export function story(tl, { brief = false, only = null } = {}) {
  let last = -1e9;
  let gap = false;
  return tl.lines.flatMap((l) => {
    if (only && !only.has(l)) { gap = true; return []; }
    if (brief && l.kind === 'speech' && NOISE.test(l.text)) return [];
    const at = brief ? '' : `[${l.approx ? '~' : ''}${clock(l.t)}]`;
    const out = [];
    if (gap && brief) out.push('…');
    gap = false;
    if (brief && l.t - last >= 120000) { out.push(`-- ${clock(l.t)}`); last = l.t; }
    out.push(row(l, at).replace(/  +/g, ' '));
    return out;
  }).join('\n');
}

function row(l, at) {
  if (l.kind === 'event') return `-- ${at} ${l.text}`;
  if (l.kind === 'screen') return `${l.id} ${at} ${l.speaker || 'Someone'} ${l.back ? 'went back to this screen' : 'shares this screen'} (picture: ${l.id}.jpg)`;
  const extra = l.links && l.links.length ? ` <links: ${l.links.join(' ')}>` : '';
  return `${l.id} ${at} ${l.speaker}${l.kind === 'chat' ? ' (chat)' : l.kind === 'note' ? ' (note added after the call)' : ''}: ${l.text.replace(/\s*\n\s*/g, ' / ')}${extra}`;
}

// The picture that was on screen at a moment.
export function screenAt(tl, t) {
  let hit = null;
  for (const l of tl.lines) { if (l.t > t + 1500) break; if (l.kind === 'screen') hit = l.id; }
  return hit;
}
