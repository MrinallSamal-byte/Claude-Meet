(function () {
  const MT = globalThis.MT;
  // After an update of the extension this tab is cut off from it, and the call throws.
  const ask = async (m) => { const r = await chrome.runtime.sendMessage(m); if (r && r.error) throw new Error(r.error); return r && r.value; };
  const quiet = (p) => p.catch((e) => { recorder.message = 'This couldn’t be saved. Reload this tab and it carries on.'; console.warn('[Meet Teammate]', e); });
  const store = {
    begin: (meeting) => ask({ do: 'begin', meeting }),
    put: (id, entry) => quiet(ask({ do: 'put', id, entry })),
    picture: (id, name, picture) => quiet(ask({ do: 'picture', id, name, picture })),
    told: (id, t) => quiet(ask({ do: 'told', id, t })),
    forget: (id, name) => quiet(ask({ do: 'forget', id, name })),
    cut: (id, from) => quiet(ask({ do: 'cut', id, from })),
    active: (v) => { try { if (v) { chrome.storage.local.set({ active: v }); chrome.runtime.sendMessage({ do: 'beat' }).catch(() => {}); } else chrome.storage.local.remove('active'); } catch {} },
    end: (id, facts) => ask({ do: 'end', id, facts }),
  };
  const recorder = new MT.Recorder({ page: MT.page, store });
  recorder.tab = Math.random().toString(36).slice(2);
  // Another tab took over the same call: this one stops writing.
  chrome.storage.onChanged.addListener((c, area) => { const v = area === 'local' && c.active && c.active.newValue; if (v && recorder.state !== 'idle' && v.id === recorder.id && v.tab !== recorder.tab) { recorder.letGo(); panel.elsewhere(); } });
  const panel = MT.panel({ recorder, page: MT.page, storage: chrome.storage.local });

  let seat = null;
  chrome.storage.local.get('pair').then(({ pair }) => { if (pair) { seat = MT.seat({ recorder, panel }); recorder.extra = () => (seat.plan && seat.plan.join ? { seat: true } : {}); } });

  let was = false;
  let left = 0;
  const finish = () => recorder.finish().then((id) => { if (id) panel.hide(); });
  setInterval(() => {
    const now = MT.page.inCall();
    // Dropped out and not back within three minutes: close the record. Coming back sooner,
    // or in a new tab, goes on with the same meeting.
    if (!now && left && recorder.state !== 'idle' && Date.now() - left > 180000) { left = Date.now(); finish(); }
    if (now === was) return;
    was = now;
    left = now ? 0 : Date.now();
    if (now) {
      panel.show();
      if (recorder.state === 'left') {
        // Another call, with other people: the first one is closed, and nothing is kept of
        // this one until everyone here is told.
        if (recorder.code !== (MT.page.meeting().code || '')) return recorder.finish().then(panel.draw);
        recorder.back();
        return recorder.lateComers();
      }
      chrome.storage.local.get('active').then(async ({ active }) => {
        if (!active || recorder.state !== 'idle') return;
        if (recorder.fresh(active)) return recorder.goOn(active).then(panel.draw);
        if (Date.now() - active.at > 180000) { await ask({ do: 'close' }); }
      });
    }
    else if (recorder.state === 'idle') panel.hide();
    else { recorder.leave(); panel.draw(); }
  }, 1000);
  addEventListener('beforeunload', (e) => { if (recorder.state !== 'idle' && !(seat && seat.plan && seat.plan.join)) e.preventDefault(); });
})();
