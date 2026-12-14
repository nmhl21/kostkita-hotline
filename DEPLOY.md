# KostKita Hotline — Deploy ke Railway (akun yang sama dengan Chimera)

Status 15 Dec 2026: server + test lokal BERES (13/13 PASS, POST /twiml
mengembalikan ConversationRelay TwiML dengan `wss://<host>/ws` otomatis
dari Host request — tidak perlu set PUBLIC_DOMAIN). Yang tersisa hanya
tap login/konsen Nur di bawah ini. Tanpa akun baru, tanpa kartu.

## Langkah Nur (sekali jalan, ~10 menit)

1. **Repo publik** — hackathon memang mewajibkan repo publik.
   Muse bisa push dari VM (`gh` sudah login nmhl21) begitu Nur bilang
   "gas push repo", atau Nur buat sendiri repo `kostkita-hotline`.
   `.env` dan `bookings.jsonl` sudah di-gitignore; tidak ada secret di repo.
2. **Railway** (railway.com, login GitHub nmhl21 — akun Chimera):
   - Buka project Chimera yang sudah ada → **New Service → GitHub Repo**
     → pilih `nmhl21/kostkita-hotline`.
     (Free plan: 1 project, maks 3 service, kredit $1/bulan dibagi
     Chimera + Hotline — cukup karena service tidur saat idle.)
   - Railway mendeteksi `Dockerfile` otomatis. Build kecil (Node saja),
     jauh di bawah batas 10 menit.
3. **Variables** di service baru — tambah:
   - `GEMINI_API_KEY` = key Gemini Nur sendiri dari aistudio.google.com.
     **Tempel sendiri di Railway, JANGAN kirim lewat chat.**
     Tanpa key ini server jalan MOCK mode (jawaban template, bukan AI).
   - (Opsional) `GEMINI_MODEL=gemini-3-flash-preview`
   - TIDAK perlu `PUBLIC_DOMAIN` / `PORT` — server menurunkannya sendiri.
4. **Settings → Networking → Generate Domain** → dapat URL
   `https://<nama>.up.railway.app`. Kirim URL itu ke Muse.
5. **Twilio Console** → nomor yang dibeli → Voice Configuration →
   "A call comes in" → Webhook → `https://<nama>.up.railway.app/twiml`
   (HTTP POST). Save.

## Verifikasi setelah deploy

- Buka `https://<nama>.up.railway.app/healthz` → `{"ok":true,"mode":"live",...}`
  (`"mock"` = GEMINI_API_KEY belum terpasang/terbaca).
- Telepon nomornya, tanya kamar di bawah 900 ribu, booking jadwal lihat
  kamar, dengarkan referensi `KK-XXXX` dibacakan.

## Catatan risiko jujur

- **Cold start**: service Free tidur setelah idle; bangun 10–30 detik.
  Twilio menunggu webhook ~15 detik, jadi panggilan pertama setelah
  lama idle bisa gagal/timeout. Sebelum demo/juri menelepon, panaskan
  dulu dengan membuka `/healthz`.
- **Trial Railway habis ~24 Dec 2026** → downgrade ke Free sebelum itu
  (pengingat 20 Dec sudah terjadwal) supaya Chimera + Hotline tetap hidup.
- Belum ada validasi `X-Twilio-Signature` (sama seperti starter resmi
  Twilio); jangan sebar URL wss-nya.
- Biaya panggilan: Conversation Relay $0,07/menit + menit suara, dari
  saldo promo $25. Tes panggilan pendek-pendek saja.
