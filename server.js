/**
 * KostKita Hotline — Twilio Conversation Relay server (Node.js).
 *
 * Call flow (mirrors Twilio's official Conversation Relay starter,
 * robinske/cr-demo + the Gemini starter rishabkumar7/twilio-cr-gemini-python):
 *
 *   Caller --PSTN--> Twilio number --HTTP--> GET/POST /twiml
 *   /twiml returns TwiML: <Connect><ConversationRelay url="wss://DOMAIN/ws" .../>
 *   Twilio --WebSocket--> /ws
 *     setup    -> new session keyed by callSid
 *     prompt   -> caller speech transcript -> Gemini (live) or mock -> stream
 *                 back as {type:"text", token, last} tokens, Twilio speaks them
 *     interrupt-> caller barged in: truncate the interrupted assistant turn
 *                 in history, like the official starter
 *     dtmf     -> 0 = repeat greeting, 9 = goodbye + end call
 *     error    -> logged, session kept alive
 *
 * Stack: Fastify + @fastify/websocket (same as the official Node starter).
 * LLM: Gemini via its OpenAI-compatible endpoint (see src/gemini.js).
 * No Twilio credentials are needed to RUN this server — the number's
 * webhook only has to point at /twiml. Twilio validates the caller, not
 * the server, on the inbound leg.
 *
 * SECURITY NOTE (known gap, same as the official starters): this scaffold
 * does not validate Twilio's X-Twilio-Signature on the WebSocket upgrade.
 * Before giving judges a public number, add signature validation per
 * https://www.twilio.com/docs/voice/conversationrelay/websocket-server
 * and keep the wss URL unlisted. Never commit .env.
 */
'use strict';

import Fastify from 'fastify';
import fastifyWs from '@fastify/websocket';
import fastifyFormBody from '@fastify/formbody';
import dotenv from 'dotenv';

import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

import { streamReply, MODE } from './src/gemini.js';
import { buildSystemPrompt, WELCOME_GREETING } from './src/system-prompt.js';
import { ROOMS } from './src/knowledge.js';
import { mintVoiceToken } from './src/access-token.js';
import { CALL_PAGE_HTML } from './src/call-page.js';

dotenv.config();

const PORT = Number(process.env.PORT || 8080);
const DOMAIN = process.env.PUBLIC_DOMAIN || ''; // e.g. abc123.ngrok-free.app (no scheme)
const WS_URL = DOMAIN ? `wss://${DOMAIN}/ws` : 'wss://PUBLIC_DOMAIN_NOT_SET/ws';

const WELCOME = process.env.WELCOME_GREETING || WELCOME_GREETING;
const TTS_PROVIDER = process.env.TTS_PROVIDER || 'Google';
const TTS_LANGUAGE = process.env.TTS_LANGUAGE || 'id-ID';
const TRANSCRIPTION_PROVIDER = process.env.TRANSCRIPTION_PROVIDER || 'Deepgram';
const TRANSCRIPTION_LANGUAGE = process.env.TRANSCRIPTION_LANGUAGE || 'id-ID';
const TTS_VOICE = (process.env.TTS_VOICE || '').trim(); // optional; unset = Twilio's default voice for id-ID
const LANGUAGE = process.env.LANGUAGE || 'id-ID';

// STT hints: room names + local words, so the transcriber gets them right.
const HINTS = [...new Set([...ROOMS.map((r) => r.name), 'KostKita', 'Makassar', 'UNHAS', 'UNM', 'UIN', 'laundry', 'booking'])].join(',');

const sessions = new Map();

const fastify = Fastify({ logger: false });
fastify.register(fastifyWs);
fastify.register(fastifyFormBody);

fastify.get('/', async (_req, reply) => {
  reply.type('text/html').send(`<!doctype html><html><head><meta charset="utf-8"><title>KostKita Hotline</title></head><body>
<h1>KostKita Hotline — Twilio Voice AI Hackathon</h1>
<p>Track 1: The Voice AI Agent. Bahasa Indonesia voice hotline for KostKita boarding houses in Makassar.</p>
<ul><li>Mode: <b>${MODE}</b></li><li>Voice webhook (TwiML): <code>/twiml</code></li><li>Conversation Relay WebSocket: <code>/ws</code></li><li>Health: <code>/healthz</code></li></ul>
<p>Set this server's public URL as the Twilio number's Voice webhook (<code>/twiml</code>) and call the number.</p>
</body></html>`);
});

