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
    if (same >= Math.min(12, max) || tail.length < 24) return { text: kept.slice(0, offset) + shown, offset };
    // The start went missing: find where the shown text begins inside what we kept.
    for (const size of [40, 24, 14]) {
      const head = shown.slice(0, size);
      if (head.length < Math.min(size, 14)) continue;
      const at = tail.indexOf(head);
      if (at > 0) return { text: kept.slice(0, offset + at) + shown, offset: offset + at };
    }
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
    }

    // Words already on Meet's page that were said before people were told, or during a
    // pause. They stay out, even when the same turn goes on afterwards.
    skip(rows) {
      for (const row of rows) this.skipped.set(row.key, squash(row.text));
    }

    unskipped(row) {
      const text = squash(row.text);
      let old = this.skipped.get(row.key);
      if (old === undefined && !this.blocks.has(row.key)) {
        const words = loose(text);
        for (const was of this.skipped.values()) if (was.length > 0 && words && (loose(was).startsWith(words) || words.startsWith(loose(was)))) old = was;
        if (old !== undefined) this.skipped.set(row.key, old);
      }
      if (!old) return text;
      if (text.length <= old.length) return '';
      // Meet may have corrected the skipped words, so cut at the nearest space.
      const cut = text.startsWith(old) ? old.length : Math.max(0, text.lastIndexOf(' ', old.length));
      return text.slice(cut).trim();
    }

    // rows: [{ key, speaker, text }], now: ms since the meeting's notes began.
    // Returns the blocks that are new or changed.
    update(rows, now) {
      const changed = [];
      for (const row of rows) {
        const text = this.unskipped(row);
        const speaker = squash(row.speaker) || 'Unknown speaker';
        if (!text) continue;
        let block = this.blocks.get(row.key);
        if (!block) {
          // Meet redraws the whole caption list now and then. Same speaker with the same
          // words, moments ago, is a redraw and not a new turn.
          const words = loose(text);
          block = this.recent.find(
            (b) => b.speaker === speaker && now - b.tEnd < 120000 && !rows.some((r) => r !== row && this.blocks.get(r.key) === b) &&
              words.length > 0 && (loose(b.text).startsWith(words) || (words.startsWith(loose(b.text)) && loose(b.text).length > 0 && now - b.tEnd < 15000)) &&
              // A short answer such as "yes" can honestly be said twice.
              (words.length > 12 || now - b.tEnd < 1500)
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
      const live = new Set(rows.map((r) => r.key));
      for (const key of this.blocks.keys()) if (!live.has(key)) this.blocks.delete(key);
      return changed;
    }
  }

  const clean = (b) => ({ id: b.id, kind: 'speech', t: b.t, tEnd: b.tEnd, speaker: b.speaker, text: b.text, marks: b.marks.slice() });

  MT.captions = { CaptionTracker, stitch, squash, loose, clean };
  if (typeof module === 'object') module.exports = MT.captions;
})(typeof globalThis === 'object' ? globalThis : this);
