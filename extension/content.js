(function () {
  const MT = globalThis.MT;
  const ask = (m) => chrome.runtime.sendMessage(m).then((r) => { if (r && r.error) throw new Error(r.error); return r && r.value; });
  const quiet = (p) => p.catch((e) => { recorder.message = 'Notes couldn’t be saved. Reload this tab, then start again.'; console.warn('[Meet Teammate]', e); });
  const store = {
    begin: (meeting) => ask({ do: 'begin', meeting }),
    put: (id, entry) => quiet(ask({ do: 'put', id, entry })),
    picture: (id, name, picture) => quiet(ask({ do: 'picture', id, name, picture })),
    told: (id, t) => quiet(ask({ do: 'told', id, t })),
    forget: (id, name) => quiet(ask({ do: 'forget', id, name })),
    end: (id, facts) => ask({ do: 'end', id, facts }),
  };
  const recorder = new MT.Recorder({ page: MT.page, store });
  const panel = MT.panel({ recorder, page: MT.page, storage: chrome.storage.local });

  let was = false;
  setInterval(() => {
    const now = MT.page.inCall();
    if (now === was) return;
    was = now;
    if (now) panel.show();
    else recorder.finish().finally(() => panel.hide()); // left the call
  }, 1000);
  addEventListener('beforeunload', (e) => { if (recorder.state !== 'idle') e.preventDefault(); });
})();
