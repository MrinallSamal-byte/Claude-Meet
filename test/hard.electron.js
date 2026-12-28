// Things that go wrong in real calls: the tab is reloaded, the person drops out and comes back,
// sharing stops and starts, somebody joins late, Hindi captions, the chat box is an editor.
const { app, BrowserWindow, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mt-hard-')));
app.disableHardwareAcceleration();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const ok = (name, cond, extra) => { if (cond) { passed++; console.log('ok   ' + name); } else { console.log('FAIL ' + name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 900)); process.exitCode = 1; } };

async function call(html) {
  const ses = session.fromPartition('persist:hard-' + Math.random());
  ses.protocol.handle('https', () => new Response(html, { headers: { 'content-type': 'text/html' } }));
  const ext = await ses.extensions.loadExtension(path.join(__dirname, '..', 'extension'));
  const win = new BrowserWindow({ width: 1280, height: 800, show: true, webPreferences: { session: ses, backgroundThrottling: false } });
  win.webContents.on('will-prevent-unload', (e) => e.preventDefault());
  win.webContents.on('console-message', (e) => /Uncaught|Meet Teammate/.test(e.message) && !/tabs.create/.test(e.message) && console.log('page:', e.message));
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const P = `document.querySelector('[data-meet-teammate=panel]')`;
  const page = new BrowserWindow({ show: false, webPreferences: { session: ses } });
  await page.loadURL(`chrome-extension://${ext.id}/meetings.html`);
  return {
    win, js, open: () => win.loadURL('https://meet.google.com/abc-defg-hij'),
    panel: () => js(`${P} ? ${P}.shadowRoot.querySelector('.box').innerText : ''`),
    press: (t) => js(`(()=>{const b=[...${P}.shadowRoot.querySelectorAll('button')].find(b=>b.textContent.includes(${JSON.stringify(t)}));if(!b)return false;b.click();return true})()`),
    store: (code) => page.webContents.executeJavaScript(code, true),
    all: () => page.webContents.executeJavaScript(`ask({do:'list'}).then(l=>Promise.all(l.map(m=>load(m.id))))`, true),
  };
}

