// The setup screens and settings of the real app, from an empty computer to the end: the first
// two steps, joining by itself, Telegram (a stand-in for its servers), in light, dark and narrow.
const { app, BrowserWindow, nativeTheme } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mt-screens-')));
app.disableHardwareAcceleration();
const out = process.env.MT_OUT || path.join(__dirname, '..', '.out');
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const ok = (name, cond, extra) => { if (cond) { passed++; console.log('ok   ' + name); } else { console.log('FAIL ' + name, extra === undefined ? '' : String(extra).slice(0, 900)); process.exitCode = 1; } };
const TOKEN = '123456789:AAEabcdefghijklmnopqrstuvwxyz_12345';
const tg = { queue: [], sent: [], id: 1 };

app.whenReady().then(async () => {
  const bot = http.createServer(async (req, res) => {
    let s = ''; for await (const d of req) s += d;
    const [, k, method] = req.url.split('/'); const body = JSON.parse(s || '{}');
    const send = (code, v) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (k !== 'bot' + TOKEN) return send(401, { ok: false });
    if (method === 'getMe') return send(200, { ok: true, result: { username: 'nova_teammate_bot' } });
    if (method === 'sendMessage') { tg.sent.push(body.text); return send(200, { ok: true, result: {} }); }
    for (let i = 0; i < 40; i++) { const r = tg.queue.filter((u) => u.update_id >= (body.offset || 0)); if (r.length) return send(200, { ok: true, result: r }); await wait(50); }
    send(200, { ok: true, result: [] });
  });
  await new Promise((r) => bot.listen(0, '127.0.0.1', r));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-screens-home-'));
  const data = path.join(home, 'chrome'); fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: 'Jay', user_name: 'jay@example.com', gaia_name: 'Jay Mehta' }, 'Profile 2': { name: 'Teammate', user_name: 'nova@example.com', gaia_name: 'Nova (AI)' } } } }));
  const env = { ...process.env, NODE_OPTIONS: '', MEET_TEAMMATE_HOME: path.join(home, 'app'), MEET_TEAMMATE_DOWNLOADS: path.join(home, 'none'), MEET_TEAMMATE_CHROME_DATA: data, MEET_TEAMMATE_OPENED: path.join(home, 'opened'), MEET_TEAMMATE_TELEGRAM: `http://127.0.0.1:${bot.address().port}`, MEET_TEAMMATE_CLAUDE: '/nowhere', MEET_TEAMMATE_AGY: '/nowhere' };
  const start = async (more) => {
    const child = spawn(process.env.MT_NODE || 'node', [path.join(__dirname, '..', 'app/bin/teammate.mjs'), 'open', '--no-browser'], { env: { ...env, ...more } });
    const url = await new Promise((r, no) => { let s = ''; child.stdout.on('data', (d) => { s += d; const m = /http:\/\/127\S+/.exec(s); if (m) r(m[0]); else if (/already open/.test(s)) r('already'); }); child.stderr.on('data', (d) => console.log('app:', String(d))); setTimeout(() => no(new Error('no address')), 8000); });
    return { child, url };
  };
  let run;
  try {
    run = await start();
    const win = new BrowserWindow({ width: 900, height: 760, show: true });
    const errors = [];
    win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) errors.push(e.message); });
    const js = (c) => win.webContents.executeJavaScript(c, true);
    const text = () => js('document.body.innerText');
    const press = (t) => js(`(()=>{const b=[...document.querySelectorAll('button')].filter(b=>b.textContent.trim()===${JSON.stringify(t)}||b.textContent.startsWith(${JSON.stringify(t)}))[0];if(!b)return false;b.click();return true})()`);
    const type = (label, v) => js(`(()=>{const l=[...document.querySelectorAll('label.field')].find(l=>l.textContent.startsWith(${JSON.stringify(label)}));const i=l&&l.querySelector('input');if(!i)return false;i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
    const until = async (re, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { if (re.test(await text())) return true; await wait(100); } return false; };
    const shot = async (n) => { await wait(150); fs.writeFileSync(path.join(out, n + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const mains = async (name) => { const l = await js(`[...document.querySelectorAll('button.main')].map(b=>b.textContent).join('|')`); ok(`one main button: ${name}`, l && !l.includes('|'), l); };

    await win.loadURL(run.url);
    ok('starts with the AI program', await until(/Step 1 of 2[\s\S]*Connect an AI program/), await text()); await mains('first step'); await shot('s1-first');
    await press('I’ve done that'); ok('says when it isn’t there yet', await until(/Neither program is ready yet/), await text());
    const port = new URL(run.url).port;
    run.child.kill(); await new Promise((r) => run.child.on('exit', r));
    const fake = { MEET_TEAMMATE_CLAUDE: path.join(__dirname, 'fake/claude.mjs'), MEET_TEAMMATE_FAKE: path.join(__dirname, 'fake/scenario.mjs') };
    run = await start(fake);
    ok('keeps its port between starts, so the pairing lasts', new URL(run.url).port === port, run.url);
    const twice = await start(fake); ok('a second start opens the running one', twice.url === 'already', twice.url); twice.child.kill();
    await win.loadURL(run.url);
    ok('then the Chrome helper', await until(/Step 2 of 2[\s\S]*Load unpacked/), await text()); await mains('second step'); await shot('s2-helper');
    await press('It’s added'); ok('then the empty list says what to do', await until(/No meetings yet[\s\S]*Tell everyone and start/), await text()); await shot('s3-empty');

    await press('Settings'); ok('settings are short', await until(/Joining calls by itself/), await text()); await shot('s4-settings');
    await press('Joining calls by itself'); ok('step 1 asks for a name', await until(/Step 1 of 3/), await text()); await shot('s5-seat1');
    await type('Your name', 'Jay'); await press('Next'); ok('step 2 lists the Chrome profiles', await until(/Step 2 of 3[\s\S]*Nova \(AI\)/), await text()); await shot('s6-seat2');
    await press('Teammate'); ok('step 3 shows the code', await until(/Step 3 of 3/) && new RegExp(`\\b${port}-`).test(await text()), await text()); await mains('pairing'); await shot('s7-seat3');
    const code = /\b\d+-[\w-]+/.exec(await text())[0];
    const [p, k] = [code.split('-')[0], code.slice(code.indexOf('-') + 1)];
    await fetch(`http://127.0.0.1:${p}/seat/hello`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-teammate-seat': k }, body: '{}' });
    await wait(1500); await press('I’ve paired it');
    ok('paired', await until(/Save a meeting, and it joins/), await text()); await shot('s8-seat-ready');
    await press('Add a meeting'); await until(/Meet link/);
    await type('Name', 'Weekly site call'); await type('Meet link', 'https://zoom.us/j/1'); await press('Save');
    ok('only Meet links', await until(/isn’t a Meet link/), await text());
    ok('what was typed is still there', (await js(`document.querySelector('label.field input').value`)) === 'Weekly site call', await js(`document.querySelector('label.field input').value`));
    await type('Meet link', 'https://meet.google.com/abc-defg-hij'); await type('Time', '17:00'); await js(`[...document.querySelectorAll('[role=group] button')][0].click()`); await shot('s9-form'); await press('Save');
    ok('saved, with the next time', await until(/Weekly site call[\s\S]*Mon.*5:00\s?PM/), await text()); await shot('s10-saved');

    await press('Settings'); await until(/Telegram/); await press('Telegram'); ok('Telegram, first step', await until(/Step 1 of 2/), await text()); await mains('Telegram key'); await shot('s11-telegram1');
    await type('The key', 'nonsense'); await press('Next'); ok('a wrong key is explained', await until(/isn’t a bot key/), await text());
    await type('The key', TOKEN); await press('Next'); ok('Telegram, second step with a code', await until(/Step 2 of 2[\s\S]*nova_teammate_bot[\s\S]*\d{6}/), await text()); await shot('s12-telegram2');
    const me = { chat: { id: 7, type: 'private' }, from: { id: 7 } };
    tg.queue.push({ update_id: ++tg.id, message: { ...me, text: /\b\d{6}\b/.exec(await text())[0], date: Math.floor(Date.now() / 1000) } });
    ok('the page notices the pairing by itself', await until(/listens to your chat only/), await text()); await shot('s13-telegram3');
    ok('the key is nowhere in the page', !(await js('document.documentElement.outerHTML')).includes(TOKEN));

    // Every screen, dark and narrow.
    const tour = async (name) => { for (const [v, go] of [['settings', ['Settings']], ['seat', ['Settings', 'Joining calls']], ['home', []]]) { await win.loadURL('about:blank'); await win.loadURL(run.url); await wait(400); for (const g of go) { await press(g); await wait(350); } await shot(`${name}-${v}`); ok(`${name}: ${v} fits`, (await js('document.documentElement.scrollWidth')) <= (await js('innerWidth'))); } };
    nativeTheme.themeSource = 'dark'; await tour('dark');
    win.setSize(400, 760); await wait(200); await tour('narrow');
    ok('no errors in the page', !errors.filter((e) => !/Failed to load resource/.test(e)).length, errors.join('\n'));
    console.log(passed + ' passed');
  } catch (e) { console.error(e); process.exitCode = 1; }
  if (run) run.child.kill();
  app.exit(process.exitCode || 0);
});
