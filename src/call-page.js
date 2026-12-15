/**
 * Browser web-call page (GET /call) — Twilio Voice JS SDK 2.x.
 *
 * The SDK bundle is served from our own node_modules at /call/sdk.js
 * (Twilio no longer hosts the 2.x SDK on a public CDN). The page fetches
 * a short-lived access token from /token, which only exists while
 * WEB_CALL_ENABLED=1 (recording sessions only — see README).
 *
 * In-browser recorder: phone screen recorders cannot capture the mic
 * during a call (privacy restriction), so the page itself mixes the
 * local mic stream + the remote agent stream (Call.getLocalStream() /
 * getRemoteStream()) through Web Audio into a MediaRecorder. After
 * hangup the user gets a player + download link (webm/opus). Audio
 * never leaves the browser; nothing is logged or uploaded.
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
  #recStatus { color: #f87171; min-height: 1.2em; margin: 8px 0; }
  button { font-size: 1.1rem; padding: 14px 28px; border: 0; border-radius: 999px; cursor: pointer; margin-right: 12px; }
  #callBtn { background: #22c55e; color: #052e16; }
  #hangupBtn { background: #ef4444; color: #450a0a; }
  button:disabled { opacity: .4; cursor: default; }
  #recBox { display: none; margin: 20px 0; padding: 16px; background: #1e293b; border-radius: 12px; }
  #recBox audio { width: 100%; margin: 10px 0; }
  #downloadLink { display: inline-block; background: #38bdf8; color: #082f49; font-weight: 600;
    padding: 12px 24px; border-radius: 999px; text-decoration: none; }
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
  <div id="recStatus"></div>
  <p>
    <button id="callBtn">📞 Call</button>
    <button id="hangupBtn" disabled>Hangup</button>
  </p>
  <div id="recBox">
    <strong>Rekaman siap</strong> — dengarkan dulu untuk cek suara agen + suara kamu, lalu download.
    <audio id="recPlayer" controls></audio>
    <a id="downloadLink" download="kostkita-live-call.webm">⬇ Download rekaman</a>
  </div>
  <h2>Petunjuk naskah</h2>
  <ol>
    <li>Tunggu sapaan agen selesai.</li>
    <li>“Halo, kost putri di bawah sembilan ratus ribu, ada yang tersedia?”</li>
    <li>“Kalau Kost Kenanga gimana?”</li>
    <li>“Oke, saya mau booking lihat Kost Melati hari Sabtu. Nama saya Nur.”</li>
    <li>“Ya, benar.” — dengarkan referensi booking dibacakan.</li>
    <li>“Terima kasih.” lalu tekan Hangup, lalu download rekamannya.</li>
  </ol>
  <p class="note">Panggilan direkam otomatis di halaman ini (suara kamu + suara agen) karena rekam layar HP tidak bisa menangkap mikrofon saat menelepon. Rekaman hanya ada di browser ini — download sebelum menutup halaman.</p>
  <p class="note">Bicara pendek dan jelas, jeda sampai agen selesai bicara. Kalau agen salah dengar, koreksi natural saja.</p>
</main>
<script src="/call/sdk.js"></script>
<script>
(function () {
  var statusEl = document.getElementById('status');
  var timerEl = document.getElementById('timer');
  var recStatusEl = document.getElementById('recStatus');
  var callBtn = document.getElementById('callBtn');
  var hangupBtn = document.getElementById('hangupBtn');
  var recBox = document.getElementById('recBox');
  var recPlayer = document.getElementById('recPlayer');
  var downloadLink = document.getElementById('downloadLink');
  var device = null;
  var activeCall = null;
  var timerId = null;
  var startedAt = 0;

  // --- In-browser recorder state ---
  var recorder = null;
  var recChunks = [];
  var audioCtx = null;
  var recUrl = null;
  var attachTimer = null;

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

  function pickMimeType() {
    var candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', ''];
    for (var i = 0; i < candidates.length; i++) {
      if (!candidates[i] || MediaRecorder.isTypeSupported(candidates[i])) return candidates[i];
    }
    return '';
  }

  function startRecording(call) {
    if (typeof MediaRecorder === 'undefined' || !(window.AudioContext || window.webkitAudioContext)) {
      recStatusEl.textContent = '⚠ Browser ini tidak mendukung perekaman — panggilan tetap jalan, tapi tidak terekam.';
      return;
    }
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.resume) audioCtx.resume();
      var dest = audioCtx.createMediaStreamDestination();
      var attached = { local: false, remote: false };
      var tries = 0;
      function attach() {
        tries++;
        try {
          if (!attached.local && call.getLocalStream && call.getLocalStream()) {
            audioCtx.createMediaStreamSource(call.getLocalStream()).connect(dest);
            attached.local = true;
          }
          if (!attached.remote && call.getRemoteStream && call.getRemoteStream()) {
            audioCtx.createMediaStreamSource(call.getRemoteStream()).connect(dest);
            attached.remote = true;
          }
        } catch (e) { /* stream belum siap; coba lagi */ }
        if ((!attached.local || !attached.remote) && tries < 20 && recorder && recorder.state === 'recording') {
          attachTimer = setTimeout(attach, 500);
        }
      }
      recChunks = [];
      var mime = pickMimeType();
      recorder = new MediaRecorder(dest.stream, mime ? { mimeType: mime } : undefined);
      recorder.ondataavailable = function (e) { if (e.data && e.data.size) recChunks.push(e.data); };
      recorder.onstop = finishRecording;
      recorder.start(1000);
      attach();
      recStatusEl.textContent = '🔴 Merekam… (suara kamu + suara agen)';
    } catch (e) {
      recStatusEl.textContent = '⚠ Perekaman gagal dimulai: ' + e.message;
      recorder = null;
    }
  }

  function stopRecording() {
    if (attachTimer) { clearTimeout(attachTimer); attachTimer = null; }
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.stop(); } catch (e) { /* sudah berhenti */ }
    }
  }

  function finishRecording() {
    var type = (recorder && recorder.mimeType) || 'audio/webm';
    recorder = null;
    if (audioCtx) { try { audioCtx.close(); } catch (e) {} audioCtx = null; }
    if (!recChunks.length) {
      recStatusEl.textContent = '⚠ Rekaman kosong — tidak ada audio yang tertangkap.';
      return;
    }
    var blob = new Blob(recChunks, { type: type });
    recChunks = [];
    if (recUrl) URL.revokeObjectURL(recUrl);
    recUrl = URL.createObjectURL(blob);
    recPlayer.src = recUrl;
    downloadLink.href = recUrl;
    downloadLink.download = type.indexOf('mp4') >= 0 ? 'kostkita-live-call.m4a' : 'kostkita-live-call.webm';
    recBox.style.display = 'block';
    recStatusEl.textContent = '✅ Rekaman siap (' + Math.round(blob.size / 1024) + ' KB) — cek lalu download di bawah.';
  }

  function endCallUi(message) {
    setStatus(message);
    stopTimer(); resetButtons(); stopRecording();
  }

  async function startCall() {
    callBtn.disabled = true;
    recBox.style.display = 'none';
    recStatusEl.textContent = '';
    setStatus('Mengambil token…');
    try {
      var res = await fetch('/token');
      if (!res.ok) throw new Error('token endpoint ' + res.status);
      var data = await res.json();
      setStatus('Menyiapkan perangkat…');
      device = new Twilio.Device(data.token, { logLevel: 1 });
      device.on('error', function (err) {
        endCallUi('Error: ' + (err && err.message ? err.message : err));
      });
      await device.register();
      setStatus('Menghubungi agen KostKita…');
      activeCall = await device.connect();
      hangupBtn.disabled = false;
      activeCall.on('accept', function () {
        setStatus('Terhubung — silakan bicara.');
        startTimer();
        startRecording(activeCall);
      });
      activeCall.on('disconnect', function () {
        endCallUi('Panggilan selesai. Terima kasih!');
        activeCall = null;
      });
      activeCall.on('cancel', function () { endCallUi('Panggilan dibatalkan.'); });
      activeCall.on('error', function (err) {
        endCallUi('Error panggilan: ' + (err && err.message ? err.message : err));
      });
    } catch (err) {
      endCallUi('Gagal: ' + err.message + ' (cek WEB_CALL_ENABLED dan izin mikrofon)');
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
