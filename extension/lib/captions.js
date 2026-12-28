// Turns Meet's live captions, which are rewritten while people speak, into one stable
// block per turn. No page access here, so it can be tested without a browser.
(function (root) {
  const MT = (root.MT = root.MT || {});

  const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const loose = (s) => squash(s).toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]/gu, '');

  // Joins what was already kept with what Meet shows now. Meet may drop the start of a long
  // turn, correct the last few words, or do both at once.
  function stitch(kept, shown, offset) {
    const tail = kept.slice(offset);
    if (!tail) return { text: kept.slice(0, offset) + shown, offset };
    let same = 0;
    const max = Math.min(tail.length, shown.length);
    while (same < max && tail[same] === shown[same]) same++;
    // The start went missing: find where the shown text begins inside what we kept. The first
    // words may have been corrected at the same time, so look from a few words later too.
    let fuzzy = false;
    const later = () => {
      let skip = 0;
      for (let word = 0; word < 8; word++) {
        for (const size of [40, 24, 14]) {
          const head = shown.slice(skip, skip + size);
          if (head.length < (word ? 24 : 14)) continue;
          const at = tail.lastIndexOf(head) - skip;
          if (at > 0) { fuzzy = skip > 0; return at; }
        }
        const next = shown.indexOf(' ', skip);
        if (next < 0) break;
        skip = next + 1;
      }
      return -1;
    };
    if (same === max || (tail.length < 24 && same < 12)) return { text: kept.slice(0, offset) + shown, offset };
    const at = later();
    if (at > 0 && (same < 12 || tail.slice(at, at + same + 8) === shown.slice(0, same + 8))) { let cut = offset + at; while (fuzzy && cut > offset && kept[cut - 1] !== ' ') cut--; return { text: kept.slice(0, cut) + shown, offset: cut }; }
    if (same >= 12) return { text: kept.slice(0, offset) + shown, offset };
    // A correction near the start of the turn: same turn, new wording.
    const a = new Set(loose(tail).split(' '));
    const b = loose(shown).split(' ');
    const shared = b.filter((w) => a.has(w)).length / Math.max(1, b.length);
    if (shared >= 0.5) return { text: kept.slice(0, offset) + shown, offset };
    return { text: kept + ' ' + shown, offset: kept.length + 1 };
  }

  class CaptionTracker {
    // prefix keeps names unique when notes go on after a reload.
    constructor(prefix) {
      this.prefix = prefix || '';
      this.blocks = new Map(); // page key -> block
      this.recent = [];
      this.count = 0;
      this.skipped = new Map(); // page key -> words that must stay off the record
      this.keys = new Set(); // the rows Meet showed last
    }

    // Words already on Meet's page that were said before people were told, or during a
    // pause. They stay out, even when the same turn goes on afterwards.
    skip(rows, now) {
      for (const row of rows) this.skipped.set(row.key, { text: squash(row.text), speaker: squash(row.speaker), at: now || 0 });
      if (rows.length) this.keys = new Set(rows.map((r) => r.key));
    }

    unskipped(row, now, redraw) {
      const text = squash(row.text);
      let old = this.skipped.get(row.key);
      if (old === undefined && !this.blocks.has(row.key)) {
        const words = loose(text);
        const like = (was) => { const w = loose(was.text); return w && words && was.speaker === squash(row.speaker) && (w === words || (words.length > 12 && w.startsWith(words)) || (w.length > 12 && words.startsWith(w))); };
        old = [...this.skipped.values()].find((was) => (redraw || now - was.at < 5000) && like(was));
        if (old !== undefined) this.skipped.set(row.key, old);
      }
      if (!old) return text;
      if (text.length <= old.text.length) return '';
      // Meet may have corrected the skipped words, so cut at the nearest space.
      const cut = text.startsWith(old.text) ? old.text.length : Math.max(0, text.lastIndexOf(' ', old.text.length));
      return text.slice(cut).trim();
    }

    // rows: [{ key, speaker, text }], now: ms since the meeting's notes began.
    // Returns the blocks that are new or changed.
    update(rows, now) {
      const changed = [];
      // Meet redraws its whole list now and then: every row is new, and there are several.
      const known = rows.some((r) => this.keys.has(r.key));
      const redraw = rows.length > 1 && this.keys.size > 0 && !known;
      const live = new Set(rows.map((r) => r.key));
      // Rows that vanished this very moment may have been drawn again.
      const gone = new Set([...this.blocks].filter(([k]) => !live.has(k)).map(([, b]) => b));
      for (const row of rows) {
        const text = this.unskipped(row, now, redraw);
        const speaker = squash(row.speaker) || 'Unknown speaker';
        if (!text) continue;
        let block = this.blocks.get(row.key);
        // The row was given to somebody else.
        if (block && block.speaker !== speaker && block.speaker !== 'Unknown speaker' && speaker !== 'Unknown speaker' && !loose(text).startsWith(loose(block.text.slice(block.offset)).slice(0, 40))) block = undefined;
        if (!block) {
          // Same speaker with the same words, in a list that was just redrawn: not a new turn.
          const words = loose(text);
          const same = (b) => { const w = loose(b.text.slice(b.offset)); return w === words || (w.length > 12 && words.startsWith(w)) || (words.length > 12 && w.startsWith(words)); };
          block = this.recent.findLast(
            (b) => b.speaker === speaker && words.length > 0 && same(b) && ![...this.blocks].some(([k, x]) => x === b && live.has(k)) &&
              (redraw ? now - b.tEnd < 120000 : now - b.tEnd < (gone.has(b) ? (words.length > 12 ? 15000 : 1500) : 1500))
          );
          if (block) this.blocks.set(row.key, block);
        }
        if (!block) {
          block = { id: 'b' + this.prefix + ++this.count, kind: 'speech', t: now, tEnd: now, speaker, text, offset: 0, marks: [[0, now]] };
          this.blocks.set(row.key, block);
          this.recent.push(block);
          if (this.recent.length > 12) this.recent.shift();
          changed.push(block);
          continue;
        }
        if (block.speaker === 'Unknown speaker' && speaker !== 'Unknown speaker') block.speaker = speaker;
        const next = stitch(block.text, text, block.offset);
        if (next.text === block.text) continue;
        const grewFrom = block.text.length;
        block.text = next.text;
        block.offset = next.offset;
        block.tEnd = now;
        const last = block.marks[block.marks.length - 1];
        if (next.text.length > grewFrom && now - last[1] >= 1500) block.marks.push([grewFrom, now]);
        changed.push(block);
      }
      if (rows.length) for (const key of this.blocks.keys()) if (!live.has(key)) this.blocks.delete(key);
      if (rows.length) this.keys = live;
      return changed;
    }
  }

  const clean = (b) => ({ id: b.id, kind: 'speech', t: b.t, tEnd: b.tEnd, speaker: b.speaker, text: b.text, marks: b.marks.slice() });

  MT.captions = { CaptionTracker, stitch, squash, loose, clean };
  if (typeof module === 'object') module.exports = MT.captions;
})(typeof globalThis === 'object' ? globalThis : this);
