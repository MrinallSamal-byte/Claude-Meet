// Finds the place of a change on two small made-up sites, with no AI at all.
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import cases from './places.cases.mjs';

const { candidates, readProject } = await import('../app/lib/places.mjs');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-places-'));
test.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
const sites = {};
for (const name of ['next-shop', 'router-clinic']) {
  const dir = path.join(root, name);
  fs.cpSync(path.join(here, 'sites', name), dir, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: dir }); execFileSync('git', ['add', '-A'], { cwd: dir, stdio: 'pipe' });
  sites[name] = await readProject(dir);
}

test('points at the right file, or says it isn’t sure, and is never surely wrong', (t) => {
  const n = { right: 0, unsure: 0, wrong: [] };
  for (const [site, name, change, place, want] of cases) {
    const c = candidates(sites[site], { change, place, earlier: [] });
    if (want === 'ask') { if (c.sure) n.wrong.push(name); else n.right++; } else if (!c.sure) n.unsure++; else if (want.includes(c.list[0].file)) n.right++; else n.wrong.push(name);
  }
  t.diagnostic(`${cases.length} cases, ${n.right} right, ${n.unsure} unsure, ${n.wrong.length} wrong`);
  assert.deepEqual(n.wrong, []); assert.ok(n.right >= cases.length - 1);
});
