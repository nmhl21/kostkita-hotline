/**
 * Local end-to-end test for the KostKita Hotline — no Twilio account,
 * no phone call, no Gemini key needed (server runs in MOCK mode).
 *
 * What it does:
 *   1. Spawns `node server.js` on a scratch port (PORT=18099) with
 *      PUBLIC_DOMAIN unset (mock mode: GEMINI_API_KEY absent).
 *   2. GET /healthz  -> must be {ok:true, mode:"mock"}.
 *   3. GET /twiml    -> must be valid TwiML with <ConversationRelay>,
 *      language="id-ID", a wss:// url, and the Indonesian greeting.
 *   4. Opens a WebSocket to /ws and plays a fake Twilio session:
 *      setup -> prompt (rooms under 900rb) -> prompt (laundry price)
 *      -> prompt (full room: Kenanga) -> prompt (book Melati, named+dated)
 *      -> prompt with last:false (must get NO reply) -> dtmf 0 (greeting)
 *      -> interrupt + unknown message type (server must stay alive)
 *      -> close.
 *   5. Checks bookings.jsonl contains the KK-0001 booking.
 *
 * Run: npm test        (exit 0 = all pass)
 * Logs a full transcript to tests/last-run.log for the build report.
 */
'use strict';

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = 18099;
const BASE = `http://127.0.0.1:${PORT}`;
const VERBOSE = process.argv.includes('--verbose');
const LOG_FILE = path.join(__dirname, 'last-run.log');

