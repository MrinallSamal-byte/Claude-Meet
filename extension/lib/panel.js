// The small panel inside the Meet tab. Only this browser shows it.
(function (root) {
  const MT = (root.MT = root.MT || {});
  const NOTICE = 'I’m using a note-taking helper in this call. It saves the captions, this chat and the shared screen on my computer. After the call an AI, Claude or Google’s, sorts them under my account. If you’d rather not, type pause notes here and it stops.';
  const AGAIN = 'Notes are on again. Type pause notes here to stop them.';

  const CSS = `
  :host{all:initial}
  *{box-sizing:border-box;margin:0;font:inherit;color:inherit;letter-spacing:inherit}
  .box{position:fixed;left:20px;bottom:96px;z-index:2147483645;width:244px;font:400 13px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1b1b19;background:#fbfaf7;border-radius:14px;box-shadow:0 1px 2px rgba(0,0,0,.2),0 12px 32px rgba(0,0,0,.28);overflow:hidden}
  .box.small{width:auto}
  .head{display:flex;align-items:center;gap:8px;padding:11px 8px 11px 14px;cursor:grab;user-select:none}
  .head b{font-weight:600;flex:1}
  .dot{width:8px;height:8px;border-radius:50%;background:#b9b6ab;flex:none}
  .on .dot{background:#1f7a4d}.paused .dot{background:#c27c0e}
  .body{padding:0 14px 14px;display:grid;gap:10px}
  .small .body{display:none}
  p{color:#55534b}
  textarea,input[type=text]{width:100%;border:1px solid #dcd9ce;border-radius:8px;padding:8px 9px;background:#fff;resize:vertical;font-size:12.5px;line-height:1.4}
  textarea{min-height:104px;field-sizing:content;max-height:190px}
  button{border:0;border-radius:8px;padding:9px 12px;background:#ece9df;cursor:pointer;font-weight:550}
  button:hover{background:#e2decf}
  button.main{background:#1b1b19;color:#fbfaf7}button.main:hover{background:#35342f}
  button.bare{background:none;padding:4px 6px;font-weight:400;color:#55534b;line-height:1}button.bare:hover{background:#ece9df}
  button.link{background:none;padding:0;text-align:left;font-weight:400;color:#55534b;text-decoration:underline;text-underline-offset:2px}
  button:focus-visible,textarea:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #2d5bd7;outline-offset:2px}
  .row{display:flex;gap:8px}.row>*{flex:1}
  .last{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .body.in{padding:0}.links{display:flex;justify-content:space-between}
  .say{background:#fdf1dc;color:#6b3d00;border-radius:8px;padding:8px 10px}
  select{width:100%;border:1px solid #dcd9ce;border-radius:8px;padding:7px;background:#fff}
  @media (prefers-color-scheme:dark){.box{background:#1d1d1b;color:#f1efe8}p,button.link,button.bare{color:#a9a69b}textarea,input[type=text],select{background:#262623;border-color:#3b3a35}button{background:#33322e}button:hover{background:#403f39}button.main{background:#f1efe8;color:#1d1d1b}button.main:hover{background:#fff}button.bare,button.link{background:none}button.bare:hover{background:#33322e}.say{background:#3a2c12;color:#f3d6a0}.dot{background:#66645c}.on .dot{background:#4cba83}.paused .dot{background:#e0a13b}}`;

  const el = (tag, props, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) k in n ? (n[k] = v) : n.setAttribute(k, v);
    n.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
    return n;
  };
  const clock = (ms) => { const s = Math.floor(ms / 1000); return (s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') : Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0'); };

  MT.panel = function ({ recorder, page, storage }) {
    const host = el('div', { 'data-meet-teammate': 'panel' });
    const shadow = host.attachShadow({ mode: 'open' });
    const box = el('section', { className: 'box', 'aria-label': 'Meet Teammate' });
    shadow.append(el('style', { textContent: CSS }), box);
    let view = 'ready';
    let small = false;
    let problem = '';
    let busy = false;
    let words = false; // the notice is open for a look
    let more = false;
    const saved = { notice: NOTICE, name: '' };
    storage.get(['notice', 'name']).then((v) => { Object.assign(saved, Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== ''))); draw(); });
    const keep = (k, v) => { saved[k] = v; storage.set({ [k]: v }); };

    const head = (title, extra) => el('div', { className: 'head' }, el('span', { className: 'dot' }), el('b', { textContent: title }), extra, el('button', { className: 'bare', textContent: small ? '+' : '–', title: small ? 'Open' : 'Make small', 'aria-label': small ? 'Open' : 'Make small', onclick: () => { small = !small; draw(); } }));

    async function begin(how) {
      busy = true; problem = ''; draw();
      page.turnCaptionsOn();
      if (how === 'chat' && !(await page.sendChat(saved.notice))) {
        busy = false;
        problem = 'The notice couldn’t be posted. Copy it into the chat yourself, or tell everyone, then press “I’ve told everyone”.'; words = true;
        return draw();
      }
      other = false; try { await recorder.start({ how, text: how === 'chat' ? saved.notice : '' }, page.selfName() || saved.name); } catch { problem = 'Notes couldn’t start. Reload this tab and try again.'; }
      busy = false;
      draw();
    }

    const savedView = () => [head('Saved'), el('div', { className: 'body' }, el('p', { textContent: 'The meeting is in your Downloads. It’s on the list in Meet Teammate, too.' }), el('button', { textContent: 'Start again', onclick: () => { recorder.saved = 0; draw(); } }))];
    const moved = () => [head('Going on in your other Meet tab')];
    function ready() {
      return [head('Take notes'), el('div', { className: 'body' },
        el('p', { textContent: 'This posts a short notice in the chat, then starts.' }),
        words && el('textarea', { value: saved.notice, 'aria-label': 'Notice for the chat', onchange: (e) => keep('notice', e.target.value.trim() || NOTICE) }),
        !page.selfName() && el('input', { type: 'text', value: saved.name, placeholder: 'Your name in this call', 'aria-label': 'Your name in this call', onchange: (e) => keep('name', e.target.value.trim()) }),
        problem && el('div', { className: 'say', role: 'alert', textContent: problem }),
        el('button', { className: 'main', disabled: busy, textContent: busy ? 'Posting…' : 'Tell everyone and start', onclick: () => begin('chat') }),
        problem && el('button', { textContent: 'Copy the notice', onclick: (e) => navigator.clipboard.writeText(saved.notice).then(() => (e.target.textContent = 'Copied')) }),
        el('div', { className: 'links' }, !words && el('button', { className: 'link', textContent: 'See the notice', onclick: () => { words = true; draw(); } }), el('button', { className: 'link', textContent: 'I’ve told everyone', onclick: () => begin('said') })))];
    }

    const away = () => [head('You left the call'), el('div', { className: 'body' }, el('p', { textContent: 'Join again within three minutes and it carries on.' }), el('button', { className: 'main', textContent: 'Stop now', onclick: () => recorder.finish().finally(() => host.remove()) }))];

    // Only the one thing that needs a hand right now, if anything does.
    function attention(t) {
      const { seen, counts } = recorder;
      if (!seen.captions && t > 8000) return ['Captions are off, so nothing is written down.', el('button', { textContent: 'Turn captions on', onclick: () => page.turnCaptionsOn() }), el('button', { className: 'link', textContent: 'I can see captions. Let me click them', onclick: () => page.point('captions') })];
      if (seen.captions && !counts.speech && t > 45000) return ['No words have arrived yet.', el('button', { className: 'link', textContent: 'I can see captions. Let me click them', onclick: () => page.point('captions') })];
      if (counts.speech && t - seen.lastSpeech > 300000) return [`No words for ${Math.floor((t - seen.lastSpeech) / 60000)} minutes. Are the captions still on?`];
      if (!seen.chat && t > 8000) return ['The chat is closed, so “pause notes” can’t be seen.', el('button', { textContent: 'Open the chat', onclick: () => page.openChat() })];
      if (!seen.screen && page.presenting()) return ['Is a screen being shared? It isn’t clear which picture it is.', el('button', { textContent: 'Point to it', onclick: () => page.point('screen') })];
      return [];
    }
    function running() {
      const { seen } = recorder;
      const t = recorder.t();
      const paused = recorder.state === 'paused';
      const [note, ...fix] = paused ? [] : attention(t);
      const names = [...recorder.names].filter((n) => n && n !== recorder.selfName && n !== 'Unknown speaker').sort();
      return [head(paused ? 'Paused' : 'Listening', el('span', { textContent: clock(t) })), el('div', { className: 'body' },
        recorder.message && el('div', { className: 'say', role: 'status', textContent: recorder.message }),
        note && el('div', { className: 'say', role: 'status', textContent: note }), ...fix,
        !note && !recorder.message && recorder.last && el('p', { className: 'last', textContent: recorder.last.length > 34 ? '…' + recorder.last.slice(-34) : recorder.last }),
        el('div', { className: 'row' }, paused ? el('button', { textContent: 'Resume', onclick: () => recorder.resume(AGAIN) }) : el('button', { textContent: 'Pause', onclick: () => recorder.pause() }), el('button', { className: 'main', textContent: 'Stop', onclick: () => recorder.finish() })),
        !more ? el('button', { className: 'link', textContent: 'More', onclick: () => { more = true; draw(); } }) : el('div', { className: 'body in' }, el('p', { textContent: `Saved so far: ${of(recorder.counts.speech, 'turn')}, ${of(recorder.counts.chat, 'chat message')}, ${of(recorder.counts.screens, 'screen')}.` }),
          names.length > 0 ? el('select', { 'aria-label': 'Leave someone out', onchange: (e) => { if (e.target.value) recorder.leaveOut(e.target.value); } }, el('option', { value: '', textContent: 'Leave someone out…' }), ...names.map((n) => el('option', { value: n, textContent: n }))) : el('p', { textContent: 'Here you can leave someone out, once they’ve spoken.' })))];
    }

    // The teammate's own seat needs nobody at this window. It only says how it is.
    let chair = null; let trouble = '';
    const seated = () => [head('Your AI teammate’s seat'), el('div', { className: 'body' }, el('p', { textContent: trouble || (recorder.state === 'on' ? 'Listening. It speaks only when somebody asks it to.' : recorder.state === 'paused' ? 'Paused from the chat.' : 'Getting ready.') }), recorder.message && el('div', { className: 'say', role: 'status', textContent: recorder.message }), recorder.state === 'paused' && el('button', { textContent: 'Resume', onclick: () => recorder.resume(AGAIN) }))];

    const of = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    let last = '';
    function draw() {
      const state = recorder.state;
      box.className = 'box ' + (small ? 'small ' : '') + (state === 'on' ? 'on' : state);
      const active = shadow.activeElement;
      if (active && /^(TEXTAREA|INPUT|SELECT)$/.test(active.tagName) && state === last) return; // don't pull a field away from someone typing
      const place = active && active.textContent;
      last = state;
      box.replaceChildren(...(chair && chair.join ? seated() : state === 'idle' ? (other ? moved() : recorder.saved ? savedView() : ready()) : state === 'left' ? away() : running()));
      if (place) [...box.querySelectorAll('button')].find((b) => b.textContent === place)?.focus();
    }
    recorder.onChange = () => { if (recorder.state !== last) draw(); };
    let timer;
    let other = false;

    box.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('.head') || e.target.closest('button')) return;
      const r = box.getBoundingClientRect();
      const dx = e.clientX - r.left;
      const dy = e.clientY - r.top;
      const move = (m) => { box.style.left = Math.min(innerWidth - r.width, Math.max(0, m.clientX - dx)) + 'px'; box.style.bottom = Math.min(innerHeight - r.height, Math.max(0, innerHeight - (m.clientY - dy) - r.height)) + 'px'; };
      const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
    });
    // Meet's own shortcuts must not fire while someone types here.
    for (const type of ['keydown', 'keyup', 'keypress']) host.addEventListener(type, (e) => e.stopPropagation());

    return {
      show() { document.documentElement.append(host); draw(); clearInterval(timer); timer = setInterval(() => recorder.state !== 'idle' && draw(), 1000); },
      elsewhere() { other = true; draw(); },
      hide() { clearInterval(timer); host.remove(); },
      draw,
      seat(plan, why = '') { chair = plan || chair; trouble = why; if (host.isConnected) draw(); },
      view,
    };
  };
  MT.NOTICE = NOTICE;
})(globalThis);
