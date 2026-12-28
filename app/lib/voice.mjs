// Turns a sentence into sound on this computer. It uses the voices the computer already has,
// or, if the person installed it, the free Kokoro voice, which sounds more natural in English.
// No words leave the computer for this.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { cleanEnv, find, run } from './proc.mjs';
import { home, settings } from './work.mjs';

const hindi = (t) => /[\u0900-\u097f]/.test(t);
const temp = () => path.join(os.tmpdir(), `teammate-say-${process.pid}-${Math.random().toString(36).slice(2)}.wav`);
const take = (f) => { const b = fs.readFileSync(f); fs.rmSync(f, { force: true }); if (b.length < 200) throw new Error('The voice made no sound.'); return b; };

const mac = {
  id: 'mac', name: 'the Mac’s own voices', ready: () => process.platform === 'darwin',
  async voices() { const r = await run('/usr/bin/say', ['-v', '?'], { timeout: 10000 }); return r.out.split('\n').map((l) => /^(.+?)\s{2,}([a-z]{2}[_-]\w+)/.exec(l)).filter(Boolean).map((m) => ({ name: m[1].trim(), lang: m[2].replace('_', '-') })); },
  async say(text) {
    this.list = this.list || (await this.voices());
    const want = settings().voice;
    const pick = (re) => { const l = this.list.filter((v) => re.test(v.lang)); return (l.find((v) => /premium/i.test(v.name)) || l.find((v) => /enhanced/i.test(v.name)) || l[0] || {}).name; };
    const v = hindi(text) ? pick(/^hi/) : this.list.some((x) => x.name === want) ? want : pick(/^en-IN/) || pick(/^en/);
    if (hindi(text) && !v) throw new Error('This Mac has no Hindi voice. Add one in System Settings, Accessibility, Spoken Content.');
    const f = temp();
    const r = await run('/usr/bin/say', [...(v ? ['-v', v] : []), '-o', f, '--file-format=WAVE', '--data-format=LEI16@24000'], { input: text, timeout: 20000 });
    if (r.code !== 0) throw new Error('The voice didn’t work.');
    return take(f);
  },
};

// Windows: one PowerShell stays open, because starting it takes longer than speaking.
const PS = `$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Text.Encoding]::UTF8; [Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]
[void][Windows.Storage.Streams.DataReader,Windows.Storage.Streams,ContentType=WindowsRuntime]
$as=([System.WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'})[0]
function Wait-Op($op,$t){$k=$as.MakeGenericMethod($t).Invoke($null,@($op));[void]$k.Wait(20000);$k.Result}
$s=New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$all=[Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices
[Console]::Out.WriteLine('ready '+(($all|%{$_.DisplayName+'|'+$_.Language}) -join ';'))
while($null -ne ($line=[Console]::In.ReadLine())){
 try{ $j=$line|ConvertFrom-Json
  $v=$all|?{$_.DisplayName -eq $j.voice}|select -First 1; if(-not $v){$v=$all|?{$_.Language -like ($j.lang+'*')}|select -First 1}
  if($v){$s.Voice=$v}elseif($j.lang -eq 'hi'){throw 'no-hindi'}
  $st=Wait-Op ($s.SynthesizeTextToStreamAsync($j.text)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
  $r=New-Object Windows.Storage.Streams.DataReader($st.GetInputStreamAt(0)); [void](Wait-Op ($r.LoadAsync([uint32]$st.Size)) ([uint32]))
  $b=New-Object byte[] $st.Size; $r.ReadBytes($b); [IO.File]::WriteAllBytes($j.file,$b); [Console]::Out.WriteLine('ok '+$j.id)
 }catch{[Console]::Out.WriteLine('no '+$j.id+' '+($_.Exception.Message -replace '\\s+',' '))} }`;
