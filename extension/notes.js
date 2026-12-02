/* Spellspeed, GPL-3.0-only. Replay notes: pure validation, sharing and anchor matching. */
(root => {
  'use strict';
  const LIMITS = Object.freeze({ notes: 200, text: 500, author: 40, file: 8 * 1024 * 1024, code: 60000, ms: 75000, clip: 600 * 1024 });
  const TYPES = Object.freeze(['audio/webm;codecs=opus', 'audio/ogg;codecs=opus']);
  const fail = message => { throw new Error(message); };
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const integer = value => Number.isSafeInteger(value) && value >= 0;
  const string = (value, max) => typeof value === 'string' && value.length <= max;
  const replayId = value => typeof value === 'string' && /^[0-9]{1,20}$/.test(value);
  const noteId = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
  function base64(bytes, url = false) {
    let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const value = root.btoa(s); return url ? value.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : value;
  }
  function unbase64(value, url = false) {
    if (typeof value !== 'string' || !(url ? /^[A-Za-z0-9_-]+$/ : /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/).test(value)) fail('Damaged Spellspeed notes.');
    let s; try { s = root.atob(url ? value.replace(/-/g, '+').replace(/_/g, '/') : value); } catch { fail('Damaged Spellspeed notes.'); }
    const bytes = Uint8Array.from(s, c => c.charCodeAt(0));
    if (base64(bytes, url) !== value) fail('Damaged Spellspeed notes.');
    return bytes;
  }
  function clip(value, metadata = false) {
    if (!object(value) || !TYPES.includes(value.type) || !Number.isFinite(value.ms) || value.ms <= 0 || value.ms > LIMITS.ms) fail('Voice notes must be Opus and at most 75 seconds.');
    const result = { type: value.type, ms: value.ms };
    if (value.data !== undefined || !metadata) {
      if (!string(value.data, Math.ceil(LIMITS.clip / 3) * 4) || !value.data.length) fail('A voice note can be at most 600 KB.');
      const bytes = unbase64(value.data); if (bytes.length > LIMITS.clip) fail('A voice note can be at most 600 KB.');
      result.data = value.data;
    }
    return result;
  }
  function check(body, { metadata = false } = {}) {
    if (!object(body) || body.v !== 1 || body.kind !== 'spellspeed-replay-notes') fail('Not a supported Spellspeed notes file.');
    const r = body.replay;
    if (!object(r) || !replayId(r.id) || !integer(r.entries) || !Array.isArray(r.players) || r.players.length !== 2 || !r.players.every(p => string(p, 120))) fail('Damaged replay details in Spellspeed notes.');
    if (!Array.isArray(body.notes) || body.notes.length > LIMITS.notes) fail('A replay can have at most 200 notes.');
    const ids = new Set();
    const notes = body.notes.map(n => {
      if (!object(n) || !noteId(n.id) || ids.has(n.id) || !integer(n.pos) || n.pos > r.entries || !integer(n.created) || (n.edited !== undefined && !integer(n.edited))) fail('Damaged note in Spellspeed notes.');
      ids.add(n.id);
      if (!string(n.text, LIMITS.text)) fail('A note can have at most 500 characters.');
      if (!string(n.author, LIMITS.author)) fail('A name can have at most 40 characters.');
      // A note from a short link has no anchor: only its play number, read on the same replay.
      const a = n.anchor;
      if (a !== undefined && (!object(a) || !integer(a.game) || a.game < 1 || !integer(a.turn) || !string(a.play, 120) || !(a.seconds === null || Number.isFinite(a.seconds) && a.seconds >= 0))) fail('Damaged note position in Spellspeed notes.');
      return { id: n.id, pos: n.pos, ...(a !== undefined ? { anchor: { game: a.game, turn: a.turn, play: a.play, seconds: a.seconds } } : {}), author: n.author, text: n.text, created: n.created,
        ...(n.edited !== undefined ? { edited: n.edited } : {}), ...(n.clip !== undefined ? { clip: clip(n.clip, metadata) } : {}) };
    });
    return { v: 1, kind: 'spellspeed-replay-notes', replay: { id: r.id, entries: r.entries, players: [...r.players] }, notes };
  }
  const size = text => new TextEncoder().encode(text).length;
  function encodeFile(body) { const text = JSON.stringify(check(body)); if (size(text) > LIMITS.file) fail('Notes files can be at most 8 MB.'); return text; }
  function decodeFile(text) {
    if (typeof text !== 'string' || text.length > LIMITS.file || size(text) > LIMITS.file) fail('Notes files can be at most 8 MB.');
    let body; try { body = JSON.parse(text); } catch { fail('Damaged Spellspeed notes file.'); } return check(body);
  }
  async function transform(bytes, decompress) {
    const Constructor = decompress ? root.DecompressionStream : root.CompressionStream;
    let codec; try { codec = new Constructor('deflate-raw'); } catch { fail('This browser cannot share compressed notes links. Use a notes file.'); }
    const stream = new Blob([bytes]).stream().pipeThrough(codec), reader = stream.getReader(), parts = []; let length = 0;
    try {
      for (;;) { const { done, value } = await reader.read(); if (done) break; length += value.length;
        if (length > LIMITS.file) { await reader.cancel(); fail('Notes files can be at most 8 MB.'); } parts.push(value); }
    } catch { fail('Damaged or oversized Spellspeed notes link.'); }
    const out = new Uint8Array(length); let offset = 0; for (const p of parts) { out.set(p, offset); offset += p.length; } return out;
  }
  // Short link (user, 2026-11-16: links as short as possible, no author): only each note's play and text, as
  // [2, replay entry count, [[play, text], ...]]. Deflated when that is shorter ('1'), else plain ('0'); base64url.
  // Notes without text (voice only) are left out. The link carries no ids, names or dates.
  const LINK = 2;
  async function encode(body) {
    const valid = check(body, { metadata: true }), list = valid.notes.filter(n => n.text.trim()).map(n => [n.pos, n.text]);
    if (!list.length) fail('Write a note first: links carry written notes.');
    const plain = new TextEncoder().encode(JSON.stringify([LINK, valid.replay.entries, list])), packed = await transform(plain, false);
    const code = packed.length < plain.length ? '1' + base64(packed, true) : '0' + base64(plain, true);
    if (code.length > LIMITS.code) fail('Notes link codes can be at most 60,000 characters. Use Save file.'); return code;
  }
  async function decode(code) {
    if (!string(code, LIMITS.code) || !/^[01][A-Za-z0-9_-]+$/.test(code)) fail('Damaged Spellspeed notes link.');
    const raw = unbase64(code.slice(1), true), bytes = code[0] === '1' ? await transform(raw, true) : raw; let value;
    try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { fail('Damaged Spellspeed notes link.'); }
    if (!Array.isArray(value) || value.length !== 3 || value[0] !== LINK || !integer(value[1]) || !Array.isArray(value[2])) fail('Damaged Spellspeed notes link.');
    if (!value[2].length || value[2].length > LIMITS.notes) fail('A replay can have at most 200 notes.');
    const notes = value[2].map(n => {
      if (!Array.isArray(n) || n.length !== 2 || !integer(n[0]) || n[0] > value[1] || typeof n[1] !== 'string' || !n[1].trim()) fail('Damaged note in Spellspeed notes link.');
      if (n[1].length > LIMITS.text) fail('A note can have at most 500 characters.');
      return { pos: n[0], text: n[1] };
    });
    return { entries: value[1], notes };
  }
  // The same note from the same link gets the same id, so opening a link twice never doubles its notes.
  async function linkId(pos, text) {
    const hash = new Uint8Array(await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(pos + ':' + text)));
    const hex = Array.from(hash.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20, 32);
  }
  // Keep merges never overwrite owned ids. Newer edits replace only within a transient shared set.
  function merge(existing, incoming, shared = false) {
    const map = new Map(existing.map(n => [n.id, n]));
    for (const n of incoming) { const old = map.get(n.id); if (!old || shared && (n.edited ?? n.created) > (old.edited ?? old.created)) map.set(n.id, n); }
    if (map.size > LIMITS.notes) fail('A replay can have at most 200 notes.'); return [...map.values()];
  }
  function anchors(plays) {
    let game = 1, turn = 0;
    return [{ game, turn, play: 'Start', seconds: null }, ...plays.map(p => {
      if (p.play === 'Begin next duel' || p.play === 'Back to RPS') { game++; turn = 0; }
      if (p.play === 'Pick first' || p.play === 'Start turn') turn++;
      return { game, turn, play: p.play || '', seconds: p.seconds == null || !Number.isFinite(Number(p.seconds)) ? null : Number(p.seconds) };
    })];
  }
  function match(note, positions) {
    if (!note.anchor) return { pos: note.pos, unsure: false };
    const same = pos => { const a = positions[pos], b = note.anchor; return a && a.game === b.game && a.turn === b.turn && a.play === b.play && a.seconds === b.seconds; };
    if (same(note.pos)) return { pos: note.pos, unsure: false };
    for (let distance = 1; distance <= 20; distance++) for (const pos of [note.pos - distance, note.pos + distance]) if (same(pos)) return { pos, unsure: false };
    return { pos: note.pos, unsure: true };
  }
  const api = Object.freeze({ LIMITS, TYPES, replayId, noteId, clip, check, base64, unbase64, encodeFile, decodeFile, encode, decode, linkId, merge, anchors, match });
  root.DBETTERNotes = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(globalThis);
