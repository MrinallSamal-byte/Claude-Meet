import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanEnv, find, run, target } from './proc.mjs';

// No hooks, no signing prompts: nothing of the project's runs as a side effect of Git.
const GIT = ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', '-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false'];
export async function git(dir, args, opts = {}) {
  const r = await run(find('git') || 'git', [...GIT, ...args], { cwd: dir, timeout: 120000, env: cleanEnv({ GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }), ...opts });
  if (r.code !== 0 && !opts.soft) throw new Error(`git ${args.find((a) => !/^-|=/.test(a))}: ${(r.err || r.out).trim().slice(0, 300)}`);
  return opts.soft ? r : r.out.replace(/\n$/, '');
}

const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const json = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };

// Works out how this project tests itself. A .meet-teammate.json file can say it instead.
export function checksFor(dir) {
  const own = json(path.join(dir, '.meet-teammate.json'));
  if (own && Array.isArray(own.checks)) return own.checks.filter((c) => typeof c === 'string' && c.trim()).map((c) => ({ name: c, cmd: c.trim() }));
  const pkg = json(path.join(dir, 'package.json'));
  if (pkg) {
    const s = pkg.scripts || {};
    const pm = fs.existsSync(path.join(dir, 'pnpm-lock.yaml')) ? 'pnpm' : fs.existsSync(path.join(dir, 'yarn.lock')) ? 'yarn' : fs.existsSync(path.join(dir, 'bun.lockb')) || fs.existsSync(path.join(dir, 'bun.lock')) ? 'bun' : 'npm';
    const out = [];
    for (const name of ['typecheck', 'type-check', 'lint', 'test', 'build']) if (s[name] && !/no test specified/.test(s[name])) out.push({ name, cmd: `${pm} run ${name}` });
    return out;
  }
  if (fs.existsSync(path.join(dir, 'Cargo.toml'))) return [{ name: 'test', cmd: 'cargo test' }];
  if (fs.existsSync(path.join(dir, 'go.mod'))) return [{ name: 'build', cmd: 'go build ./...' }, { name: 'test', cmd: 'go test ./...' }];
  if (['pytest.ini', 'pyproject.toml', 'setup.cfg', 'tox.ini'].some((f) => /pytest/.test(read(path.join(dir, f)) || ''))) return [{ name: 'test', cmd: process.platform === 'win32' ? 'python -m pytest -q' : 'python3 -m pytest -q' }];
  return [];
}

export async function inspect(dir) {
  dir = path.resolve(dir);
  if (!fs.existsSync(dir)) return { ok: false, why: 'This folder doesn’t exist.' };
  if (!find('git')) return { ok: false, why: 'Git isn’t installed on this computer.' };
  const top = await git(dir, ['rev-parse', '--show-toplevel'], { soft: true });
  if (top.code !== 0) return { ok: false, why: 'This folder isn’t a Git project. Run “git init” in it and commit once.' };
  const root = top.out.trim();
  const head = await git(root, ['rev-parse', 'HEAD'], { soft: true });
  if (head.code !== 0) return { ok: false, why: 'This project has no commits yet. Commit once, then try again.' };
  const who = [(await git(root, ['config', 'user.name'], { soft: true })).out.trim(), (await git(root, ['config', 'user.email'], { soft: true })).out.trim()];
  if (!who[0] || !who[1]) return { ok: false, why: 'Git doesn’t know your name yet. Set user.name and user.email, so the commits carry your name.' };
  return {
    ok: true, root, name: path.basename(root), head: head.out.trim(),
    branch: (await git(root, ['branch', '--show-current'])).trim() || 'detached',
    unsaved: (await git(root, ['status', '--porcelain'])).split('\n').filter(Boolean).length,
    checks: checksFor(root),
    guide: ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', 'CONTRIBUTING.md'].find((f) => fs.existsSync(path.join(root, f))) || null,
    who: who[0],
  };
}

