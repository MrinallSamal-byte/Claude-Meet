// Finds where on the website a change belongs, by reading the code and with no AI: which
// page is meant, which files that page is made of, and where the words seen on screen are.
// The AI gets this as a head start, and its own answer is compared with it afterwards.
import fs from 'node:fs';
import path from 'node:path';
import { plain } from './gate.mjs';
import { git } from './project.mjs';

const CODE = /\.(jsx?|tsx?|mjs|cjs|vue|svelte|astro|html?|mdx?|njk|ejs|hbs|liquid|php|erb|py|rb)$/i;
const TEXT = /\.(json|ya?ml|toml)$/i;
const STYLE = /\.(css|scss|sass|less|styl)$/i;
const SKIP = /(^|\/)(node_modules|dist|build|out|coverage|vendor|\.next|\.git|public\/build)\//;
const TEST = /(^|\/)(tests?|__tests__|e2e|cypress|stories|__mocks__)\/|\.(test|spec|stories)\.\w+$/i;
const LOCK = /(package-lock|composer)\.json$|tsconfig.*\.json$|(^|\/)package\.json$/i;

export async function readProject(root) {
  // Notes for people are not the site, unless Markdown is what the pages are made of.
  const all = (await git(root, ['ls-files', '-z'])).split('\0').filter(Boolean);
  const names = all.filter((f) => f && !SKIP.test(f) && !/(^|\/)\.[^/]+\//.test(f) && (!/\.mdx?$/i.test(f) || /(^|\/)(app|pages|content|posts|blog|src\/pages)\/.*\.mdx$|(^|\/)(content|posts|_posts)\//i.test(f)) && (CODE.test(f) || TEXT.test(f) || STYLE.test(f)) && !LOCK.test(f));
  const files = new Map();
  let total = 0;
  for (const f of names.slice(0, 6000)) {
    let s;
    try { const st = fs.lstatSync(path.join(root, f)); if (!st.isFile() || st.size > 400000) continue; s = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    total += s.length;
    if (total > 40e6) break;
    files.set(f, { name: f, text: s, lines: s.split('\n'), test: TEST.test(f), kind: STYLE.test(f) ? 'style' : TEXT.test(f) ? 'text' : 'code' });
  }
  const project = { root, files, all: new Set(all) };
  project.alias = aliases(root, files);
  project.imports = new Map([...files.values()].filter((f) => f.kind === 'code').map((f) => [f.name, importsOf(f, project)]));
  project.routes = routes(project);
  for (const r of project.routes) r.files = reach(r.start, project.imports);
  return project;
}

function aliases(root, files) {
  const out = [];
  for (const name of ['tsconfig.json', 'jsconfig.json']) {
    try {
      const c = JSON.parse(fs.readFileSync(path.join(root, name), 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1'));
      const base = (c.compilerOptions && c.compilerOptions.baseUrl) || '.';
      for (const [k, v] of Object.entries((c.compilerOptions && c.compilerOptions.paths) || {})) out.push([k.replace(/\*$/, ''), path.posix.join(base, String(v[0]).replace(/\*$/, ''))]);
      out.push(['', base]);
    } catch {}
  }
  for (const d of ['src', '']) if ([...files.keys()].some((f) => f.startsWith(d))) { out.push(['@/', d], ['~/', d]); break; }
  return out;
}

function importsOf(file, { files, alias }) {
  const out = new Set();
  const from = path.posix.dirname(file.name);
  const add = (spec) => {
    const tries = spec.startsWith('.') ? [path.posix.join(from, spec)] : spec.startsWith('/') ? [spec.slice(1), 'public' + spec] : alias.filter(([a]) => spec.startsWith(a)).map(([a, to]) => path.posix.join(to || '.', spec.slice(a.length)));
    for (const t of tries) for (const end of ['', '.tsx', '.ts', '.jsx', '.js', '.mjs', '.vue', '.svelte', '.astro', '.css', '.json', '/index.tsx', '/index.ts', '/index.jsx', '/index.js']) if (files.has(t + end)) { out.add(t + end); return; }
  };
  for (const m of file.text.matchAll(/(?:from\s*|import\s*\(?\s*|require\(\s*|new URL\(\s*|read\w*\(\s*)['"`]([^'"`\n]+)['"`]/g)) add(m[1]);
  for (const m of file.text.matchAll(/<(?:link|script|img)[^>]+(?:href|src)=["']([^"']+)["']/g)) if (!/^https?:/.test(m[1])) add(m[1].startsWith('/') ? m[1] : './' + m[1]);
  return out;
}

function reach(start, imports) {
  const seen = new Set(start);
  const todo = [...start];
  while (todo.length) for (const n of imports.get(todo.pop()) || []) if (!seen.has(n)) { seen.add(n); todo.push(n); }
  return seen;
}

function routes(project) {
  const out = [];
  const names = [...project.files.keys()];
  const add = (route, start) => { const r = route.replace(/\/\([^/]+\)/g, '').replace(/\/+/g, '/').replace(/(.)\/$/, '$1') || '/'; const had = out.find((o) => o.route === r); had ? had.start.push(...start) : out.push({ route: r, start }); };
  for (const f of names) {
    let m;
    if ((m = /^(?:.*?\/)?app\/(.*?)(?:^|\/)?page\.(?:jsx?|tsx?|mdx?)$/.exec(f)) && /(^|\/)app\//.test(f)) {
      const base = f.slice(0, f.lastIndexOf('/'));
      const layouts = names.filter((n) => /\/(layout|template)\.(jsx?|tsx?)$/.test(n) && (base + '/').startsWith(n.slice(0, n.lastIndexOf('/') + 1)));
      add('/' + m[1].replace(/\/$/, ''), [f, ...layouts]);
    } else if ((m = /^(?:src\/)?pages\/(.+)\.(?:jsx?|tsx?|mdx?|vue|astro|svelte)$/.exec(f)) && !/^_|\/_|^api\//.test(m[1]) && names.some((n) => /^(src\/)?pages\/(_app|index)\.|^next\.config|^astro\.config|^nuxt\.config/.test(n)) && !names.some((n) => /react-router|createBrowserRouter/.test(n))) {
      add('/' + m[1].replace(/(^|\/)index$/, ''), [f, ...names.filter((n) => /^(src\/)?pages\/_app\./.test(n))]);
    } else if ((m = /^(?:src\/)?routes\/(.*?)\/?\+page\.svelte$/.exec(f))) add('/' + m[1], [f, ...names.filter((n) => /\+layout\.svelte$/.test(n) && f.startsWith(n.slice(0, n.lastIndexOf('/') + 1)))]);
    else if (/\.html?$/i.test(f) && !/{{>|{% (?:include|extends)/.test(project.files.get(f).text.slice(0, 200))) add('/' + f.replace(/^(public|static|src|site|docs|client|www|web|app)\//, '').replace(/(^|\/)index\.html?$/i, '').replace(/\.html?$/i, ''), [f]);
  }
  // React Router and friends: <Route path="/x" element={<X />}> or { path: '/x', element: <X /> }
  for (const file of project.files.values()) {
    if (file.kind !== 'code' || file.test || !/<Route\b|createBrowserRouter|createRoutesFromElements|useRoutes|createRouter/.test(file.text)) continue;
    const shared = [...(project.imports.get(file.name) || [])];
    const at = (name) => { const m = new RegExp(`import\\s+(?:\\w+\\s*,\\s*)?(?:\\{[^}]*\\b${name}\\b[^}]*\\}|${name})\\s+from\\s+['"]([^'"]+)['"]|const\\s+${name}\\s*=\\s*(?:React\\.)?lazy\\(\\s*\\(\\)\\s*=>\\s*import\\(\\s*['"]([^'"]+)['"]`).exec(file.text); if (!m) return null; return shared.find((s) => s.replace(/\.\w+$/, '').replace(/\/index$/, '').endsWith((m[1] || m[2]).replace(/^[.@~/]+/, '').replace(/\.\w+$/, ''))) || null; };
    const pages = new Set();
    const found = [];
    for (const m of file.text.matchAll(/path\s*[=:]\s*\{?\s*["'`]([^"'`]*)["'`]\s*\}?[\s\S]{0,160}?(?:element\s*[=:]\s*\{?\s*<|component\s*[=:]\s*\{?\s*|Component\s*[=:]\s*\{?\s*|lazy\s*:.*?import\()\s*(\w+)/g)) { const page = at(m[2]); if (page) { pages.add(page); found.push(['/' + m[1].replace(/^\//, ''), page]); } }
    for (const m of file.text.matchAll(/<Route\s+index\s+element=\{\s*<(\w+)/g)) { const page = at(m[1]); if (page) { pages.add(page); found.push(['/', page]); } }
    // What the router file uses besides the pages, such as the header, shows on all of them.
    const frame = shared.filter((s) => !pages.has(s) && project.files.get(s).kind === 'code');
    for (const [route, page] of found) add(route, [page, ...frame]);
  }
  // A hand-made route table: { path: '/x', page: () => import('./x.js') }
  if (out.length <= 1) for (const file of project.files.values()) {
    if (file.kind !== 'code' || file.test) continue;
    const table = [...file.text.matchAll(/path\s*:\s*['"`]([^'"`]*)['"`]((?:(?!path\s*:)[\s\S]){0,300})/g)].map((m) => [m[1], [...m[2].matchAll(/['"`]([\w@~./-]*\/[\w./-]+)['"`]/g)].map((x) => x[1])[0]]).filter((x) => x[1]);
    if (table.length < 3) continue;
    out.length = 0;
    const shared = names.filter((n) => project.files.get(n).kind === 'code' && /(^|\/)layouts?\//i.test(n));
    const bare = (n) => n.replace(/\.\w+$/, '').replace(/\/index$/, '');
    for (const [route, spec] of table) {
      const direct = [...importsOf({ name: file.name, text: `import('${spec}')` }, project)];
      const page = direct.length ? direct : names.filter((n) => project.files.get(n).kind === 'code' && ('/' + bare(n)).endsWith('/' + bare(spec.replace(/^[.@~/]+/, '')))).slice(0, 1);
      if (page.length) add('/' + route.replace(/^\//, ''), [...page, ...shared]);
    }
    if (out.length) break;
  }
  if (!out.length) { const entry = names.filter((n) => /^(src\/)?(App|main|index)\.(jsx?|tsx?|vue)$/.test(n)); if (entry.length) add('/', entry); }
  return out;
}

const HOME = /\b(home|landing|main|front|start|first)\b/i;
const STOP = new Set(['page', 'screen', 'the', 'on', 'of', 'our', 'section', 'view', 'site', 'website', 'a']);
const tokens = (v) => plain(v).split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 1 && !STOP.has(w));
const near = (a, b) => a === b || (a.length > 3 && b.length > 3 && (a.startsWith(b.slice(0, -1)) || b.startsWith(a.slice(0, -1))));

// Which page do they mean? By the address in view, then by name, then by its own headings.
export function pageFor(project, place = {}) {
  const { routes } = project;
  if (!routes.length) return { pages: [], sure: false };
  if (routes.length === 1) return { pages: routes, sure: true };
  const addr = String(place.address || '').trim();
  if (addr) {
    const p = '/' + addr.replace(/^[a-z]+:\/\//i, '').replace(/^[^/]*/, '').replace(/[?#].*$/, '').replace(/^\/+|\/+$/g, '');
    const hit = routes.find((r) => r.route === p) || routes.find((r) => /[[:$*]/.test(r.route) && new RegExp('^' + r.route.replace(/[.+?^${}()|\\]/g, '\\$&').replace(/\/(\[\.\.\.[^\]]+\]|\*)/g, '/.+').replace(/\/(\[[^\]]+\]|:\w+)/g, '/[^/]+') + '$').test(p));
    if (hit) return { pages: [hit], sure: true };
  }
  const want = tokens(place.page || '');
  if (!want.length && !HOME.test(place.page || '')) return { pages: [], sure: false };
  const scored = routes.map((r) => {
    const segs = tokens(r.route.replace(/[/[\]:_-]+/g, ' '));
    let s = 0;
    for (const w of want) if (segs.some((g) => near(g, w))) s += 3;
    if (r.route === '/' && HOME.test(place.page)) s += 4;
    const page = project.files.get(r.start[0]);
    const heads = [...page.text.matchAll(/<(?:h1|h2|title)\b[^>]*>\s*([^<{]+)|\btitle:\s*['"`]([^'"`]+)/gi)].map((m) => m[1] || m[2]).join(' ');
    const ht = tokens(heads);
    for (const w of want) if (ht.some((g) => near(g, w))) s += 2;
    if (want.some((w) => near(w, tokens(path.posix.basename(r.start[0]).replace(/\.\w+$/, ''))[0] || ''))) s += 1;
    return { r, s: s - r.route.split('/').length * 0.1 };
  }).filter((x) => x.s > 0.9).sort((a, b) => b.s - a.s);
  if (!scored.length) return { pages: [], sure: false };
  const top = scored.filter((x) => x.s > scored[0].s - 0.8);
  return { pages: top.map((x) => x.r), sure: top.length === 1 };
}

const PARTS = [
  [/\b(button|cta|btn)\b/i, /<(button|Button|\w*Button|\w*Btn)\b|role=["']button|\bbtn\b|type=["']submit/],
  [/\b(headline|heading|title|h1)\b/i, /<(h1|h2|h3|\w*Heading|\w*Title)\b|\b(headline|heading|title)\b/i],
  [/\b(link)\b/i, /<(a|Link|NavLink)\b/],
  [/\b(footer|bottom of the page)\b/i, /<(footer|Footer)\b/],
  [/\b(header|nav|navbar|menu|top bar)\b/i, /<(header|nav|Header|Nav\w*|Menu\w*)\b/],
  [/\b(image|picture|photo|logo|banner|hero)\b/i, /<(img|Image|picture|svg|Logo|\w*Hero\w*|\w*Banner\w*)\b|\bhero\b|\bbanner\b/],
  [/\b(form|input|field|box|search)\b/i, /<(form|input|textarea|select|Input|\w*Form|\w*Field|\w*Search\w*)\b/],
  [/\b(price|cost|plan)\b/i, /\bprice\b|[₹$€£]\s?\d/i],
];

function hits(file, wanted) {
  const out = [];
  const want = plain(wanted);
  if (want.length < 2) return out;
  const all = (file.plain = file.plain || file.lines.map((l) => plain(l)));
  // Text that wraps over lines.
  const wraps = want.length > 14 && plain(file.lines.join(' ')).includes(want);
  for (let i = 0; i < all.length; i++) {
    if (all[i].includes(want)) { out.push(i); continue; }
    if (wraps && all[i] && plain(file.lines.slice(i, i + 4).join(' ')).includes(want) && !plain(file.lines.slice(i + 1, i + 5).join(' ')).includes(want)) out.push(i);
  }
  return out;
}

// place: { page, part, visible: [texts on screen], address }
export function candidates(project, item) {
  const place = item.place || {};
  const { pages, sure } = pageFor(project, place);
  const inPage = new Set(pages.flatMap((p) => [...p.files]));
  const own = new Set(pages.map((p) => p.start[0]));
  const part = String(place.part || '');
  const wantPart = PARTS.filter(([re]) => re.test(part));
  const visible = [...new Set([...(place.visible || []), ...(item.earlier || []).map((e) => e.value)].filter(Boolean).map(String))].slice(0, 8);
  const region = /footer/i.test(part) ? 'footer' : /\b(header|nav|navbar|top bar)\b/i.test(part) ? 'header|nav' : null;
  const list_ = [];
  const partWords = tokens(part).filter((w) => !/^(button|cta|btn|text|colou?r|big|small|top|bottom|left|right|blue|green|red)$/.test(w));

  const anywhere = project.anywhere || (project.anywhere = new Set(project.routes.flatMap((r) => [...r.files])));
  for (const file of project.files.values()) {
    if (file.test || file.kind === 'style') continue;
    const reachable = inPage.has(file.name);
    // Data files are often read in ways no import shows. They count as neither here nor there.
    const known = anywhere.has(file.name);
    const found = new Map(); // line number → what speaks for it
    const note = (i, add, why) => {
      const k = [i, i - 1, i - 2, i + 1, i + 2].find((x) => found.has(x));
      const c = k !== undefined ? found.get(k) : { file: file.name, line: i, text: file.lines[i].trim().slice(0, 200), score: 0, why: [] };
      if (k === undefined) found.set(i, c);
      if (!c.why.includes(why)) { c.score += add; c.why.push(why); }
    };
    for (const v of visible) for (const i of hits(file, v)) note(i, 5, `shows “${v}”`);
    if (!visible.length && (reachable || !pages.length)) for (const [, re] of wantPart) file.lines.forEach((l, i) => { if (re.test(l)) note(i, 2, 'is that kind of element'); });
    // The same words on a hundred lines say little, so a file gives its first forty.
    for (const [line, c] of [...found].slice(0, 40)) {
      const k = { line };
      list_.push(c);
      const around = file.lines.slice(Math.max(0, k.line - 4), k.line + 3).join('\n');
      if (visible.length && wantPart.some(([, re]) => re.test(around))) { c.score += 2; c.why.push('is that kind of element'); }
      if (pages.length) { if (reachable) { c.score += 4; c.why.push('is on that page'); } else if (known) c.score -= 4; else { const used = file.kind === 'text' ? usedBy(project, { file: file.name, line: k.line + 1 }) : []; if (used.some((u) => inPage.has(u.file))) { c.score += 4; c.why.push('is on that page'); } } }
      if (own.has(file.name)) c.score += 1;
      if (region) { const before = file.lines.slice(0, k.line + 1).join('\n').toLowerCase(); const open = new RegExp(`<(${region})\\b`).test(before) && !new RegExp(`</(${region})>`).test(before.slice(before.search(new RegExp(`<(${region})\\b`)))); if (open || new RegExp(region, 'i').test(path.posix.basename(file.name))) { c.score += 3; c.why.push('sits in that part'); } }
      const label = tokens(file.name.replace(/[/._-]|(?=[A-Z])/g, ' ') + ' ' + around.replace(/[^\w ]/g, ' '));
      const more = partWords.filter((w) => label.some((x) => near(x, w))).length;
      if (more) { c.score += Math.min(2, more); c.why.push('matches the description'); }
    }
  }
  const list = list_.filter((c) => c.score > 2).sort((a, b) => b.score - a.score).slice(0, 8).map((c) => { const at = { ...c, line: c.line + 1 }; const used = usedBy(project, at); return { ...at, shows_on: [...new Set([c.file, ...used.map((u) => u.file)].flatMap((f) => showsOn(project, f)))], used, styles: [at, ...used].flatMap((x) => stylesFor(project, x)).slice(0, 8) }; });
  const close = list.filter((c) => c.score > (list[0] ? list[0].score : 0) - 2);
  return { pages: pages.map((p) => p.route), pageSure: sure, list, sure: list.length > 0 && close.length === 1 && list[0].score >= 5, close };
}

export const showsOn = (project, file) => project.routes.filter((r) => r.files.has(file)).map((r) => r.route);

// Text often lives in a data or translation file. This finds the elements that show it.
function usedBy(project, c) {
  const file = project.files.get(c.file);
  const key = /^\s*["']?([A-Za-z_][\w.-]*)["']?\s*:/.exec(file.lines[c.line - 1]);
  if (!key || (file.kind !== 'text' && !/^(const|export|module)/m.test(file.text))) return [];
  const re = new RegExp(`(?:[.[]['"\`]?|{{\\s*|['"\`.])${key[1].replace(/[.\-]/g, '\\$&')}(?:['"\`\\])}\\s,;]|$)`);
  const memo = (project.used = project.used || new Map());
  const id = `${file.kind === 'text' ? '' : c.file}\0${key[1]}`; // a data file is never one of the readers
  if (memo.has(id)) return memo.get(id);
  const out = [];
  memo.set(id, out);
  for (const f of project.files.values()) { if (out.length >= 6) break; if (f.kind !== 'code' || f.test || f === file || !f.text.includes(key[1])) continue; f.lines.forEach((l, i) => { if (out.length < 6 && re.test(l) && /[<{(]/.test(l) && !/^\s*(import|export (const|function))\b/.test(l)) out.push({ file: f.name, line: i + 1, text: l.trim().slice(0, 200) }); }); }
  return out;
}

// The style rules behind an element, for changes of colour, size and spacing.
function stylesFor(project, c) {
  const file = project.files.get(c.file);
  const around = file.lines.slice(Math.max(0, c.line - 3), c.line + 3).join('\n');
  const names = new Set([...around.matchAll(/class(?:Name)?=(?:["'`]([^"'`]+)|\{styles\.(\w+)|\{`([^`]+))/g)].flatMap((m) => (m[1] || m[2] || m[3]).split(/\s+/)).filter((n) => /^[a-z][\w-]{2,}$/i.test(n)));
  const out = [];
  for (const s of project.files.values()) {
    const css = s.kind === 'style' || /<style/i.test(s.text);
    if (!css) continue;
    s.lines.forEach((l, i) => { for (const n of names) if (new RegExp(`\\.${n.replace(/[-]/g, '\\-')}(?![\\w-])[^;]*\\{?`).test(l) && out.length < 6) out.push({ file: s.name, line: i + 1, text: l.trim().slice(0, 160) }); });
  }
  return out;
}

// A short description of the site, so the AI starts knowing its way around.
export function map(project, max = 9000) {
  const rows = project.routes.slice(0, 120).map((r) => {
    const page = project.files.get(r.start[0]);
    const head = (/<h1\b[^>]*>\s*([^<{]+)/i.exec(page.text) || [])[1];
    return `${r.route}  ${r.start[0]}${head ? `  “${head.trim().slice(0, 60)}”` : ''}`;
  });
  const parts = [...project.files.values()].filter((f) => f.kind === 'code' && !f.test && !project.routes.some((r) => r.start[0] === f.name)).map((f) => { const on = showsOn(project, f.name); return `${f.name}${on.length ? `  on ${on.length > 4 ? on.length + ' pages' : on.join(' ')}` : ''}`; });
  const styles = [...project.files.values()].filter((f) => f.kind === 'style').map((f) => f.name);
  const s = `Pages:\n${rows.join('\n')}\n\nOther source files:\n${parts.join('\n')}\n\nStyles:\n${styles.join('\n')}`;
  return s.length > max ? s.slice(0, max) + '\n…' : s;
}

// Checks a place the AI named: the file is in the project and the line is really in it.
// A file the search leaves out, such as a database script. The project has to hold it.
function other(project, name) {
  if (!project.all || !project.all.has(name) || /(^|\/)\.env/.test(name)) return null;
  try { const at = path.join(project.root, name); const st = fs.lstatSync(at); if (!st.isFile() || st.size > 400000) return null; return { name, lines: fs.readFileSync(at, 'utf8').split('\n') }; } catch { return null; }
}
export function confirm(project, p) {
  const name = String((p && p.file) || '').replace(/\\/g, '/').replace(/^\.\//, '');
  const file = project.files.get(name) || [...project.files.values()].find((f) => name.endsWith('/' + f.name)) || other(project, name);
  if (!file) return null;
  const want = plain(p.line_text);
  if (!want) return null;
  let at = file.lines.findIndex((l) => l.trim() === String(p.line_text).trim());
  if (at < 0) at = file.lines.findIndex((l) => plain(l).includes(want) || (plain(l).length > 6 && want.includes(plain(l))));
  if (at < 0) return null;
  return { file: file.name, line: at + 1, text: file.lines[at].trim().slice(0, 240), around: file.lines.slice(Math.max(0, at - 2), at + 3).map((l) => l.slice(0, 200)), what: String(p.what || '').slice(0, 160), shows_on: showsOn(project, file.name) };
}
