import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanEnv, find, run, target } from './proc.mjs';

// No hooks, no signing prompts: nothing of the project's runs as a side effect of Git.
const GIT = ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', '-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', '-c', 'merge.autoStash=false', '-c', 'rebase.autoStash=false'];
export async function git(dir, args, opts = {}) {
  const r = await run(find('git') || 'git', [...GIT, ...args], { cwd: dir, timeout: 120000, env: cleanEnv({ GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }), ...opts });
  if (r.code !== 0 && !opts.soft) throw new Error(`git ${args.find((a) => !/^-|=/.test(a))}: ${(r.err || r.out).trim().slice(0, 300)}`);
  return opts.soft ? r : r.out.replace(/\n$/, '');
}

const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const json = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };

const have = (dir, f) => fs.existsSync(path.join(dir, f));
// Works out how this project tests itself. A .meet-teammate.json file can say it instead.
// folder is where installed things are, when dir is only a copy.
function own(dir, folder) {
  const pkg = json(path.join(dir, 'package.json'));
  if (pkg) {
    const s = pkg.scripts || {};
    const up = [dir, path.dirname(dir), path.dirname(path.dirname(dir))];
    const pm = up.some((d) => have(d, 'pnpm-lock.yaml')) ? 'pnpm' : up.some((d) => have(d, 'yarn.lock')) ? 'yarn' : up.some((d) => have(d, 'bun.lockb') || have(d, 'bun.lock')) ? 'bun' : 'npm';
    const out = [];
    for (const name of ['typecheck', 'type-check', 'lint', 'test', 'build']) if (s[name] && !/no test specified/.test(s[name])) out.push({ name, cmd: `${pm} run ${name}` });
    return out;
  }
  if (have(dir, 'Cargo.toml')) return [{ name: 'test', cmd: 'cargo test' }];
  if (have(dir, 'go.mod')) return [{ name: 'build', cmd: 'go build ./...' }, { name: 'test', cmd: 'go test ./...' }];
  if (['pytest.ini', 'pyproject.toml', 'setup.cfg', 'tox.ini', 'requirements.txt', 'requirements-dev.txt'].some((f) => /pytest/.test(read(path.join(dir, f)) || ''))) {
    // The project's own Python knows its packages. The computer's usually doesn't.
    const py = [folder, path.dirname(folder)].flatMap((d) => ['.venv', 'venv', 'env'].map((v) => path.join(d, v, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'))).find((f) => fs.existsSync(f));
    return [{ name: 'test', cmd: `${py ? `"${py}"` : process.platform === 'win32' ? 'python' : 'python3'} -m pytest -q` }];
  }
  return null;
}
export function checksFor(dir, folder = dir, sub = '') {
  const said = json(path.join(dir, '.meet-teammate.json'));
  if (said && Array.isArray(said.checks)) return said.checks.filter((c) => typeof c === 'string' && c.trim()).map((c) => ({ name: c, cmd: c.trim() }));
  const at = (d) => { const l = own(path.join(dir, d), path.join(folder, d)); return l && l.map((c) => (d ? { ...c, name: `${c.name} in ${d}`, dir: d } : c)); };
  if (sub) { const l = at(sub); if (l && l.length) return l; }
  const top = at('');
  if (top && top.length) return top;
  // Nothing at the top: a project made of parts, such as client and server.
  let parts = [];
  try { parts = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !/^\.|^node_modules$/.test(d.name)).map((d) => d.name); } catch {}
  return parts.flatMap((d) => at(d) || []).slice(0, 8);
}

// A Mac without developer tools has a "git" that only offers to install them.
let gitWorks = null;
export async function gitReady() { if (!gitWorks) { const f = find('git'); gitWorks = !!f && (await run(f, ['--version'], { timeout: 15000 })).code === 0; } return gitWorks; }

export async function inspect(dir) {
  dir = path.resolve(String(dir).trim().replace(/^(["'])(.*)\1$/, '$2'));
  if (!fs.existsSync(dir)) return { ok: false, why: 'This folder doesn’t exist.' };
  if (!fs.statSync(dir).isDirectory()) dir = path.dirname(dir);
  if (!(await gitReady())) return { ok: false, why: 'Git isn’t installed on this computer. Get it from git-scm.com, then try again.' };
  const top = await git(dir, ['rev-parse', '--show-toplevel'], { soft: true });
  if (top.code !== 0) return { ok: false, why: /dubious ownership/.test(top.err) ? 'This folder belongs to another user of this computer, so Git doesn’t trust it.' : 'This folder isn’t a Git project. Run “git init” in it and commit once.' };
  const root = path.resolve(top.out.trim());
  const head = await git(root, ['rev-parse', 'HEAD'], { soft: true });
  if (head.code !== 0) return { ok: false, why: 'This project has no commits yet. Commit once, then try again.' };
  const branch = (await git(root, ['branch', '--show-current'])).trim();
  if (!branch) return { ok: false, why: 'This project isn’t on a branch right now. Switch to your main branch, for example with “git switch main”.' };
  if (/^meeting[-/]\d{4}-/.test(branch)) return { ok: false, why: `This folder is on ${branch}, a branch this app made. Switch back to your main branch first, for example with “git switch main”.` };
  const who = [(await git(root, ['config', 'user.name'], { soft: true })).out.trim(), (await git(root, ['config', 'user.email'], { soft: true })).out.trim()];
  if (!who[0] || !who[1]) return { ok: false, why: 'Git doesn’t know your name yet. Set user.name and user.email, so the commits carry your name.' };
  const sub = path.relative(fs.realpathSync(root), fs.realpathSync(dir)).split(path.sep).join('/');
  return {
    ok: true, root, sub, folder: sub ? path.join(root, sub) : root, name: path.basename(root), head: head.out.trim(), branch,
    unsaved: (await git(root, ['status', '--porcelain'])).split('\n').filter(Boolean).length,
    checks: checksFor(root, root, sub),
    guide: ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', 'CONTRIBUTING.md'].find((f) => fs.existsSync(path.join(root, f))) || null,
    who: who[0],
  };
}

// A line such as "npm run test" is split into words and started without a shell, so nothing
// inside it can do more than it says.
export async function runCheck(dir, cmd, { signal, timeout = 900000, at = '' } = {}) {
  const parts = cmd.match(/"[^"]*"|\S+/g).map((p) => p.replace(/^"|"$/g, ''));
  let file = find(parts[0]) || parts[0];
  let pre = [];
  if (/\.(cmd|bat)$/i.test(file)) {
    const npm = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (/npm\.cmd$/i.test(file) && !/pnpm\.cmd$/i.test(file) && fs.existsSync(npm)) { file = process.execPath; pre = [npm]; } else { const at = target(file); file = at.file; pre = at.args; }
  }
  const t0 = Date.now();
  const r = await run(file, [...pre, ...parts.slice(1)], { cwd: at ? path.join(dir, at) : dir, timeout, signal, group: true, env: cleanEnv({ CI: '1', FORCE_COLOR: '0', NO_COLOR: '1', NEXT_TELEMETRY_DISABLED: '1' }) });
  const text = (r.out + '\n' + r.err).replace(/\u001b\[[0-9;]*m/g, '').trim();
  return { ok: r.code === 0 && !r.why, why: r.why, seconds: Math.round((Date.now() - t0) / 1000), tail: text.length > 6000 ? '…' + text.slice(-6000) : text };
}

// Folders of this project where a branch is open: { folder, branch }.
export async function openIn(root, branch) {
  const list = (await git(root, ['worktree', 'list', '--porcelain'], { soft: true })).out.split('\n\n').map((b) => ({ folder: (/^worktree (.*)$/m.exec(b) || [])[1], branch: (/^branch refs\/heads\/(.*)$/m.exec(b) || [])[1] }));
  return list.filter((w) => w.folder && w.branch === branch && fs.existsSync(w.folder));
}

// A separate copy of the project, so the person's own folder is never touched.
export async function openCopy(root, at, branch, from) {
  fs.mkdirSync(path.dirname(at), { recursive: true });
  const exists = branch && (await git(root, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + branch], { soft: true })).code === 0;
  if (exists) {
    const busy = (await openIn(root, branch)).find((w) => path.resolve(w.folder) !== path.resolve(at));
    if (busy) throw Object.assign(new Error(`The branch ${branch} is open in ${busy.folder}. Switch that folder back to your main branch first, for example with “git switch main”, then try again.`), { kind: 'open' });
  }
  await git(root, !branch ? ['worktree', 'add', '-f', '-f', '--detach', at, from] : exists ? ['worktree', 'add', '-f', '-f', at, branch] : ['worktree', 'add', '-f', '-f', '-b', branch, at, from]);
  await lend(root, at);
}
// Installed packages aren't in Git. Copy them, so a change can't reach the originals.
export async function lend(root, at, again = false) {
  const dirs = (await git(root, ['ls-files', '-z', '--', 'package.json', '*/package.json'], { soft: true })).out.split('\0').filter((f) => f && !/(^|\/)node_modules\//.test(f)).map((f) => path.posix.dirname(f)).slice(0, 200);
  for (const rel of [...new Set(['.', ...dirs])].map((d) => path.join(d, 'node_modules'))) {
    const to = path.join(at, rel);
    if (again) fs.rmSync(to, { recursive: true, force: true });
    if (fs.existsSync(path.join(root, rel)) && !fs.existsSync(to) && fs.existsSync(path.dirname(to))) fs.cpSync(path.join(root, rel), to, { recursive: true, verbatimSymlinks: true, mode: fs.constants.COPYFILE_FICLONE });
  }
}
export async function closeCopy(root, at) {
  // Only this copy is forgotten. Others may be on a drive that isn't plugged in.
  await git(root, ['worktree', 'remove', '-f', '-f', at], { soft: true });
  fs.rmSync(at, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
}

// Copied packages must never be committed or swept away, even if the project forgot to
// ignore them.
function ignoring() {
  const f = path.join(os.tmpdir(), 'teammate-ignore-' + process.pid);
  if (!fs.existsSync(f)) fs.writeFileSync(f, 'node_modules\n.DS_Store\nThumbs.db\n');
  return ['-c', 'core.excludesFile=' + f];
}
export async function tidy(dir) {
  await git(dir, [...ignoring(), 'clean', '-fdq']);
  // Ignored files too, or something written there would quietly be part of the next run.
  const left = (await git(dir, ['ls-files', '-z', '-o', '-i', '--exclude-standard', '--directory'], { soft: true })).out.split('\0').filter((f) => f && !/(^|\/)node_modules(\/|$)/.test(f));
  for (const f of left) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
}
// Did somebody change an installed package? Those aren't in Git, so nothing else would show it,
// and tests would pass here that fail everywhere else. Only what's newer than "since" counts.
export function packagesTouched(root, since) {
  const seen = [];
  const look = (d, name, depth) => {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (seen.length > 3) return;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (depth === 0 && e.name.startsWith('.')) continue; if (depth < 12) look(p, name && !name.startsWith('@') ? name : name ? `${name}/${e.name}` : e.name, depth + 1); } else if (e.isFile()) { let t = 0; try { t = fs.lstatSync(p).mtimeMs; } catch {} if (t > since && !seen.includes(name)) seen.push(name); }
    }
  };
  const find = (d, depth) => { let list = []; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of list) if (e.isDirectory()) { if (e.name === 'node_modules') look(path.join(d, e.name), '', 0); else if (depth < 4 && !e.name.startsWith('.')) find(path.join(d, e.name), depth + 1); } };
  find(root, 0);
  return seen.filter(Boolean);
}
// The copy's own link to the project. An edit there could make Git run something.
export function seal(dir) {
  const f = path.join(dir, '.git');
  const was = read(f);
  return () => { let same = false; try { same = fs.lstatSync(f).isFile() && read(f) === was; } catch {} if (!same) { fs.rmSync(f, { recursive: true, force: true }); fs.writeFileSync(f, was); } return same; };
}

export async function changed(dir) {
  await git(dir, [...ignoring(), 'add', '-A']);
  const names = await git(dir, ['diff', '--cached', '--name-status', '--no-renames', '-z']);
  const parts = names.split('\0').filter(Boolean);
  const out = [];
  for (let i = 0; i < parts.length; i += 2) out.push({ how: parts[i], file: parts[i + 1] });
  return out;
}

// A changed line may itself begin with two dashes, so only the top of a file's part names it.
export const addedLines = (diff) => {
  const out = [];
  let top = true;
  let file = '';
  for (const l of diff.split('\n')) {
    if (l.startsWith('diff --git ')) top = true;
    else if (l.startsWith('@@')) top = false;
    else if (top && l.startsWith('+++ ')) file = l.slice(4).replace(/^b\//, '').replace(/\t$/, '');
    else if (!top && l.startsWith('+')) out.push({ file, text: l.slice(1) });
  }
  return out;
};
export const removedLines = (diff) => {
  const out = [];
  let top = true;
  let file = '';
  for (const l of diff.split('\n')) {
    if (l.startsWith('diff --git ')) top = true;
    else if (l.startsWith('@@')) top = false;
    else if (top && l.startsWith('--- ')) file = l.slice(4).replace(/^a\//, '').replace(/\t$/, '');
    else if (!top && l.startsWith('-')) out.push({ file, text: l.slice(1) });
  }
  return out;
};

const isTest = (f) => /(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\.\w+$|_test\.\w+$|(^|\/)test_\w+\.py$/i.test(f);

// Files and edits a meeting may never cause without the person looking.
const TOOLS = /(^|\/)(?:\.githooks|\.cursor)\/|(^|\/)(?:migrations?|migrate)\/.*\.(?:sql|js|ts|py|rb)$|(^|\/)(Procfile|vercel\.json|netlify\.toml|render\.yaml|fly\.toml|firebase\.json|\.gitattributes|\.gitmodules|\.pre-commit-config\.yaml|lefthook\.ya?ml|Jenkinsfile|(azure|bitbucket)-pipelines\.yml|\.eslintrc[^/]*|\.babelrc[^/]*|\.cursorrules|conftest\.py|setup\.py|manage\.py|requirements[\w.-]*\.txt|pyproject\.toml|setup\.cfg|Pipfile|Cargo\.toml|build\.rs|go\.mod|Gemfile|composer\.json|\.travis\.yml|wrangler\.(?:toml|jsonc?)|app\.ya?ml|tsconfig[\w.-]*\.json|(gulp|grunt|rake)file[^/]*|(?!tailwind)[\w-]+\.config\.[cm]?[jt]s)$/i;
// "why" holds for good. "ask" lists files that run as part of the project's tools: the
// person may allow those.
export async function guard(dir) {
  const files = await changed(dir);
  const why = [];
  const ask = [];
  const scripts = files.length ? (await git(dir, ['ls-files', '-z', '--', 'package.json', '*/package.json'], { soft: true })).out.split('\0').filter(Boolean).slice(0, 60).map((f) => { try { return Object.values(JSON.parse(read(path.join(dir, f))).scripts || {}).join(' '); } catch { return ''; } }).join(' ') : '';
  for (const { how, file } of files) {
    if (/(^|\/)(\.git|\.husky|\.github|\.gitlab-ci\.yml|\.circleci|\.vscode|\.idea|\.claude|\.gemini|\.mcp\.json|\.npmrc|\.yarnrc.*|\.envrc)(\/|$)/i.test(file) || /(^|\/)(CLAUDE|AGENTS|GEMINI)\.md$/i.test(file)) why.push(`It touched ${file}, which controls tools or automation.`);
    else if (/(^|\/)\.env(\.|$)/.test(file)) why.push(`It touched ${file}, a private settings file.`);
    else if (/(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|go\.sum)$/.test(file)) why.push(`It touched ${file}, so packages would change.`);
    else if (/(^|\/)(\.meet-teammate\.json|Makefile|Dockerfile.*|docker-compose.*)$/i.test(file)) why.push(`It touched ${file}, which decides what runs.`);
    if (TOOLS.test(file) || (/\.([cm]?js|ts|sh|py)$/.test(file) && !isTest(file) && scripts.split(/[\s;&|]+/).some((w) => w && path.posix.basename(w) === path.posix.basename(file)))) ask.push(file);
    if (how === 'D' && isTest(file)) why.push(`It deleted the test ${file}.`);
    if (/(^|\/)package\.json$/.test(file)) {
      const was = (await git(dir, ['show', 'HEAD:' + file], { soft: true })).out;
      let a = {}; let b = {};
      try { a = JSON.parse(was || '{}'); b = JSON.parse(read(path.join(dir, file)) || '{}'); } catch { why.push(`${file} can’t be read any more.`); }
      const part = (o) => JSON.stringify([o.scripts, o.dependencies, o.devDependencies, o.optionalDependencies, o.peerDependencies, o.bin, o.workspaces, o.overrides, o.packageManager]);
      if (part(a) !== part(b)) why.push(`It changed scripts or packages in ${file}. Do that part yourself.`);
    }
    try { if (how !== 'D' && fs.lstatSync(path.join(dir, file)).isSymbolicLink()) why.push(`It added a link, ${file}, to another place.`); } catch {}
  }
  const diff = await git(dir, ['diff', '--cached', '--no-color', '--no-ext-diff', '--no-renames']);
  for (const l of addedLines(diff)) if (isTest(l.file) && /\b(it|test|describe)\.(skip|todo|only)\b|\bx(it|describe)\(|@(?:pytest\.mark\.skip|unittest\.skip)|t\.Skip\(|#\[ignore\]/.test(l.text)) { why.push(`It switched off a test in ${l.file}.`); break; }
  // Tests that disappeared inside a file.
  const TEST = /(?:\b(?:it|test)|^\s*t)(?:\.\w+)?\s*\(|\bdef\s+test_|\bfunc\s+Test\w|#\[(?:tokio::)?test\]|@Test\b/;
  const n = (lines) => { const c = new Map(); for (const l of lines) if (isTest(l.file) && TEST.test(l.text)) c.set(l.file, (c.get(l.file) || 0) + 1); return c; };
  const plus = n(addedLines(diff));
  for (const [file, gone] of n(removedLines(diff))) if (gone > (plus.get(file) || 0) && !files.some((f) => f.file === file && f.how === 'D')) why.push(`It took ${gone - (plus.get(file) || 0) === 1 ? 'a test' : 'tests'} out of ${file}.`);
  return { files, diff, why, ask };
}
