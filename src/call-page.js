/**
 * Browser web-call page (GET /call) — Twilio Voice JS SDK 2.x.
 *
 * The SDK bundle is served from our own node_modules at /call/sdk.js
 * (Twilio no longer hosts the 2.x SDK on a public CDN). The page fetches
 * a short-lived access token from /token, which only exists while
 * WEB_CALL_ENABLED=1 (recording sessions only — see README).
 */
'use strict';

export const CALL_PAGE_HTML = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>KostKita Hotline — Telepon dari Browser</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 0; padding: 24px; background: #0f172a; color: #e2e8f0; }
  main { max-width: 560px; margin: 0 auto; }
  h1 { font-size: 1.4rem; }
  #status { font-size: 1.1rem; margin: 16px 0; min-height: 1.4em; }
  #timer { font-variant-numeric: tabular-nums; color: #94a3b8; }
  button { font-size: 1.1rem; padding: 14px 28px; border: 0; border-radius: 999px; cursor: pointer; margin-right: 12px; }
  #callBtn { background: #22c55e; color: #052e16; }
  #hangupBtn { background: #ef4444; color: #450a0a; }
  button:disabled { opacity: .4; cursor: default; }
  ol { line-height: 1.7; color: #cbd5e1; }
  .note { color: #94a3b8; font-size: .9rem; }
</style>
</head>
<body>
<main>
  <h1>KostKita Hotline — telepon dari browser</h1>
  <p class="note">Panggilan live sungguhan ke agen suara KostKita (Twilio Conversation Relay + Gemini), sama persis dengan menelepon +1 901-660-9072.</p>
  <div id="status">Siap. Tekan Call, lalu izinkan mikrofon.</div>
  <div id="timer"></div>
  <p>
    <button id="callBtn">📞 Call</button>
    <button id="hangupBtn" disabled>Hangup</button>
  </p>
  <h2>Petunjuk naskah</h2>
  <ol>
    <li>Tunggu sapaan agen selesai.</li>
    <li>“Halo, kost putri di bawah sembilan ratus ribu, ada yang tersedia?”</li>
    <li>“Kalau Kost Kenanga gimana?”</li>
    <li>“Oke, saya mau booking lihat Kost Melati hari Sabtu. Nama saya Nur.”</li>
    <li>“Ya, benar.” — dengarkan referensi booking dibacakan.</li>
    <li>“Terima kasih.” lalu tekan Hangup.</li>
  </ol>
  <p class="note">Bicara pendek dan jelas, jeda sampai agen selesai bicara. Kalau agen salah dengar, koreksi natural saja.</p>
</main>
<script src="/call/sdk.js"></script>
<script>
(function () {
  var statusEl = document.getElementById('status');
  var timerEl = document.getElementById('timer');
  var callBtn = document.getElementById('callBtn');
  var hangupBtn = document.getElementById('hangupBtn');
  var device = null;
  var activeCall = null;
  var timerId = null;
  var startedAt = 0;

  function setStatus(text) { statusEl.textContent = text; }
  function startTimer() {
    startedAt = Date.now();
    timerId = setInterval(function () {
      var s = Math.floor((Date.now() - startedAt) / 1000);
      timerEl.textContent = 'Durasi panggilan: ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    }, 500);
  }
  function stopTimer() { if (timerId) clearInterval(timerId); timerId = null; }
  function resetButtons() { callBtn.disabled = false; hangupBtn.disabled = true; }

  async function startCall() {
    callBtn.disabled = true;
    setStatus('Mengambil token…');
    try {
      var res = await fetch('/token');
      if (!res.ok) throw new Error('token endpoint ' + res.status);
      var data = await res.json();
      setStatus('Menyiapkan perangkat…');
      device = new Twilio.Device(data.token, { logLevel: 1 });
      device.on('error', function (err) {
        setStatus('Error: ' + (err && err.message ? err.message : err));
        stopTimer(); resetButtons();
      });
      await device.register();
      setStatus('Menghubungi agen KostKita…');
      activeCall = await device.connect();
      hangupBtn.disabled = false;
      activeCall.on('accept', function () { setStatus('Terhubung — silakan bicara.'); startTimer(); });
      activeCall.on('disconnect', function () {
        setStatus('Panggilan selesai. Terima kasih!');
        stopTimer(); resetButtons(); activeCall = null;
      });
      activeCall.on('cancel', function () { setStatus('Panggilan dibatalkan.'); stopTimer(); resetButtons(); });
      activeCall.on('error', function (err) {
        setStatus('Error panggilan: ' + (err && err.message ? err.message : err));
        stopTimer(); resetButtons();
      });
    } catch (err) {
      setStatus('Gagal: ' + err.message + ' (cek WEB_CALL_ENABLED dan izin mikrofon)');
      stopTimer(); resetButtons();
    }
  }

  callBtn.addEventListener('click', startCall);
  hangupBtn.addEventListener('click', function () {
    if (activeCall) activeCall.disconnect();
    if (device) device.disconnectAll();
  });
})();
</script>
</body>
</html>`;
