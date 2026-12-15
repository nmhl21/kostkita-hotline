/**
 * Gemini client for the voice agent.
 *
 * Uses Google's OpenAI-compatible endpoint — the same endpoint and model
 * the KostKita website already proved live with the user's key
 * (base https://generativelanguage.googleapis.com/v1beta/openai,
 * model gemini-3-flash-preview). The key comes from GEMINI_API_KEY
 * (BYOK, like KostKita); it is NEVER hardcoded and NEVER committed.
 *
 * Two modes:
 *   - live:  GEMINI_API_KEY is set — real streaming chat completions
 *             with tool calls, token by token, so Twilio can speak
 *             while Gemini is still generating (low latency).
 *   - mock:  GEMINI_API_KEY is unset — no network call to Google at all.
 *             A deterministic responder runs the SAME tool pipeline
 *             (get_rooms / book_viewing / ...) against the real
 *             knowledge base and returns short canned sentences that
 *             quote the real tool results. Mock mode exists so the
 *             whole server + WebSocket + tool path can be tested
 *             locally without any key, account, or phone call.
 *
 * The mock responder is deliberately simple: it pattern-matches the
 * caller's intent (rooms under a price, a named room, booking, laundry,
 * cancel) and otherwise falls back to a short help sentence. It is a
 * test double, not a second brain — the live path is Gemini.
 */
'use strict';

import OpenAI from 'openai';
import { TOOL_SCHEMAS, runTool } from './tools.js';
import { ROOMS } from './knowledge.js';

const BASE_URL = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai';
const MODEL = process.env.GEMINI_MODEL || 'gemini-3-flash-preview';
// Optional second model tried once after the primary's retries are
// exhausted (e.g. a model with a separate free-tier quota bucket).
// Empty (default) = disabled; the primary model never changes.
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || '';
// Voice latency: default to low reasoning effort so the first spoken
// token arrives fast. GEMINI_REASONING_EFFORT overrides ('minimal',
// 'medium', ...); 'none' or an explicit empty value omits the parameter.
const REASONING_EFFORT = (() => {
  const raw = process.env.GEMINI_REASONING_EFFORT;
  if (raw === undefined) return 'low';
  const v = raw.trim().toLowerCase();
  return v === '' || v === 'none' ? null : v;
})();

export const MODE = process.env.GEMINI_API_KEY ? 'live' : 'mock';

let liveClient = null;
if (MODE === 'live') {
  // maxRetries 0: the SDK's own quick retries burn the per-minute quota
  // window; streamLive does its own slower backoff instead (below).
  liveClient = new OpenAI({ apiKey: process.env.GEMINI_API_KEY, baseURL: BASE_URL, maxRetries: 0 });
  console.log(`[gemini] live mode — model ${MODEL} via ${BASE_URL}`);
} else {
  console.log('[gemini] MOCK mode — GEMINI_API_KEY is not set. No call to Google is made.');
  console.log('[gemini] Set GEMINI_API_KEY in .env to switch to live mode.');
}

/**
 * Stream one assistant turn.
 *   conversation: [{role, content}...] (mutated: assistant reply appended)
 *   onToken(text, last): called with each text chunk; last=true on the final chunk.
 * Returns the full assistant text.
 */
export async function streamReply(conversation, onToken) {
  if (MODE === 'live') return streamLive(conversation, onToken);
  return streamMock(conversation, onToken);
}

// ---------------------------------------------------------------- live ----
// Free-tier Gemini enforces a per-minute quota; a burst of calls (or a
// demo retake) earns HTTP 429s. On a voice call, waiting a few seconds
// beats speaking the "gangguan" fallback, so 429/503 are retried with
// backoff before giving up. A retry is only safe while NO text token of
// this turn has been emitted yet — once the caller has heard part of
// the reply, restarting would repeat it, so partial turns never retry.
const RETRY_DELAYS_MS = (process.env.GEMINI_RETRY_DELAYS_MS || '8000,20000')
  .split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n >= 0);

export function isRetryableError(err) {
  const status = err?.status ?? err?.response?.status;
  return status === 429 || status === 503;
}

