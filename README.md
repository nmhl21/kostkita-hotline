# KostKita Hotline — Twilio Voice AI Hackathon

**Track 1: The Voice AI Agent.** A Bahasa Indonesia voice hotline for
KostKita boarding houses in Makassar: callers ask about rooms, prices and
facilities by voice, and book a viewing — the agent does real work and
reads back a booking reference (`KK-XXXX`).

- Hackathon: [Twilio Voice AI Hackathon](https://twilio.devpost.com/)
  ($30,000 total; Track 1 1st place $7,500)
- Stack: **Twilio Conversation Relay** (speech-to-text, text-to-speech,
  interruptions, turn-taking) + **Google Gemini**
  (`gemini-3-flash-preview` via its OpenAI-compatible endpoint) + Node.js
  (Fastify + WebSocket). Bring your own LLM; Twilio handles the voice.
- Knowledge base: the room list + laundry prices are copied verbatim from
  the KostKita Open Agentic Web entry (live site:
  https://nmhl21.github.io/kostkita-agent/) — the agent never invents
  rooms, prices, or availability.
- License: MIT (see `LICENSE`).

## How a call works

```
Caller --PSTN--> Twilio number --HTTP--> GET/POST /twiml
/twiml returns TwiML:
  <Connect><ConversationRelay url="wss://DOMAIN/ws" language="id-ID" .../></Connect>
Twilio --WebSocket--> /ws
  setup    -> new session keyed by callSid
  prompt   -> caller speech transcript -> Gemini -> streamed back as
              {type:"text", token, last} tokens, Twilio speaks them
  interrupt-> caller barged in: the interrupted assistant turn is
              truncated in history (same pattern as Twilio's starter)
  dtmf     -> 0 = repeat greeting, 9 = goodbye + end call
  error    -> logged, session kept alive
```

Gemini gets **tools**, not just a prompt: `get_rooms` (filter by
type / max price / facility), `book_viewing` (room + visitor name +
date → reference `KK-0001`, `KK-0002`, …), `cancel_booking` (by
reference), `get_laundry_prices`. Tool results are real data from
`src/knowledge.js`; the model only turns them into spoken Indonesian.

## Project layout

```
server.js              Fastify + WebSocket server: /twiml, /ws, /healthz, /
src/knowledge.js       Room list (6 rooms) + laundry prices — copied from KostKita
src/tools.js           Tool implementations + Gemini function schemas + booking store
src/system-prompt.js   Indonesian voice system prompt + welcome greeting
src/gemini.js          Gemini client (live streaming + tool loop, or mock mode)
tests/local-call.mjs   Mock-mode end-to-end test (fake Twilio WS session)
.env.example           Every setting, no secrets inside
```

## Run locally (no Twilio account, no key needed)

```bash
npm install
npm test        # mock mode: 13 checks, fake Twilio session, no network calls
npm start       # server on http://localhost:8080 (mock mode without a key)
```

Mock mode (`GEMINI_API_KEY` unset) runs the **same** server, WebSocket
handler and tool pipeline with a deterministic responder that quotes the
real tool results — so the whole call path is testable with zero cost.
Set `GEMINI_API_KEY` in `.env` (copy `.env.example`) to switch to live
Gemini. The key is BYOK, like KostKita's: never hardcode it, never
commit `.env`.

## Going live (Twilio side)

1. **Create a Twilio account** at https://www.twilio.com/try-twilio
   (free, no credit card). **Free trials do NOT include Conversation
   Relay — the account must be upgraded.** The hackathon offers a **$25
   promo code**: fill the credit request form on the
   [Devpost Resources tab](https://twilio.devpost.com/resources) **by
   Jan 22, 2027 12:00 PT** (one per entrant, ~3 business days to arrive;
   **no fulfillment Dec 23–Jan 4**, so request before Dec 20 to be safe).
   Codes expire Jan 25, 2027 5pm PT. Redeem in Console → Billing →
   Overview → Add more funds → Redeem promo code.
2. **Buy a Twilio phone number** with voice capability (paid from the
   promo balance; check
   [Voice pricing](https://www.twilio.com/en-us/voice/pricing) for
   Indonesia). Keep the number until judging ends.
3. **Expose this server**: `ngrok http 8080` (or any public host with
   TLS — Twilio requires `wss://`). Put the domain in `.env` as
   `PUBLIC_DOMAIN` (no scheme) and restart.
4. **Point the number at the server**: in the Twilio Console, number
   settings → "A CALL COMES IN" webhook → `https://<domain>/twiml`
   (HTTP POST).
5. **Call the number and talk.** Keep test calls short — Conversation
   Relay costs $0.07/min orchestration plus voice minutes, on top of
   Gemini usage. Test logic in mock mode first (`npm test`).
6. **Confirm the voice**: `LANGUAGE=id-ID` is a supported Conversation
   Relay language. The server defaults to Google TTS / Deepgram STT and
   leaves `voice` unset, so Twilio uses its default voice for `id-ID`.
   If that voice sounds wrong, pick an `id-ID` voice in the Console
   (Voice configuration) and set `TTS_VOICE` in `.env`.

## Browser web call (Voice JS SDK)

`GET /call` is a small page with Call/Hangup buttons that talks to the
same agent from the browser — no PSTN leg, so a take costs only the
client leg ($0.004/min) + Conversation Relay ($0.07/min). It exists to
record a clean live end-to-end demo; judges can still dial the real
number.

Setup (once, in the Twilio Console): create a Standard API key and a
TwiML App whose Voice Request URL is this server's `/twiml` (POST) —
the same ConversationRelay TwiML the phone number uses. Then set:

```
WEB_CALL_ENABLED=1
TWILIO_ACCOUNT_SID=AC…
TWILIO_API_KEY=SK…
TWILIO_API_SECRET=…
TWILIO_TWIML_APP_SID=AP…
```

`GET /token` mints a 10-minute Voice access token (identity `nur-demo`,
outgoing application = the TwiML App) **only while
`WEB_CALL_ENABLED=1`**; otherwise it returns 404. Anyone who can fetch
a token can spend account balance, so enable it only during
recording/demo sessions and turn it back off afterwards. The Voice SDK
2.x bundle is served from our own `@twilio/voice-sdk` dependency at
`/call/sdk.js` (Twilio no longer hosts 2.x on a public CDN).

## Demo video (under 3 minutes)

See `VIDEO-SCRIPT.md`. The first 10–15 seconds must show a live call
working: record the phone call (speaker) with the hotline answering a
room question and completing a booking with a reference read back.

## Judging criteria — how this entry maps

| Criterion | How KostKita Hotline answers it |
|---|---|
| Technological Implementation | Conversation Relay + Gemini streaming + tool calling + interruption handling + DTMF; non-trivial, working code |
| Design | Voice-first Indonesian UX: short turns, max 2–3 options, numbers spoken naturally, graceful full-room / error handling |
| Potential Impact | Kost hunting in Makassar is phone-first; students and parents can call instead of browsing — a real audience, a real task done |
| Innovation | Beyond a support bot: grounded in live data, books a real viewing with a reference code, plus the peer laundry network; voice-first access to an existing agent network |
| Presentation | Video opens with a live call; README + architecture below explain the stack |

## Costs (what to watch)

- Twilio: Conversation Relay $0.07/min + voice minutes (country rates);
  the $25 promo code covers testing + the demo if calls stay short.
  Anything beyond the code is the entrant's responsibility.
- Gemini: billed by Google per use (AI Studio key, free tier limits
  apply). Mock mode costs nothing.
- Hosting: ngrok free tier is enough for the demo; a small VPS/railway
  host is needed if the number must stay live for judges after the demo.

## Security notes / known gaps

- No Twilio `X-Twilio-Signature` validation on `/ws` yet (same as
  Twilio's official starters). Add it per
  https://www.twilio.com/docs/voice/conversationrelay/websocket-server
  before publishing the number, and keep the `wss` URL unlisted.
- `.env` (with `GEMINI_API_KEY`) is gitignored. Never paste the key in
  chat, issues, or the repo.
- Bookings are demo data (in-memory + `bookings.jsonl` log), not a
  production ledger. The hotline never takes payment.
- Caller speech is untrusted input (per Twilio's docs): the LLM only
  ever reads tool results, and tools only accept room ids/names, a
  visitor name, and a date — no free-form execution.

## User-side steps still needed (not done by the builder)

- [ ] Twilio account + $25 promo code request (before Dec 20 to dodge the holiday blackout)
- [ ] Buy a Twilio phone number; point its voice webhook at `/twiml`
- [ ] `GEMINI_API_KEY` into `.env` (BYOK — paste it yourself, never send it to the agent)
- [ ] Live-call test + record the demo video (Nur, phone)
- [ ] Public GitHub repo push (`github.com/nmhl21/kostkita-hotline` suggested)
- [ ] Devpost registration + submit by **26 Jan 2027 09:00 WITA**

## References

- Conversation Relay WebSocket messages: https://www.twilio.com/docs/voice/conversationrelay/websocket-messages
- `<ConversationRelay>` TwiML: https://www.twilio.com/docs/voice/twiml/connect/conversationrelay
- Gemini starter (Python): https://github.com/rishabkumar7/twilio-cr-gemini-python
- OpenAI starter (Node, structure mirrored here): https://github.com/robinske/cr-demo
- Gemini tutorial: https://www.twilio.com/en-us/blog/integrate-google-gemini-twilio-voice-using-conversationrelay
- KostKita source data: https://github.com/nmhl21/kostkita-agent
