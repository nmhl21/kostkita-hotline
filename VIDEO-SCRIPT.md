# KostKita Hotline — demo video script (under 3 minutes)

Target: < 3:00 total. The FIRST 10–15 seconds must show a live call
working — no setup screens, no loading, no dead air. Record the call on
speakerphone (Nur's phone) with the hotline audible; keep each exchange
short. Narration in Bahasa Indonesia, on camera by Nur (same rule as
KostKita: his own voice, no AI narration). English subtitles in edit.

## 0:00–0:15 — LIVE CALL, cold open (the hook)
- Nur dials the Twilio number on his phone, speaker on.
- Hotline answers immediately (welcome greeting in Indonesian).
- Nur: "Kost putri di bawah sembilan ratus ribu, ada yang tersedia?"
- Hotline: names Kost Melati, Rp 850 ribu per bulan, WiFi + kamar mandi
  dalam, 5 menit ke UNHAS.
- On-screen text: "KostKita Hotline — telepon, tanya, booking."

## 0:15–0:50 — ROOMS + FULL-ROOM HANDLING
- Nur: "Kost Kenanga gimana?"
- Hotline: Kenanga penuh, offers Melati as the closest alternative.
- Nur: "Ada yang ada AC-nya?"
- Hotline: Anggrek, Rp 1,2 juta, AC + WiFi + kamar mandi dalam.
- Quick cut: the six room cards from the KostKita site (1–2 seconds,
  proves the data is the same live data).

## 0:50–1:40 — BOOKING, the real work
- Nur: "Saya mau booking lihat Kost Melati hari Sabtu, nama saya Nur."
- Hotline: reads back room + date + name, asks for confirmation.
- Nur: "Ya, benar."
- Hotline: confirms + reads the reference SLOWLY: "K K strip nol nol
  nol satu. Tunjukkan referensi ini saat datang."
- On-screen: the booking line appears in `bookings.jsonl`
  (screen capture of the server log) — proof the booking is real.

## 1:40–2:20 — LAUNDRY + INTERRUPTION
- Nur: "Berapa harga laundry cuci kering?"
- Hotline: "Tujuh ribu rupiah per kilo."
- Nur interrupts mid-answer with a new question ("Terus express-nya?")
  — hotline stops, answers the new question. (Shows barge-in works.)
- Optional: press 0 on the keypad, greeting repeats (shows DTMF).

## 2:20–2:50 — HOW IT WORKS (Nur to camera, 30s max)
- "Ini KostKita Hotline. Twilio Conversation Relay yang angkat telepon,
  Gemini yang jawab, datanya dari situs KostKita yang sama. Telepon,
  tanya, booking — referensinya langsung dibacakan."
- Architecture on screen for 5 seconds: Caller → Twilio number →
  Conversation Relay → WebSocket → Node server → Gemini + tools
  (get_rooms / book_viewing / laundry).

## 2:50–3:00 — END CARD
- Hotline number on screen (the real Twilio number judges can dial).
- Repo + live site URLs. "Coba telepon sendiri."

## Recording checklist
- [ ] Live call first — if the first take has dead air, re-record; the
      first 15 seconds decide whether judges keep watching.
- [ ] Speaker volume: hotline clearly audible over the room.
- [ ] One continuous booking: don't cut between the question and the
      reference read-back — judges must see it is one real call.
- [ ] Subtitles in English for everything Nur and the hotline say.
- [ ] Keep the server log visible in the booking shot (proof, not a claim).