function retryAfterMs(err) {
  const h = err?.headers;
  const raw = typeof h?.get === 'function' ? h.get('retry-after') : h?.['retry-after'];
  const secs = Number(raw);
  return Number.isFinite(secs) && secs > 0 ? Math.min(secs * 1000, 30000) : 0;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One streaming round against one model. state.emitted flips true the
// moment a text token reaches onToken (i.e. the caller's ear).
async function attemptRound(model, conversation, onToken, state) {
  try {
    return await runRound(model, conversation, onToken, state, REASONING_EFFORT);
  } catch (err) {
    // Some models/endpoints reject reasoning_effort with 400. If nothing
    // has been spoken yet, retry this round once without the parameter
    // rather than failing the call.
    const status = err?.status ?? err?.response?.status;
    if (REASONING_EFFORT && status === 400 && !state.emitted) {
      console.warn(`[gemini] 400 with reasoning_effort=${REASONING_EFFORT}; retrying round without it`);
      return runRound(model, conversation, onToken, state, null);
    }
    throw err;
  }
}

async function runRound(model, conversation, onToken, state, reasoningEffort) {
  const stream = await liveClient.chat.completions.create({
    model,
    messages: conversation,
    tools: TOOL_SCHEMAS,
    stream: true,
    ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
  });

  let roundText = '';
  const toolCalls = new Map(); // index -> {id, name, arguments}
  for await (const chunk of stream) {
    const delta = chunk.choices?.[0]?.delta;
    if (!delta) continue;
    if (typeof delta.content === 'string' && delta.content) {
      roundText += delta.content;
      state.emitted = true;
      onToken(delta.content, false);
    }
    for (const tc of delta.tool_calls || []) {
      const slot = toolCalls.get(tc.index) || { id: tc.id || '', name: '', arguments: '' };
      if (tc.id) slot.id = tc.id;
      if (tc.function?.name) slot.name = tc.function.name;
      if (tc.function?.arguments) slot.arguments += tc.function.arguments;
      // Gemini 3 requires the thought signature echoed back with the
      // tool call, otherwise the next round 400s.
      if (tc.extra_content) slot.extra_content = tc.extra_content;
      toolCalls.set(tc.index, slot);
    }
  }
  return { roundText, toolCalls };
}

// Primary model with backoff retries, then (if configured) one attempt
// on the fallback model. Retrying a round is safe: conversation is only
// mutated after a round completes, and tools run between rounds, so a
// retried round never re-executes a tool or re-speaks text.
export async function roundWithRetry(conversation, onToken, state, attemptFn = attemptRound) {
  let lastErr;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      return await attemptFn(MODEL, conversation, onToken, state);
    } catch (err) {
      lastErr = err;
      if (!isRetryableError(err) || state.emitted || attempt === RETRY_DELAYS_MS.length) break;
      const wait = Math.max(RETRY_DELAYS_MS[attempt], retryAfterMs(err));
      console.warn(`[gemini] ${err.status} from ${MODEL}; retry ${attempt + 1}/${RETRY_DELAYS_MS.length} in ${Math.round(wait / 1000)}s`);
      await sleep(wait);
    }
  }
  if (FALLBACK_MODEL && FALLBACK_MODEL !== MODEL && isRetryableError(lastErr) && !state.emitted) {
    console.warn(`[gemini] primary exhausted; trying fallback model ${FALLBACK_MODEL}`);
    return attemptFn(FALLBACK_MODEL, conversation, onToken, state);
  }
  throw lastErr;
}

async function streamLive(conversation, onToken) {
  // Tool-call loop: Gemini may answer with tool calls; run them locally,
  // feed the results back, and let Gemini compose the spoken reply.
  // Capped at 4 rounds so a confused model cannot loop forever on a call.
  let fullText = '';
  const state = { emitted: false };
  for (let round = 0; round < 4; round++) {
    const { roundText, toolCalls } = await roundWithRetry(conversation, onToken, state);
    fullText += roundText;

    if (toolCalls.size === 0) {
      conversation.push({ role: 'assistant', content: roundText });
      onToken('', true);
      return fullText;
    }

    // Record the assistant turn with its tool calls, then run each tool.
    const calls = [...toolCalls.values()];
    calls.forEach((c, i) => { if (!c.id) c.id = `call_${round}_${i}`; });
    conversation.push({
      role: 'assistant',
      content: roundText || null,
      tool_calls: calls.map((c, i) => ({
        id: c.id || `call_${round}_${i}`, type: 'function',
        function: { name: c.name, arguments: c.arguments || '{}' },
        ...(c.extra_content ? { extra_content: c.extra_content } : {}),
      })),
    });
    for (const call of calls) {
      let args = {};
      try { args = JSON.parse(call.arguments || '{}'); } catch { args = {}; }
      console.log(`[gemini] tool call: ${call.name}(${JSON.stringify(args)})`);
      const result = await runTool(call.name, args);
      const text = typeof result === 'string' ? result : JSON.stringify(result);
      conversation.push({ role: 'tool', tool_call_id: call.id, content: text });
    }
    // Loop: Gemini now composes the spoken answer from the tool results.
  }
  conversation.push({ role: 'assistant', content: fullText });
  onToken('', true);
  return fullText;
}

