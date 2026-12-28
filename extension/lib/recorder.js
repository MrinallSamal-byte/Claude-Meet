// Puts speech, chat and screen on one clock and hands each piece to the background page,
// which stores it at once. A crash or a closed tab loses at most the last second.
(function (root) {
  const MT = (root.MT = root.MT || {});
  const { CaptionTracker, clean, squash } = MT.captions;

  const PAUSE = /^\s*(?:please\s+)?(?:pause|stop)\s+(?:the\s+)?notes?\b/i;
  const LATE_GAP = 120000;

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

    reset() {
      this.id = null;
      this.counts = { speech: 0, chat: 0, screens: 0 };
      this.seen = { captions: false, lastSpeech: 0, chat: false, screen: false };
      this.tracker = new CaptionTracker();
      this.watcher = new MT.screens.ScreenWatcher();
      this.chatIds = new Set();
      this.names = new Set();
      this.known = new Set();
      this.lastTold = 0;
      this.message = '';
    }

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
      this.tracker.skip(this.page.captions().rows);
      for (const m of this.page.chat(this.now()).messages) this.chatIds.add(m.id);
      this.known = this.page.people();
      this.lastTold = this.t0;
      await this.store.begin({ id: this.id, title, code, startedAt: new Date(this.t0).toISOString(), selfName: this.selfName, notice: { ...told, at: 0, repeats: [] } });
      this.state = 'on';
      this.timers = [setInterval(() => this.readWords(), 500), setInterval(() => this.readScreen(), 1000), setInterval(() => this.lateComers(), 5000)];
      this.readWords();
      this.onChange();
    }

    who(name) { return name === 'You' && this.selfName ? this.selfName : name; }

    readWords(final) {
      if (this.state !== 'on') return;
      const t = this.t();
      const caps = this.page.captions();
      this.seen.captions = caps.found;
      const rows = caps.rows.map((r) => ({ ...r, speaker: this.who(r.speaker) }));
      for (const r of rows) if (!this.omit.has(r.speaker)) this.names.add(r.speaker);
      for (const block of this.tracker.update(rows.filter((r) => !this.omit.has(r.speaker)), t)) {
        this.seen.lastSpeech = t;
        this.store.put(this.id, clean(block));
      }
      this.counts.speech = this.tracker.count;

      const wall = this.now();
      const chat = this.page.chat(wall);
      const wasOpen = this.seen.chat;
      this.seen.chat = chat.open;
      let pausedBy = null;
      for (const m of chat.messages) {
        if (this.chatIds.has(m.id)) continue;
        this.chatIds.add(m.id);
        const speaker = this.who(m.speaker);
        if (!this.omit.has(speaker)) this.names.add(speaker);
        if (this.told.text && squash(m.text) === squash(this.told.text)) continue;
        if (m.printed && m.printed + 59999 < this.t0) continue;
        if (PAUSE.test(m.text)) { pausedBy = speaker; continue; }
        if (this.omit.has(speaker)) continue;
        // Seen as it arrived: exact. Found when the panel was opened: only the minute is known.
        const live = wasOpen && !final;
        const at = live || !m.printed ? t : Math.min(t, Math.max(0, m.printed + 30000 - this.t0));
        this.store.put(this.id, { id: 'c' + m.id, kind: 'chat', t: at, speaker, text: m.text, links: m.links, approx: !live || undefined });
        this.counts.chat++;
      }
      if (pausedBy) return this.pause(pausedBy);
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
      if (this.state !== 'on' || this.told.how !== 'chat') return;
      const here = this.page.people();
      const fresh = [...here].some((p) => !this.known.has(p));
      if (!fresh || this.now() - this.lastTold < LATE_GAP) return;
      this.lastTold = this.now();
      here.forEach((p) => this.known.add(p));
      if (await this.page.sendChat(this.told.text)) this.store.told(this.id, this.t());
      else { this.message = 'Someone joined late and the notice couldn’t be posted. Please tell them.'; this.onChange(); }
    }

    pause(by) {
      if (this.state !== 'on') return;
      this.state = 'paused';
      this.message = by ? `${by} asked to pause the notes.` : '';
      this.store.put(this.id, { id: 'e' + this.t(), kind: 'event', t: this.t(), text: by ? 'Notes paused by request in the chat' : 'Notes paused' });
      this.onChange();
    }

    async resume(text) {
      if (this.state !== 'paused') return;
      // Words said during the pause stay out, even if Meet still shows them.
      this.tracker = Object.assign(new CaptionTracker(), { count: this.tracker.count });
      this.tracker.skip(this.page.captions().rows);
      for (const m of this.page.chat(this.now()).messages) this.chatIds.add(m.id);
      this.watcher.clear();
      this.message = '';
      this.state = 'on';
      this.store.put(this.id, { id: 'e' + this.t(), kind: 'event', t: this.t(), text: 'Notes on again' });
      this.onChange();
      if (text && this.told.how === 'chat') await this.page.sendChat(text);
    }

    leaveOut(name) {
      this.omit.add(name);
      this.names.delete(name);
      this.store.forget(this.id, name);
      this.onChange();
    }

    async finish() {
      if (this.state === 'idle') return null;
      if (this.state === 'on') {
        await this.page.openChat();
        this.readWords(true);
      }
      this.timers.forEach(clearInterval);
      this.state = 'idle';
      const id = this.id;
      await this.store.end(id, { endedAt: new Date(this.now()).toISOString(), people: [...this.names], leftOut: this.omit.size });
      this.onChange();
      return id;
    }
  }

  MT.Recorder = Recorder;
  MT.PAUSE = PAUSE;
})(globalThis);
