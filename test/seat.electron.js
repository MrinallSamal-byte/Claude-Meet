// The teammate's seat from the door to the end of a call: the real extension in real Chromium,
// the real app, a real voice, against a page that copies Meet's structure. The AI is a
// stand-in that waits MEET_TEAMMATE_FAKE_LAG ms, so the times printed are the app's own share.
const { app, BrowserWindow, session } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mt-seat-')));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = process.env.MT_OUT || path.join(__dirname, '..', '.out'); fs.mkdirSync(out, { recursive: true });
let passed = 0;
const ok = (name, cond, extra) => { if (cond) { passed++; console.log('ok   ' + name); } else { console.log('FAIL ' + name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 700)); process.exitCode = 1; } };

app.whenReady().then(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-seat-home-'));
  const env = { ...process.env, MEET_TEAMMATE_HOME: home, MEET_TEAMMATE_OPENED: path.join(home, 'opened'), MEET_TEAMMATE_CLAUDE: path.join(__dirname, 'fake/claude.mjs'), MEET_TEAMMATE_AGY: '/nowhere', MEET_TEAMMATE_FAKE: path.join(__dirname, 'fake/scenario.mjs'), MEET_TEAMMATE_FAKE_DIR: home, MEET_TEAMMATE_FAKE_CASE: '', MEET_TEAMMATE_FAKE_LAG: '600' };
  const child = spawn(process.env.MT_NODE || 'node', [path.join(__dirname, 'fake/app.mjs')], { env });
  let log = ''; child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => console.log('app:', String(d).slice(0, 400)));
  const told = async (re, ms = 8000) => { for (let i = 0; i < ms / 50; i++) { const m = [...log.matchAll(new RegExp(re, 'g'))].pop(); if (m) return m; await wait(50); } return null; };
  const view = async () => { log = log.replace(/^VIEW .*$/gm, ''); child.stdin.write('view\n'); return JSON.parse((await told('VIEW (.*)'))[1]); };
  try {
    const { code } = JSON.parse((await told('READY (.*)'))[1]);
    const ses = session.fromPartition('persist:seat-' + Date.now());
    await ses.setProxy({ mode: 'direct' });
    ses.setPermissionRequestHandler((w, p, cb) => cb(true)); ses.setPermissionCheckHandler(() => true);
    const html = fs.readFileSync(path.join(__dirname, 'fake-meet.html'));
    ses.protocol.handle('https', () => new Response(html, { headers: { 'content-type': 'text/html' } }));
    const ext = await ses.extensions.loadExtension(path.join(__dirname, '..', 'extension'));
    const set = new BrowserWindow({ width: 900, height: 800, webPreferences: { session: ses } });
    await set.loadURL(`chrome-extension://${ext.id}/meetings.html`); await wait(500);
    ses.serviceWorkers.on('console-message', (e, m) => console.log('worker:', m.message));
    const pair = (c) => set.webContents.executeJavaScript(`ask({do:'pair',code:${JSON.stringify(c)}}).then(()=>'ok',e=>e.message)`, true);
    ok('a wrong code is refused', /doesn’t know this code/.test(await pair(code.replace(/.{4}$/, '0000'))));
    ok('pairing with the app', (await pair(code)) === 'ok', await pair(code));

    const win = new BrowserWindow({ width: 1280, height: 800, show: true, webPreferences: { session: ses, backgroundThrottling: false } });
    win.webContents.on('console-message', (e) => /Uncaught|Meet Teammate/.test(e.message) && console.log('page:', e.message));
    const js = (c) => win.webContents.executeJavaScript(c, true);
    const url = (q) => 'https://meet.google.com/abc-defg-hij?' + q;

    // A call nobody asked it to join.
    await win.loadURL(url('lobby=now')); await wait(3500);
    ok('it doesn’t press Join by itself', !(await js('M.presses')), await js('M.presses'));

    child.stdin.write('join\n'); await told('OPENED');
    ok('Chrome is opened in the right profile, on the saved link only', fs.readFileSync(env.MEET_TEAMMATE_OPENED, 'utf8').trim() === '["Profile 2","https://meet.google.com/abc-defg-hij"]');
    await win.loadURL(url('lobby=ask')); await wait(5000);
    ok('asks to join once, with microphone and camera off', (await js('M.presses')) === 1 && (await js('M.quietAtDoor')), await js('[M.presses,M.quietAtDoor]'));
    ok('nothing is said in the chat before it’s in', (await js('M.msgs.length')) === 0);
    await js('M.admit(); 1'); await wait(7000);
    ok('tells everyone first that it’s an AI', /I’m an AI teammate, here for Jay/.test(await js(`(M.msgs[0]||{}).text||''`)), await js('M.msgs'));
    let v = await view(); ok('the app knows it’s listening', v.now && v.now.status === 'listening' && v.said.some((x) => /everyone was told/.test(x)), v);
    child.stdin.write('rules\n');
    ok('its microphone stays off while it listens', (await js(`document.getElementById('mic').dataset.isMuted`)) === 'true');

    // The talk that gives it something to say.
    for (const [w, t] of [['Asha Rao', 'Let us talk about the delivery page.'], ['Ravi', 'Right now it says five.'], ['Asha Rao', 'We could deliver up to eight kilometres.'], ['Ravi', 'That works with the new scooter.'], ['Asha Rao', 'Good, then the page says eight.'], ['Ravi', 'I will tell the drivers about the change.'], ['Asha Rao', 'Claude is a nice name by the way.']]) { await js(`M.say(${JSON.stringify(w)},${JSON.stringify(t)}); 1`); await wait(350); }
    for (let i = 0; i < 80 && !(await js('M.handUp')); i++) await wait(100);
    ok('raises its hand, and doesn’t speak', (await js('M.handUp')) === true && !(await js('M.sounds')), await view());
    await wait(1200); ok('still not a word', !(await js('M.sounds')));
    const t0 = await js(`(()=>{M.say('Asha Rao','OK Nova, go ahead.');return performance.timeOrigin+performance.now()})()`);
    for (let i = 0; i < 60 && !(await js('M.sounds')); i++) await wait(50);
    const first = (await js('M.sounds && M.sounds[0][0]')) - t0;
    ok(`speaks when invited, after ${Math.round(first)} ms`, first > 0 && first < 2000, first);
    fs.writeFileSync(path.join(out, 'seat-speaking.png'), (await win.webContents.capturePage()).toPNG());
    await wait(1400);
    // Talked over.
    const t1 = await js(`(()=>{M.talk(true);return performance.timeOrigin+performance.now()})()`); await wait(1800); await js('M.talk(false); 1');
    const last = (await js('M.sounds.at(-1)[1]')) - t1;
    ok(`stops ${Math.round(last)} ms after somebody talks over it`, last > 0 && last < 900, last);
    await wait(1200); ok('microphone off again, hand down', (await js(`document.getElementById('mic').dataset.isMuted`)) === 'true' && !(await js('M.handUp')), await js('M.handUp'));
    const n = await js('M.sounds.length'); await wait(3000); ok('doesn’t start again by itself', (await js('M.sounds.length')) === n);

    // A question out of the blue. The stand-in takes 600 ms to start answering.
    const ask = async (text) => { const k = await js('M.sounds.length'); const t = await js(`(()=>{M.say('Ravi',${JSON.stringify(text)});return performance.timeOrigin+performance.now()})()`); for (let i = 0; i < 100 && (await js('M.sounds.length')) === k; i++) await wait(50); return (await js(`(M.sounds[${k}]||[])[0]`)) - t; };
    const q = await ask('Nova, is the header the same on every page?');
    ok(`answers a surprise question after ${Math.round(q)} ms, 600 of them the stand-in’s`, q > 600 && q < 4000, q);
    await wait(6500);
    // The host locks microphones: it writes instead.
    await js(`M.locked=true;document.getElementById('mic').dataset.isMuted='true'; 1`); const m0 = await js('M.msgs.length');
    await js(`M.say('Ravi','Nova, and what about the footer, is that shared too?'); 1`); await wait(5000);
    ok('with microphones locked it writes its answer', (await js(`M.msgs.slice(${m0}).some(m=>/header is one file/.test(m.text))`)), await js(`M.msgs.slice(${m0})`));
    // Everyone sees the end.
    v = await view();
    await js(`document.getElementById('leave').click(); 1`); await wait(4500);
    v = await view(); ok('taken out of the call: it says so and stays away', v.said.some((x) => /don’t go back by myself/.test(x)) && v.now === null, v);
    console.log('times', JSON.stringify(v.delays)); if (process.env.MT_LOG) console.log(log);

    // Turned away, and a name without “(AI)”.
    child.stdin.write('join\n'); await wait(300); await win.loadURL(url('lobby=ask')); await wait(4500); await js('M.deny(); 1'); await wait(2500);
    v = await view(); ok('turned away: it stops asking', v.said.some((x) => /wasn’t let in/.test(x)), v.said);
    child.stdin.write('join\n'); await wait(300); await win.loadURL(url('lobby=now&name=Nova')); await wait(4000);
    v = await view(); ok('no “(AI)” in the name: it doesn’t go in', !(await js('M.presses')) && v.said.some((x) => /has to end with “\(AI\)”/.test(x)), v.said);
    console.log(passed + ' passed');
  } catch (e) { console.error(e); process.exitCode = 1; }
  child.kill(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
  app.exit(process.exitCode || 0);
});
