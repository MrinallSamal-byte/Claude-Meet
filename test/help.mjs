// Shared by the tests of the whole path: real Git, real builds and tests, and stand-ins for
// the two AI programs.
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

export const here = path.dirname(fileURLToPath(import.meta.url));
export const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-work-'));
process.env.MEET_TEAMMATE_HOME = path.join(root, 'app');
process.env.MEET_TEAMMATE_CLAUDE = path.join(here, 'fake', 'claude.mjs');
process.env.MEET_TEAMMATE_AGY = path.join(here, 'fake', 'agy.mjs');
process.env.MEET_TEAMMATE_FAKE = path.join(here, 'fake', 'scenario.mjs');
process.env.ANTHROPIC_API_KEY = 'must-not-be-passed-on';
process.env.GITHUB_TOKEN = 'must-not-be-passed-on';
export const W = await import('../app/lib/work.mjs');
export const { review, summary, html, teamText } = await import('../app/lib/report.mjs');
export const { available, choose, ENGINES } = await import('../app/lib/engines.mjs');
test.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

let count = 0;
export function project(change = () => {}) {
  const dir = path.join(root, 'project ' + ++count); // a space in the path, as people have
  fs.cpSync(path.join(here, '../app/samples/bakery'), dir, { recursive: true });
  fs.renameSync(path.join(dir, 'gitignore.txt'), path.join(dir, '.gitignore'));
  change(dir);
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('init', '-q', '-b', 'main'); git('config', 'user.name', 'Jay'); git('config', 'user.email', 'jay@example.com'); git('config', 'core.autocrlf', 'false');
  git('add', '-A'); git('commit', '-qm', 'start');
  return { dir, git };
}
export function setUp(which, change = () => {}) {
  process.env.MEET_TEAMMATE_FAKE_CASE = which;
  process.env.MEET_TEAMMATE_FAKE_DIR = fs.mkdtempSync(path.join(root, 'calls-'));
  const raw = JSON.parse(fs.readFileSync(path.join(here, '../app/samples/bakery.meeting.json'), 'utf8'));
  raw.id = 'case-' + count + '-' + (which || 'good');
  change(raw);
  const f = path.join(root, raw.id + '.meeting.json');
  fs.writeFileSync(f, JSON.stringify(raw));
  return W.Meeting.open(f);
}
export const calls = () => JSON.parse(fs.readFileSync(path.join(process.env.MEET_TEAMMATE_FAKE_DIR, 'calls.json'), 'utf8'));
export const both = { sort: 'claude', check: 'antigravity', build: 'claude', audit: 'antigravity' };
export async function all(which, change, use = both) {
  const p = project(change);
  const m = setUp(which);
  await W.sort(m, { use });
  await W.build(m, p.dir, { use });
  await W.audit(m, { use });
  return { ...p, m, run: m.run, rows: review(m), sum: summary(m) };
}
export const state = (run, id) => run.items[id].state;
export const untouched = (r) => { assert.equal(r.git('rev-parse', 'main'), r.run.base); assert.equal(r.git('branch', '--show-current'), 'main'); assert.equal(r.git('worktree', 'list').split('\n').length, 1); };