const results = [];
const transcript = [];
function log(...args) {
  const line = args.join(' ');
  transcript.push(line);
  if (VERBOSE) console.log(line);
}
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHealth(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/healthz`);
      if (res.ok) return await res.json();
    } catch { /* not up yet */ }
    await sleep(300);
  }
  throw new Error('server did not become healthy in time');
}

async function main() {
  // Fresh booking log for this run.
  try { fs.unlinkSync(path.join(ROOT, 'bookings.jsonl')); } catch { /* none yet */ }

  const server = spawn('node', ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), PUBLIC_DOMAIN: 'test.ngrok-free.app' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverOut = '';
  server.stdout.on('data', (d) => { serverOut += d; });
  server.stderr.on('data', (d) => { serverOut += d; });

  try {
    const health = await waitForHealth();
    check('GET /healthz ok + mock mode', health.ok === true && health.mode === 'mock', JSON.stringify(health));
    log('[server output]\n' + serverOut);

    const twimlRes = await fetch(`${BASE}/twiml`);
    const twiml = await twimlRes.text();
    log('[twiml]\n' + twiml);
    check('GET /twiml returns ConversationRelay TwiML',
      twiml.includes('<ConversationRelay') && twiml.includes('language="id-ID"')
      && twiml.includes('wss://test.ngrok-free.app/ws') && twiml.includes('KostKita'),
      `content-type=${twimlRes.headers.get('content-type')}`);
    check('TwiML has dtmfDetection + hints',
      twiml.includes('dtmfDetection="true"') && twiml.includes('hints="') && twiml.includes('Melati'));

    // ---- fake Twilio WebSocket session --------------------------------
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    await new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject); });
    check('WebSocket /ws connects', true);

    const pending = []; // {collect:boolean, resolve}
    let current = null;
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      log('[ws <-] ' + JSON.stringify(msg));
      if (current && msg.type === 'text') {
        current.tokens.push(msg.token || '');
        if (msg.last === true) {
          const full = current.tokens.join('');
          const c = current; current = null;
          c.resolve(full);
        }
      }
    });

    function ask(prompt, { last = true } = {}) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timed out waiting for last:true token')), 15000);
        current = { tokens: [], resolve: (full) => { clearTimeout(timer); resolve(full); } };
        ws.send(JSON.stringify({ type: 'prompt', voicePrompt: prompt, lang: 'id-ID', last }));
        log('[ws ->] prompt: ' + prompt);
      });
    }
    function sendRaw(obj) {
      ws.send(JSON.stringify(obj));
      log('[ws ->] ' + JSON.stringify(obj));
    }
    async function expectNoReply(ms = 1200) {
      let got = false;
      const prev = current;
      current = { tokens: [], resolve: () => { got = true; } };
      await sleep(ms);
      current = prev;
      return !got;
    }

    sendRaw({ type: 'setup', callSid: 'CAtest0000000000000000000000000001', accountSid: 'ACtest', from: '+6281234567890', to: '+62210000000', callStatus: 'RINGING' });
    await sleep(300);

    // 1. Rooms under Rp900rb, putri — must name Melati (850rb, available),
    //    must NOT offer Kenanga as available (it is full).
    const r1 = await ask('Kost putri di bawah 900 ribu, ada yang tersedia?');
    log('[reply 1] ' + r1);
    check('rooms under 900rb: names Melati Rp850rb', r1.includes('Melati') && r1.includes('850.000'));
    check('rooms under 900rb: does NOT present Kenanga as available',
      !/Kenanga[^.]*Tersedia/.test(r1) && !r1.includes('Kenanga (Putri, 3x3.5 m'));

    // 2. Laundry price — real number from the knowledge base.
    const r2 = await ask('Berapa harga laundry cuci kering per kilo?');
    log('[reply 2] ' + r2);
    check('laundry price: cuci kering Rp7.000/kg', r2.includes('7.000'));

    // 3. Full room must be reported as full, with an alternative.
    const r3 = await ask('Kost Kenanga tersedia?');
    log('[reply 3] ' + r3);
    check('full room: Kenanga reported penuh + alternative offered',
      r3.includes('Kenanga') && r3.toLowerCase().includes('penuh') && r3.includes('Melati'));

    // 4. Booking with name + date -> real tool, KK-0001 reference.
    const r4 = await ask('Saya mau booking lihat Kost Melati hari Sabtu, nama saya Nur');
    log('[reply 4] ' + r4);
    check('booking: returns reference KK-0001', r4.includes('KK-0001') && r4.includes('Melati'));

    // 5. Non-final prompt (last:false) must get NO reply (server waits).
    ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'halo', lang: 'id-ID', last: false }));
    check('last:false prompt gets no reply', await expectNoReply());

    // 6. DTMF 0 repeats the greeting.
    const dtmfPromise = new Promise((resolve) => {
      const timer = setTimeout(() => resolve(''), 8000);
      current = { tokens: [], resolve: (full) => { clearTimeout(timer); resolve(full); } };
    });
    sendRaw({ type: 'dtmf', digit: '0' });
    const r6 = await dtmfPromise;
    log('[reply 6] ' + r6);
    check('dtmf 0 repeats greeting', r6.includes('KostKita') && r6.includes('hotline'));

    // 7. Interrupt + unknown type must not kill the session.
    sendRaw({ type: 'interrupt', utteranceUntilInterrupt: 'Kost Melati', durationUntilInterruptMs: 400 });
    sendRaw({ type: 'bogus-type', foo: 1 });
    const r7 = await ask('Berapa harga Kost Anggrek?');
    log('[reply 7] ' + r7);
    check('server survives interrupt + unknown type', r7.includes('Anggrek') && r7.includes('1.200.000'));

    ws.close();
    await sleep(300);

    // 8. Booking was durably logged.
    const logContent = fs.readFileSync(path.join(ROOT, 'bookings.jsonl'), 'utf8');
    log('[bookings.jsonl]\n' + logContent);
    check('booking logged to bookings.jsonl with KK-0001',
      logContent.includes('KK-0001') && logContent.includes('Kost Melati') && logContent.toLowerCase().includes('"visitor_name":"nur"'));
  } finally {
    server.kill('SIGTERM');
    await sleep(500);
    fs.writeFileSync(LOG_FILE, transcript.join('\n') + '\n');
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed. Transcript: tests/last-run.log`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error('TEST RUNNER ERROR:', err);
  process.exit(2);
});
