// Runs inside the Meet page of the teammate's own Chrome profile, and only there. It gives
// Meet a microphone that carries nothing but the teammate's voice, and listens to how loud
// the others are, so that it can stop when somebody speaks. It keeps no sound.
(() => {
  if (window.__meetTeammateSeat || !navigator.mediaDevices) return;
  window.__meetTeammateSeat = true;
  const tell = (m) => document.dispatchEvent(new CustomEvent('mt-seat-out', { detail: JSON.stringify(m) }));
  let ctx, out, gain;
  function sound() {
    if (ctx) return ctx;
    ctx = new AudioContext({ latencyHint: 'interactive' });
    out = ctx.createMediaStreamDestination();
    gain = ctx.createGain();
    gain.connect(out);
    // A track that never had a sample counts as broken, so keep a silent one running.
    const quiet = ctx.createGain(); quiet.gain.value = 0;
    const hum = ctx.createOscillator(); hum.connect(quiet).connect(out); hum.start();
    ears();
    return ctx;
  }

  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async function (want) {
    if (!want || !want.audio) return real(want);
    sound(); ctx.resume().catch(() => {});
    const stream = new MediaStream([out.stream.getAudioTracks()[0].clone()]);
    if (want.video) try { (await real({ video: want.video })).getVideoTracks().forEach((t) => stream.addTrack(t)); } catch {}
    return stream;
  };

  // ---- how loud the others are
  const heard = new WeakSet();
  let loud = []; // the last pieces, about 43 ms each
  let mix;
  function ears() {
    mix = ctx.createScriptProcessor(2048, 1, 1);
    const none = ctx.createGain(); none.gain.value = 0;
    mix.connect(none).connect(ctx.destination);
    mix.onaudioprocess = (e) => {
      const d = e.inputBuffer.getChannelData(0);
      let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] * d[i];
      loud.push(Math.sqrt(s / (d.length / 4)) > 0.02); if (loud.length > 24) loud.shift();
      if (now && now.playing && loud.slice(-8).filter(Boolean).length >= 7) stop('stopped');
    };
    setInterval(find, 1000); find();
  }
  function find() { for (const a of document.querySelectorAll('audio')) { const s = a.srcObject; if (s && !heard.has(s) && s.getAudioTracks().length) { heard.add(s); try { ctx.createMediaStreamSource(s).connect(mix); } catch {} } } }
  const calm = () => loud.slice(-8).filter(Boolean).length <= 1;

  // ---- speaking
  let now = null; // { id, queue, more, playing, src }
  const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  async function say({ id, clips, more }) {
    if (now && now.id !== id) stop('stopped');
    if (gone.has(id)) return;
    tell({ id, what: 'got' });
    if (!now) {
      now = { id, queue: [], more: true, playing: false }; sound();
      if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), nap(400)]);
      if (ctx.state !== 'running') { const n = now; now = null; gone.add(n.id); return tell({ id: n.id, what: 'nomic', why: 'sound is blocked in this tab' }); }
      run(now);
    }
    if (!now || now.id !== id) return;
    now.more = more;
    for (const c of clips) now.queue.push(ctx.decodeAudioData(Uint8Array.from(atob(c), (x) => x.charCodeAt(0)).buffer).catch(() => null));
  }
  const gone = new Set();
  async function run(me) {
    let first = true; let idle = 0;
    while (now === me) {
      const next = me.queue.shift();
      if (!next) { if (!me.more) break; await nap(25); if ((idle += 25) > 12000) break; continue; }
      idle = 0;
      const sound = await next;
      if (!sound || now !== me) continue;
      if (first) { for (let i = 0; i < 100 && !calm() && now === me; i++) await nap(30); if (now !== me) return; tell({ id: me.id, what: 'started', at: Date.now() }); first = false; }
      me.playing = true;
      gain.gain.cancelScheduledValues(ctx.currentTime); gain.gain.setValueAtTime(1, ctx.currentTime);
      await new Promise((done) => { const s = (me.src = ctx.createBufferSource()); s.buffer = sound; s.connect(gain); s.onended = done; s.start(); setTimeout(done, sound.duration * 1000 + 1500); });
      me.playing = false;
      if (now === me && (me.queue.length || me.more)) await nap(90);
    }
    if (now === me) { now = null; gone.add(me.id); tell({ id: me.id, what: first ? 'stopped' : 'ended' }); }
  }
  function stop(what) {
    const me = now;
    if (!me) return;
    now = null; gone.add(me.id);
    gain.gain.cancelScheduledValues(ctx.currentTime); gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime); gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.08);
    const src = me.src; setTimeout(() => { try { src && src.stop(); } catch {} }, 90);
    tell({ id: me.id, what, at: Date.now() });
  }
  document.addEventListener('mt-seat-in', (e) => { let m; try { m = JSON.parse(e.detail); } catch { return; } if (m.do === 'say') say(m); else if (m.do === 'hush') stop('stopped'); });
})();
