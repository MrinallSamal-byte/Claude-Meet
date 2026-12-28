// Decides when the shared screen has really changed. Works on a small grey copy of each
// frame, so a moving cursor is ignored and a changed button is not. No page access here.
(function (root) {
  const MT = (root.MT = root.MT || {});
  const W = 320;
  const H = 180;

  function grey(rgba) {
    const out = new Uint8Array(W * H);
    for (let i = 0; i < out.length; i++) out[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
    return out;
  }

  // Colour matters too: a button can turn from blue to green with the same brightness.
  function tint(rgba) {
    const out = new Int16Array(W * H);
    for (let i = 0; i < out.length; i++) out[i] = rgba[i * 4] - rgba[i * 4 + 2];
    return out;
  }

  const sign = (rgba) => ({ g: grey(rgba), c: tint(rgba) });

  // How many cells changed, leaving out specks no bigger than a mouse pointer.
  function difference(a, b) {
    if (!a || !b) return W * H;
    const size = a.g.length;
    const hit = new Uint8Array(size);
    let any = 0;
    for (let i = 0; i < size; i++) if (Math.abs(a.g[i] - b.g[i]) > 22 || Math.abs(a.c[i] - b.c[i]) > 40) { hit[i] = 1; any++; }
    if (any === 0 || any > 2500) return any;
    let total = 0;
    const stack = [];
    for (let start = 0; start < size; start++) {
      if (hit[start] !== 1) continue;
      let x0 = W, x1 = 0, y0 = H, y1 = 0, n = 0;
      stack.push(start);
      hit[start] = 2;
      while (stack.length) {
        const at = stack.pop();
        const x = at % W;
        const y = (at / W) | 0;
        n++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        // Letters of one word sit a few cells apart, so look a little further sideways.
        for (let dy = -1; dy <= 1; dy++) for (let dx = -4; dx <= 4; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const k = ny * W + nx;
          if (hit[k] === 1) { hit[k] = 2; stack.push(k); }
        }
      }
      if (x1 - x0 + 1 > 6 || y1 - y0 + 1 > 8) total += n;
    }
    return total;
  }

  class ScreenWatcher {
    constructor(opts) {
      const o = opts || {};
      this.threshold = o.threshold || 16; // cells, of 57,600
      this.minGap = o.minGap || 2000;
      this.restless = o.restless || 10000;
      this.max = o.max || 400;
      this.prefix = o.prefix || '';
      this.saved = []; // { id, sig }
      this.previous = null;
      this.current = null;
      this.lastSave = -Infinity;
      this.unsettledSince = null;
      this.count = 0;
    }

    // Returns null, or { id, back } when this frame should go on the record.
    // back is true when the screen returned to a picture that is already saved.
    look(sig, now) {
      const still = this.previous && difference(this.previous, sig) < this.threshold / 2;
      this.previous = sig;
      const isNew = !this.current || difference(this.current.sig, sig) >= this.threshold;
      if (!isNew) {
        this.unsettledSince = null;
        return null;
      }
      if (this.unsettledSince === null) this.unsettledSince = now;
      const waited = now - this.unsettledSince >= this.restless; // a video or an animation
      if (this.current && !still && !waited) return null;
      if (now - this.lastSave < (waited && !still ? this.restless * 2 : this.minGap)) return null;
      const seen = this.saved.find((s) => difference(s.sig, sig) < this.threshold / 2);
      this.lastSave = now;
      this.unsettledSince = null;
      if (seen) {
        this.current = seen;
        return { id: seen.id, back: true };
      }
      if (this.count >= this.max) return null;
      const entry = { id: 'p' + this.prefix + ++this.count, sig };
      this.saved.push(entry);
      if (this.saved.length > 60) this.saved.shift();
      this.current = entry;
      return { id: entry.id, back: false };
    }

    // The sharing stopped: the next share is on the record even if it looks the same.
    clear() {
      this.previous = null;
      this.current = null;
      this.unsettledSince = null;
    }
  }

  MT.screens = { ScreenWatcher, sign, difference, W, H };
  if (typeof module === 'object') module.exports = MT.screens;
})(typeof globalThis === 'object' ? globalThis : this);