// ---------------------------------------------------------------- mock ----
function moneyWords(n) {
  // Keep the mock's numbers readable on a call, same style as the prompt asks.
  return `Rp ${n.toLocaleString('id-ID')}`;
}

async function streamMock(conversation, onToken) {
  const lastUser = [...conversation].reverse().find((m) => m.role === 'user');
  const q = (lastUser?.content || '').toLowerCase();
  let reply;

  const priceMatch = q.match(/(\d+)\s*(ribu|rb|juta)?/);
  const maxPrice = priceMatch
    ? Number(priceMatch[1]) * (priceMatch[2] === 'juta' ? 1000000 : 1000)
    : null;

  if (/batal/.test(q)) {
    const ref = (q.match(/kk[-\s]?0*(\d{1,4})/i) || [])[0];
    if (ref) {
      const r = await runTool('cancel_booking', { ref: ref.toUpperCase().replace(/\s/g, '') });
      reply = typeof r === 'string' ? r : (r.message || r.error);
    } else {
      reply = 'Untuk membatalkan booking, sebutkan nomor referensinya, contoh K K strip nol nol nol satu.';
    }
  } else if (/booking|lihat kamar|jadwal lihat|mau lihat/.test(q) && /melati|anggrek|flamboyan|cempaka|dahlia|kenanga/.test(q)) {
    const room = (q.match(/melati|anggrek|flamboyan|cempaka|dahlia|kenanga/) || [])[0];
    const nameMatch = q.match(/nama (saya|aku|gue)?\s*([a-z ]+)/);
    const name = nameMatch ? nameMatch[2].trim() : 'Penelepon';
    const dateMatch = q.match(/(senin|selasa|rabu|kamis|jumat|sabtu|minggu|besok|lusa|\d{1,2}[\s/-]\w+)/);
    const date = dateMatch ? dateMatch[0] : 'Sabtu';
    const r = await runTool('book_viewing', { room, visitorName: name, date });
    reply = typeof r === 'string' ? r : (r.ok ? r.message : r.error);
  } else if (/laundry/.test(q)) {
    reply = await runTool('get_laundry_prices', {});
  } else if (/putri|cewe|cewek|perempuan/.test(q)) {
    const rooms = await runTool('get_rooms', { type: 'Putri', maxPrice: maxPrice || undefined });
    reply = `Kost putri yang tersedia:\n${rooms}`;
  } else if (/putra|cowo|cowok|laki/.test(q)) {
    const rooms = await runTool('get_rooms', { type: 'Putra', maxPrice: maxPrice || undefined });
    reply = `Kost putra yang tersedia:\n${rooms}`;
  } else if (/bawah|di bawah|murah|maksimal|maksimum|max/.test(q) && maxPrice) {
    const rooms = await runTool('get_rooms', { maxPrice });
    reply = `Kamar di bawah ${moneyWords(maxPrice)}:\n${rooms}`;
  } else if (/melati|anggrek|flamboyan|cempaka|dahlia|kenanga/.test(q)) {
    const name = (q.match(/melati|anggrek|flamboyan|cempaka|dahlia|kenanga/) || [''])[0];
    const room = ROOMS.find((r) => r.id === name);
    if (!room) {
      reply = await runTool('get_rooms', {});
    } else if (room.available) {
      reply = `${room.name} (${room.type}, ${room.size}, ${room.distance}): ${moneyWords(room.price)} per bulan. Fasilitas: ${room.facilities.join(', ')}. Status: Tersedia.`;
    } else {
      const alt = ROOMS.find((r) => r.available && r.type === room.type) || ROOMS.find((r) => r.available);
      reply = `${room.name} sedang penuh.`
        + (alt ? ` Alternatif terdekat: ${alt.name} (${alt.type}, ${moneyWords(alt.price)} per bulan, ${alt.distance}).` : '');
    }
  } else if (/halo|hai|selamat|pagi|siang|sore|malam/.test(q) && q.length < 30) {
    reply = 'Halo, selamat datang di hotline KostKita Makassar. Silakan tanya soal kamar, harga, fasilitas, atau booking jadwal lihat kamar.';
  } else {
    reply = 'Saya bisa bantu cari kamar kost, cek harga dan fasilitas, booking jadwal lihat kamar, atau info harga laundry. Silakan tanya, contoh: kost putri di bawah sembilan ratus ribu, ada yang tersedia?';
  }

  // Stream the reply in word chunks so the WebSocket path behaves like live.
  const words = String(reply).split(/(\s+)/).filter(Boolean);
  let out = '';
  for (const w of words) {
    out += w;
    onToken(w, false);
  }
  conversation.push({ role: 'assistant', content: out });
  onToken('', true);
  return out;
}