fastify.get('/healthz', async () => ({ ok: true, mode: MODE, sessions: sessions.size }));

// --- Browser web call (Voice JS SDK) -------------------------------------
// /call is just a page; the sensitive part is /token, which mints a Voice
// access token against the account balance. It therefore only exists
// while WEB_CALL_ENABLED=1 (turned on for recording sessions, off during
// judging). Secrets/tokens are never logged.
const WEB_CALL_ENABLED = process.env.WEB_CALL_ENABLED === '1';

fastify.get('/call', async (_req, reply) => {
  reply.type('text/html').send(CALL_PAGE_HTML);
});

let sdkBundleCache = null;
fastify.get('/call/sdk.js', async (_req, reply) => {
  if (!sdkBundleCache) {
    // Twilio no longer hosts the Voice SDK 2.x on a public CDN, so serve
    // the official bundle from our own dependency.
    const require = createRequire(import.meta.url);
    const { dirname, join } = await import('node:path');
    // The package exports map only exposes '.', so resolve the entry
    // (es5/twilio.js) and step up to the dist bundle next to it.
    const entryDir = dirname(require.resolve('@twilio/voice-sdk'));
    const sdkPath = join(entryDir, '..', 'dist', 'twilio.min.js');
    sdkBundleCache = await readFile(sdkPath);
  }
  reply.type('application/javascript').send(sdkBundleCache);
});

fastify.get('/token', async (_req, reply) => {
  if (!WEB_CALL_ENABLED) {
    reply.code(404).send({ error: 'not found' });
    return;
  }
  try {
    const token = mintVoiceToken({
      accountSid: process.env.TWILIO_ACCOUNT_SID,
      apiKey: process.env.TWILIO_API_KEY,
      apiSecret: process.env.TWILIO_API_SECRET,
      twimlAppSid: process.env.TWILIO_TWIML_APP_SID,
      identity: 'nur-demo',
      ttlSeconds: 600,
    });
    reply.header('cache-control', 'no-store').send({ token, identity: 'nur-demo' });
  } catch {
    // Deliberately generic: never echo which credential is missing.
    reply.code(503).send({ error: 'web call not configured' });
  }
});

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

