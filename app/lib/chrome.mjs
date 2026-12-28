// Finds Chrome and its profiles on this computer, and opens a Meet link in one of them.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chrome } from './shots.mjs';

const folder = () => process.env.MEET_TEAMMATE_CHROME_DATA || (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/User Data') : process.platform === 'darwin' ? path.join(os.homedir(), 'Library/Application Support/Google/Chrome') : path.join(os.homedir(), '.config/google-chrome'));

// Names and accounts of the profiles, so that the person can pick one. Nothing else is read.
export function profiles() {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(folder(), 'Local State'), 'utf8'));
    return Object.entries(s.profile.info_cache).map(([dir, p]) => ({ dir, name: p.name || dir, account: p.user_name || '', person: p.gaia_name || '' }));
  } catch { return []; }
}

// "https://meet.google.com/abc-defg-hij" and nothing else.
export function meetLink(text) {
  const m = /(?:https?:\/\/)?meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})(?![\w-])/i.exec(String(text || '')) || /^\s*([a-z]{3}-[a-z]{4}-[a-z]{3})\s*$/i.exec(String(text || ''));
  return m ? { code: m[1].toLowerCase(), link: 'https://meet.google.com/' + m[1].toLowerCase() } : null;
}

export function openMeet(profile, link) {
  const at = meetLink(link);
  if (!at) throw new Error('This isn’t a Meet link.');
  if (!/^[\w .-]{1,80}$/.test(profile)) throw new Error('Choose a Chrome profile first.');
  if (process.env.MEET_TEAMMATE_OPENED) { fs.appendFileSync(process.env.MEET_TEAMMATE_OPENED, JSON.stringify([profile, at.link]) + '\n'); return; } // the tests look here instead of starting Chrome
  const file = chrome();
  if (!file) throw new Error('Chrome wasn’t found on this computer.');
  const c = spawn(file, [`--profile-directory=${profile}`, '--autoplay-policy=no-user-gesture-required', '--new-window', at.link], { detached: true, stdio: 'ignore', windowsHide: true });
  c.on('error', () => {});
  c.unref();
}
