// Takes a checked branch into main, or undoes that. Plain code only: no AI takes part, and it
// runs only on the person's own command. It uses the Git sign-in, the hooks and the branch
// rules that are already there, never forces anything and never settles a conflict by itself.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { EngineError } from './engines.mjs';
import { cleanEnv, find, run as start } from './proc.mjs';
import { checksFor, closeCopy, git, lend, openIn, runCheck, tidy } from './project.mjs';
import { home, Meeting, plan, settings } from './work.mjs';

const oops = (kind, message, more = {}) => Object.assign(new EngineError(kind, message), more);
const OWN = ['SSH_AUTH_SOCK', 'SSH_AGENT_PID', 'GIT_SSH', 'GIT_SSH_COMMAND', 'GIT_ASKPASS', 'SSH_ASKPASS', 'DISPLAY', 'WAYLAND_DISPLAY', 'DBUS_SESSION_BUS_ADDRESS', 'GNUPGHOME'];
// Git the way the person would run it: their hooks, their signing, their sign-in.
async function own(dir, args, { soft, signal, root } = {}) {
  // A hooks folder given as a relative path, as Husky does, is prepared in the project folder
  // only. In a separate copy half of it is missing, so the hooks run from where they are whole.
  if (root && root !== dir) { const h = one(await git(root, ['config', '--local', 'core.hooksPath'], { soft: true })); if (h && !path.isAbsolute(h) && !h.startsWith('~') && fs.existsSync(path.join(root, h))) args = ['-c', `core.hooksPath=${path.join(root, h)}`, ...args]; }
  const env = cleanEnv({ GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', ...Object.fromEntries(OWN.filter((k) => process.env[k]).map((k) => [k, process.env[k]])) });
  const r = await start(find('git') || 'git', args, { cwd: dir, timeout: 300000, env, signal, group: true });
  if (r.code !== 0 && !soft) throw oops('git', `Git said: ${(r.err || r.out).trim().split('\n').slice(-3).join(' ').slice(0, 300)}`);
  return r;
}
const one = (r) => r.out.trim();

// Where the branch stands, straight from Git's own files or its packed list.
export function head(run) {
  const r = spawnSync(find('git') || 'git', ['rev-parse', '--verify', '--quiet', 'refs/heads/' + run.branch], { cwd: run.root, encoding: 'utf8', timeout: 15000, env: cleanEnv({}) });
  return r.error || r.status !== 0 ? run.head : r.stdout.trim();
}

// A branch that was tidied away comes back at the commit the app knows, when Git still has it.
export function restore(run) {
  const git_ = (...a) => spawnSync(find('git') || 'git', a, { cwd: run.root, encoding: 'utf8', timeout: 15000, env: cleanEnv({}) });
  if (!fs.existsSync(run.root) || !git_('rev-parse', '--verify', '--quiet', 'refs/heads/' + run.branch).status) return;
  if (git_('cat-file', '-e', run.head + '^{commit}').status) throw oops('gone', `The branch ${run.branch} isn’t there any more, and Git has cleaned up its changes. Build again on the latest ${run.baseBranch}.`);
  git_('update-ref', 'refs/heads/' + run.branch, run.head);
}

export function mark(m, commit) {
  const run = m.run;
  if (!run || run.state !== 'built' || !run.audit) throw oops('order', 'Build and check the changes first.');
  restore(run);
  if (head(run) !== run.head) throw oops('stale', `The branch ${run.branch} was changed outside this app. Check it as it is now first.`);
  if (commit !== run.head) throw oops('stale', 'The branch changed since this page was opened. Look at it again first.');
  if (!Object.values(run.items).some((i) => i.state === 'done')) throw oops('empty', 'There’s no change on this branch.');
  run.checked = { commit, at: new Date().toISOString() };
  m.run = run;
}

export const changesOn = (m) => Object.values((m.run && m.run.items) || {}).filter((i) => i.state === 'done').length;
// Branches that could be meant by "merge it".
export const waiting = () => Meeting.list().filter((m) => { const r = m.run; return r && r.state === 'built' && !(r.merged && !r.merged.undone) && changesOn(m) > 0; });
// The newest merge that still stands. A meeting has more than one when a later answer got a
// branch of its own.
export const lastMerge = (run) => (run && run.merged && !run.merged.undone ? run.merged : ((run && run.merges) || []).find((x) => !x.undone)) || null;
export const mergedOnes = () => Meeting.list().filter((m) => lastMerge(m.run)).sort((a, b) => (lastMerge(a.run).at < lastMerge(b.run).at ? 1 : -1));

// Does taking this into main put a site online?
export function publishes(root, base) {
  const set = (settings().publishes || {})[root];
  if (typeof set === 'boolean') return set ? { why: 'you said so in the settings' } : null;
  for (const [f, name] of [['vercel.json', 'Vercel'], ['.vercel', 'Vercel'], ['netlify.toml', 'Netlify'], ['.netlify', 'Netlify'], ['render.yaml', 'Render'], ['fly.toml', 'Fly'], ['firebase.json', 'Firebase'], ['amplify.yml', 'Amplify'], ['wrangler.toml', 'Cloudflare'], ['wrangler.jsonc', 'Cloudflare'], ['CNAME', 'GitHub Pages'], ['Procfile', 'Heroku'], ['app.yaml', 'App Engine']]) if (fs.existsSync(path.join(root, f))) return { why: `it’s set up for ${name}` };
  try {
    for (const f of fs.readdirSync(path.join(root, '.github/workflows'))) { const t = fs.readFileSync(path.join(root, '.github/workflows', f), 'utf8'); if (/\bpush\b/.test(t) && (t.includes(base) || !/branches/.test(t)) && /deploy|publish|release|pages|vercel|netlify|aws|gcloud|azure|docker\/build-push/i.test(t)) return { why: `${f} publishes after a change on ${base}` }; }
  } catch {}
  return null;
}

async function remoteOf(root, base) {
  const all = one(await git(root, ['remote'], { soft: true })).split('\n').filter(Boolean);
  const up = one(await git(root, ['config', `branch.${base}.remote`], { soft: true }));
  return all.includes(up) ? up : all.includes('origin') ? 'origin' : all.length === 1 ? all[0] : null;
}
const isOn = async (root, a, b) => (await git(root, ['merge-base', '--is-ancestor', a, b], { soft: true })).code === 0;
const PROTECTED = /protected branch|GH006|GH013|repository rule|not allowed to push|pre-receive hook declined|required status|pull request|merge request|TF402455|permission to .* denied/i;
const MOVED = /non-fast-forward|fetch first|stale info|cannot lock ref|failed to update ref/i;

// Everything up to the push, shared by merging and undoing.
async function prepare(m, { say, signal }) {
  const run = m.run;
  const root = run.root;
  if (!fs.existsSync(root)) throw oops('project', 'The project folder isn’t there any more.');
  const base = run.baseBranch;
  let remote = await remoteOf(root, base);
  if (remote) {
    say(`Getting the latest ${base}`);
    const f = await own(root, ['fetch', '--no-tags', remote, `+refs/heads/${base}:refs/remotes/${remote}/${base}`], { soft: true, signal });
    if (f.why === 'stopped') throw oops('stopped', 'Stopped.');
    // A branch that was never sent online is merged here, on this computer.
    if (f.code !== 0 && /couldn'?t find remote ref/i.test(f.err)) remote = null;
    else if (f.code !== 0) throw oops('network', /could not resolve|unable to access|timed out|connect|not appear to be a git/i.test(f.err) ? `I couldn’t reach the project’s online copy, so nothing was changed. Try again when the connection is back.` : /auth|denied|permission|could not read/i.test(f.err) ? 'Git isn’t signed in to the project’s online copy on this computer, so nothing was changed.' : `Git couldn’t get the latest ${base}, so nothing was changed.`);
  }
  const tip = one(await git(root, ['rev-parse', '--verify', '--quiet', remote ? `refs/remotes/${remote}/${base}` : `refs/heads/${base}`], { soft: true }));
  if (!tip) throw oops('project', `The branch ${base} isn’t there any more.`);
  return { run, root, base, remote, tip };
}

// The newest main, for building again on top of it.
export const latest = async (m, { say = () => {}, signal } = {}) => (await prepare(m, { say, signal })).tip;

async function inCopy(m, root, tip, fn) {
  const at = path.join(home(), 'work', m.id, 'merge');
  try {
    await closeCopy(root, at);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    await git(root, ['worktree', 'add', '--force', '--detach', at, tip]);
    await lend(root, at);
    return await fn(at);
  } finally { await closeCopy(root, at); }
}

async function tested(at, root, run, { say, signal }) {
  const old = [];
  const before = run.before || {};
  for (const c of checksFor(at, root, run.sub)) {
    say(`Running ${c.name} on the result`);
    let r = await runCheck(at, c.cmd, { signal, at: c.dir });
    if (!r.ok && !r.why && !(before[c.name] && before[c.name].ok === false)) { await git(at, ['checkout', '--', '.'], { soft: true }); await tidy(at); r = await runCheck(at, c.cmd, { signal, at: c.dir }); }
    if (r.why === 'stopped') throw oops('stopped', 'Stopped.');
    await git(at, ['checkout', '--', '.'], { soft: true });
    await tidy(at);
    if (r.ok) continue;
    const was = before[c.name];
    if (was && was.ok === false) { old.push(c.name); continue; }
    throw oops('tests', `With the latest version ${c.name} fails, so nothing was merged.`, { tail: r.tail });
  }
  return old;
}

// Sends the finished commit on, or moves the local branch when there's nowhere to send it.
async function deliver(ctx, at, commit, { say, signal }) {
  const { root, base, remote, tip } = ctx;
  if (remote) {
    say(`Sending it to ${base}`);
    const p = await own(at, ['push', '--porcelain', remote, `${commit}:refs/heads/${base}`], { soft: true, signal, root });
    if (p.why === 'stopped' && !(await own(root, ['ls-remote', '--exit-code', remote, `refs/heads/${base}`], { soft: true })).out.startsWith(commit)) throw oops('stopped', 'Stopped.');
    if (p.code !== 0) {
      const text = p.err + p.out;
      // The answer can get lost after the change has arrived, so look before saying it failed.
      const now = await own(root, ['ls-remote', '--exit-code', remote, `refs/heads/${base}`], { soft: true });
      if (now.code === 0 && now.out.startsWith(commit)) { /* it arrived */ } else if (PROTECTED.test(text)) throw oops('protected', `${base} is protected, so changes can’t go in directly. Nothing was merged.`);
      else if (MOVED.test(text)) throw oops('moved', `Someone changed ${base} at the same moment.`);
      else if (now.code !== 0) throw oops('network', 'The connection broke while sending, and I can’t see whether it arrived. Say “merge it” again later. I check first, so it’s never merged twice.');
      else if (/pre-push|hook/i.test(text)) throw oops('hook', 'The project’s own check before sending said no, so nothing was merged.');
      else throw oops('network', `It couldn’t be sent to ${base}, so nothing was merged.`);
    }
    await git(root, ['update-ref', `refs/remotes/${remote}/${base}`, commit], { soft: true });
  }
  // Bring the person's own folder along, only when that's a plain step forward.
  const spot = ((await openIn(root, base))[0] || {}).folder;
  const local = one(await git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${base}`], { soft: true }));
  if (!local || !(await isOn(root, local, commit))) { if (!remote) throw oops('moved', `${base} moved meanwhile.`); return { behind: true }; }
  // In the middle of a rebase or another merge nothing under it may move.
  const busy = await Promise.all([...new Set([root, spot || root])].map(async (d) => { const g = path.resolve(d, one(await git(d, ['rev-parse', '--git-dir'], { soft: true })) || '.git'); return ['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'].some((f) => fs.existsSync(path.join(g, f))); }));
  if (busy.includes(true)) { if (!remote) throw oops('dirty', 'The project folder is in the middle of a rebase or a merge. Finish that first. Nothing was merged.'); return { behind: true }; }
  if (spot) {
    const r = await git(spot, ['merge', '--ff-only', '--quiet', commit], { soft: true });
    if (r.code !== 0) { if (!remote) throw oops('dirty', `You have unsaved work in the project folder that this would overwrite. Commit it first. Nothing was merged.`); return { behind: true }; }
  } else {
    const r = await git(root, ['update-ref', `refs/heads/${base}`, commit, local], { soft: true });
    if (r.code !== 0 && !remote) throw oops('moved', `${base} moved meanwhile.`);
  }
  const packs = (await git(root, ['diff', '--name-only', local, commit], { soft: true })).out.split('\n').filter((f) => /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|requirements[\w.-]*\.txt|pyproject\.toml)$/.test(f));
  return { behind: false, tip, packs };
}

export async function merge(m, { say = () => {}, signal, publishOk = false, again = true } = {}) {
  const run = m.run;
  if (!run || run.state !== 'built') throw oops('order', 'There’s nothing built for this meeting yet.');
  if (run.merged && !run.merged.undone) return { ...run.merged, already: true };
  if (!run.checked) throw oops('unchecked', 'You haven’t marked these changes as checked yet. Look at them on the review page first.');
  restore(run);
  const tipOf = one(await git(run.root, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + run.branch], { soft: true }));
  if (run.checked.commit !== run.head || tipOf !== run.checked.commit) throw oops('stale', 'The branch changed after you checked it. Look at it again and mark it as checked.');
  const pub = publishes(run.root, run.baseBranch);
  if (pub && !publishOk) throw oops('publish', `Merging into ${run.baseBranch} will probably put the site online, because ${pub.why}.`);

  const ctx = await prepare(m, { say, signal });
  const { root, base, remote, tip } = ctx;
  const n = changesOn(m);
  const done = (commit, extra) => { const r = m.run; r.merged = { commit, into: base, remote: remote || null, from: tip, changes: n, at: new Date().toISOString(), ...extra }; m.run = r; return r.merged; };
  // Taken back once and wanted again: Git thinks the changes are still there, so the undoing
  // itself is undone first and the newer commits come on top.
  const back = run.merged && run.merged.undone && run.merged.undone.commit && (await isOn(root, run.merged.undone.commit, tip)) ? run.merged.undone.commit : null;
  if (run.merged && run.merged.undone && !back && (await isOn(root, run.head, tip))) throw oops('old', `It was taken back online in a way that I can’t turn around by itself.`);
  if (!back && (await isOn(root, run.head, tip))) {
    // Our own merge that arrived just before the app was closed, or one made elsewhere?
    const line = one(await git(root, ['log', '--first-parent', '-n', '200', '--format=%H %P %s', `${run.base}..${tip}`], { soft: true })).split('\n').find((l) => l.split(' ')[2] === run.head && (l.endsWith(` Merge ${run.branch}`) || l.endsWith(` Merge branch '${run.branch}'`)));
    return { ...done(line ? line.split(' ')[0] : tip, line ? {} : { found: true }), already: true };
  }
  if (remote && !(await isOn(root, run.base, tip))) throw (await isOn(root, `refs/heads/${base}`, tip)) ? oops('old', `This was built on a version of ${base} that isn’t in it any more.`) : oops('unpushed', `Your own ${base} has commits that aren’t online yet, and the branch was built on them. Send those first, so that nothing of yours goes out by surprise.`);

  try {
    return await inCopy(m, root, tip, async (at) => {
      say('Trying the merge in a separate copy');
      const title = m.timeline.title;
      if (back) {
        const v = await own(at, ['revert', '--no-edit', back], { soft: true, signal, root });
        // It arrived last time, only the answer got lost.
        if (v.code !== 0 && v.why !== 'stopped' && !one(await git(at, ['diff', '--name-only', '--diff-filter=U'], { soft: true })) && (await git(at, ['diff', '--quiet', tip], { soft: true })).code === 0 && (await isOn(root, run.head, tip))) {
          await git(at, ['revert', '--abort'], { soft: true });
          const log = one(await git(root, ['log', '--first-parent', '-n', '200', '--format=%H %P', `${back}..${tip}`], { soft: true })).split('\n').map((l) => l.split(' '));
          const both = log.find((l) => l[2] === run.head);
          const single = one(await git(root, ['log', '-n', '1', '--format=%H', '-F', '--grep', `This reverts commit ${back}`, `${back}..${tip}`], { soft: true }));
          return { ...(both ? done(both[0], { with: both[1] }) : single ? done(single, { single: true }) : done(tip, { found: true })), already: true };
        }
        if (v.code !== 0) { if (v.why === 'stopped') throw oops('stopped', 'Stopped.'); const files = one(await git(at, ['diff', '--name-only', '--diff-filter=U'], { soft: true })).split('\n').filter(Boolean); await git(at, ['revert', '--abort'], { soft: true }); throw oops('conflict', `Someone else changed the same lines${files.length ? ' in ' + files.slice(0, 4).join(', ') : ''} since it was undone. I don’t guess which version is right, so nothing was merged.`, { files }); }
      }
      const same = back && (await isOn(root, run.head, tip));
      const r = same ? { code: 0 } : await own(at, ['merge', '--no-ff', '-m', `Merge branch '${run.branch}'`, '-m', `${n} ${n === 1 ? 'change' : 'changes'} agreed in “${title.slice(0, 80)}”:\n\n${plan(m).filter((i) => run.items[i.id] && run.items[i.id].state === 'done').map((i) => '- ' + i.title).join('\n')}`, run.head], { soft: true, signal, root });
      if (r.why === 'stopped') throw oops('stopped', 'Stopped.');
      if (r.code !== 0) {
        const files = one(await git(at, ['diff', '--name-only', '--diff-filter=U'], { soft: true })).split('\n').filter(Boolean);
        await git(at, ['merge', '--abort'], { soft: true });
        if (files.length) throw oops('conflict', `Someone else changed the same lines in ${files.slice(0, 4).join(', ')} since then. I don’t guess which version is right, so nothing was merged.`, { files });
        throw oops('hook', `Git refused the merge, so nothing was changed. ${(r.err || r.out).trim().split('\n').pop().slice(0, 200)}`);
      }
      const commit = one(await git(at, ['rev-parse', 'HEAD'], { soft: true }));
      // Merged as one squashed commit online, for example: there is nothing left to bring in.
      if (!back && (await git(at, ['diff', '--quiet', tip, 'HEAD'], { soft: true })).code === 0) return { ...done(tip, { found: true }), already: true };
      const old = await tested(at, root, run, { say, signal });
      if (one(await git(at, ['rev-parse', 'HEAD'], { soft: true })) !== commit) throw oops('hook', 'The project’s checks made commits of their own, so nothing was merged.');
      const d = await deliver(ctx, at, commit, { say, signal });
      return done(commit, { behind: d.behind, failedBefore: old, packs: d.packs && d.packs.length ? d.packs : undefined, ...(same ? { single: true } : back ? { with: one(await git(root, ['rev-parse', `${commit}^1`], { soft: true })) } : {}) });
    });
  } catch (e) {
    if (e.kind === 'moved' && again) return merge(m, { say, signal, publishOk, again: false });
    throw e;
  }
}

function settleUndo(m, last, undone) {
  const now = m.run;
  if (now.merged && now.merged.commit === last.commit) { now.merged = { ...now.merged, undone }; now.checked = null; m.run = now; return now.merged; } // merging it again needs a fresh look
  now.merges = (now.merges || []).map((x) => (x.commit === last.commit ? { ...x, undone } : x));
  for (const r of Object.values(now.items)) if (r.state === 'merged' && r.by === last.commit) Object.assign(r, { state: 'undone', elsewhere: true });
  m.run = now;
  return { ...last, undone };
}

export async function undoMerge(m, { say = () => {}, signal, publishOk = false, again = true } = {}) {
  const run = m.run;
  const last = lastMerge(run);
  if (!last) throw oops('order', 'There’s no merge to undo.');
  if (last.found) throw oops('order', 'This branch was merged outside this app, so I don’t undo it.');
  const pub = publishes(run.root, last.into);
  if (pub && !publishOk) throw oops('publish', `Undoing it on ${last.into} will probably change the site online too, because ${pub.why}.`);
  const ctx = await prepare(m, { say, signal });
  const { root, tip } = ctx;
  if (!(await isOn(root, last.commit, tip))) throw oops('gone', 'That merge isn’t on the branch any more.');
  try {
    return await inCopy(m, root, tip, async (at) => {
      say('Trying to undo it in a separate copy');
      // A second merge may consist of two commits, the first of which put back an earlier undo.
      const { commit: c, single, with: first } = last;
      let r = await own(at, single ? ['revert', '--no-edit', c] : ['revert', '--no-edit', '-m', '1', c], { soft: true, signal, root });
      if (r.code === 0 && first) { r = await own(at, ['revert', '--no-edit', first], { soft: true, signal, root }); if (r.code === 0) { await git(at, ['reset', '--soft', tip]); r = await own(at, ['commit', '--quiet', '-m', `Undo the merge of ${last.branch || run.branch}`], { soft: true, signal, root }); } }
      if (r.why === 'stopped') throw oops('stopped', 'Stopped.');
      // Nothing left to take back: undone online, or by us just before the line dropped.
      const nothing = r.code !== 0 && !one(await git(at, ['diff', '--name-only', '--diff-filter=U'], { soft: true })) && (await git(at, ['diff', '--quiet', tip], { soft: true })).code === 0;
      if (nothing) { await git(at, ['revert', '--abort'], { soft: true }); const by = one(await git(root, ['log', '-n', '1', '--format=%H', '-F', '--grep', `This reverts commit ${c}`, `${c}..${tip}`], { soft: true })) || null; return { ...settleUndo(m, last, { commit: by, at: new Date().toISOString(), found: true }), already: true }; }
      if (r.code !== 0) { await git(at, ['revert', '--abort'], { soft: true }); throw oops('depends', 'Later work changed the same lines, so it can’t be undone by itself. Nothing was changed.'); }
      const commit = one(await git(at, ['rev-parse', 'HEAD'], { soft: true }));
      try { await tested(at, root, run, { say, signal }); } catch (e) { if (e.kind !== 'tests') throw e; throw oops('depends', 'Without these changes the project’s checks fail, so later work probably depends on them. Nothing was changed.', { tail: e.tail }); }
      const d = await deliver(ctx, at, commit, { say, signal });
      return settleUndo(m, last, { commit, at: new Date().toISOString(), behind: d.behind });
    });
  } catch (e) {
    if (e.kind === 'moved' && again) return undoMerge(m, { say, signal, publishOk, again: false });
    throw e;
  }
}

// For a protected main: send the branch and open a request, for the project's own review.
export async function request(m, { say = () => {}, signal } = {}) {
  const run = m.run;
  if (!run || !run.checked || run.checked.commit !== run.head) throw oops('stale', 'Look at the changes and mark them as checked first.');
  const { root, base, remote } = await prepare(m, { say, signal });
  if (!remote) throw oops('order', 'This project has no online copy, so there’s nowhere to open a request.');
  say('Sending the branch');
  const p = await own(root, ['push', remote, `${run.head}:refs/heads/${run.branch}`], { soft: true, signal });
  if (p.code !== 0) throw oops('network', 'The branch couldn’t be sent, so no request was opened.');
  const url = one(await git(root, ['remote', 'get-url', remote], { soft: true }));
  const g = /github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(url);
  const gh = g && find('gh');
  if (gh) {
    const body = `Agreed in “${m.timeline.title}”:\n\n${plan(m).filter((i) => run.items[i.id] && run.items[i.id].state === 'done').map((i) => `- ${i.change}`).join('\n')}`;
    const r = await start(gh, ['pr', 'create', '--repo', `${g[1]}/${g[2]}`, '--base', base, '--head', run.branch, '--title', m.timeline.title.slice(0, 100), '--body', body], { cwd: root, timeout: 60000, signal });
    const link = /https:\/\/github\.com\/\S+\/pull\/\d+/.exec(r.out + r.err);
    if (link) return { url: link[0], opened: true };
  }
  return { url: g ? `https://github.com/${g[1]}/${g[2]}/compare/${encodeURIComponent(base)}...${run.branch.split('/').map(encodeURIComponent).join('/')}?expand=1` : null, opened: false, branch: run.branch };
}
