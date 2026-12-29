// Puts speech, chat and screen on one clock and hands each piece to the background page,
// which stores it at once. A crash or a closed tab loses at most the last second.
(function (root) {
  const MT = (root.MT = root.MT || {});
  const { CaptionTracker, clean, squash } = MT.captions;

  // "pause notes", with quotes or politely, in English and Hindi.
  const PAUSE = /^\W*(?:(?:hey|hi|ok|okay|pls|plz|please|kindly|can|could|would|will|you|we|let'?s|just|bhai|sir|ji)\W+)*(?:pause|stop)\s+(?:the\s+|these\s+|your\s+|taking\s+|making\s+)?(?:notes?|note[- ]?taking|recording)\b|^\W*(?:notes?|recording)\s+(?:band|rok|bandh|ruko|roko)\b|^\W*(?:नोट्?स|रिकॉर्डिंग)\s+(?:बंद|रोक)/iu;
  const FRESH = 180000; // back within this time, it's still the same call
  const LATE_GAP = 30000; // notices for people who join one after another, and less when one of them speaks
  const SOON_GAP = 5000;

  class Recorder {
    constructor({ page, screens, store, onChange, now }) {
      this.page = page;
      this.screens = screens;
      this.store = store;
      this.onChange = onChange || (() => {});
      this.now = now || (() => Date.now());
      this.state = 'idle';
      this.omit = new Set();
      this.timers = [];
      this.reset();
    }

    // part tells apart the pieces of a call whose tab was reloaded.
    reset(part) {
      this.part = part || '';
      this.id = null;
      this.counts = { speech: 0, chat: 0, screens: 0 };
      this.seen = { captions: false, lastSpeech: 0, chat: false, screen: false };
      this.tracker = new CaptionTracker(this.part);
      this.watcher = new MT.screens.ScreenWatcher({ prefix: this.part });
      this.chatIds = new Map(); // message -> its text, or null when it stays off the record
      this.pauses = []; // [from, to], when nothing may be kept
      this.failed = 0;
      this.names = new Set();
      this.known = new Set();
      this.lastTold = 0;
      this.count = null; // how many Meet says are here
      this.seenAt = new Map(); // when a new name came into the picture
      this.came = 0; // how many joined since everybody was told
      this.last = '';
      this.message = '';
    }

    say(text, ms) { this.message = text; clearTimeout(this.fade); if (ms) this.fade = setTimeout(() => { if (this.message === text) { this.message = ''; this.onChange(); } }, ms); this.onChange(); }
    // The people in the call, by name where Meet gives one.
    here() { const names = this.page.names ? this.page.names() : []; return new Set(names.length ? names.filter((n) => n !== this.selfName && n !== 'You') : this.page.people()); }
    // Whether anybody can have joined at all. Somebody who only wasn't in the picture before was
    // here when the notice was posted.
    joined() {
      const n = this.page.total ? this.page.total() : null;
      if (n === null) return true;
      if (this.count === null) this.came = this.lastTold === 0 ? 1 : 0; else if (n > this.count) this.came += n - this.count;
      this.count = n;
      return this.came > 0;
    }
    mark() { for (const m of this.page.chat(this.now()).messages) this.chatIds.set(m.id, null); }

    t() { return this.now() - this.t0; }

    // told: { how: 'chat' | 'said', text }
    async start(told, selfName) {
      this.reset();
      this.t0 = this.now();
      this.selfName = selfName || this.page.selfName() || '';
      const { code, title } = this.page.meeting();
      this.told = told;
      this.id = `${new Date(this.t0).toISOString().slice(0, 10)}-${code || 'meeting'}-${Math.random().toString(36).slice(2, 7)}`;
      // Whatever was said or typed before people were told stays out.
      this.code = code || '';
      this.since = this.t0;
      this.tracker.skip(this.page.captions().rows, 0);
      this.mark();
      this.known = this.here();
      this.lastTold = this.t0;
      await this.store.begin({ id: this.id, title, code, startedAt: new Date(this.t0).toISOString(), selfName: this.selfName, notice: { ...told, at: 0, repeats: [] } });
      this.run();
    }

    run() {
      this.state = 'on';
      this.remember();
      this.timers.forEach(clearInterval);
      this.timers = [setInterval(() => this.readWords(), 500), setInterval(() => this.readScreen(), 1000), setInterval(() => this.lateComers(), 2000)];
      this.readWords();
      this.onChange();
    }

    // What a reloaded tab needs to go on with the same meeting.
    remember(as) {
      if (!this.store.active) return;
      this.store.active(this.state === 'idle' ? null : { id: this.id, code: this.code, tab: this.tab, since: this.since, pauses: this.pauses, known: [...this.known], lastTold: this.lastTold, t0: this.t0, told: this.told, selfName: this.selfName, omit: [...this.omit], names: [...this.names], seat: !!(this.extra && this.extra().seat), state: as || this.state, parts: this.parts || 1, at: this.now() });
    }

    // Only the call that was going on a moment ago. Anything later is another call.
    fresh(was) { return !!was && was.code === (this.page.meeting().code || '') && this.now() - was.at < FRESH; }

    // People were already told, so the notes carry on by themselves after a reload. Whoever
    // is new since then is told now.
    async goOn(was) {
      this.parts = (was.parts || 1) + 1;
      this.reset('r' + this.parts + '-');
      Object.assign(this, { id: was.id, t0: was.t0, told: was.told, selfName: was.selfName });
      this.omit = new Set(was.omit);
      this.names = new Set(was.names);
      this.code = was.code || '';
      this.since = was.since || was.t0;
      this.pauses = was.pauses || [];
      this.known = new Set(was.known || []);
      this.lastTold = 0;
      this.store.put(this.id, { id: 'e' + this.t(), kind: 'event', t: this.t(), text: 'The Meet tab was closed or reloaded' });
      if (was.state === 'paused') {
        this.state = 'paused';
        this.remember();
      } else {
        this.run();
        this.say('It carried on after the reload.', 15000);
        this.lateComers();
      }
      this.onChange();
    }

    // In the call, but not told yet. Nothing they say or write is kept.
    untold(rows) { if (!this.told || this.told.how !== 'chat') return new Set(); const out = new Set(); if (!this.joined()) return out; const counted = this.count !== null; let here; for (const r of rows) { if (!r.speaker || r.speaker === 'You' || r.speaker === this.selfName || this.known.has(r.speaker)) continue; here = here || this.here(); if (counted || here.has(r.speaker)) out.add(r.speaker); } if (out.size) this.waits = true; return out; }

    who(name) { return name === 'You' && this.selfName ? this.selfName : name; }

    readWords(final) {
      if (this.state !== 'on') return;
      const t = this.t();
      const caps = this.page.captions();
      this.seen.captions = caps.found;
      const rows = caps.rows.map((r) => ({ ...r, speaker: this.who(r.speaker) }));
      const chatNow = this.page.chat(this.now());
      const untold = this.untold([...rows, ...chatNow.messages]);
      for (const r of rows) if (untold.has(r.speaker)) this.tracker.hold(r, rows, t);
      for (const r of rows) if (!this.omit.has(r.speaker) && !untold.has(r.speaker)) this.names.add(r.speaker);
      for (const block of this.tracker.update(rows.filter((r) => !this.omit.has(r.speaker) && !untold.has(r.speaker)), t)) {
        this.seen.lastSpeech = t;
        this.last = block.text;
        this.store.put(this.id, clean(block));
      }
      this.counts.speech = this.tracker.count;

      const wall = this.now();
      const chat = chatNow;
      const wasOpen = this.seen.chat;
      this.seen.chat = chat.open;
      let pausedBy = null;
      for (const m of chat.messages) {
        const speaker = this.who(m.speaker);
        if (this.chatIds.has(m.id)) {
          // Meet lets people edit what they wrote.
          const old = this.chatIds.get(m.id);
          if (old && old !== m.text && !this.omit.has(speaker)) { this.chatIds.set(m.id, m.text); this.store.put(this.id, { id: 'c' + m.id, kind: 'chat', t, speaker, text: m.text, links: m.links, edited: true }); }
          continue;
        }
        this.chatIds.set(m.id, null);
        if (!this.omit.has(speaker) && !untold.has(speaker)) this.names.add(speaker);
        if (this.told.text && squash(m.text) === squash(this.told.text)) continue;
        if (this.again && squash(m.text) === squash(this.again)) continue;
        if (m.printed && m.printed + 59999 < this.t0) continue;
        // Seen as it arrived: exact. Found when the panel was opened: only the minute is known.
        const live = wasOpen && !final;
        if (m.printed && !live && this.pauses.some(([from, to]) => m.printed + 59999 >= from && m.printed < (to || Infinity))) continue;
        if (PAUSE.test(m.text)) {
          if (m.printed && m.printed + 59999 < this.since) continue; // from before the last "go on"
          pausedBy = speaker;
          // Asked while the chat was closed: what was kept since then goes again.
          if (!live && m.printed) this.store.cut(this.id, Math.max(0, m.printed - this.t0));
          continue;
        }
        if (this.omit.has(speaker) || untold.has(speaker)) continue;
        this.chatIds.set(m.id, m.text);
        const at = live || !m.printed ? t : Math.min(t, Math.max(0, m.printed + 30000 - this.t0));
        this.store.put(this.id, { id: 'c' + m.id, kind: 'chat', t: at, speaker, text: m.text, links: m.links, approx: !live || undefined });
        this.counts.chat++;
      }
      if (pausedBy) return this.pause(pausedBy);
      if (wall - (this.beat || 0) > 20000) { this.beat = wall; this.remember(); }
      this.onChange();
    }

    readScreen() {
      if (this.state !== 'on') return;
      const shared = this.page.sharedScreen();
      if (!shared) {
        if (this.seen.screen) this.watcher.clear();
        this.seen.screen = false;
        return;
      }
      this.seen.screen = true;
      const t = this.t();
      const { video, presenter } = shared;
      if (presenter && this.omit.has(this.who(presenter))) return;
      let hit;
      try {
        const small = this.small || (this.small = document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
        small.canvas.width = MT.screens.W;
        small.canvas.height = MT.screens.H;
        small.drawImage(video, 0, 0, MT.screens.W, MT.screens.H);
        hit = this.watcher.look(MT.screens.sign(small.getImageData(0, 0, MT.screens.W, MT.screens.H).data), t);
      } catch (e) {
        this.message = 'The shared screen can’t be read in this tab.';
        return;
      }
      if (!hit) return;
      const entry = { id: 's' + t, kind: 'screen', t, image: hit.id, speaker: this.who(presenter || ''), back: hit.back || undefined };
      if (!hit.back) {
        const scale = Math.min(1, 1600 / video.videoWidth);
        const c = document.createElement('canvas');
        c.width = Math.round(video.videoWidth * scale);
        c.height = Math.round(video.videoHeight * scale);
        c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
        this.store.picture(this.id, hit.id, { w: c.width, h: c.height, data: c.toDataURL('image/jpeg', 0.82) });
        this.counts.screens++;
      }
      this.store.put(this.id, entry);
      this.onChange();
    }

    // Someone who joins late can't see earlier chat messages, so the notice goes out again.
    async lateComers() {
      if (this.state !== 'on' || this.telling) return;
      const here = this.here();
      const fresh = [...here].filter((p) => !this.known.has(p));
      // Meet's number may come a moment after the picture. In a big call it's all there is.
      const joined = this.joined();
      const seen = this.seenAt; this.seenAt = new Map(fresh.map((p) => [p, seen.get(p) || this.now()]));
      if (fresh.length && !joined) { for (const p of fresh) if (this.now() - this.seenAt.get(p) > 10000) this.known.add(p); return; }
      if (!(fresh.length || (joined && this.count !== null)) || this.now() - this.lastTold < (this.failed ? 10000 : this.waits ? SOON_GAP : LATE_GAP)) return;
      this.lastTold = this.now();
      this.waits = false;
      const came = this.came;
      if (this.told.how !== 'chat') { this.came = 0; fresh.forEach((p) => this.known.add(p)); return this.say(`${fresh.length === 1 && /\p{L}/u.test(fresh[0]) && !/^spaces\//.test(fresh[0]) ? fresh[0] : 'Someone'} joined. Please tell them about the notes.`, 60000); }
      this.telling = true;
      const sent = await Promise.resolve(this.page.sendChat(this.told.text)).catch(() => false);
      this.telling = false;
      if (sent) { this.failed = 0; this.came -= came; fresh.forEach((p) => this.known.add(p)); this.store.told(this.id, this.t()); return this.remember(); }
      // Nobody may be on the record without knowing.
      if (++this.failed < 3) return;
      this.failed = 0;
      this.pause();
      this.say('Paused, because someone joined and the notice couldn’t be posted. Tell them, then press Resume.');
    }

    pause(by) {
      if (this.state !== 'on') return;
      this.state = 'paused';
      this.pauses.push([this.now(), 0]);
      this.remember();
      this.message = by ? `${by} asked to pause the notes.` : '';
      this.store.put(this.id, { id: 'e' + this.t(), kind: 'event', t: this.t(), text: by ? 'Notes paused by request in the chat' : 'Notes paused' });
      this.onChange();
    }

    leave() {
      if (this.state !== 'on' && this.state !== 'paused') return;
      this.before = this.state;
      this.state = 'left';
      this.remember(this.before);
      this.store.put(this.id, { id: 'e' + this.t(), kind: 'event', t: this.t(), text: 'Left the call' });
      this.watcher.clear();
      this.onChange();
    }

    back() {
      this.store.put(this.id, { id: 'e' + this.t(), kind: 'event', t: this.t(), text: 'Back in the call' });
      // Meet starts a new caption list, so old turns must not be joined to new ones.
      this.tracker = Object.assign(new CaptionTracker(this.part), { count: this.tracker.count });
      this.tracker.skip(this.page.captions().rows, this.t()); // turns from before the break that Meet still shows
      if (this.before === 'paused') { this.state = 'paused'; this.remember(); } else this.run();
      this.onChange();
    }

    async resume(text) {
      if (this.state !== 'paused') return;
      // Words said and typed during the pause stay out, even if Meet still shows them.
      const seen = await this.page.openChat();
      this.tracker = Object.assign(new CaptionTracker(this.part), { count: this.tracker.count });
      this.tracker.skip(this.page.captions().rows, this.t());
      this.mark();
      this.since = this.now();
      const open = this.pauses[this.pauses.length - 1];
      if (open && !open[1]) { if (seen) this.pauses.pop(); else open[1] = this.since; } // what was typed is marked already
      this.watcher.clear();
      this.message = '';
      this.run();
      this.onChange();
      this.again = text || '';
      if (text && this.told.how === 'chat') await this.page.sendChat(text);
    }

    leaveOut(name) {
      this.omit.add(name);
      this.names.delete(name);
      this.remember();
      this.store.forget(this.id, name);
      this.onChange();
    }

    async finish() {
      if (this.state === 'idle' || this.closing) return null;
      this.closing = true;
      const id = this.id;
      try {
        if (this.state === 'on') {
          await this.page.openChat();
          this.readWords(true);
        }
        this.timers.forEach(clearInterval);
        await this.store.end(id, { endedAt: new Date(this.now()).toISOString(), people: [...this.names], leftOut: this.omit.size, ...(this.extra ? this.extra() : {}) });
        this.state = 'idle';
        this.saved = this.now();
        this.message = '';
        this.remember();
        this.parts = 1;
        return id;
      } catch (e) {
        if (this.state !== 'left') this.state = 'paused';
        this.message = 'It couldn’t be saved. Press Stop once more, or reload this tab.';
        return null;
      } finally { this.closing = false; this.onChange(); }
    }

    // The same call was opened in another tab, which goes on with this record.
    letGo() { this.timers.forEach(clearInterval); this.state = 'idle'; this.onChange(); }
  }

  MT.Recorder = Recorder;
  MT.PAUSE = PAUSE;
})(globalThis);