fastify.all('/twiml', async (request, reply) => {
  // Prefer PUBLIC_DOMAIN; otherwise derive the wss host from the request
  // itself (Railway/ngrok set Host / x-forwarded-host), so a fresh deploy
  // works before anyone knows its public domain.
  const reqHost = request.headers['x-forwarded-host'] || request.headers.host || '';
  const wsUrl = DOMAIN ? WS_URL : (reqHost ? `wss://${reqHost}/ws` : WS_URL);
  const voiceAttr = TTS_VOICE ? ` voice="${escapeXml(TTS_VOICE)}"` : '';
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <ConversationRelay url="${wsUrl}" welcomeGreeting="${escapeXml(WELCOME)}" language="${LANGUAGE}" ttsProvider="${TTS_PROVIDER}" ttsLanguage="${TTS_LANGUAGE}" transcriptionProvider="${TRANSCRIPTION_PROVIDER}" transcriptionLanguage="${TRANSCRIPTION_LANGUAGE}" dtmfDetection="true" interruptible="true" hints="${escapeXml(HINTS)}"${voiceAttr}>
      <Parameter name="source" value="kostkita-hotline" />
      <Parameter name="mode" value="${MODE}" />
    </ConversationRelay>
  </Connect>
</Response>`;
  reply.type('text/xml').send(twiml);
});

function sendText(ws, token, last, opts = {}) {
  if (ws.readyState !== 1) return; // 1 = OPEN
  ws.send(JSON.stringify({ type: 'text', token, last, interruptible: true, preemptible: true, ...opts }));
}

function handleInterrupt(callSid, utteranceUntilInterrupt) {
  const session = sessions.get(callSid);
  if (!session) return;
  const conversation = session.conversation;
  const idx = conversation.findIndex(
    (m) => m.role === 'assistant' && m.content && m.content.includes(utteranceUntilInterrupt),
  );
  if (idx === -1) return;
  const msg = conversation[idx];
  const cutAt = msg.content.indexOf(utteranceUntilInterrupt) + utteranceUntilInterrupt.length;
  conversation[idx] = { ...msg, content: msg.content.substring(0, cutAt) };
  session.conversation = conversation.filter(
    (m, i) => !(i > idx && m.role === 'assistant'),
  );
  sessions.set(callSid, session);
}

fastify.register(async function (fastify) {
  fastify.get('/ws', { websocket: true }, (ws, _req) => {
    ws.on('message', async (raw) => {
      let message;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        console.warn('[ws] non-JSON frame ignored');
        return;
      }

      switch (message.type) {
        case 'setup': {
          const callSid = message.callSid;
          console.log(`[ws] setup call=${callSid} from=${message.from} to=${message.to}`);
          ws.callSid = callSid;
          sessions.set(callSid, {
            conversation: [{ role: 'system', content: buildSystemPrompt() }],
            caller: message.from || 'unknown',
          });
          break;
        }

        case 'prompt': {
          const session = sessions.get(ws.callSid);
          if (!session || message.last === false) break; // wait for the final transcript
          const prompt = message.voicePrompt || '';
          console.log(`[ws] prompt call=${ws.callSid} lang=${message.lang || '?'}: ${prompt}`);
          session.conversation.push({ role: 'user', content: prompt });
          try {
            await streamReply(session.conversation, (token, last) => sendText(ws, token, last));
          } catch (err) {
            console.error('[ws] LLM error:', err.message);
            sendText(ws, 'Maaf, ada gangguan sebentar. Bisa diulang pertanyaannya?', true);
          }
          break;
        }

        case 'interrupt': {
          console.log(`[ws] interrupt call=${ws.callSid} until="${message.utteranceUntilInterrupt}"`);
          handleInterrupt(ws.callSid, message.utteranceUntilInterrupt || '');
          break;
        }

        case 'dtmf': {
          console.log(`[ws] dtmf call=${ws.callSid} digit=${message.digit}`);
          if (message.digit === '0') {
            sendText(ws, WELCOME, true);
          } else if (message.digit === '9') {
            sendText(ws, 'Terima kasih sudah menghubungi hotline KostKita Makassar. Sampai jumpa.', true);
            setTimeout(() => {
              if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'end' }));
            }, 4000);
          }
          break;
        }

        case 'error': {
          console.error(`[ws] twilio error call=${ws.callSid}:`, message.description || message);
          break;
        }

        case 'info': {
          console.log(`[ws] info call=${ws.callSid}:`, JSON.stringify(message.value || message).slice(0, 200));
          break;
        }

        default:
          console.warn(`[ws] unknown message type: ${message.type}`);
          break;
      }
    });

    ws.on('close', () => {
      console.log(`[ws] closed call=${ws.callSid}`);
      if (ws.callSid) sessions.delete(ws.callSid);
    });

    ws.on('error', (err) => console.error('[ws] socket error:', err.message));
  });
});

fastify.listen({ port: PORT, host: '0.0.0.0' })
  .then(() => {
    console.log(`[server] KostKita Hotline listening on http://localhost:${PORT}`);
    console.log(`[server] TwiML: /twiml — WebSocket: /ws — mode: ${MODE}`);
    if (!DOMAIN) {
      console.log('[server] WARNING: PUBLIC_DOMAIN is not set — /twiml points at wss://PUBLIC_DOMAIN_NOT_SET/ws.');
      console.log('[server] Set PUBLIC_DOMAIN (e.g. your ngrok domain) before pointing a Twilio number at this server.');
    } else {
      console.log(`[server] Public relay URL: wss://${DOMAIN}/ws`);
    }
  })
  .catch((err) => {
    fastify.log.error(err);
    process.exit(1);
  });
