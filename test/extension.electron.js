// Loads the real extension into real Chromium (through Electron) against a page that copies
// Meet's reported structure. It is not Google's page: docs/TESTING.md says what that leaves open.
const { app, BrowserWindow, session } = require('electron');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'mt-chrome-')));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
const out = process.env.MT_OUT || path.join(__dirname, '..', '.out');
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const ok = (name, cond, extra) => { if (cond) { passed++; console.log('ok   ' + name); } else { console.log('FAIL ' + name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 900)); process.exitCode = 1; } };

app.whenReady().then(async () => {
  try {
    const ses = session.fromPartition('persist:test-' + Date.now());
    const html = fs.readFileSync(path.join(__dirname, 'fake-meet.html'));
    ses.protocol.handle('https', () => new Response(html, { headers: { 'content-type': 'text/html' } }));
    const ext = await ses.extensions.loadExtension(path.join(__dirname, '..', 'extension'));
    const win = new BrowserWindow({ width: 1280, height: 800, show: true, webPreferences: { session: ses, backgroundThrottling: false } });
    win.webContents.on('console-message', (e) => /Meet Teammate|Uncaught/.test(e.message) && console.log('page:', e.message));
    await win.loadURL('https://meet.google.com/abc-defg-hij');
    const js = (code) => win.webContents.executeJavaScript(code, true);
    const P = `document.querySelector('[data-meet-teammate=panel]')`;
    const panel = () => js(`${P} ? ${P}.shadowRoot.querySelector('.box').innerText : ''`);
    const press = (t) => js(`(()=>{const b=[...${P}.shadowRoot.querySelectorAll('button')].find(b=>b.textContent.includes(${JSON.stringify(t)}));if(!b)return false;b.click();return true})()`);
    await wait(1800);
    ok('panel appears in the call', /Take notes/.test(await panel()), await panel());
    fs.writeFileSync(path.join(out, 'panel-start.png'), (await win.webContents.capturePage()).toPNG());

    // Before the notice nothing may be kept.
    await js(`document.getElementById('cc').click(); M.early = M.say('Asha Rao','This is said before anyone was told'); M.chat('Ravi','typed before the notice', new Date(Date.now()-300000)); 1`);
    await press('Post notice and start');
    await wait(2500);
    ok('notice is posted in the chat', await js(`M.msgs.some(m=>m.who==='me'&&/note-taking helper/.test(m.text))`));
    ok('notes are running', /Taking notes/.test(await panel()), await panel());

    await js(`M.say('Asha Rao','This is said before anyone was told and now the price', M.early); 1`);
    await wait(700);
    await js(`M.t1=M.say('Ravi','Let us make the'); 1`); await wait(600);
    await js(`M.say('Ravi','Let us make the price four',M.t1); 1`); await wait(600);
    await js(`M.say('Ravi','Let us make the price 499. That is final from me',M.t1); 1`); await wait(600);
    await js(`M.say('You','Yes, 499 works'); 1`); await wait(600);
    await js(`M.chat('Ravi','Use #1A7F5A, see https://example.com/brand?x=1'); 1`); await wait(700);
    // Meet redraws its caption list
    await js(`(()=>{const l=document.getElementById('list');l.replaceChildren(...[...l.children].map(c=>c.cloneNode(true)))})(); 1`); await wait(900);

    await js(`M.slide({title:'Home page'});M.share(true); 1`); await wait(2600);
    await js(`M.slide({title:'Home page',cursor:[300,300]}); 1`); await wait(2600);
    await js(`M.slide({title:'Home page',button:'#1a7f5a'}); 1`); await wait(3600);
    await js(`M.slide({title:'Home page',label:'Order today',button:'#1a7f5a'}); 1`); await wait(3600);
    await js(`M.slide({title:'Home page'}); 1`); await wait(3600);
    fs.writeFileSync(path.join(out, 'panel-running.png'), (await win.webContents.capturePage()).toPNG());
    ok('three different screens saved, cursor ignored', /3 saved/.test(await panel()), await panel());

    // Anyone can pause from the chat.
    await js(`M.chat('Meera','pause notes'); 1`); await wait(900);
    ok('a chat message pauses the notes', /Paused/.test(await panel()) && /Meera asked/.test(await panel()), await panel());
    await js(`M.p=M.say('Meera','private words during the pause'); 1`); await wait(900);
    await press('Resume'); await wait(1500);
    await js(`M.say('Meera','private words during the pause and this is public again',M.p); 1`); await wait(900);
    await js(`M.say('Nikhil','Please leave me out of this'); 1`); await wait(1200);
    ok('names can be left out', await js(`(()=>{const s=${P}.shadowRoot.querySelector('select');const o=[...s.options].find(o=>o.value==='Nikhil');if(!o)return false;s.value='Nikhil';s.dispatchEvent(new Event('change'));return true})()`));
    await wait(600);
    // Chat typed while the panel is closed is caught up at the end.
    await js(`document.getElementById('chatb').click(); M.chat('Ravi','Tagline: Fresh by 7 AM'); 1`); await wait(1200);
    ok('panel says the chat is closed', /Open the chat/.test(await panel()), await panel());

    // Finish, then read back what the extension stored.
    await press('Finish'); await wait(2500);
    const page = new BrowserWindow({ show: false, webPreferences: { session: ses } });
    await page.loadURL(`chrome-extension://${ext.id}/meetings.html`);
    await wait(500);
    const stored = await page.webContents.executeJavaScript(`ask({do:'list'}).then(l=>load(l[0].id))`, true);
    const all = stored.entries;
    const speech = all.filter((e) => e.kind === 'speech');
    const text = JSON.stringify(all);
    ok('title and code', stored.title === 'Bakery site weekly' && stored.code === 'abc-defg-hij', stored.title);
    ok('growing caption is one turn', speech.filter((e) => e.speaker === 'Ravi').length === 1 && speech.find((e) => e.speaker === 'Ravi').text === 'Let us make the price 499. That is final from me', speech);
    ok('"You" becomes the real name', speech.some((e) => e.speaker === 'Jay' && e.text === 'Yes, 499 works'), speech);
    ok('words before the notice stay out', !/before anyone was told/.test(text) && !/before the notice/.test(text), speech);
    ok('the same turn after the notice is kept', speech.some((e) => /now the price/.test(e.text)), speech);
    ok('words during the pause stay out', !/private words/.test(text) && /public again/.test(text), speech);
    ok('a person left out is gone', !/leave me out/.test(text) && !(stored.people || []).includes('Nikhil'), stored.people);
    const c = all.filter((e) => e.kind === 'chat');
    ok('chat has sender, text and the real link', c.some((e) => e.speaker === 'Ravi' && /#1A7F5A/.test(e.text) && e.links[0] === 'https://example.com/brand?x=1'), c);
    ok('chat typed with the panel closed is caught up', c.some((e) => /Fresh by 7 AM/.test(e.text) && e.approx), c);
    ok('the notice itself is not an entry', !c.some((e) => /note-taking helper/.test(e.text)), c);
    const s = all.filter((e) => e.kind === 'screen');
    ok('going back to a screen points to the first picture', s.length >= 4 && s[3].back && s[3].image === s[0].image, s);
    ok('presenter is named', s[0].speaker === 'Asha Rao', s[0]);
    ok('pictures are stored', Object.keys(stored.pictures).length === 3 && stored.pictures.p1.w === 1280);
    ok('one clock: entries are in order', all.every((e, i) => !i || e.t >= all[i - 1].t));
    ok('notice is on record', stored.notice.how === 'chat' && /note-taking helper/.test(stored.notice.text));
    fs.writeFileSync(path.join(out, 'captured.meeting.json'), JSON.stringify(stored));
    page.setSize(900, 900);
    await page.loadURL(`chrome-extension://${ext.id}/meetings.html?id=${encodeURIComponent(stored.id)}`); page.show(); await wait(700);
    fs.writeFileSync(path.join(out, 'meeting-page.png'), (await page.webContents.capturePage()).toPNG());

    // Second run: another language, no named region, silent seat, late joiner.
    await win.loadURL('https://meet.google.com/abc-defg-hij'); await wait(1600);
    await js(`(()=>{const c=[...${P}.shadowRoot.querySelectorAll('input[type=checkbox]')][0];c.click()})(); 1`); await wait(500);
    ok('silent seat turns mic and camera off', await js(`document.getElementById('mic').dataset.isMuted==='true'&&document.getElementById('camb').dataset.isMuted==='true'`));
    await js(`M.lang='कैप्शन'; 1`);
    await press('told everyone'); await wait(1200);
    await js(`M.say('Asha Rao','Second call works too'); 1`); await wait(900);
    ok('captions found in a Hindi page', /1 turn/.test(await panel()), await panel());
    await js(`(()=>{const r=M.region();r.removeAttribute('role');r.removeAttribute('aria-label');})(); 1`); await wait(10500);
    const p2 = await panel();
    ok('says so when captions vanish', /Not found/.test(p2) && /Point to them/.test(p2), p2);
    await press('Point to them'); await wait(200);
    const box = await js(`(()=>{const r=document.querySelector('.turn .w').getBoundingClientRect();return [r.left+5,r.top+5]})()`);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(box[0]), y: Math.round(box[1]), button: 'left', clickCount: 1 });
    win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(box[0]), y: Math.round(box[1]), button: 'left', clickCount: 1 });
    await wait(500);
    await js(`M.say('Ravi','Found again by pointing'); 1`); await wait(1200);
    ok('pointing at the captions brings them back', /2 turns/.test(await panel()), await panel());
    console.log(passed + ' passed');
  } catch (e) { console.error(e); process.exitCode = 1; }
  app.exit(process.exitCode || 0);
});
