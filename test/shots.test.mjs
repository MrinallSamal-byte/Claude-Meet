// Before and after pictures, with a real Chrome when there is one.
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { all, summary, W } from './help.mjs';

const { chrome, shoot, starter } = await import('../app/lib/shots.mjs');
const skip = chrome() ? false : 'no Chrome on this computer';
const size = (m, f) => fs.statSync(path.join(m.file('shots'), f)).size;

test('takes both pictures and leaves nothing behind', { skip }, async () => {
  const r = await all('');
  const s = await W.pictures(r.m);
  assert.equal(s.length, 1, JSON.stringify(s)); assert.equal(s[0].error, undefined, s[0].error);
  assert.ok(size(r.m, s[0].before) > 3000 && size(r.m, s[0].after) > 3000); assert.equal(s[0].same, false);
  if (process.env.MT_OUT) for (const k of ['before', 'after']) fs.copyFileSync(path.join(r.m.file('shots'), s[0][k]), path.join(process.env.MT_OUT, `page-${k}.png`));
  assert.equal(r.git('worktree', 'list').split('\n').length, 1); assert.equal(r.git('status', '--porcelain'), '');
});
test('says so when the project can’t start', { skip }, async () => {
  const r = await all('', (d) => fs.writeFileSync(path.join(d, '.meet-teammate.json'), JSON.stringify({ checks: [], start: 'node no-such-file.mjs' })));
  const s = await W.pictures(r.m); assert.match(s[0].error, /didn’t start on its own/); assert.equal(summary(r.m).built, 4);
});
test('a server of the project’s own is started on a free port and stopped', { skip }, async () => {
  const r = await all('', (d) => { fs.writeFileSync(path.join(d, 'serve.mjs'), "import http from 'node:http';import {render} from './src/render.mjs';http.createServer((q,s)=>{s.setHeader('content-type','text/html;charset=utf-8');s.end(render())}).listen(process.env.PORT,'127.0.0.1');"); fs.writeFileSync(path.join(d, '.meet-teammate.json'), JSON.stringify({ checks: [], start: 'node serve.mjs' })); });
  const s = await shoot(r.m); assert.equal(s[0].error, undefined, s[0].error); assert.equal(s[0].same, false);
});
test('knows how common projects are started', () => {
  const dir = fs.mkdtempSync(path.join(process.env.MEET_TEAMMATE_HOME, '..', 'start-'));
  const with_ = (pkg, ...files) => { fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg)); for (const f of files) fs.writeFileSync(path.join(dir, f), ''); return starter(dir).cmd; };
  assert.equal(with_({ scripts: { dev: 'next dev --turbo' } }), 'npm run dev -- -p {port}');
  assert.equal(with_({ scripts: { dev: 'vite' } }), 'npm run dev -- --port {port} --host 127.0.0.1');
  assert.equal(with_({ scripts: { start: 'node server.js' } }), 'npm run start');
  assert.equal(with_({ scripts: { dev: 'next dev' } }, 'pnpm-lock.yaml'), 'pnpm run dev -p {port}');
});
