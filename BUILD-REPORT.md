# KostKita Hotline — build report (research + scaffold)

Date: 2026-12-11. Scope: research + scaffold ONLY. No accounts created,
nothing bought, nothing submitted, nothing published. All work in
`~/workspace/twilio-voice-ai/`.

## 1. Research — verified live 2026-12-11

**Hackathon (https://twilio.devpost.com/, read live):**
- Period 1 Dec 2026–25 Jan 2027 17:00 PT; submit by **26 Jan 2027 09:00 WITA**
  (25 Jan 17:00 PT). Winners announced 19 Feb 2027 14:00 PT (~20 Feb 06:00 WITA);
  winners must claim within 10 business days or forfeit.
- $30,000 total. Track 1 Voice AI Agent: 1st $7,500, 2nd $3,000.
  Track 2 Voice-First NPC: 1st $7,500, 2nd $3,000. 6 honorable mentions $1,500.
- Submit: working voice agent + text description + public repo (open-source
  license visible at top) + demo video < 3 min on public YouTube
  (**live call in the first 10–15 seconds**) + phone number judges can dial
  (or hosted trigger/link for an outbound call) + optional architecture write-up.
- Judging: Technological Implementation, Design, Potential Impact,
  Innovation/Idea, Presentation.
- Tech: Conversation Relay or Agent Connect (recommended), or Media Streams /
  Elastic SIP Trunking. Bring your own LLM.

**Resources tab (https://twilio.devpost.com/resources, read live) — the parts
that change the plan:**
- **Free trials do NOT include Conversation Relay or Agent Connect. The
  account must be upgraded to unlock them.** The hackathon offers a **$25
  promo code**: request via the credit form by **Jan 22, 2027 12:00 PT**,
  one per entrant, ~3 business days to arrive, **no fulfillment Dec 23–Jan 4**
  (request around Dec 20 otherwise waits). Codes expire Jan 25, 2027 5pm PT.
  Redeem: Console → Billing → Overview → Add more funds → Redeem promo code.
  → **User-side deadline that matters: request the code before Dec 20, 2026
  to dodge the holiday blackout.**
- Starter kits: OpenAI (Node), Anthropic (Node), **Gemini (Python)**.
  Gemini starter: https://github.com/rishabkumar7/twilio-cr-gemini-python
  (FastAPI + Gemini `gemini-2.5-flash` + `tools.py`, NGROK_URL + GOOGLE_API_KEY).
  OpenAI starter (Node, structure mirrored here):
  https://github.com/robinske/cr-demo (Fastify + @fastify/websocket,
  `/twiml` + `/ws`, token streaming, tool calling, interrupt handling).
- Cost tips from Twilio: develop locally behind ngrok (pay only for voice
  minutes on calls); test logic in text first; keep test calls short;
  Conversation Relay is $0.07/min orchestration + voice minutes, separate
  from LLM costs; never commit keys; shut down / release the number after
  the demo.
- `id-ID` is a supported Conversation Relay language (40+ languages).
  TwiML: `language` sets STT+TTS; TTS providers Google/Amazon/ElevenLabs;
  STT providers Google/Deepgram (default Deepgram); `voice` optional.

**Conversation Relay protocol (official docs, read live):**
- Inbound WS messages: `setup` (sessionId, callSid, from, to,
  customParameters), `prompt` (`voicePrompt`, `lang`, `last`),
  `interrupt` (`utteranceUntilInterrupt`), `dtmf` (`digit`), `info`,
  `error`. Outbound: `text` (`token`, `last`, `interruptible`,
  `preemptible`), `play`, `sendDigits`, `language`, `config`, `end`.
- The server must validate `X-Twilio-Signature` (documented, not
  implemented here — see §5).

## 2. Concept validation vs the judging criteria

**Leading concept (built): Track 1, "KostKita Hotline"** — a phone hotline
for Nur's existing KostKita boarding-house finder (Makassar). Callers ask
about rooms/prices/facilities in Bahasa Indonesia and book a viewing by
voice; the agent reads back a reference code (KK-XXXX).

| Criterion | Verdict |
|---|---|
| Technological Implementation | STRONG. Conversation Relay + Gemini streaming + tool calling (`get_rooms`, `book_viewing`, `cancel_booking`, `get_laundry_prices`) + interruption handling + DTMF. Non-trivial, working code. |
| Design | STRONG. Voice-first Indonesian UX by design: 1–3 sentence turns, max 2–3 options, prices spoken in words, reference codes spelled out, graceful full-room + error handling, DTMF 0/9. |
| Potential Impact | STRONG. Kost hunting in Makassar is phone-first; students/parents can call instead of browsing. A specific audience, a real task completed on the call. |
| Innovation | GOOD, with an honest caveat (below). Beyond a basic chatbot: grounded in live data, books a real viewing with a reference, plus the peer laundry network — and voice-first access to an agent network that already exists as a website. |
| Presentation | PLAN READY. Video script written around the rule that matters: live call in the first 10–15s, one continuous booking, server log on screen as proof. |

**Honest caveat on Innovation:** Track 1's own examples literally list
"a booking or support hotline", so this concept is a faithful execution
of the suggested example, not a wild new idea. It wins on execution
(grounded data + real booking action + Indonesian voice + the laundry
peer network) rather than novelty. The strongest alternative considered
was **Track 2, a fictional "Ibu Kost" NPC character** — more novel as a
persona, but weaker on "does real work" and harder to prove impact; it
was rejected as the main entry. A Track 2 spin-off (same hotline, Ibu
Kost persona after hours) remains a cheap second-entry option if time
allows — NOT started.

## 3. What was built (~/workspace/twilio-voice-ai/)

```
server.js              Fastify + WebSocket: /, /healthz, /twiml, /ws
src/knowledge.js       6 KostKita rooms + laundry prices, copied verbatim from the
                       KostKita site (app.js ROOMS + peer-laundry/laundry.network.json)
src/tools.js           get_rooms / book_viewing / cancel_booking / get_laundry_prices
                       + Gemini function schemas; in-memory bookings (KK-XXXX,
                       same semantics as the KostKita site) + bookings.jsonl log
src/system-prompt.js   Indonesian voice system prompt + welcome greeting
src/gemini.js          Gemini via OpenAI-compatible endpoint
                       (generativelanguage.googleapis.com/v1beta/openai,
                       gemini-3-flash-preview — the KostKita-proven combo).
                       Live streaming + tool-call loop (max 4 rounds);
                       MOCK mode when GEMINI_API_KEY is unset (same pipeline,
                       deterministic responder quoting real tool results)
package.json           fastify, @fastify/websocket, @fastify/formbody,
                       openai, dotenv; dev: ws (test client)
.env.example           Every setting, zero secrets
.gitignore             .env, node_modules, bookings.jsonl
LICENSE                MIT, Copyright (c) 2026 Nur Muhammad Hasan Lubis
README.md              Architecture, local run, live Twilio setup, judging map,
                       costs, security notes, user-side checklist
VIDEO-SCRIPT.md        < 3 min demo script: live call in first 15s, one
                       continuous booking, barge-in + DTMF demo, end card
tests/local-call.mjs   Mock-mode end-to-end test (fake Twilio WS session)
```

No accounts, no phone number, no keys in files. `GEMINI_API_KEY` is a
BYOK env placeholder only.

## 4. Test evidence (local, mock mode — 13/13 PASS, 2026-12-11)

Run: `npm install` (65 packages, 34s) then `npm test`.
Full transcript: `tests/last-run.log`.

```
PASS  GET /healthz ok + mock mode
PASS  GET /twiml returns ConversationRelay TwiML
PASS  TwiML has dtmfDetection + hints
PASS  WebSocket /ws connects
PASS  rooms under 900rb: names Melati Rp850rb
PASS  rooms under 900rb: does NOT present Kenanga as available
PASS  laundry price: cuci kering Rp7.000/kg
PASS  full room: Kenanga reported penuh + alternative offered
PASS  booking: returns reference KK-0001
PASS  last:false prompt gets no reply
PASS  dtmf 0 repeats greeting
PASS  server survives interrupt + unknown type
PASS  booking logged to bookings.jsonl with KK-0001
13/13 checks passed.
```

The fake session covered the exact KostKita demo questions (putri < 900rb
→ Melati; laundry price; Kenanga full → alternative; booking Melati for
Nur on Saturday → `KK-0001`). Two bugs found and fixed during testing:
(1) server.js imported `./gemini.js` instead of `./src/gemini.js`
(ESM path); (2) the mock answered a full-room question with the whole
room list instead of "penuh + alternative" — fixed to look the room up
directly. One test assertion was also fixed (it expected `Nur` capitalised;
ASR transcripts arrive lowercased — product behaviour was correct).

## 5. What was NOT tested (honest gaps — all need the user-side steps)

- **No live Twilio call.** No Twilio account, no phone number, no
  Conversation Relay access. The `/twiml` XML and `/ws` message shapes
  follow the official docs + starters, but Twilio has never spoken to
  this server.
- **No live Gemini call.** Mock mode only, by design (no key used).
  The live path (streaming chat completions + tool loop over the
  OpenAI-compatible endpoint) is code-reviewed against the KostKita-proven
  endpoint/model, but unproven until a key is put in `.env`.
- **No ngrok/tunnel test, no wss:// test.** Local test used `ws://`.
- **TTS voice for id-ID unverified.** Server leaves `voice` unset so
  Twilio uses its default voice for `id-ID`; confirm it sounds right in
  Console, or set `TTS_VOICE`.
- **No `X-Twilio-Signature` validation** on `/ws` (same gap as Twilio's
  own starters). Must be added before the number goes public — doc link
  is in the README.
- **No public repo, no video, no Devpost submission.**

## 6. Blocked items — owner + timing

| # | Blocked on | Owner | Timing |
|---|---|---|---|
| 1 | Twilio account + **$25 promo code request** | Nur (signup + form) | **Before Dec 20, 2026** (holiday blackout Dec 23–Jan 4; form deadline Jan 22, 2027) |
| 2 | Buy Twilio phone number + point webhook at `/twiml` | Nur (purchase; promo balance covers it) | After #1, before live test |
| 3 | `GEMINI_API_KEY` into `.env` (BYOK, Nur pastes it himself) | Nur | Before live test |
| 4 | Live-call test (call the number, verify answers/booking/voice) | Nur + agent | After #2–3 |
| 5 | Public GitHub repo push (suggested `github.com/nmhl21/kostkita-hotline`) | Nur (creates repo) / agent pushes | After live test passes |
| 6 | Demo video < 3 min (Nur records, agent edits/subtitles) | Nur records | After #4; script in VIDEO-SCRIPT.md |
| 7 | Devpost registration + submit | Nur | By **26 Jan 2027 09:00 WITA** |

Nothing in §6 was attempted: no accounts, no purchases, no signups.

## 7. Numbers to carry forward

- Deadline: submit **26 Jan 2027 09:00 WITA**; winners ~20 Feb 2027 06:00 WITA.
- Promo code: request **before Dec 20, 2026**; form deadline Jan 22, 2027 12:00 PT; codes expire Jan 25, 2027 17:00 PT.
- Costs: Conversation Relay $0.07/min + voice minutes; Gemini billed by Google; keep test calls short.
- Rooms (source of truth): Melati Putri 850rb (available), Flamboyan Putra 650rb,
  Anggrek Campur 1,2jt (AC), Kenanga Putri 750rb (FULL), Cempaka Putra 550rb,
  Dahlia Campur 950rb (AC). Laundry: cuci kering 7rb/kg, cuci+setrika 10rb/kg,
  express 6 jam 15rb/kg, setrika saja 5rb/kg; free pickup ≤2 km; 07:00–21:00 WITA.
- Next agent step when unblocked: live-call test, then repo push, video, submit.
