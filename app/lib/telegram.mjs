// The person's own Telegram bot, asked from this computer. Nothing listens for the outside,
// and only one private chat, paired with a one-time code, is ever answered.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { home } from './work.mjs';

const BASE = () => process.env.MEET_TEAMMATE_TELEGRAM || 'https://api.telegram.org';
const file = () => path.join(home(), 'telegram.json');
const load = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; } };
function store(v) { fs.mkdirSync(home(), { recursive: true, mode: 0o700 }); fs.writeFileSync(file() + '.part', JSON.stringify(v), { mode: 0o600 }); fs.renameSync(file() + '.part', file()); }
export const OLD = 5 * 60000; // a message older than this doesn't start anything right away

export class Telegram {
  constructor({ onMessage, now = Date.now } = {}) { this.onMessage = onMessage; this.now = now; this.state = 'off'; this.bot = null; this.tries = 0; }
  // What the setup page may show. Never the key.
  view() { const s = load(); if (s.token && !s.chat && this.code && this.now() - this.codeAt > 13 * 60000) this.fresh(); // a code on the screen always works
    return { set: !!s.token, paired: !!s.chat, state: this.state, bot: s.bot || null, code: s.token && !s.chat && this.code ? this.code : null }; }

  async call(method, body = {}, wait = 15000) {
    const { token } = load();
    if (!token) throw new Error('No Telegram bot is set.');
    let r;
    try { r = await fetch(`${BASE()}/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: this.stopper ? AbortSignal.any([AbortSignal.timeout(wait), this.stopper.signal]) : AbortSignal.timeout(wait) }); } catch (e) { throw Object.assign(new Error('Telegram can’t be reached.'), { kind: 'network', stopped: this.stopper && this.stopper.signal.aborted }); }
    const v = await r.json().catch(() => ({}));
    if (!v.ok) throw Object.assign(new Error(r.status === 401 || r.status === 404 ? 'Telegram doesn’t accept the bot’s key any more.' : `Telegram said no (${r.status}).`), { kind: r.status === 401 || r.status === 404 ? 'key' : r.status === 409 ? 'twice' : r.status === 429 ? 'slow' : 'no', wait: v.parameters && v.parameters.retry_after });
    return v.result;
  }

  async set(token) {
    const t = String(token || '').trim();
    if (!/^\d{6,12}:[\w-]{30,50}$/.test(t)) throw new Error('This isn’t a bot key. It looks like 123456789:AAE… and comes from @BotFather.');
    this.stop();
    const was = load();
    store({ token: t });
    try { const me = await this.call('getMe'); store({ token: t, bot: me.username }); } catch (e) { store(was); this.start(); throw e.kind === 'key' ? new Error('Telegram doesn’t know this key. Copy it again from @BotFather.') : e; }
    this.fresh(); this.start();
  }
  forget() { this.stop(); fs.rmSync(file(), { force: true }); this.state = 'off'; }
  unpair() { const s = load(); delete s.chat; delete s.user; store(s); this.fresh(); }
  fresh() { this.code = String(crypto.randomInt(100000, 1000000)); this.codeAt = this.now(); this.wrong = 0; }

  start() {
    if (!load().token || this.running) return;
    if (!load().chat && !this.code) this.fresh();
    this.running = true; this.state = 'on'; this.stopper = new AbortController();
    this.loop = this.poll();
  }
  stop() { this.running = false; if (this.stopper) this.stopper.abort(); this.stopper = null; }

  async poll() {
    const mine = this.stopper;
    while (this.running && this.stopper === mine) {
      try {
        const { offset = 0 } = load();
        const list = await this.call('getUpdates', { offset, timeout: 25, allowed_updates: ['message'] }, 40000);
        this.state = 'on'; this.tries = 0;
        for (const u of list) {
          // Written down first: a message that makes the app stop is never handled again.
          const s = load(); if (u.update_id < (s.offset || 0)) continue;
          s.offset = u.update_id + 1; store(s);
          // Not waited for: "leave" must get through while a merge is being tested.
          this.take(u.message).catch((e) => console.error('Telegram message:', e.message));
        }
      } catch (e) {
        if (!this.running || this.stopper !== mine) return;
        if (e.kind === 'key') { this.state = 'key'; this.running = false; return; }
        this.state = e.kind === 'twice' ? 'twice' : 'network';
        await new Promise((r) => setTimeout(r, e.wait ? e.wait * 1000 : Math.min(60000, 1000 * 2 ** Math.min(this.tries++, 6))));
      }
    }
  }

  async take(m) {
    if (!m || !m.chat || !m.from || m.from.is_bot) return;
    const s = load();
    const text = String(m.text || m.caption || '').slice(0, 2000);
    // One private chat only. Groups, channels and strangers get no answer at all.
    if (m.chat.type !== 'private') return;
    if (!s.chat) {
      const c = /^\/start(?:@\w+)?\s+(\d{6})\s*$/.exec(text) || /^\s*(\d{6})\s*$/.exec(text);
      if (!c || !this.code || this.now() - this.codeAt > 15 * 60000) return;
      if (c[1] !== this.code) { if (++this.wrong >= 5) this.fresh(); return; }
      store({ ...s, chat: m.chat.id, user: m.from.id }); this.code = null;
      return this.tell('Paired. Only this chat can give me orders now. Send “help” to see what I understand.');
    }
    if (m.chat.id !== s.chat || m.from.id !== s.user) return;
    if (!text) return this.tell('I only read text here.');
    const passed = !!(m.forward_origin || m.forward_from || m.forward_date || m.forward_sender_name || m.via_bot);
    await this.onMessage({ text, passed, late: this.now() - m.date * 1000 > OLD, sent: m.date * 1000 });
  }

  // Short status lines. Tried a few times, then dropped, never piled up.
  async tell(text) {
    const s = load();
    if (!s.token || !s.chat) return false;
    for (let i = 0; i < 4; i++) {
      try { await this.call('sendMessage', { chat_id: s.chat, text: String(text).slice(0, 1500), link_preview_options: { is_disabled: true } }); return true; } catch (e) { if (!this.running || !['network', 'slow'].includes(e.kind) || (e.wait || 0) > 60) return false; await new Promise((r) => setTimeout(r, e.wait ? e.wait * 1000 : 1500 * 2 ** i).unref()); }
    }
    return false;
  }
}
