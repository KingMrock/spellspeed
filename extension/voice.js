/* Spellspeed, GPL-3.0-only. Microphone access belongs only to this extension page. */
(() => {
  'use strict';
  const api = globalThis.browser || chrome, N = globalThis.DBETTERNotes, $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search), note = params.get('note'), token = params.get('token'), replay = params.get('replay');
  let stream, recorder, timer, started, chunks, take, url, discarded = false, acquiring = false;
  const status = text => { $('status').textContent = text; };
  const stopTracks = () => { stream?.getTracks().forEach(t => t.stop()); clearInterval(timer); };
  function stop() { if (recorder?.state === 'recording') recorder.stop(); stopTracks(); $('stop').disabled = true; }
  $('record').onclick = async () => {
    if (acquiring || recorder?.state === 'recording') return;
    if (!N.noteId(note) || !N.noteId(token) || !N.replayId(replay)) { status('This voice window has expired.'); return; }
    const type = N.TYPES.find(t => globalThis.MediaRecorder?.isTypeSupported(t));
    if (!type) { status('This browser cannot record Opus voice notes.'); return; }
    acquiring = true; $('record').disabled = true; $('keep').disabled = $('listen').disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false });
      if (discarded) { stopTracks(); return; }
      recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 24000 });
      chunks = []; take = null; $('audio').hidden = true; $('audio').pause();
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = async () => {
        stopTracks(); if (discarded) return;
        const ms = Math.min(60000, Math.max(1, Math.round(performance.now() - started))), blob = new Blob(chunks, { type });
        if (!blob.size || blob.size > N.LIMITS.clip) { status('Recording failed or exceeded 600 KB. Try again.'); $('record').disabled = false; return; }
        take = N.clip({ type, ms, data: N.base64(new Uint8Array(await blob.arrayBuffer())) });
        if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(blob); $('audio').src = url;
        $('record').disabled = $('keep').disabled = $('listen').disabled = false; status('Voice note ready. Listen, Keep or Discard.');
      };
      recorder.onerror = () => { stopTracks(); status('Could not record the microphone. Try again.'); $('record').disabled = false; };
      recorder.start(); started = performance.now(); $('stop').disabled = false; status('Recording · 60 seconds left');
      timer = setInterval(() => { const left = Math.max(0, 60 - Math.floor((performance.now() - started) / 1000)); status('Recording · ' + left + ' seconds left'); if (!left) stop(); }, 100);
    } catch (error) { stopTracks(); status(error.name === 'NotAllowedError' ? 'Microphone denied. Allow it for the Spellspeed voice window to record.' : 'Could not open the microphone. Check your microphone settings.'); $('record').disabled = false; }
    finally { acquiring = false; }
  };
  $('stop').onclick = stop;
  $('listen').onclick = () => { $('audio').hidden = false; $('audio').play().catch(() => status('Press play to listen to the voice note.')); };
  $('keep').onclick = async () => {
    if (!take) return; $('keep').disabled = true;
    try {
      await new Promise((resolve, reject) => {
        const request = indexedDB.open('spellspeed-notes', 1);
        request.onupgradeneeded = () => { for (const name of ['notes', 'clips']) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name); };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => { const db = request.result, tx = db.transaction('clips', 'readwrite'); tx.objectStore('clips').put(take, replay + ':' + note); tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); }; };
      });
      const result = await api.runtime.sendMessage({ type: 'DBETTER_NOTES', action: 'voiceSaved', token });
      if (!result?.ok) throw Error(); window.close();
    } catch { status('Could not keep the voice note. Try again.'); $('keep').disabled = false; }
  };
  $('discard').onclick = () => { discarded = true; stop(); window.close(); };
  window.addEventListener('pagehide', () => {
    discarded = true; stopTracks(); if (url) URL.revokeObjectURL(url);
    Promise.resolve(api.runtime.sendMessage({ type: 'DBETTER_NOTES', action: 'voiceDiscard', token })).catch(() => {});
  });
})();
