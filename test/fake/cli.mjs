// Stands in for the real "claude" and "agy" programs. It accepts only the options their
// documentation lists, answers in their documented form, and plays the scenario named in
// MEET_TEAMMATE_FAKE. No AI is involved.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export async function play(kind) {
  const argv = process.argv.slice(2);
  const allowed = kind === 'claude'
    ? { '-p': 0, '--output-format': 1, '--json-schema': 1, '--model': 1, '--tools': 1, '--restricted': 0, '--strict-mcp-config': 0, '--no-session-persistence': 0, '--disable-slash-commands': 0, '--permission-mode': 1, '--permission-prompts': 1, '--add-dir': 1, '--verbose': 0, '--system-prompt': 1, '--input-format': 1, '--include-partial-messages': 0 }
    : { '--input-format': 1, '--output-format': 1, '--json-schema': 1, '--mode': 1, '--sandbox': 0, '--print-timeout': 1, '--model': 1, '--add-dir': 1 };
  const bad = (m) => { process.stderr.write(`error: ${m}\n`); process.exit(1); };
  if (kind === 'claude' && argv[0] === 'auth') { console.log(JSON.stringify({ loggedIn: process.env.MEET_TEAMMATE_FAKE_SIGNIN !== 'no', authMethod: 'claude.ai', subscriptionType: 'pro' })); return; }
  const opts = {};
  for (let i = 0; i < argv.length; i++) { if (!(argv[i] in allowed)) bad(`unknown option '${argv[i]}'`); opts[argv[i]] = allowed[argv[i]] ? argv[++i] : true; }
  for (const k of Object.keys(process.env)) if (/API_KEY|TOKEN|SECRET/i.test(k)) bad(`a key reached this program: ${k}`);
  if (kind === 'claude' && /Bash|Web|Power/.test(opts['--tools'])) bad('a terminal or web tool was asked for');
  // Kept open during a call: one line in, an answer in pieces out.
  if (opts['--input-format'] && !opts['--json-schema']) {
    const lag = Number(process.env.MEET_TEAMMATE_FAKE_LAG || 0);
    const out = (o) => console.log(JSON.stringify(o));
    const nap = (ms) => new Promise((r) => setTimeout(r, ms));
    let rest = '';
    for await (const d of process.stdin) {
      const lines = (rest + d).split('\n'); rest = lines.pop();
      for (const l of lines) {
        const m = JSON.parse(l); const text = kind === 'agy' ? m.message.content : m.message.content[0].text;
        await nap(lag);
        if (/break down/.test(text)) { if (kind === 'agy') out({ event: 'result', status: 'ERROR', error: 'Quota exceeded' }); else out({ type: 'result', is_error: true, result: 'You\'ve hit your session limit' }); continue; }
        for (const p of ['The header is one ', 'file, shared by all five pages. ', 'So a change there shows', ' everywhere.']) { out(kind === 'agy' ? { event: 'step_update', step_type: 'agent_response', text_delta: p } : { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: p } } }); await nap(40); }
        out(kind === 'agy' ? { event: 'result', status: 'SUCCESS', response: 'x' } : { type: 'result', is_error: false, result: 'x', usage: { input_tokens: 900, output_tokens: 40 } });
      }
    }
    return;
  }
  let input = '';
  for await (const d of process.stdin) input += d;
  if (kind === 'agy') { const e = JSON.parse(input.trim()); if (e.event !== 'user') bad('wrong event'); input = e.message.content; }
  const schema = JSON.parse(kind === 'agy' ? fs.readFileSync(opts['--json-schema'], 'utf8') : opts['--json-schema']);
  const step = schema.properties.raise ? 'opinion' : schema.properties.parts ? 'write' : schema.properties.topics ? 'sort' : schema.properties.checks ? 'check' : schema.properties.left_out ? 'audit' : /CHANGES \w+\n/.test(input) ? 'locate' : schema.properties.found ? 'recall' : /CHECK OUTPUT/.test(input) ? 'repair' : 'build';
  const log = path.join(process.env.MEET_TEAMMATE_FAKE_DIR, 'calls.json');
  const calls = fs.existsSync(log) ? JSON.parse(fs.readFileSync(log, 'utf8')) : [];
  const task = step === 'build' ? JSON.parse(/<<<TASK \w+\n([\s\S]*?)\nTASK \w+>>>/.exec(input)[1]) : null;
  calls.push({ kind, step, task: task && task.task, cwd: process.cwd(), mode: opts['--permission-mode'] || opts['--mode'], tools: opts['--tools'], model: opts['--model'] || '', nicknames: /<<<NICKNAMES/.test(input) });
  fs.writeFileSync(log, JSON.stringify(calls));
  const { default: scenario } = await import(pathToFileURL(process.env.MEET_TEAMMATE_FAKE).href);
  const put = (file, change) => fs.writeFileSync(file, change(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''));
  const list = step === 'locate' ? JSON.parse(/<<<CHANGES \w+\n([\s\S]*?)\nCHANGES \w+>>>/.exec(input)[1]) : null;
  const r = await scenario({ kind, step, prompt: input, task, list, put, n: calls.filter((c) => c.step === step).length, calls });
  if (r.hang) await new Promise((ok) => setTimeout(ok, 60000));
  if (r.raw !== undefined) { process.stdout.write(r.raw); process.exit(r.code || 0); }
  if (kind === 'claude') {
    console.log(JSON.stringify({ type: 'system', subtype: 'init', tools: [] }));
    if (r.near) console.log(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: r.near }));
    console.log(JSON.stringify(r.error ? { type: 'result', subtype: 'success', is_error: true, result: r.error } : { type: 'result', subtype: 'success', is_error: false, result: 'Done.', structured_output: r.value, usage: { input_tokens: 1000, cache_read_input_tokens: 500, output_tokens: 200 } }));
    process.exit(r.error ? 1 : 0);
  }
  console.log(JSON.stringify({ event: 'init', cwd: process.cwd(), tools: [], permission_mode: 'request-review' }));
  console.log(JSON.stringify({ event: 'step_update', step_type: 'agent_response', state: 'DONE', text_delta: '{"status":' }));
  console.log(JSON.stringify({ event: 'result', conversation_id: 'x', status: r.error ? 'ERROR' : 'SUCCESS', response: r.value ? JSON.stringify(r.value) : '', error: r.error, structured_output: r.value }));
  process.exit(r.error ? 1 : 0);
}