// A line such as "npm run test" is split into words and started without a shell, so nothing
// inside it can do more than it says.
export async function runCheck(dir, cmd, { signal, timeout = 900000 } = {}) {
  const parts = cmd.match(/"[^"]*"|\S+/g).map((p) => p.replace(/^"|"$/g, ''));
  let file = find(parts[0]) || parts[0];
  let pre = [];
  if (/\.(cmd|bat)$/i.test(file)) {
    const npm = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (/npm\.cmd$/i.test(file) && !/pnpm\.cmd$/i.test(file) && fs.existsSync(npm)) { file = process.execPath; pre = [npm]; } else { const at = target(file); file = at.file; pre = at.args; }
  }
  const t0 = Date.now();
  const r = await run(file, [...pre, ...parts.slice(1)], { cwd: dir, timeout, signal, group: true, env: cleanEnv({ CI: '1', FORCE_COLOR: '0', NO_COLOR: '1', NEXT_TELEMETRY_DISABLED: '1' }) });
  const text = (r.out + '\n' + r.err).replace(/\u001b\[[0-9;]*m/g, '').trim();
  return { ok: r.code === 0 && !r.why, why: r.why, seconds: Math.round((Date.now() - t0) / 1000), tail: text.length > 6000 ? '…' + text.slice(-6000) : text };
}

// A separate copy of the project, so the person's own folder is never touched.
export async function openCopy(root, at, branch, from) {
  fs.mkdirSync(path.dirname(at), { recursive: true });
  await git(root, ['worktree', 'prune']);
  const exists = branch && (await git(root, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + branch], { soft: true })).code === 0;
  await git(root, !branch ? ['worktree', 'add', '--force', '--detach', at, from] : exists ? ['worktree', 'add', '--force', at, branch] : ['worktree', 'add', '-b', branch, at, from]);
  lend(root, at);
}
// Installed packages aren't in Git. Copy them, so a change can't reach the originals.
export function lend(root, at) {
  for (const rel of packages(root)) {
    const to = path.join(at, rel);
    if (fs.existsSync(path.join(root, rel)) && !fs.existsSync(to) && fs.existsSync(path.dirname(to))) fs.cpSync(path.join(root, rel), to, { recursive: true, verbatimSymlinks: true, mode: fs.constants.COPYFILE_FICLONE });
  }
}
function packages(root) {
  const out = ['node_modules'];
  for (const group of ['packages', 'apps']) { try { for (const d of fs.readdirSync(path.join(root, group))) out.push(path.join(group, d, 'node_modules')); } catch {} }
  return out;
}
export async function closeCopy(root, at) {
  await git(root, ['worktree', 'remove', '--force', at], { soft: true });
  fs.rmSync(at, { recursive: true, force: true });
  await git(root, ['worktree', 'prune'], { soft: true });
}

// Copied packages must never be committed or swept away, even if the project forgot to
// ignore them.
function ignoring() {
  const f = path.join(os.tmpdir(), 'teammate-ignore-' + process.pid);
  if (!fs.existsSync(f)) fs.writeFileSync(f, 'node_modules\n.DS_Store\nThumbs.db\n');
  return ['-c', 'core.excludesFile=' + f];
}
export const tidy = (dir) => git(dir, [...ignoring(), 'clean', '-fdq']);

export async function changed(dir) {
  await git(dir, [...ignoring(), 'add', '-A']);
  const names = await git(dir, ['diff', '--cached', '--name-status', '--no-renames', '-z']);
  const parts = names.split('\0').filter(Boolean);
  const out = [];
  for (let i = 0; i < parts.length; i += 2) out.push({ how: parts[i], file: parts[i + 1] });
  return out;
}

export const addedLines = (diff) => {
  const out = [];
  let file = '';
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ ')) file = l.slice(4).replace(/^b\//, '');
    else if (l.startsWith('+')) out.push({ file, text: l.slice(1) });
  }
  return out;
};
export const removedLines = (diff) => {
  const out = [];
  let file = '';
  for (const l of diff.split('\n')) {
    if (l.startsWith('--- ')) file = l.slice(4).replace(/^a\//, '');
    else if (l.startsWith('-')) out.push({ file, text: l.slice(1) });
  }
  return out;
};

const isTest = (f) => /(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\.\w+$|_test\.\w+$|(^|\/)test_\w+\.py$/i.test(f);

// Files and edits a meeting may never cause without the person looking.
export async function guard(dir) {
  const files = await changed(dir);
  const why = [];
  for (const { how, file } of files) {
    if (/(^|\/)(\.git|\.husky|\.github|\.gitlab-ci\.yml|\.circleci|\.vscode|\.idea|\.claude|\.gemini|\.mcp\.json|\.npmrc|\.yarnrc.*|\.envrc)(\/|$)/i.test(file) || /(^|\/)(CLAUDE|AGENTS|GEMINI)\.md$/i.test(file)) why.push(`It touched ${file}, which controls tools or automation.`);
    else if (/(^|\/)\.env(\.|$)/.test(file)) why.push(`It touched ${file}, a private settings file.`);
    else if (/(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|go\.sum)$/.test(file)) why.push(`It touched ${file}, so packages would change.`);
    else if (/(^|\/)(\.meet-teammate\.json|Makefile|Dockerfile.*|docker-compose.*)$/i.test(file)) why.push(`It touched ${file}, which decides what runs.`);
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
  return { files, diff, why };
}