app.whenReady().then(async () => {
  try {
    const html = fs.readFileSync(path.join(__dirname, 'fake-meet.html'), 'utf8');
    const reload = async () => {
      const c = await call(html); await c.open(); await wait(1600);
      await c.js(`document.getElementById('cc').click(); 1`); await c.press('Tell everyone and start'); await wait(1800);
      await c.js(`M.say('Asha Rao','The price goes to 279'); 1`); await wait(900);
      await c.js(`M.slide({title:'Home page'});M.share(true); 1`); await wait(2600);
      await c.open(); await wait(2600);
      ok('reload: it carries on without a press', /Listening/.test(await c.panel()), await c.panel());
      await c.js(`document.getElementById('cc').click(); 1`); await wait(300);
      await c.js(`M.say('Ravi','And the button turns green'); 1`); await wait(900);
      await c.js(`M.slide({title:'Contact'});M.share(true); 1`); await wait(2600);
      ok('reload: people aren’t told a second time', (await c.js(`M.msgs.filter(m=>/note-taking helper/.test(m.text)).length`)) === 0);
      // The connection drops, then the same tab is back in the call.
      await c.js(`M.bar=document.querySelector('.bar'); M.bar.remove(); 1`); await wait(1500);
      ok('drop: it says so', /You left the call/.test(await c.panel()), await c.panel());
      await c.js(`document.body.append(M.bar); M.region().remove(); document.getElementById('cc').click(); 1`); await wait(1600);
      await c.js(`M.say('Asha Rao','Back again, where were we'); 1`); await wait(1200);
      await c.press('Stop'); await wait(1800);
      const all = await c.all(); const m = all[0]; const said = m.entries.filter((e) => e.kind === 'speech').map((e) => e.text);
      ok('one record for the whole call', all.length === 1, all.map((x) => x.id));
      ok('nothing lost, nothing twice', JSON.stringify(said) === JSON.stringify(['The price goes to 279', 'And the button turns green', 'Back again, where were we']), said);
      ok('both screens are kept, each with its own name', Object.keys(m.pictures).length === 2, Object.keys(m.pictures));
      ok('the gaps are on record', m.entries.filter((e) => e.kind === 'event').length >= 3, m.entries.filter((e) => e.kind === 'event'));
    };
    const people = async () => {
      // This call's chat box is an editable div, as in some versions of Meet, and the page is in Hindi.
      const c = await call(html.replace(/<textarea[^>]*id="?ta"?[^>]*>.*?<\/textarea>/, (t) => `<div id="ta" contenteditable="true" role="textbox" aria-label="${(/aria-label="([^"]*)"/.exec(t) || [])[1] || 'Send a message'}" style="min-height:30px;border:1px solid"></div>`).replace("const v=$('ta').value;if(v){$('ta').value=''", "const v=$('ta').value||$('ta').innerText;if(v){$('ta').innerText=''"));
      await c.open(); await wait(1600);
      await c.js(`M.lang='कैप्शन'; document.getElementById('cc').click(); 1`); await c.press('Tell everyone and start'); await wait(2200);
      ok('the notice goes through an editor too', (await c.js(`M.msgs.filter(m=>/note-taking helper/.test(m.text)).length`)) === 1, await c.js('M.msgs'));
      await c.js(`M.a=M.say('आशा','दाम'); 1`); await wait(600); await c.js(`M.say('आशा','दाम दो सौ',M.a); 1`); await wait(600); await c.js(`M.say('आशा','दाम दो सौ उन्यासी कर दो।',M.a); 1`); await wait(900);
      await c.js(`M.say('रवि','ठीक है, यही रखते हैं'); 1`); await wait(900);
      await c.js(`M.slide({title:'Home page'});M.share(true); 1`); await wait(2600); await c.js(`M.share(false); 1`); await wait(1500);
      await c.js(`M.slide({title:'Home page'});M.share(true); 1`); await wait(2600);
      await c.press('Stop'); await wait(1800);
      const [m] = await c.all(); const said = m.entries.filter((e) => e.kind === 'speech').map((e) => e.text);
      ok('Hindi turns grow into one', JSON.stringify(said) === JSON.stringify(['दाम दो सौ उन्यासी कर दो।', 'ठीक है, यही रखते हैं']), said);
      ok('the same screen shared again isn’t saved twice', Object.keys(m.pictures).length === 1 && m.entries.filter((e) => e.kind === 'screen').length === 2, m.entries.filter((e) => e.kind === 'screen'));
    };
    const later = async () => {
      const c = await call(html); await c.open(); await wait(1600);
      await c.js(`document.getElementById('cc').click(); M.join('1'); 1`); await c.press('Tell everyone and start'); await wait(1800);
      await c.js(`M.say('Asha Rao','Morning call'); 1`); await wait(900);
      ok('the last words show in the panel', /Morning call/.test(await c.panel()), await c.panel());
      await c.js(`document.getElementById('leave').click(); 1`); await wait(1300);
      await c.store(`chrome.storage.local.get('active').then(({active})=>chrome.storage.local.set({active:{...active,at:Date.now()-3*3600e3,tab:'x'}}))`); await wait(200);
      await c.open(); await wait(2500);
      ok('a later call on the same link starts with nothing on', /Take notes/.test(await c.panel()), await c.panel());
      await c.js(`document.getElementById('cc').click(); M.say('Client','Our budget is secret'); 1`); await wait(1200);
      const all = await c.all(); ok('nobody new is on the record, and the first call is closed', all.length === 1 && !/budget/.test(JSON.stringify(all)) && !!all[0].endedAt, all.map((m) => m.entries));
      // Now a short drop, and somebody new is there when it comes back.
      await c.press('Tell everyone and start'); await wait(2000); const n = await c.js(`M.msgs.length`);
      await c.press('Pause'); await wait(300); await c.js(`document.getElementById('chatb').click(); M.chat('Ravi','my salary is 90k'); 1`); await wait(300); await c.press('Resume'); await wait(2200);
      ok('chat typed in a pause stays out', !/salary/.test(JSON.stringify(await c.all())), await c.js('M.msgs'));
      await c.js(`document.getElementById('ta').value='half a thought'; M.chat('Ravi','“Pause notes” please'); 1`); await wait(900);
      ok('quotes around the words don’t matter', /Paused/.test(await c.panel()), await c.panel());
      await c.press('Resume'); await wait(1800);
      ok('a half-written message comes back', (await c.js(`document.getElementById('ta').value`)) === 'half a thought', await c.js(`document.getElementById('ta').value`));
      await c.press('Stop'); await wait(1500);
      ok('after Stop the panel says so', /Saved/.test(await c.panel()) && !/Listening/.test(await c.panel()), await c.panel());
    };
    await Promise.all([reload(), people(), later()]);
    console.log(passed + ' passed');
  } catch (e) { console.error(e); process.exitCode = 1; }
  app.exit(process.exitCode || 0);
});