const windows = {
  id: 'windows', name: 'Windows’ own voices', ready: () => process.platform === 'win32',
  open() {
    if (this.child) return;
    const c = (this.child = spawn(find('powershell') || 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')], { windowsHide: true, env: cleanEnv(), stdio: ['pipe', 'pipe', 'ignore'] }));
    this.waiting = new Map(); this.n = 0; let rest = '';
    this.up = new Promise((ok, no) => {
      const over = () => { this.child = null; no(new Error('Windows’ voices didn’t start.')); for (const w of this.waiting.values()) w.no(new Error('The voice stopped.')); };
      c.on('error', over); c.on('exit', over);
      c.stdout.setEncoding('utf8').on('data', (d) => { const lines = (rest + d).split(/\r?\n/); rest = lines.pop(); for (const l of lines) { if (l.startsWith('ready')) { this.list = l.slice(6).split(';').filter(Boolean).map((x) => ({ name: x.split('|')[0], lang: x.split('|')[1] })); ok(); continue; } const m = /^(ok|no) (\d+) ?(.*)$/.exec(l); const w = m && this.waiting.get(+m[2]); if (w) { this.waiting.delete(+m[2]); m[1] === 'ok' ? w.ok() : w.no(new Error(/no-hindi/.test(m[3]) ? 'This PC has no Hindi voice. Add Hindi under Settings, Time & language, Speech.' : m[3])); } } });
    });
    this.up.catch(() => {});
  },
  async voices() { this.open(); await this.up; return this.list; },
  async say(text) {
    this.open(); await this.up;
    const id = ++this.n; const f = temp();
    const done = new Promise((ok, no) => { this.waiting.set(id, { ok, no }); setTimeout(() => { if (this.waiting.delete(id)) no(new Error('The voice took too long.')); }, 20000); });
    this.child.stdin.write(JSON.stringify({ id, text, file: f, voice: hindi(text) ? '' : settings().voice || '', lang: hindi(text) ? 'hi' : 'en' }) + '\n');
    await done;
    return take(f);
  },
  close() { if (this.child) { this.child.stdin.end(); this.child = null; } },
};

const linux = {
  id: 'espeak', name: 'eSpeak', ready: () => !!(find('espeak-ng') || find('espeak')),
  async voices() { return [{ name: 'English', lang: 'en' }, { name: 'Hindi', lang: 'hi' }]; },
  async say(text) { const f = temp(); const r = await run(find('espeak-ng') || find('espeak'), ['-v', hindi(text) ? 'hi' : 'en-us', '-s', '165', '-w', f, '--stdin'], { input: text, timeout: 20000 }); if (r.code !== 0) throw new Error('The voice didn’t work.'); return take(f); },
};

// Installed only when the person runs "teammate voice natural". Speaks English only, so
// Hindi goes to the computer's own voice.
const folder = () => path.join(home(), 'voice');
const natural = {
  id: 'natural', name: 'Kokoro', ready: () => fs.existsSync(path.join(folder(), 'node_modules', 'kokoro-js', 'package.json')) && fs.existsSync(path.join(folder(), 'ready')),
  async load() {
    if (!this.tts) this.tts = (async () => {
      const at = path.join(folder(), 'node_modules');
      const pkg = JSON.parse(fs.readFileSync(path.join(at, 'kokoro-js/package.json'), 'utf8'));
      const entry = (pkg.exports && ((pkg.exports.node && (pkg.exports.node.import || pkg.exports.node)) || pkg.exports.import || pkg.exports.default)) || pkg.module || pkg.main;
      const { KokoroTTS } = await import(pathToFileURL(path.join(at, 'kokoro-js', typeof entry === 'string' ? entry : entry.default)).href);
      return KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });
    })();
    return this.tts;
  },
  async voices() { return Object.entries((await this.load()).voices || {}).map(([name, v]) => ({ name, lang: v.language || 'en' })); },
  async say(text) {
    if (hindi(text)) return own().say(text);
    const tts = await this.load();
    const want = settings().voice;
    return Buffer.from((await tts.generate(text, { voice: Object.hasOwn(tts.voices || {}, want) ? want : 'af_heart' })).toWav());
  },
};

const own = () => [mac, windows, linux].find((v) => v.ready()) || { id: 'none', name: 'no voice', ready: () => false, voices: async () => [], say: async () => { throw new Error('This computer has no voice that can be used.'); } };
export const voice = () => (natural.ready() && settings().natural !== false ? natural : own());
export const canSpeak = () => voice().id !== 'none';

export async function speak(text) {
  const v = voice();
  try { return await v.say(text); } catch (e) { if (v !== own()) return own().say(text); throw e; }
}
// Voices are slow the first time only.
export const warm = () => speak('Okay.').catch(() => null);
export const quit = () => windows.close();

export async function install(say = console.log) {
  const dir = folder();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ private: true, name: 'meet-teammate-voice', dependencies: {} }));
  say('Getting the Kokoro voice from npm and Hugging Face, about 400 MB. It’s free, under the Apache 2.0 licence.');
  const npm = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const [file, pre] = process.platform === 'win32' && fs.existsSync(npm) ? [process.execPath, [npm]] : [find('npm') || 'npm', []];
  const r = await run(file, [...pre, 'install', '--no-audit', '--no-fund', '--save-exact', 'kokoro-js@1.2.1'], { cwd: dir, timeout: 900000 });
  if (r.code !== 0) throw new Error('The voice couldn’t be installed. The computer’s own voice is used instead.\n' + r.err.trim().slice(-400));
  try { const t = await natural.load(); const t0 = Date.now(); await t.generate('This is how I will sound in your calls.', { voice: 'af_heart' }); fs.writeFileSync(path.join(dir, 'ready'), String(Date.now() - t0)); say(`Ready. A short sentence took ${((Date.now() - t0) / 1000).toFixed(1)} seconds.`); } catch (e) { throw new Error('The voice was installed, but its model couldn’t be loaded. The computer’s own voice is used instead. ' + e.message); }
}

// Splits an answer into sentences as it arrives, so that the first one can be spoken while
// the rest is still being written.
export function sentences(onSentence) {
  let rest = '';
  const cut = (all) => {
    for (let m; (m = /^\s*([\s\S]{12,}?(?<!\b(?:e\.g|i\.e|Mr|Ms|Dr|vs|No))[.!?।…]+["”’)]*)(?=\s)/.exec(rest)); rest = rest.slice(m[0].length)) onSentence(m[1].trim());
    if (all && rest.trim()) { onSentence(rest.trim()); rest = ''; }
  };
  return { add: (t) => { rest += t; cut(false); }, end: () => cut(true) };
}
