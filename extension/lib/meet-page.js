// Everything that knows what Google Meet's page looks like is in this one file.
// Meet has no official way to read captions, so each reader tries what the page says about
// itself first (roles, labels, icon names) and falls back to its shape. When Meet changes,
// this is the only file to mend. What was relied on, and when it was seen: docs/MEET_PAGE.md
(function (root) {
  const MT = (root.MT = root.MT || {});
  const squash = MT.captions.squash;

  const CAPTION_WORDS = /caption|untertitel|sous-titres|subt[ií]tulos|legendas|sottotitoli|ondertiteling|napisy|субтитры|字幕|자막|कैप्शन|ক্যাপশন|captions/i;
  const NOT_TEXT = 'i, svg, style, script, button, [role="button"], [role="combobox"], [role="listbox"], [role="menu"], [role="tooltip"], select, input, textarea';
  const CLOCK = /(?:^|\s)(\d{1,2})[:.](\d{2})\s*([AaPp])?\.?\s*[Mm]?\.?(?=\s|$)/;

  const visible = (el) => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };

  // Icon names such as "call_end" are the same in every language.
  function byIcon(names) {
    for (const i of document.querySelectorAll('i')) {
      if (!names.includes(i.textContent.trim())) continue;
      const b = i.closest('button, [role="button"]');
      if (b && visible(b)) return b;
    }
    return null;
  }
  const byLabel = (re, sel) => [...document.querySelectorAll(sel || 'button, [role="button"]')].find((b) => re.test(b.getAttribute('aria-label') || '') && visible(b)) || null;

  function textOf(el) {
    let out = '';
    const walk = (n) => {
      if (n.nodeType === 3) out += n.nodeValue;
      else if (n.nodeType === 1) {
        if (n.matches(NOT_TEXT)) return;
        if (n.tagName === 'IMG') { if (n.alt && !/^https?:/.test(n.alt) && n.alt.length < 5) out += n.alt; return; }
        if (n.tagName === 'BR') out += '\n';
        const block = /^(DIV|P|LI|UL|OL|H\d)$/.test(n.tagName);
        if (block && out && !/\s$/.test(out)) out += ' ';
        n.childNodes.forEach(walk);
      }
    };
    walk(el);
    return out;
  }

  // Elements that hold words of their own, in reading order.
  function leaves(el) {
    const out = [];
    const walk = (n) => {
      if (n.nodeType !== 1 || n.matches(NOT_TEXT)) return;
      if ([...n.childNodes].some((c) => c.nodeType === 3 && c.nodeValue.trim())) { out.push(n); return; }
      [...n.children].forEach(walk);
    };
    walk(el);
    return out;
  }

  const inCall = () => !!(byIcon(['call_end']) || byLabel(/leave call/i));

  function meeting() {
    const code = (location.pathname.match(/[a-z]{3,4}-[a-z]{3,4}-[a-z]{3,4}/) || [''])[0];
    const title = squash(document.title.replace(/^(\(\d+\)\s*)?(Google\s+)?Meet\s*[-–:|]\s*/i, '').replace(/\s*[-–|]\s*Google Meet$/i, ''));
    return { code, title: title && title !== code && !/^(google )?meet$/i.test(title) ? title : '' };
  }

  // ---- captions ---------------------------------------------------------------------

  let taughtCaptions = null;

  function captionRegion() {
    if (taughtCaptions && visible(taughtCaptions)) return taughtCaptions;
    const named = [...document.querySelectorAll('[role="region"][aria-label], [aria-live][aria-label]')].find((r) => CAPTION_WORDS.test(r.getAttribute('aria-label')));
    if (named) return named;
    // Shape: a live area that holds a small round picture next to words.
    return [...document.querySelectorAll('[aria-live], [role="region"]')].find((r) => {
      if (!visible(r) || r.closest('[data-meet-teammate]') || r.querySelector('[data-message-id]')) return false;
      const img = r.querySelector('img');
      if (!img) return false;
      const box = img.getBoundingClientRect();
      return box.width > 0 && box.width <= 72 && leaves(r).length >= 2;
    }) || null;
  }

  function turnsIn(region) {
    const items = [];
    for (const img of region.querySelectorAll('img')) {
      let node = img;
      while (node.parentElement && node.parentElement !== region && node.parentElement.querySelectorAll('img').length === 1) node = node.parentElement;
      if (node !== img && !items.includes(node)) items.push(node);
      else if (node === img && img.parentElement === region && !items.includes(region)) items.push(region);
    }
    if (items.length) return items;
    // No pictures: take the shallowest children that hold a name and some words.
    let level = [...region.children];
    for (let depth = 0; depth < 5 && level.length; depth++) {
      const good = level.filter((n) => leaves(n).length >= 2);
      const single = good.length === 1 && good[0].children.length === 1;
      if (good.length && !single) return good;
      level = level.flatMap((n) => [...n.children]);
    }
    return [];
  }

  function readTurn(item) {
    const parts = leaves(item);
    if (parts.length < 2) return null;
    const name = parts[0];
    let branch = name;
    while (branch.parentElement !== item && !parts.slice(1).some((p) => branch.parentElement.contains(p))) branch = branch.parentElement;
    const words = [];
    for (let n = branch.nextSibling; n; n = n.nextSibling) words.push(n.nodeType === 3 ? n.nodeValue : n.nodeType === 1 && !n.matches(NOT_TEXT) ? textOf(n) : '');
    // Words can also sit beside the name's parent.
    for (let up = branch.parentElement; up && up !== item; up = up.parentElement) for (let n = up.nextSibling; n; n = n.nextSibling) if (n.nodeType === 1 && !n.matches(NOT_TEXT)) words.push(textOf(n));
    const speaker = squash(textOf(name));
    const text = squash(words.join(' '));
    if (!speaker || !text || speaker.length > 80) return null;
    return { speaker, text };
  }

  const keys = new WeakMap();
  let nextKey = 0;
  const keyOf = (el) => { if (!keys.has(el)) keys.set(el, ++nextKey); return keys.get(el); };

  function captions() {
    const region = captionRegion();
    if (!region) return { found: false, rows: [] };
    const rows = [];
    for (const item of turnsIn(region)) {
      const turn = readTurn(item);
      if (turn) rows.push({ key: keyOf(item), speaker: turn.speaker, text: turn.text });
    }
    return { found: true, rows };
  }

  // Captions are switched on only for this browser. Nobody else sees a difference.
  function turnCaptionsOn() {
    if (captionRegion()) return true;
    const b = byIcon(['closed_caption_off', 'closed_caption_disabled']) || byLabel(/turn on captions/i);
    if (b) b.click();
    return !!b;
  }

  // ---- chat -------------------------------------------------------------------------

  function realLink(href) {
    try {
      const u = new URL(href);
      const inner = /(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/url' ? u.searchParams.get('q') || u.searchParams.get('url') : null;
      return inner && /^https?:/.test(inner) ? inner : u.href;
    } catch { return ''; }
  }

  function headerAbove(message) {
    let node = message;
    for (let up = 0; up < 4 && node.parentElement; up++) {
      for (let n = node.previousElementSibling; n; n = n.previousElementSibling) {
        if (n.matches('[data-message-id]') || n.querySelector('[data-message-id]')) continue;
        const text = squash(textOf(n));
        const all = text.match(new RegExp(CLOCK.source, 'g')) || [];
        if (all.length === 1) return { name: squash(text.replace(CLOCK, ' ')), clock: text.match(CLOCK) };
        if (all.length > 1) return null;
      }
      node = node.parentElement;
      if (node.querySelectorAll('[data-message-id]').length > 200) break;
    }
    return null;
  }

  function clockToday(match, now) {
    if (!match) return null;
    let h = +match[1];
    const half = (match[3] || '').toLowerCase();
    if (half === 'p' && h < 12) h += 12;
    if (half === 'a' && h === 12) h = 0;
    const d = new Date(now);
    d.setHours(h, +match[2], 0, 0);
    if (d.getTime() - now > 60000) d.setDate(d.getDate() - 1);
    return d.getTime();
  }

  function composer() {
    return [...document.querySelectorAll('textarea, [contenteditable="true"][role="textbox"], [contenteditable="true"]')].find((el) => {
      if (!visible(el) || el.closest('[data-meet-teammate]')) return false;
      let label = '';
      for (let n = el, i = 0; n && i < 4; n = n.parentElement, i++) label += ' ' + (n.getAttribute('aria-label') || '') + ' ' + (n.getAttribute('placeholder') || '');
      return /send a message|message|history is|nachricht|mensaje|संदेश/i.test(label);
    }) || null;
  }

  function chat(now) {
    const seen = new Set();
    const messages = [];
    for (const el of document.querySelectorAll('[data-message-id]')) {
      const id = el.getAttribute('data-message-id');
      if (!id || seen.has(id) || el.matches('button, [role="button"]') || el.closest('[data-meet-teammate]')) continue;
      const text = textOf(el).replace(/[ \t]+/g, ' ').trim();
      if (!text) continue;
      seen.add(id);
      const head = headerAbove(el);
      const links = [...el.querySelectorAll('a[href]')].map((a) => realLink(a.href)).filter(Boolean);
      messages.push({ id, text, links, speaker: head && head.name ? head.name : 'You', printed: head ? clockToday(head.clock, now) : null });
    }
    return { open: !!composer() || messages.length > 0, messages };
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  async function openChat() {
    if (composer()) return true;
    const b = byIcon(['chat', 'chat_bubble', 'chat_bubble_outline']) || byLabel(/chat with everyone|^chat/i);
    if (!b) return false;
    b.click();
    for (let i = 0; i < 20 && !composer(); i++) await wait(150);
    return !!composer();
  }

  async function sendChat(text) {
    if (!(await openChat())) return false;
    const box = composer();
    if (!box) return false;
    // Somebody may be in the middle of writing. Their words come back afterwards.
    const area = box.tagName === 'TEXTAREA';
    const draft = area ? box.value : box.innerText.trim();
    const write = (t) => {
      box.focus();
      if (area) {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, t);
        box.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        getSelection().selectAllChildren(box);
        document.execCommand(t ? 'insertText' : 'delete', false, t);
      }
    };
    write(text);
    await wait(250);
    const start = text.slice(0, 40);
    const landed = () => chat(Date.now()).messages.some((m) => squash(m.text).startsWith(squash(start)));
    const already = chat(Date.now()).messages.filter((m) => squash(m.text).startsWith(squash(start))).length;
    const arrived = () => chat(Date.now()).messages.filter((m) => squash(m.text).startsWith(squash(start))).length > already;
    const near = box.closest('[role="complementary"], aside') || document;
    const send = [...near.querySelectorAll('button, [role="button"]')].find((b) => visible(b) && !b.disabled && (/^send/i.test(b.getAttribute('aria-label') || '') || [...b.querySelectorAll('i')].some((i) => i.textContent.trim() === 'send')));
    if (send) send.click();
    for (let i = 0; i < 12 && !arrived(); i++) await wait(150);
    if (!arrived()) {
      for (const type of ['keydown', 'keypress', 'keyup']) box.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
      for (let i = 0; i < 12 && !arrived(); i++) await wait(150);
    }
    const ok = arrived() && landed();
    if (draft && draft !== text) write(draft);
    else if (!ok) write('');
    return ok;
  }

  // ---- shared screen ----------------------------------------------------------------

  let taughtScreen = null;
  const SHARE_WORDS = /presentation|presenting|präsentation|présentation|presentación|apresentação|प्रेज़ेंटेशन|प्रस्तुत/i;

  function sharedScreen() {
    if (taughtScreen && taughtScreen.isConnected && taughtScreen.videoWidth) return { video: taughtScreen, presenter: '' };
    const videos = [...document.querySelectorAll('video')].filter((v) => v.videoWidth > 0 && visible(v));
    if (!videos.length) return null;
    const area = (v) => { const r = v.getBoundingClientRect(); return r.width * r.height; };
    let best = null;
    for (const v of videos) {
      for (let n = v, i = 0; n && n !== document.body && i < 8; n = n.parentElement, i++) {
        if (n.querySelectorAll('video').length > 1) break;
        const label = [n.getAttribute('aria-label') || '', ...[...n.querySelectorAll('[aria-label]')].map((x) => x.getAttribute('aria-label')), textOf(n)].join(' ');
        if (!SHARE_WORDS.test(label)) continue;
        const words = squash(textOf(n)).match(/^(.{1,60}?)\s*(?:\((?:your )?presentation|is presenting|'s presentation)/i);
        if (!best || area(v) > area(best.video)) best = { video: v, presenter: words ? words[1] : '' };
        break;
      }
    }
    if (best) return best;
    return null;
  }
  // Somebody presents, but it isn't clear which picture that is. It's never guessed, because
  // the biggest one may be a face.
  const presenting = () => !!(byIcon(['stop_screen_share', 'cancel_presentation']) || byLabel(/stop presenting/i) || [...document.querySelectorAll('[aria-live], [role="status"], [role="heading"]')].find((e) => visible(e) && /is presenting|you are presenting|you're presenting/i.test(e.textContent)));

  // ---- people and the quiet seat ----------------------------------------------------

  const people = () => new Set([...document.querySelectorAll('[data-participant-id]')].map((e) => e.getAttribute('data-participant-id')));

  // How many are in the call, as Meet's own people button says it, or null. In a big call only
  // some of them have a picture on the page, and which ones changes all the time.
  function total() {
    for (const b of document.querySelectorAll('[data-panel-id="1"], button[aria-label], [role="button"][aria-label]')) {
      const label = b.getAttribute('aria-label') || '';
      if (b.getAttribute('data-panel-id') !== '1' && !/^(?:people|show everyone|participants|लोग)(?![\p{L}\p{M}])/iu.test(label)) continue;
      const n = /(?<![\d:])\d{1,3}(?![\d:])/.exec(label) || [b, b.parentElement].map((e) => (e ? leaves(e).map((x) => /^\s*\d{1,3}\s*$/.exec(x.textContent)).find(Boolean) : null)).find(Boolean);
      if (n) return +n[0];
    }
    return null;
  }

  function selfName() {
    const el = document.querySelector('[data-self-name]');
    return el ? squash(el.getAttribute('data-self-name')) : '';
  }

  function liveDevices() {
    const on = [];
    for (const b of document.querySelectorAll('button[data-is-muted="false"], [role="button"][data-is-muted="false"]')) {
      if (!visible(b)) continue;
      const icon = [...b.querySelectorAll('i')].map((i) => i.textContent.trim()).join(' ');
      if (/videocam/.test(icon) || /camera/i.test(b.getAttribute('aria-label') || '')) on.push({ what: 'camera', button: b });
      else if (/\bmic/.test(icon) || /microphone/i.test(b.getAttribute('aria-label') || '')) on.push({ what: 'mic', button: b });
    }
    return on;
  }

  const names = () => [...new Set([...document.querySelectorAll('[data-participant-id]')].map((e) => squash(((e.querySelector('[data-self-name]') || e).getAttribute('data-self-name')) || ((leaves(e).find((x) => /\p{L}{2}/u.test(x.textContent)) || {}).textContent) || '')).map((n) => n.replace(/\s*\((?:.*presentation.*|you)\)$/i, '')).filter((n) => n && n.length < 80))];

  // ---- the teammate's own seat: hand, microphone, joining --------------------------------

  const handButton = () => byIcon(['back_hand', 'front_hand', 'pan_tool']) || byLabel(/raise hand|lower hand|हाथ/i);
  // null when the button isn't there.
  function handUp() {
    const b = handButton();
    if (!b) return null;
    const on = b.getAttribute('aria-pressed');
    return on === 'true' || (on === null && /lower|नीचे/i.test(b.getAttribute('aria-label') || ''));
  }
  function hand(up) { const is = handUp(); if (is === null) return false; if (is !== up) handButton().click(); return true; }

  const micButton = () => [...document.querySelectorAll('button[data-is-muted], [role="button"][data-is-muted]')].find((b) => visible(b) && ([...b.querySelectorAll('i')].some((i) => /^mic/.test(i.textContent.trim())) || /microphone/i.test(b.getAttribute('aria-label') || ''))) || null;
  const micOn = () => { const b = micButton(); return b ? b.getAttribute('data-is-muted') === 'false' : null; };
  // Presses Meet's own button. False when the host has switched microphones off.
  async function mic(on) {
    for (let i = 0; i < 12; i++) {
      const b = micButton();
      if (!b) return false;
      if (micOn() === on) return true;
      if (b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
      if (i % 6 === 0) b.click();
      await wait(50);
    }
    return micOn() === on;
  }

  const JOIN = /^(join now|join|join anyway|अभी शामिल हों|शामिल हों)$/i;
  const ASK = /^(ask to join|शामिल होने के लिए कहें|शामिल होने का अनुरोध करें)$/i;
  // What stands on the page before the call.
  // Meet's own page after a call says that it's over. Without it, it may be a dropped line.
  function ended() { const t = squash(document.body.innerText).slice(0, 4000); return /you.ve been removed|removed you from/i.test(t) ? 'removed' : /you(?:.ve)? left the|\brejoin\b|return(?:ing)? to home|(?:call|meeting) (?:has )?ended|आपने (?:कॉल|मीटिंग)/i.test(t) ? 'gone' : ''; }
  function lobby() {
    const text = squash(document.body.innerText).slice(0, 4000);
    if (/you can.t join this (?:video )?call|denied your request|someone in the call denied|not allowed to join/i.test(text)) return { stop: 'denied', text: '' };
    if (/no one responded to your request/i.test(text)) return { stop: 'nobody', text: '' };
    if (/you.ve been removed|removed you from/i.test(text)) return { stop: 'removed', text: '' };
    if (/check your meeting code|invalid video call|this meeting (?:code|link) (?:isn.t|has)|meeting (?:has )?(?:ended|expired)|couldn.t find the meeting/i.test(text)) return { stop: 'no-meeting', text: '' };
    if (/verify (?:that )?you.re (?:human|not a robot)|unusual traffic|recaptcha/i.test(text)) return { stop: 'check', text: '' };
    const buttons = [...document.querySelectorAll('button, [role="button"]')].filter((b) => visible(b) && !b.closest('[data-meet-teammate]'));
    const label = (b) => squash(textOf2(b));
    if ([...document.querySelectorAll('input[type="text"]')].some((i) => visible(i) && /your name|नाम/i.test((i.getAttribute('aria-label') || '') + (i.placeholder || ''))) || buttons.some((b) => /^sign in$/i.test(label(b)))) return { stop: 'signed-out', text: '' };
    if (buttons.some((b) => /^switch here$/i.test(label(b)))) return { stop: 'already', text: '' };
    const asking = /asking to (?:be let in|join)|you.ll join (?:the call )?when someone lets you in|please wait until a meeting host/i.test(text);
    const now = buttons.find((b) => JOIN.test(label(b)) && !b.disabled);
    const ask = buttons.find((b) => ASK.test(label(b)) && !b.disabled);
    return { button: now || ask || null, kind: now ? 'now' : ask ? 'ask' : null, asking, shown: selfName() || '?' };
  }
  function textOf2(el) { let out = ''; const walk = (n) => { if (n.nodeType === 3) out += n.nodeValue; else if (n.nodeType === 1 && !/^(I|SVG|STYLE)$/i.test(n.tagName)) n.childNodes.forEach(walk); }; walk(el); return out; }
  function cancelAsk() { const b = [...document.querySelectorAll('button')].find((x) => visible(x) && /^cancel$/i.test(squash(textOf2(x)))); if (b) b.click(); }
  function leaveCall() { const b = byIcon(['call_end']) || byLabel(/leave call/i); if (b) b.click(); return !!b; }

  // ---- when a reader fails, the user can point ----------------------------------------

  function point(what) {
    return new Promise((done) => {
      const veil = document.createElement('div');
      veil.setAttribute('data-meet-teammate', 'veil');
      veil.style.cssText = 'position:fixed;inset:0;z-index:2147483646;cursor:crosshair;background:rgba(20,20,20,.12)';
      const stop = (value) => { veil.remove(); removeEventListener('keydown', esc, true); done(value); };
      const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); stop(false); } };
      addEventListener('keydown', esc, true);
      veil.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const under = document.elementsFromPoint(e.clientX, e.clientY).filter((n) => n !== veil && !n.closest('[data-meet-teammate]'));
        if (what === 'screen') {
          const v = under.find((n) => n.tagName === 'VIDEO') || [...document.querySelectorAll('video')].find((n) => { const r = n.getBoundingClientRect(); return n.videoWidth && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; });
          if (v) taughtScreen = v;
          return stop(!!v);
        }
        for (let n = under[0]; n && n !== document.body; n = n.parentElement) {
          const turns = turnsIn(n).map(readTurn).filter(Boolean);
          if (turns.length) { taughtCaptions = n.parentElement && turnsIn(n.parentElement).length >= turns.length && n.parentElement !== document.body ? n.parentElement : n; return stop(true); }
        }
        stop(false);
      });
      document.documentElement.append(veil);
    });
  }

  MT.page = { inCall, meeting, captions, turnCaptionsOn, chat, openChat, sendChat, sharedScreen, presenting, people, total, selfName, names, liveDevices, handUp, hand, mic, micOn, lobby, ended, cancelAsk, leaveCall, point, _reset() { taughtCaptions = taughtScreen = null; } };
})(globalThis);
