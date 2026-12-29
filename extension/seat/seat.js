// The teammate's own seat in the call. It talks to the app on this computer through the
// extension's background page, and does in Meet only what a person in that seat could do:
// join once, post the notice, press the hand, open its microphone while it speaks.
(function () {
  const MT = globalThis.MT;
  const page = MT.page;
  const LIMIT = { lobby: 60000, wait: 600000, alone: 180000, first: 900000 };

  MT.seat = function ({ recorder, panel }) {
    let port = null;
    let live = false; // the app answers
    let plan = null; // what the app wants for this call
    let pressed = 0; let joined = 0; let told = 0; let since = Date.now(); let alone = 0; let speaking = null; let hand = null; let mine = false; let done = false; let company = false; let out = 0;
    // Meet redraws its captions now and then. The tracker knows an old turn when it comes back,
    // so an invitation is never heard twice.
    const turns = new MT.captions.CaptionTracker('k'); const sent = new Map(); const chats = new Set(); let opened = 0;

    const send = (m) => { try { port && port.postMessage(m); } catch {} };
    function connect() {
      try { port = chrome.runtime.connect({ name: 'seat' }); } catch { return; }
      port.onMessage.addListener((m) => { if (m.live !== undefined) { live = m.live; panel.seat(live ? plan || {} : null, live ? '' : 'The app isn’t running on this computer.'); } if (m.plan) { plan = m.plan; panel.seat(plan); } if (m.order) order(m.order); });
      port.onDisconnect.addListener(() => { port = null; live = false; setTimeout(connect, 2000); });
      send({ hello: { code: page.meeting().code, on: told > 0, name: page.selfName() } });
    }

    const toPage = (m) => document.dispatchEvent(new CustomEvent('mt-seat-in', { detail: JSON.stringify(m) }));
    document.addEventListener('mt-seat-out', (e) => {
      let m; try { m = JSON.parse(e.detail); } catch { return; }
      if (m.what === 'got') { got.add(m.id); return; }
      if (!['started', 'ended', 'stopped', 'nomic'].includes(m.what)) return;
      if (m.what !== 'started' && speaking && speaking === m.id) { speaking = null; page.mic(false); }
      send({ spoke: { id: String(m.id), what: m.what, at: m.at } });
    });

    async function order(o) {
      if (o.do === 'raise') { const ok = page.hand(true); hand = ok ? Date.now() : null; if (!ok) send({ raiseFailed: true }); }
      else if (o.do === 'lower') { hand = null; page.hand(false); }
      else if (o.do === 'hush') { toPage({ do: 'hush' }); }
      else if (o.do === 'chat') page.sendChat(String(o.text).slice(0, 900));
      else if (o.do === 'leave') leave(true);
      else if (o.do === 'say') {
        if (speaking !== o.id) {
          if (gone.has(o.id)) return;
          speaking = o.id; gone.add(o.id);
          opening = page.mic(true);
          // The part inside Meet's page answers at once. When it isn't there nobody would hear.
          setTimeout(() => { if (speaking === o.id && !got.has(o.id)) { speaking = null; page.mic(false); send({ spoke: { id: o.id, what: 'nomic' } }); } }, 2500);
          if (!(await opening)) { speaking = null; return send({ spoke: { id: o.id, what: 'nomic' } }); }
        } else await opening; // the first piece decides whether the microphone opens
        if (speaking === o.id) toPage(o);
      }
    }
    const gone = new Set(); const got = new Set();
    let opening = null; let held = false;

    let why = '';
    async function leave(byOrder, reason = '') { mine = byOrder; why = reason; if (recorder.state !== 'idle') await recorder.finish(); page.leaveCall(); }

    // What people say goes on as it is written, because an invitation shouldn't have to wait.
    function hear() {
      if (recorder.state === 'paused') held = true;
      if (!live || !joined || recorder.state !== 'on') return;
      // What was said and typed during a pause stays out of here as well.
      if (held) { held = false; turns.skip(page.captions().rows, Date.now()); for (const m of page.chat(Date.now()).messages) chats.add(m.id); }
      const news = [];
      const rows = page.captions().rows; const typed = page.chat(Date.now()).messages;
      // Nobody is listened to before they were told.
      const untold = recorder.untold([...rows, ...typed]);
      for (const r of rows) if (untold.has(r.speaker)) turns.hold(r, rows, Date.now());
      for (const b of turns.update(rows.filter((r) => !recorder.omit.has(r.speaker) && !untold.has(r.speaker)), Date.now())) { const from = Math.max(0, b.text.length - 1500); news.push({ key: b.id, speaker: b.speaker === 'You' ? '' : b.speaker, text: b.text.slice(from), from, had: sent.get(b.id) || 0 }); sent.set(b.id, b.text.length); }
      if (sent.size > 400) for (const k of [...sent.keys()].slice(0, 200)) sent.delete(k);
      for (const m of typed) { if (chats.has(m.id)) continue; chats.add(m.id); if (m.printed && m.printed + 59999 < told) continue; if (told && m.speaker !== 'You' && !recorder.omit.has(m.speaker) && !untold.has(m.speaker)) news.push({ chat: true, speaker: m.speaker, text: m.text.slice(0, 1500) }); }
      if (news.length) send({ words: news });
    }

    async function announce() {
      told = -1;
      for (let i = 0; i < 3; i++) {
        page.turnCaptionsOn();
        if (await page.sendChat(plan.notice)) {
          turns.skip(page.captions().rows, Date.now());
          for (const m of page.chat(Date.now()).messages) chats.add(m.id);
          await recorder.start({ how: 'chat', text: plan.notice }, page.selfName() || plan.name);
          told = Date.now(); send({ status: 'listening', name: page.selfName() }); return panel.draw();
        }
        await new Promise((r) => setTimeout(r, 2500));
      }
      // Nobody may be recorded without being told, so there's no reason to stay.
      send({ status: 'no-notice' }); leave(true);
    }

    function step() {
      if (!port || !plan || done) return;
      const t = Date.now();
      if (page.inCall()) {
        out = 0;
        if (!joined) {
          joined = t; since = t;
          page.liveDevices().forEach((d) => d.button.click());
          const shown = page.selfName();
          if (shown && !/\(\s*AI\s*\)/i.test(shown)) { send({ status: 'name', name: shown }); done = true; return leave(true); }
          send({ status: 'joined' });
        }
        // After a reload the recorder goes on by itself, and everyone was told already.
        if (plan.join && !told && t - joined > 2500) { if (recorder.state !== 'idle') { told = t; turns.skip(page.captions().rows, t); send({ status: 'listening', name: page.selfName() }); } else announce(); }
        // Meet's own "somebody is here" list. When everyone has gone, it goes too.
        const n = page.people().size;
        if (n > 1) { alone = 0; company = true; } else if (!alone) alone = t;
        if (plan.join && told > 0 && alone && t - alone > (company ? LIMIT.alone : LIMIT.first)) { alone = 0; return leave(true, company ? 'empty' : 'never-came'); }
        const up = page.handUp();
        if (up !== null) send({ state: { hand: up, people: page.names(), total: page.total ? page.total() : null } });
        // “Pause notes” is typed in the chat, so the chat stays open.
        if (told > 0 && recorder.state === 'on' && !recorder.seen.chat && t - Math.max(told, opened) > 6000) { opened = t; page.openChat(); }
        // A host who mutes it wants it quiet.
        if (speaking && told > 0 && page.micOn() === false) { toPage({ do: 'hush' }); }
        return;
      }
      if (joined) {
        // Out for a moment only, or for good? Meet shows its own way back, so wait a little.
        if (!mine && !out) out = t;
        const over = page.ended ? page.ended() : '';
        if (!mine && !over && t - out < 20000) return;
        done = true; send({ status: mine ? why || 'left' : over || 'gone' });
        if (!mine && recorder.state !== 'idle') recorder.finish().catch(() => {});
        return;
      }
      if (!plan.join) return;
      const l = page.lobby();
      if (l.stop) { done = true; return send({ status: l.stop, detail: l.text }); }
      if (pressed) { if (l.kind === 'ask' && t - pressed > 20000 && !l.asking) { done = true; send({ status: 'denied' }); } else if (t - pressed > LIMIT.wait) { done = true; page.cancelAsk(); send({ status: 'nobody' }); } return; }
      if (l.button) {
        const on = page.liveDevices();
        if (on.length) return on.forEach((d) => d.button.click()); // look again next time
        if (l.shown && !/\(\s*AI\s*\)/i.test(l.shown) && l.shown !== '?') { done = true; return send({ status: 'name', name: l.shown }); }
        pressed = t; l.button.click(); send({ status: l.kind === 'ask' ? 'asking' : 'joining' });
      } else if (t - since > LIMIT.lobby) { done = true; send({ status: 'no-lobby' }); }
    }

    connect();
    setInterval(step, 1000);
    setInterval(hear, 200);
    // Hidden windows run their clocks slowly. A change on the page itself comes through at once.
    let soon = 0;
    new MutationObserver(() => { const t = Date.now(); if (t - soon > 80) { soon = t; hear(); } }).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
    return { leave, get plan() { return plan; } };
  };
})();
