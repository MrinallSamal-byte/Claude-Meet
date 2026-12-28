(function () {
  const MT = globalThis.MT;
  // After an update of the extension this tab is cut off from it, and the call throws.
  const ask = async (m) => { const r = await chrome.runtime.sendMessage(m); if (r && r.error) throw new Error(r.error); return r && r.value; };
  const quiet = (p) => p.catch((e) => { recorder.message = 'Notes couldn’t be saved. Reload this tab and they carry on.'; console.warn('[Meet Teammate]', e); });
  const store = {
    begin: (meeting) => ask({ do: 'begin', meeting }),
    put: (id, entry) => quiet(ask({ do: 'put', id, entry })),
    picture: (id, name, picture) => quiet(ask({ do: 'picture', id, name, picture })),
    told: (id, t) => quiet(ask({ do: 'told', id, t })),
    forget: (id, name) => quiet(ask({ do: 'forget', id, name })),
    active: (v) => { try { v ? chrome.storage.local.set({ active: v }) : chrome.storage.local.remove('active'); } catch {} },
    end: (id, facts) => ask({ do: 'end', id, facts }),
  };
  const recorder = new MT.Recorder({ page: MT.page, store });
  const panel = MT.panel({ recorder, page: MT.page, storage: chrome.storage.local });

  let seat = null;
  chrome.storage.local.get('pair').then(({ pair }) => { if (pair) { seat = MT.seat({ recorder, panel }); recorder.extra = () => (seat.plan && seat.plan.join ? { seat: true } : {}); } });

  let was = false;
  let left = 0;
  setInterval(() => {
    const now = MT.page.inCall();
    // Dropped out and not back within three minutes: close the record. Coming back sooner,
    // or in a new tab, goes on with the same meeting.
    if (!now && left && recorder.state !== 'idle' && Date.now() - left > 180000) recorder.finish().finally(() => panel.hide());
    if (now === was) return;
    was = now;
    left = now ? 0 : Date.now();
    if (now) {
      panel.show();
      if (recorder.state === 'left') return recorder.back();
      chrome.storage.local.get('active').then(({ active }) => {
        if (active && recorder.state === 'idle' && active.code === MT.page.meeting().code && Date.now() - active.at < 6 * 3600e3) return recorder.goOn(active).then(panel.draw);
      });
    }
    else if (recorder.state === 'idle') panel.hide();
    else { recorder.leave(); panel.draw(); }
  }, 1000);
  addEventListener('beforeunload', (e) => { if (recorder.state !== 'idle' && !(seat && seat.plan && seat.plan.join)) e.preventDefault(); });
})();
