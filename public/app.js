// Steal This Gift — single-page client.
// Talks to Netlify Server at /api/rooms (see netlify/server/index.mjs).
// All rules live on the server; this file only renders state and posts
// actions. Unopened gift contents are never in the public state, so the
// client can never leak or cheat them.
(function () {
  'use strict';

  // ---------------------------------------------------------------- helpers
  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var reducedMotion = false;
  try { reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* ignore */ }

  function toast(msg, ms) {
    var t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.hidden = true; }, ms || 4000);
  }

  function buzz(pattern) {
    try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* ignore */ }
  }

  function storeGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function storeSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function storeDel(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  var tokenKey = function (code) { return 'stg:token:' + code; };
  var nickKey = function (code) { return 'stg:nick:' + code; };
  var votedKey = function (code, round) { return 'stg:voted:' + code + ':' + round; };

  // ------------------------------------------------------- surprise gifts
  // 40 funny, family-friendly holiday gifts for "Surprise me".
  var SURPRISE_GIFTS = [
    { emoji: '❄️', name: 'Haunted snow globe', description: 'It hums at night' },
    { emoji: '🧦', name: "Socks with someone else's face on them", description: 'You will never look at your feet the same way' },
    { emoji: '🕯️', name: 'Candle that smells like regret', description: 'Burns for 400 hours. So does the shame.' },
    { emoji: '🦌', name: 'Reindeer antlers for your car', description: 'Your sedan is now a sleigh. Legally.' },
    { emoji: '🎅', name: 'Santa beard wig', description: 'One size fits all lies.' },
    { emoji: '🧀', name: 'Cheese Advent calendar', description: '24 days of dairy-based decisions.' },
    { emoji: '🎁', name: 'Mystery box (empty)', description: 'The gift is the suspense.' },
    { emoji: '🦞', name: 'Oven mitts shaped like lobsters', description: 'For the chef who claws their way to dinner.' },
    { emoji: '🎄', name: 'Inflatable Christmas tree', description: 'Deflates faster than your holiday spirit.' },
    { emoji: '☕', name: "Mug that says 'World's Okayest Elf'", description: 'Dishwasher safe. Feelings not included.' },
    { emoji: '🎶', name: 'Kazoo', description: 'The instrument nobody asked for.' },
    { emoji: '🧦', name: 'Toe socks', description: 'Five little prisons for your toes.' },
    { emoji: '🎄', name: 'Tinsel wig', description: 'Shine bright. Shed everywhere.' },
    { emoji: '🦌', name: 'Reindeer onesie', description: 'Adult size. No judgement. Some judgement.' },
    { emoji: '🕯️', name: 'Emergency Christmas candle', description: 'For when the lights go out. Or the conversation does.' },
    { emoji: '🎅', name: 'Naughty or Nice list (blank)', description: 'Fill it in yourself. Be honest.' },
    { emoji: '🧀', name: 'Cheese knife set', description: 'Cut the cheese. Literally.' },
    { emoji: '🎁', name: 'Gift wrap (already used)', description: 'Pre-wrinkled for authenticity.' },
    { emoji: '☃️', name: 'Snowman kit', description: 'Carrot sold separately. So is the snow.' },
    { emoji: '🍪', name: 'Cookie cutter shaped like a dinosaur', description: 'Jurassic Park, but make it gingerbread.' },
    { emoji: '🌲', name: 'Christmas tree air freshener', description: 'Smells like pine. Tastes like regret.' },
    { emoji: '🧤', name: 'Fingerless gloves', description: 'For the person who cannot commit.' },
    { emoji: '🎄', name: 'LED light-up sweater', description: 'Visible from space. Batteries not included.' },
    { emoji: '🦌', name: 'Rudolph nose (battery powered)', description: 'It glows. You glow. Everyone glows.' },
    { emoji: '🧝', name: 'Elf ears', description: 'Hear the sleigh bells. Hear everything.' },
    { emoji: '🧀', name: 'Fondue set for one', description: 'Dinner party of one. Still fancy.' },
    { emoji: '🎁', name: 'Re-gifted gift card', description: '$5. Expires yesterday.' },
    { emoji: '☕', name: 'Mug with a lid that never fits', description: 'Spills are part of the charm.' },
    { emoji: '🔔', name: 'Jingle bell necklace', description: "You'll be heard before you're seen." },
    { emoji: '🧦', name: 'Socks with sandals starter kit', description: 'Dad energy, activated.' },
    { emoji: '🎄', name: 'Miniature Christmas village', description: 'Population: you and three tiny reindeer.' },
    { emoji: '🕯️', name: "Scented candle: 'Christmas morning'", description: 'Smells like wrapping paper and panic.' },
    { emoji: '🎅', name: 'Santa hat with a pom-pom', description: 'The pom-pom is the best part.' },
    { emoji: '🦌', name: 'Reindeer food (glitter oats)', description: 'Sprinkle on the lawn. Watch the magic.' },
    { emoji: '🧀', name: 'Cheese board shaped like a Christmas tree', description: 'Brie yourself for compliments.' },
    { emoji: '🎁', name: 'Box of Christmas crackers', description: "Jokes so bad they're good." },
    { emoji: '☃️', name: 'Snow globe with a tiny beach', description: 'Christmas in July, all year round.' },
    { emoji: '🍪', name: 'Gingerbread house kit', description: 'Assembly required. Patience not included.' },
    { emoji: '🎄', name: 'Christmas tree ornament: a pickle', description: 'Find the pickle, win the glory.' },
    { emoji: '🎅', name: 'Naughty list certificate', description: 'Officially recognised as a troublemaker.' },
  ];
  var GIFT_EMOJIS = ['🎁', '🎄', '⛄', '🦌', '🎅', '🧦', '🕯️', '🍪', '☕', '🎶', '🧀', '🔔', '❄️', '🧤', '🦞', '🎀'];

  // ------------------------------------------------------------------ audio
  // All sounds are synthesized with WebAudio — no audio files.
  var audioCtx = null;
  var masterGain = null;
  var musicGain = null;
  var musicTimer = null;
  var muted = storeGet('stg:muted') === '1';
  var musicOn = storeGet('stg:music') === '1';

  function ensureAudio() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
      return true;
    }
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      audioCtx = new AC();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = muted ? 0 : 1;
      masterGain.connect(audioCtx.destination);
      musicGain = audioCtx.createGain();
      musicGain.gain.value = 0.05;
      musicGain.connect(masterGain);
      if (musicOn) startMusic();
      return true;
    } catch (e) { return false; }
  }
  // Audio needs a user gesture at least once.
  document.addEventListener('pointerdown', ensureAudio, { once: false });

  function tone(freq, t0, dur, type, vol, dest) {
    if (!audioCtx) return;
    var o = audioCtx.createOscillator();
    var g = audioCtx.createGain();
    o.type = type || 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol || 0.15, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(dest || masterGain);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }
  function noiseBurst(t0, dur, filterType, freq, vol) {
    if (!audioCtx) return;
    var len = Math.max(1, Math.floor(audioCtx.sampleRate * dur));
    var buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    var src = audioCtx.createBufferSource();
    src.buffer = buf;
    var f = audioCtx.createBiquadFilter();
    f.type = filterType || 'bandpass';
    f.frequency.value = freq || 3000;
    var g = audioCtx.createGain();
    g.gain.setValueAtTime(vol || 0.2, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(masterGain);
    src.start(t0);
  }
  function playBells() {
    if (!ensureAudio() || muted) return;
    var t = audioCtx.currentTime;
    // Sleigh bells: bright arpeggio, triangle + a little sparkle.
    [1318.5, 1568, 2093, 2637].forEach(function (f, i) {
      tone(f, t + i * 0.09, 0.5, 'triangle', 0.12);
      tone(f * 2, t + i * 0.09, 0.25, 'sine', 0.05);
    });
  }
  function playRip() {
    if (!ensureAudio() || muted) return;
    var t = audioCtx.currentTime;
    noiseBurst(t, 0.35, 'bandpass', 2500, 0.25);
    noiseBurst(t + 0.12, 0.3, 'highpass', 1800, 0.15);
  }
  function playWhoosh() {
    if (!ensureAudio() || muted) return;
    if (!audioCtx) return;
    var t = audioCtx.currentTime;
    var len = Math.floor(audioCtx.sampleRate * 0.5);
    var buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    var src = audioCtx.createBufferSource();
    src.buffer = buf;
    var f = audioCtx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(3500, t);
    f.frequency.exponentialRampToValueAtTime(300, t + 0.45);
    var g = audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.25, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    src.connect(f); f.connect(g); g.connect(masterGain);
    src.start(t);
  }
  function playFanfare() {
    if (!ensureAudio() || muted) return;
    var t = audioCtx.currentTime;
    // C E G C, warm and bright.
    [[523.25, 0], [659.25, 0.14], [783.99, 0.28], [1046.5, 0.42]].forEach(function (n) {
      tone(n[0], t + n[1], 0.5, 'triangle', 0.16);
      tone(n[0] / 2, t + n[1], 0.5, 'sine', 0.08);
    });
    tone(1318.5, t + 0.6, 0.8, 'triangle', 0.12);
  }
  // Quiet instrumental loop: a gentle music-box "Jingle Bells" (public domain),
  // slow and soft, off by default.
  var MUSIC_NOTES = [
    [659.25, 0.4], [659.25, 0.4], [659.25, 0.8], [0, 0.4],
    [659.25, 0.4], [659.25, 0.4], [659.25, 0.8], [0, 0.4],
    [659.25, 0.4], [783.99, 0.4], [523.25, 0.4], [587.33, 0.4], [659.25, 0.8], [0, 0.8],
    [698.46, 0.4], [698.46, 0.4], [698.46, 0.4], [698.46, 0.4], [698.46, 0.4],
    [659.25, 0.4], [659.25, 0.4], [659.25, 0.4], [587.33, 0.4], [587.33, 0.4],
    [659.25, 0.4], [587.33, 0.4], [523.25, 0.8], [0, 0.8],
  ];
  var musicIdx = 0;
  var musicNext = 0;
  function musicStep() {
    if (!audioCtx || !musicOn) return;
    var ahead = audioCtx.currentTime + 0.6;
    while (musicNext < ahead) {
      var n = MUSIC_NOTES[musicIdx];
      if (n[0] > 0) {
        tone(n[0], musicNext, n[1] * 0.95, 'sine', 0.5, musicGain);
        tone(n[0] * 2, musicNext, n[1] * 0.5, 'sine', 0.12, musicGain);
      }
      musicNext += n[1];
      musicIdx = (musicIdx + 1) % MUSIC_NOTES.length;
    }
  }
  function startMusic() {
    if (!audioCtx || musicTimer) return;
    musicNext = audioCtx.currentTime + 0.1;
    musicTimer = setInterval(musicStep, 250);
  }
  function stopMusic() {
    if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
  }
  function setMuted(m) {
    muted = m;
    storeSet('stg:muted', m ? '1' : '0');
    if (masterGain) masterGain.gain.value = m ? 0 : 1;
    var b = $('#muteBtn');
    if (b) { b.textContent = m ? '🔕' : '🔔'; b.classList.toggle('off', m); }
  }
  function setMusic(on) {
    musicOn = on;
    storeSet('stg:music', on ? '1' : '0');
    if (on) { if (ensureAudio()) startMusic(); }
    else stopMusic();
    var b = $('#musicBtn');
    if (b) b.classList.toggle('off', !on);
  }

  // ------------------------------------------------------------------- snow
  // Lightweight falling snow on the full-screen canvas; pauses when hidden.
  function initSnow() {
    var cv = $('#snow');
    if (!cv || reducedMotion) return;
    var ctx = null;
    try { ctx = cv.getContext('2d'); } catch (e) { ctx = null; }
    if (!ctx) return;
    var flakes = [];
    var W = 0, H = 0;
    function resize() {
      W = cv.width = window.innerWidth;
      H = cv.height = window.innerHeight;
      if (!flakes.length) {
        for (var i = 0; i < 70; i++) {
          flakes.push({ x: Math.random() * W, y: Math.random() * H, r: 1 + Math.random() * 2.4, s: 0.3 + Math.random() * 0.9, d: Math.random() * Math.PI * 2 });
        }
      }
    }
    resize();
    window.addEventListener('resize', resize);
    function frame() {
      if (document.hidden) { requestAnimationFrame(frame); return; }
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i];
        f.y += f.s;
        f.d += 0.01;
        f.x += Math.sin(f.d) * 0.4;
        if (f.y > H + 4) { f.y = -4; f.x = Math.random() * W; }
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------- confetti
  function confetti() {
    if (reducedMotion) return;
    var colors = ['#e8c26a', '#c8102e', '#2e8b57', '#f29fe3', '#2fb3fc', '#fff8e7'];
    for (var i = 0; i < 90; i++) {
      var p = document.createElement('div');
      p.className = 'confetti-piece';
      p.style.left = Math.random() * 100 + 'vw';
      p.style.background = colors[i % colors.length];
      p.style.width = (6 + Math.random() * 8) + 'px';
      p.style.height = (8 + Math.random() * 8) + 'px';
      p.style.animationDuration = (2.2 + Math.random() * 2) + 's';
      p.style.animationDelay = (Math.random() * 0.8) + 's';
      document.body.appendChild(p);
      (function (el) { setTimeout(function () { el.remove(); }, 5200); })(p);
    }
  }
  function sparkles(el) {
    if (!el || reducedMotion) return;
    var glyphs = ['✨', '⭐', '💥', '✨', '🌟'];
    for (var i = 0; i < 6; i++) {
      var s = document.createElement('span');
      s.className = 'sparkle';
      s.textContent = glyphs[i % glyphs.length];
      var ang = (i / 6) * Math.PI * 2 + Math.random();
      s.style.setProperty('--dx', Math.cos(ang) * (40 + Math.random() * 40) + 'px');
      s.style.setProperty('--dy', Math.sin(ang) * (40 + Math.random() * 40) + 'px');
      s.style.left = '50%';
      s.style.top = '40%';
      el.appendChild(s);
      (function (sp) { setTimeout(function () { sp.remove(); }, 1000); })(s);
    }
  }

  // -------------------------------------------------------------------- api
  async function api(path, opts) {
    var res;
    try {
      res = await fetch(path, {
        method: (opts && opts.method) || 'GET',
        headers: { 'content-type': 'application/json' },
        body: opts && opts.body ? JSON.stringify(opts.body) : undefined,
      });
    } catch (e) {
      throw new Error('No connection to the server. Check your internet and try again.');
    }
    var data = {};
    try { data = await res.json(); } catch (e) { /* non-JSON body */ }
    if (!res.ok) throw new Error((data && data.error) || ('Something went wrong (' + res.status + '). Try again.'));
    return data;
  }

  // ------------------------------------------------------------- app state
  var code = null;          // current room code (uppercase)
  var tvMode = false;
  var state = null;         // last polled room state
  var lastSignature = '';
  var pollTimer = null;
  var timerTimer = null;
  var pollError = null;     // last poll error message (to avoid repeat toasts)
  var roomEnteredAt = 0;    // when we entered this room (for 404 tolerance)
  var prevState = null;     // previous state, for event detection
  var selectedGiftId = null;
  var justUnwrapped = null; // {gift} shown in the reveal overlay
  var confettiKey = null;
  var draft = {};           // in-progress form values, preserved across renders

  function myToken() { return code ? storeGet(tokenKey(code)) : null; }
  function myNick() { return code ? storeGet(nickKey(code)) : null; }
  function saveIdentity(token, nickname) {
    if (!code) return;
    storeSet(tokenKey(code), token);
    storeSet(nickKey(code), nickname);
  }
  function clearIdentity() { if (code) { storeDel(tokenKey(code)); storeDel(nickKey(code)); } }

  function playerById(id) {
    if (!state || !state.players) return null;
    for (var i = 0; i < state.players.length; i++) if (state.players[i].id === id) return state.players[i];
    return null;
  }
  function giftById(id) {
    if (!state || !state.gifts) return null;
    for (var i = 0; i < state.gifts.length; i++) if (state.gifts[i].id === id) return state.gifts[i];
    return null;
  }
  function myGift() {
    if (!state || !state.you || !state.gifts) return null;
    for (var i = 0; i < state.gifts.length; i++) if (state.gifts[i].ownerId === state.you.id) return state.gifts[i];
    return null;
  }
  function activePlayers() {
    return (state && state.players ? state.players : []).filter(function (p) { return !p.left; });
  }
  function isMyTurn() {
    return !!(state && state.status === 'swap' && state.you && state.currentPlayerId === state.you.id);
  }

  // --------------------------------------------------------------- routing
  function showHome() {
    stopPolling();
    code = null; tvMode = false; state = null; prevState = null; lastSignature = '';
    var home = $('#home'); if (home) home.hidden = false;
    var view = $('#view'); if (view) { view.hidden = true; view.innerHTML = ''; }
  }
  function showView() {
    var home = $('#home'); if (home) home.hidden = true;
    var view = $('#view'); if (view) view.hidden = false;
  }
  function route() {
    var h = location.hash || '#/';
    var m = h.match(/^#\/room\/([A-Za-z]{4})$/);
    var t = h.match(/^#\/tv\/([A-Za-z]{4})$/);
    if (m) { enterRoom(m[1].toUpperCase(), false); return; }
    if (t) { enterRoom(t[1].toUpperCase(), true); return; }
    showHome();
  }
  window.addEventListener('hashchange', route);

  function enterRoom(newCode, tv) {
    if (code === newCode && tvMode === tv && pollTimer) return; // already here
    stopPolling();
    code = newCode; tvMode = tv;
    state = null; prevState = null; lastSignature = '';
    selectedGiftId = null; justUnwrapped = null; pollError = null;
    roomEnteredAt = Date.now();
    showView();
    renderRoomView({ loading: true });
    if (tvMode) {
      startPolling();
    } else if (myToken()) {
      // Rejoin as the same player (e.g. after a refresh). The room can
      // 404 for a few seconds after creation while storage catches up,
      // so retry the join before giving up on the saved identity.
      var rejoinAttempts = 0;
      var tryRejoin = function () {
        api('/api/rooms/' + code + '/join', { method: 'POST', body: { nickname: myNick() || 'Player', token: myToken() } })
          .then(function () { startPolling(); })
          .catch(function (err) {
            rejoinAttempts++;
            if (/No room with that code/i.test(err.message || '') && rejoinAttempts < 10) {
              setTimeout(tryRejoin, 1000);
            } else {
              clearIdentity();
              toast(err.message);
              startPolling(); // poll as a guest so the join form can render
            }
          });
      };
      tryRejoin();
    } else {
      startPolling();
    }
  }

  function startPolling() {
    stopPolling();
    pollNow();
    pollTimer = setInterval(pollNow, 1000);
    timerTimer = setInterval(updateTimer, 250);
  }
  function stopPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (timerTimer) { clearInterval(timerTimer); timerTimer = null; }
  }

  async function pollNow() {
    if (!code) return;
    var url = '/api/rooms/' + code + (myToken() && !tvMode ? '?token=' + encodeURIComponent(myToken()) : '');
    try {
      var s = await api(url);
      pollError = null;
      applyState(s);
    } catch (err) {
      var msg = err.message || 'Could not reach the room.';
      // A room created seconds ago can 404 while the storage catches
      // up. Keep polling quietly for 15s after entering before giving up.
      if (/No room with that code/i.test(msg) && Date.now() - roomEnteredAt < 15000) {
        return;
      }
      if (msg !== pollError) {
        pollError = msg;
        if (/expired|No room with that code/i.test(msg)) {
          stopPolling();
          renderRoomView({ error: msg });
        } else {
          toast(msg);
        }
      }
    }
  }

  // ------------------------------------------- state diff: sounds, haptics
  function applyState(s) {
    var prev = state;
    state = s;
    if (prev) detectEvents(prev, s);
    prevState = prev;
    renderRoom();
  }

  function detectEvents(prev, next) {
    if (!prev || !next) return;
    var myId = next.you ? next.you.id : null;
    // My turn starts.
    if (myId && next.currentPlayerId === myId && prev.currentPlayerId !== myId && next.status === 'swap') {
      buzz([60, 40, 60]);
      toast('🎄 Your turn! Unwrap a box or steal a gift.');
    }
    // Was I robbed? A gift I held now belongs to someone else.
    if (myId && prev.gifts && next.gifts) {
      var prevHeld = {};
      prev.gifts.forEach(function (g) { if (g.ownerId === myId) prevHeld[g.id] = g; });
      next.gifts.forEach(function (g) {
        if (prevHeld[g.id] && g.ownerId !== myId) {
          var thief = playerById(g.ownerId);
          buzz([120, 50, 120]);
          toast('😱 ' + (thief ? thief.nickname : 'Someone') + ' stole your ' + (g.name || 'gift') + '!');
        }
      });
    }
    // New feed items: sounds + victim shake.
    var prevIds = {};
    (prev.feed || []).forEach(function (f) { prevIds[f.id] = true; });
    (next.feed || []).forEach(function (f) {
      if (prevIds[f.id]) return;
      var text = f.text || '';
      var isMine = myId && next.you && text.indexOf(next.you.nickname) !== -1;
      if (/joined the party/.test(text)) playBells();
      else if (/unwrapped the/.test(text)) { if (!isMine) playRip(); }
      else if (/stole the/.test(text) || /Final steal/.test(text)) {
        playWhoosh();
        var vm = text.match(/from (.+?)!/);
        if (vm) shakePlayerCard(vm[1]);
      } else if (/results are in/.test(text)) playFanfare();
    });
    // Finale arrived.
    if (next.status === 'finale' && prev.status !== 'finale') {
      playFanfare();
      if (next.results) showConfettiOnce(next);
    }
    if (next.results && !prev.results) showConfettiOnce(next);
  }

  function showConfettiOnce(s) {
    var key = s.code + ':' + s.round;
    if (confettiKey === key) return;
    confettiKey = key;
    confetti();
  }

  function shakePlayerCard(nickname) {
    $$('[data-player-name]').forEach(function (el) {
      if (el.getAttribute('data-player-name') === nickname) {
        el.classList.remove('shake');
        void el.offsetWidth; // restart the animation
        el.classList.add('shake');
        setTimeout(function () { el.classList.remove('shake'); }, 600);
      }
    });
  }

  // ------------------------------------------------------------ render core
  // Re-render only when the visible state actually changed (so typing in a
  // form is never wiped by the 1s poll). The timer ring updates separately.
  function stateSignature(s) {
    if (!s) return '';
    return JSON.stringify([
      s.status, s.round, s.currentPlayerId, s.turnDeadline, s.blockedGiftId,
      s.finalSteal, s.giftsReady, s.giftsTotal, s.votesCast, s.results,
      s.you ? s.you.id : null, s.you ? s.you.isHost : null,
      (s.players || []).map(function (p) { return [p.id, p.nickname, p.avatar, p.left, p.hasGift, p.holdingGiftId]; }),
      (s.gifts || []).map(function (g) { return [g.id, g.wrapped, g.pattern, g.ribbon, g.stealCount, g.locked, g.ownerId, g.submittedBy, g.emoji, g.name, g.description]; }),
      (s.turnOrder || []).map(function (p) { return p.id; }),
      (s.feed || []).map(function (f) { return f.id; }),
    ]);
  }

  function renderRoom() {
    renderRoomView({});
  }

  function renderRoomView(opts) {
    var view = $('#view');
    if (!view || !code) return;
    if (opts && opts.loading) {
      view.innerHTML = '<div class="card"><p>🎄 Loading the party…</p></div>';
      return;
    }
    if (opts && opts.error) {
      view.innerHTML = '<div class="card"><h2>Oh no, the party ended</h2><p>' + esc(opts.error) + '</p>' +
        '<div class="lobby-actions"><a class="btn-gift" href="#/">🎄 Start a fresh swap</a></div></div>';
      return;
    }
    if (!state) return;
    var sig = stateSignature(state);
    if (sig === lastSignature && !(opts && opts.force)) {
      updateTimer();
      return;
    }
    lastSignature = sig;
    captureDraft();
    var html;
    if (tvMode) html = renderTV(state);
    else if (!state.you) html = renderJoinForm(state);
    else if (state.status === 'lobby') html = renderLobby(state);
    else if (state.status === 'gift-drop') html = renderGiftDrop(state);
    else if (state.status === 'swap') html = renderSwap(state, false);
    else if (state.status === 'finale') html = renderFinale(state);
    else html = '<div class="card"><p>Unknown room state. Try refreshing.</p></div>';
    view.innerHTML = html;
    restoreDraft();
    afterRender();
  }

  function captureDraft() {
    draft = {};
    $$('#view input, #view textarea').forEach(function (el) {
      if (el.id) draft[el.id] = el.value;
    });
    var em = $('#view .emoji-pick.selected');
    if (em) draft._emoji = em.getAttribute('data-emoji');
  }
  function restoreDraft() {
    Object.keys(draft).forEach(function (id) {
      if (id === '_emoji') return;
      var el = document.getElementById(id);
      if (el && draft[id] !== undefined) el.value = draft[id];
    });
    if (draft._emoji) {
      var em = $('#view .emoji-pick[data-emoji="' + draft._emoji + '"]');
      if (em) em.classList.add('selected');
    }
  }

  function afterRender() {
    var qr = $('#qrWrap');
    if (qr && window.qrcode) {
      try {
        var q = qrcode(0, 'M');
        q.addData(location.origin + '/#/room/' + code);
        q.make();
        qr.innerHTML = q.createSvgTag(4, 8);
      } catch (e) { qr.innerHTML = '<p>' + esc(location.origin + '/#/room/' + code) + '</p>'; }
    }
    updateTimer();
  }

  // Timer ring: driven by the server's turnDeadline, updated locally.
  function updateTimer() {
    var num = $('#timerNum');
    var ring = $('#timerFg');
    if (!num || !ring || !state || state.status !== 'swap' || !state.turnDeadline) return;
    var left = Math.max(0, Math.ceil((state.turnDeadline - Date.now()) / 1000));
    num.textContent = String(left);
    var C = 163.36;
    ring.style.strokeDashoffset = String(C * (1 - left / 30));
    ring.style.stroke = left <= 5 ? '#c8102e' : '#e8c26a';
  }

  // ------------------------------------------------------------ shared bits
  function playerListHTML(players) {
    return '<ul class="player-list">' + players.map(function (p) {
      return '<li data-player-name="' + esc(p.nickname) + '"' + (p.left ? ' style="opacity:0.45"' : '') + '>' +
        '<span class="avatar">' + esc(p.avatar) + '</span>' +
        '<span>' + esc(p.nickname) + (p.left ? ' <em>(left)</em>' : '') + '</span>' +
        (p.isHost ? '<span class="host-badge">👑 HOST</span>' : '') +
        '</li>';
    }).join('') + '</ul>';
  }

  function turnRowHTML() {
    if (!state || !state.turnOrder) return '';
    return '<div class="turn-row">' + state.turnOrder.map(function (p) {
      var current = state.currentPlayerId === p.id;
      return '<div class="turn-chip' + (current ? ' current' : '') + '" data-player-name="' + esc(p.nickname) + '">' +
        '<span class="avatar">' + esc(p.avatar) + '</span><span>' + esc(p.nickname) + '</span>' +
        (current ? '<span>👉 turn</span>' : '') + '</div>';
    }).join('') + '</div>';
  }

  function timerHTML() {
    if (!state || state.status !== 'swap' || !state.turnDeadline) return '';
    return '<div class="timer-wrap">' +
      '<svg class="timer-ring" width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">' +
      '<circle class="ring-bg" cx="32" cy="32" r="26"></circle>' +
      '<circle id="timerFg" class="ring-fg" cx="32" cy="32" r="26" stroke-dasharray="163.36" stroke-dashoffset="0"></circle>' +
      '</svg>' +
      '<div><div class="timer-num"><span id="timerNum">30</span>s</div><div class="hint">left on this turn</div></div>' +
      '</div>';
  }

  function feedHTML() {
    var items = (state && state.feed) ? state.feed.slice().reverse() : [];
    if (!items.length) return '<ul class="feed"><li>Nothing yet — the party is just getting started.</li></ul>';
    return '<ul class="feed">' + items.map(function (f) { return '<li>' + esc(f.text) + '</li>'; }).join('') + '</ul>';
  }

  function giftCardHTML(g, opts) {
    opts = opts || {};
    var wrapped = g.wrapped;
    var cls = 'gift-card' + (wrapped ? ' wrapped pattern-' + (g.pattern || 'stars') : '') +
      (opts.selected ? ' selected' : '') + (opts.unwrapping ? ' unwrapping' : '');
    var inner = '';
    if (wrapped) {
      inner += '<span class="ribbon-band ribbon-' + (g.ribbon || 'gold') + '"></span>' +
        '<span class="box">🎁</span><span class="box-label">' +
        (opts.label || 'Wrapped gift') + '</span>';
    } else {
      inner += '<span class="gift-emoji">' + esc(g.emoji || '🎁') + '</span>' +
        '<span class="gift-name">' + esc(g.name || 'Mystery gift') + '</span>' +
        (g.description ? '<span class="gift-desc">' + esc(g.description) + '</span>' : '');
      var owner = playerById(g.ownerId);
      if (owner) inner += '<span class="gift-owner">held by ' + esc(owner.nickname) + '</span>';
      if (g.stealCount > 0) inner += '<span class="steal-badge">😱 stolen ×' + g.stealCount + '</span>';
      if (g.locked) inner += '<span class="lock-badge">🔒 LOCKED</span>';
      if (g.isMine) inner += '<span class="gift-owner">✨ you brought this one</span>';
    }
    var click = opts.clickable ? ' data-action="' + opts.clickable + '" data-gift="' + esc(g.id) + '" role="button" tabindex="0"' : '';
    return '<div class="' + cls + '"' + click + '>' + inner + '</div>';
  }

  function giftTableHTML(opts) {
    opts = opts || {};
    if (!state || !state.gifts || !state.gifts.length) {
      return '<p class="hint">No gifts on the table yet.</p>';
    }
    return '<div class="gift-grid">' + state.gifts.map(function (g) {
      return giftCardHTML(g, opts.forGift ? opts.forGift(g) : {});
    }).join('') + '</div>';
  }

  // ------------------------------------------------------- home forms
  // The static home page has Start / Join buttons; these forms render in #view.
  function renderCreateForm() {
    return '<div class="card"><h2>🎄 Start a swap</h2>' +
      '<p>Pick a nickname — you will be the host. Your room code appears next.</p>' +
      '<form id="createForm"><div class="field"><label for="createNick">Your nickname</label>' +
      '<input id="createNick" name="nickname" maxlength="16" required autocomplete="off" placeholder="e.g. Maya">' +
      '<div class="hint">1–16 characters. No accounts, we just need a name for the night.</div></div>' +
      '<button class="btn-gift" type="submit">🎁 Create my room</button></form></div>';
  }
  function renderJoinForm(stateArg) {
    var s = stateArg || state;
    var codeVal = code || '';
    return '<div class="card"><h2>🔑 Join a swap</h2>' +
      '<p>Enter the 4-letter room code and a nickname.</p>' +
      '<form id="joinForm"><div class="field"><label for="joinCode">Room code</label>' +
      '<input id="joinCode" name="code" class="code-input" maxlength="4" required autocomplete="off" value="' + esc(codeVal) + '" placeholder="ABCD"></div>' +
      '<div class="field"><label for="joinNick">Your nickname</label>' +
      '<input id="joinNick" name="nickname" maxlength="16" required autocomplete="off" placeholder="e.g. Leo"></div>' +
      '<button class="btn-gift" type="submit">🎄 Join the party</button></form>' +
      (s ? '<p class="hint" style="margin-top:12px">Room ' + esc(s.code) + ' · ' + activePlayers().length + ' player' + (activePlayers().length === 1 ? '' : 's') + ' in the lobby.</p>' : '') +
      '</div>';
  }

  // ---------------------------------------------------------------- lobby
  function renderLobby(s) {
    var me = s.you;
    var players = activePlayers();
    var canStart = me && me.isHost && players.length >= 3;
    var joinUrl = location.origin + '/#/room/' + s.code;
    var html = '<div class="card room-code">' +
      '<h2>Your room code</h2>' +
      '<div class="code">' + esc(s.code) + '</div>' +
      '<p class="hint">Friends join at this link or scan the code:</p>' +
      '<div class="qr-wrap" id="qrWrap"><p>' + esc(joinUrl) + '</p></div>' +
      '<div class="lobby-actions" style="justify-content:center">' +
      '<button class="btn-gift btn-small" type="button" data-action="copy-code">📋 Copy code</button>' +
      '<button class="btn-gift btn-small btn-ghost" type="button" data-action="copy-link">🔗 Copy invite link</button>' +
      '<a class="btn-gift btn-small btn-ghost" href="#/tv/' + esc(s.code) + '">📺 TV mode</a>' +
      '</div></div>' +
      '<div class="card"><h2 class="section-title">Players (' + players.length + '/12)</h2>' +
      playerListHTML(s.players) +
      '<p class="hint">Waiting for friends… the host can start once 3 or more players are in.</p>' +
      '<div class="lobby-actions">' +
      (me && me.isHost
        ? '<button class="btn-gift" type="button" data-action="start-swap" ' + (canStart ? '' : 'disabled') + '>🎁 Start the swap</button>' +
          (canStart ? '' : '<span class="hint">Need at least 3 players to start.</span>')
        : '<span class="hint">Only the host can start the swap. Hang tight!</span>') +
      '<button class="btn-gift btn-danger" type="button" data-action="leave">Leave</button>' +
      '</div></div>';
    return html;
  }

  // -------------------------------------------------------------- gift drop
  function renderGiftDrop(s) {
    var me = s.you;
    var mePlayer = me ? playerById(me.id) : null;
    var hasGift = !!(mePlayer && mePlayer.hasGift);
    var html = '<div class="card"><h2>🎁 Add your gift</h2>' +
      '<p><strong>' + s.giftsReady + ' of ' + s.giftsTotal + ' gifts ready</strong></p>' +
      '<p class="hint">One gift each. Make it weird, make it funny — nobody sees it until it is unwrapped.</p>';
    if (!hasGift) {
      html += '<form id="giftForm">' +
        '<div class="field"><label>Pick an emoji</label><div class="vote-row" id="emojiRow">' +
        GIFT_EMOJIS.map(function (e, i) {
          return '<button type="button" class="icon-btn emoji-pick' + (i === 0 ? ' selected' : '') + '" data-emoji="' + e + '" aria-label="Gift emoji ' + e + '">' + e + '</button>';
        }).join('') + '</div></div>' +
        '<div class="field"><label for="giftName">Gift name (max 40 characters)</label>' +
        '<input id="giftName" name="name" maxlength="40" required autocomplete="off" placeholder="e.g. Haunted snow globe"></div>' +
        '<div class="field"><label for="giftDesc">One funny line (max 80 characters)</label>' +
        '<input id="giftDesc" name="description" maxlength="80" required autocomplete="off" placeholder="e.g. It hums at night"></div>' +
        '<div class="lobby-actions">' +
        '<button class="btn-gift" type="submit">🎁 Put it on the table</button>' +
        '<button class="btn-gift btn-ghost" type="button" data-action="surprise">🎲 Surprise me</button>' +
        '</div></form>';
    } else {
      var mine = (s.gifts || []).find(function (g) { return g.submittedBy === (me && me.id); });
      html += '<p>✅ Your gift is on the table' + (mine && mine.name ? ': <strong>' + esc(mine.name) + '</strong> ' + esc(mine.emoji || '') : '') + '. Waiting for everyone else…</p>';
    }
    html += '</div>';
    // Wrapped boxes already on the table (contents stay hidden).
    if (s.gifts && s.gifts.length) {
      html += '<div class="card"><h2 class="section-title">On the table</h2>' + giftTableHTML({}) + '</div>';
    }
    html += '<div class="card"><h2 class="section-title">Players</h2>' + playerListHTML(s.players) +
      '<div class="lobby-actions"><button class="btn-gift btn-danger" type="button" data-action="leave">Leave</button></div></div>';
    return html;
  }

  // ------------------------------------------------------------------- swap
  function renderSwap(s, tv) {
    var me = s.you;
    var mine = isMyTurn();
    var finalSteal = !!s.finalSteal;
    var myHolding = myGift();
    var sel = selectedGiftId ? giftById(selectedGiftId) : null;
    var selOwner = sel && sel.ownerId ? playerById(sel.ownerId) : null;

    var statusLine;
    if (finalSteal && mine) statusLine = '👑 Final steal! Take any unlocked gift — or keep yours.';
    else if (finalSteal) statusLine = '👑 Final steal — ' + esc(currentName()) + ' decides.';
    else if (mine) statusLine = '🎄 Your turn! Unwrap a wrapped box, or steal an opened gift.';
    else statusLine = '👀 ' + esc(currentName()) + ' is choosing…';

    var main = '<div class="card swap-main">' +
      '<h2>' + (finalSteal ? '👑 The final steal' : '🎁 The swap') + ' · Round ' + s.round + '</h2>' +
      turnRowHTML() +
      '<div style="height:12px"></div>' + timerHTML() +
      '<p><strong>' + statusLine + '</strong></p>' +
      giftTableHTML({
        forGift: function (g) {
          if (tv) return {};
          if (!mine) return {};
          if (finalSteal) {
            if (!g.wrapped && g.ownerId && g.ownerId !== (me && me.id) && !g.locked) {
              return { clickable: 'select-gift', selected: sel && sel.id === g.id };
            }
            return {};
          }
          if (g.wrapped) return { clickable: 'unwrap-gift', unwrapping: justUnwrapped && justUnwrapped.id === g.id };
          if (g.ownerId && g.ownerId !== (me && me.id) && !g.locked && s.blockedGiftId !== g.id) {
            return { clickable: 'select-gift', selected: sel && sel.id === g.id };
          }
          return {};
        },
      }) +
      '<div class="action-bar">' +
      (mine && !finalSteal
        ? '<button class="btn-gift btn-small" type="button" data-action="unwrap-random">🎲 Unwrap a random box</button>' : '') +
      (mine && finalSteal
        ? '<button class="btn-gift btn-small" type="button" data-action="keep-gift">✨ Keep my gift</button>' : '') +
      (mine && sel && !finalSteal
        ? '<button class="btn-gift btn-small" type="button" data-action="steal-selected">😱 Steal the ' + esc(sel.name || 'gift') + (selOwner ? ' from ' + esc(selOwner.nickname) : '') + '</button>' : '') +
      (mine && sel && finalSteal
        ? '<button class="btn-gift btn-small" type="button" data-action="final-steal-selected">👑 Final steal: take the ' + esc(sel.name || 'gift') + (selOwner ? ' from ' + esc(selOwner.nickname) : '') + '</button>' : '') +
      (mine && sel ? '<button class="btn-gift btn-small btn-ghost" type="button" data-action="clear-selection">Cancel</button>' : '') +
      (!mine && me ? '<span class="selected-info">Your gift: ' + (myHolding ? esc(myHolding.emoji || '') + ' ' + esc(myHolding.name || '') : '—') + '</span>' : '') +
      '</div>' +
      (mine && s.blockedGiftId ? '<p class="hint">You cannot steal back the gift that was just taken from you.</p>' : '') +
      '</div>';

    var side = '<div class="card swap-side">' +
      '<h2 class="section-title">📜 Live feed</h2>' + feedHTML() +
      '<h2 class="section-title">Players</h2>' + playerListHTML(s.players) +
      (tv ? '' : '<div class="lobby-actions"><button class="btn-gift btn-danger" type="button" data-action="leave">Leave</button></div>') +
      '</div>';

    return '<div class="swap-layout">' + main + side + '</div>' + revealOverlayHTML();
  }

  function currentName() {
    if (!state) return 'Someone';
    var p = playerById(state.currentPlayerId);
    return p ? p.nickname : 'Someone';
  }

  // Reveal overlay shown right after you unwrap a gift.
  function revealOverlayHTML() {
    if (!justUnwrapped) return '';
    var g = justUnwrapped;
    return '<div class="card" style="margin-top:16px; text-align:center; border-color:var(--gold)">' +
      '<div style="font-size:3.5rem">✨ ' + esc(g.emoji || '🎁') + ' ✨</div>' +
      '<h2>You unwrapped the ' + esc(g.name || 'gift') + '!</h2>' +
      (g.description ? '<p>' + esc(g.description) + '</p>' : '') +
      '<button class="btn-gift btn-small" type="button" data-action="dismiss-reveal">Nice. Hide this</button></div>';
  }

  // ----------------------------------------------------------------- finale
  function renderFinale(s) {
    var me = s.you;
    var votedFor = storeGet(votedKey(s.code, s.round));
    var results = s.results || null;
    var html = '<div class="card"><h2>🎄 The swap is over!</h2>' +
      '<p>Here is what everyone ended up with.</p>' +
      '<div class="finale-grid">' + (s.gifts || []).map(function (g) {
        var owner = playerById(g.ownerId);
        return '<div class="gift-card">' +
          '<span class="gift-emoji">' + esc(g.emoji || '🎁') + '</span>' +
          '<span class="gift-name">' + esc(g.name || 'Mystery gift') + '</span>' +
          (g.description ? '<span class="gift-desc">' + esc(g.description) + '</span>' : '') +
          '<span class="gift-owner">' + (owner ? esc(owner.nickname) : '—') + '</span>' +
          (g.stealCount > 0 ? '<span class="steal-badge">😱 stolen ×' + g.stealCount + '</span>' : '') +
          (g.locked ? '<span class="lock-badge">🔒 LOCKED</span>' : '') +
          '</div>';
      }).join('') + '</div></div>';

    if (!results) {
      html += '<div class="card"><h2>🗳️ Vote for the best haul</h2>';
      if (!me) {
        html += '<p>Voting happens on the players’ phones — this is the big screen.</p>';
      } else {
        html += '<p>Whose final gift is the best? Not your own, obviously. <strong>' + s.votesCast + ' of ' + s.votesTotal + ' votes in.</strong></p>';
        if (votedFor) {
          var v = playerById(votedFor);
          html += '<p>✅ You voted for <strong>' + esc(v ? v.nickname : 'someone') + '</strong>. Waiting for everyone else…</p>';
        } else {
          html += '<div class="vote-row">' + activePlayers().filter(function (p) { return !me || p.id !== me.id; }).map(function (p) {
            var g = (s.gifts || []).find(function (gg) { return gg.ownerId === p.id; });
            return '<button class="btn-gift btn-small" type="button" data-action="vote" data-player="' + esc(p.id) + '">' +
              esc(p.avatar) + ' ' + esc(p.nickname) + (g ? ' — ' + esc(g.name || '') : '') + '</button>';
          }).join('') + '</div>';
        }
      }
      html += '</div>';
    } else {
      var champ = playerById(results.championId);
      var thief = playerById(results.biggestThiefId);
      var mostStolen = (s.gifts || []).find(function (g) { return g.id === results.mostStolenGiftId; });
      html += '<div class="card champion"><div class="crown">👑</div>' +
        '<h2>Swap Champion: ' + esc(champ ? champ.nickname : '—') + '</h2>' +
        '<p>Most votes for the best haul. Wear the crown with pride.</p></div>' +
        '<div class="card"><h2 class="section-title">🏆 Awards</h2>' +
        '<div class="award"><div class="award-emoji">😱</div><h3>Most Stolen Gift</h3><p>' +
        (mostStolen ? esc(mostStolen.emoji || '') + ' <strong>' + esc(mostStolen.name || '') + '</strong> — stolen ×' + mostStolen.stealCount : '—') + '</p></div>' +
        '<div class="award"><div class="award-emoji">🦹</div><h3>Biggest Thief</h3><p>' +
        (thief ? esc(thief.avatar) + ' <strong>' + esc(thief.nickname) + '</strong> — ' + ((s.stealsBy && s.stealsBy[thief.id]) || 0) + ' steal' + (((s.stealsBy && s.stealsBy[thief.id]) || 0) === 1 ? '' : 's') : '—') + '</p></div>' +
        '<div class="award"><div class="award-emoji">🗳️</div><h3>Votes</h3><p>' +
        Object.keys(results.tally || {}).map(function (id) {
          var p = playerById(id);
          return esc(p ? p.nickname : '—') + ': ' + results.tally[id];
        }).join(' · ') + '</p></div></div>' +
        '<div class="card"><div class="lobby-actions">' +
        '<button class="btn-gift" type="button" data-action="share-results">📸 Share results</button>' +
        (me && me.isHost
          ? '<button class="btn-gift btn-ghost" type="button" data-action="play-again">🔄 Play again — same players</button>'
          : '<span class="hint">Waiting for the host to start a new round…</span>') +
        '<a class="btn-gift btn-ghost" href="#/">🏠 Home</a>' +
        '</div></div>';
    }
    html += '<div class="card"><h2 class="section-title">📜 Live feed</h2>' + feedHTML() + '</div>';
    return html;
  }

  // --------------------------------------------------------------------- tv
  function renderTV(s) {
    var joinUrl = location.origin + '/#/room/' + s.code;
    var html = '<div class="tv"><div class="card room-code">' +
      '<h1>🎁 Steal This Gift</h1>' +
      '<div class="code">' + esc(s.code) + '</div>' +
      '<p class="hint">Join at ' + esc(joinUrl) + ' · Round ' + s.round + '</p>' +
      '<div class="qr-wrap" id="qrWrap"></div>' +
      '<p class="hint"><a href="#/room/' + esc(s.code) + '">Open as a player →</a></p></div>';
    if (s.status === 'lobby') {
      html += '<div class="card"><h2 class="section-title">Players (' + activePlayers().length + '/12)</h2>' + playerListHTML(s.players) + '</div>';
    } else if (s.status === 'gift-drop') {
      html += '<div class="card"><h2>🎁 ' + s.giftsReady + ' of ' + s.giftsTotal + ' gifts ready</h2>' + giftTableHTML({}) + '</div>';
    } else if (s.status === 'swap') {
      html += '<div class="tv-grid"><div>' + renderSwap(s, true) + '</div></div>';
    } else if (s.status === 'finale') {
      html += renderFinale(s);
    }
    html += '</div>';
    return html;
  }

  // ------------------------------------------------------------------ actions
  function copyText(text, okMsg) {
    function done() { toast(okMsg); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    } catch (e) { /* clipboard unavailable */ }
  }

  async function doAction(path, body, opts) {
    opts = opts || {};
    try {
      var res = await api(path, { method: 'POST', body: body });
      if (opts.toast) toast(opts.toast);
      pollNow();
      return res;
    } catch (err) {
      toast(err.message || 'That did not work. Try again.');
      throw err;
    }
  }

  // Unwrap with animation: sparkles on the card, paper-rip sound, then reveal.
  async function unwrapGift(giftId) {
    if (!code) return;
    var card = giftId ? $('.gift-card[data-gift="' + giftId + '"]') : null;
    if (card) { card.classList.add('unwrapping'); sparkles(card); }
    playRip();
    try {
      var res = await api('/api/rooms/' + code + '/unwrap', { method: 'POST', body: { token: myToken(), giftId: giftId || undefined } });
      if (res && res.gift) {
        justUnwrapped = res.gift;
        lastSignature = ''; // force a re-render so the reveal shows
        setTimeout(function () { justUnwrapped = null; lastSignature = ''; renderRoom(); }, 3500);
        renderRoom();
      }
    } catch (err) {
      if (card) card.classList.remove('unwrapping');
      toast(err.message || 'Could not unwrap that box.');
    }
  }

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-action]');
    if (!el) return;
    var action = el.getAttribute('data-action');
    // Home buttons (static home section): open the create / join form.
    if (action === 'start' || action === 'join') {
      showView();
      $('#view').innerHTML = action === 'start' ? renderCreateForm() : renderJoinForm(null);
      afterRender();
      return;
    }
    if (action === 'copy-code') { copyText(code || '', '📋 Code copied: ' + (code || '')); return; }
    if (action === 'copy-link') { copyText(location.origin + '/#/room/' + code, '🔗 Invite link copied.'); return; }
    if (action === 'start-swap') {
      doAction('/api/rooms/' + code + '/start', { token: myToken() }, { toast: '🎁 The swap has started! Add your gift.' });
      return;
    }
    if (action === 'leave') {
      doAction('/api/rooms/' + code + '/leave', { token: myToken() })
        .then(function () { clearIdentity(); location.hash = '#/'; })
        .catch(function () { clearIdentity(); location.hash = '#/'; });
      return;
    }
    if (action === 'surprise') {
      var g = SURPRISE_GIFTS[Math.floor(Math.random() * SURPRISE_GIFTS.length)];
      var nameEl = $('#giftName'); if (nameEl) nameEl.value = g.name;
      var descEl = $('#giftDesc'); if (descEl) descEl.value = g.description;
      var pick = $('.emoji-pick[data-emoji="' + g.emoji + '"]');
      if (pick) {
        $$('.emoji-pick').forEach(function (b) { b.classList.remove('selected'); });
        pick.classList.add('selected');
      }
      toast('🎲 Surprise! ' + g.name);
      return;
    }
    if (action === 'unwrap-gift') { unwrapGift(el.getAttribute('data-gift')); return; }
    if (action === 'unwrap-random') { unwrapGift(null); return; }
    if (action === 'select-gift') {
      var gid = el.getAttribute('data-gift');
      selectedGiftId = selectedGiftId === gid ? null : gid;
      lastSignature = '';
      renderRoom();
      return;
    }
    if (action === 'clear-selection') { selectedGiftId = null; lastSignature = ''; renderRoom(); return; }
    if (action === 'steal-selected') {
      if (!selectedGiftId) return;
      var target = giftById(selectedGiftId);
      playWhoosh();
      doAction('/api/rooms/' + code + '/steal', { token: myToken(), giftId: selectedGiftId })
        .then(function () { selectedGiftId = null; })
        .catch(function () { /* error already toasted */ });
      if (target) toast('😱 You stole the ' + (target.name || 'gift') + '!');
      return;
    }
    if (action === 'final-steal-selected') {
      if (!selectedGiftId) return;
      doAction('/api/rooms/' + code + '/final-steal', { token: myToken(), giftId: selectedGiftId })
        .then(function () { selectedGiftId = null; });
      return;
    }
    if (action === 'keep-gift') {
      doAction('/api/rooms/' + code + '/keep', { token: myToken() }, { toast: '✨ You keep your gift. The swap is over!' });
      return;
    }
    if (action === 'dismiss-reveal') { justUnwrapped = null; lastSignature = ''; renderRoom(); return; }
    if (action === 'vote') {
      var pid = el.getAttribute('data-player');
      doAction('/api/rooms/' + code + '/vote', { token: myToken(), playerId: pid })
        .then(function () { storeSet(votedKey(code, state ? state.round : 1), pid); lastSignature = ''; renderRoom(); });
      return;
    }
    if (action === 'play-again') {
      doAction('/api/rooms/' + code + '/play-again', { token: myToken() }, { toast: '🔄 New round! Add your gifts.' });
      return;
    }
    if (action === 'share-results') { shareResults(); return; }
  });

  // Emoji picker (gift form).
  document.addEventListener('click', function (ev) {
    var pick = ev.target.closest('.emoji-pick');
    if (!pick) return;
    $$('.emoji-pick').forEach(function (b) { b.classList.remove('selected'); });
    pick.classList.add('selected');
  });

  // Forms (delegated submit).
  document.addEventListener('submit', function (ev) {
    var form = ev.target;
    ev.preventDefault();
    if (form.id === 'createForm') {
      var nick = $('#createNick').value.trim();
      if (!nick) { toast('Pick a nickname first.'); return; }
      api('/api/rooms', { method: 'POST', body: { nickname: nick } })
        .then(function (res) {
          code = res.code;
          saveIdentity(res.token, nick);
          location.hash = '#/room/' + res.code;
        })
        .catch(function (err) { toast(err.message); });
      return;
    }
    if (form.id === 'joinForm') {
      var joinCode = $('#joinCode').value.trim().toUpperCase();
      var joinNick = $('#joinNick').value.trim();
      if (!joinCode || !joinNick) { toast('Enter the code and a nickname.'); return; }
      api('/api/rooms/' + joinCode + '/join', { method: 'POST', body: { nickname: joinNick, token: storeGet(tokenKey(joinCode)) || undefined } })
        .then(function (res) {
          code = joinCode;
          saveIdentity(res.token, joinNick);
          location.hash = '#/room/' + joinCode;
        })
        .catch(function (err) { toast(err.message); });
      return;
    }
    if (form.id === 'giftForm') {
      var emojiEl = $('.emoji-pick.selected');
      var emoji = emojiEl ? emojiEl.getAttribute('data-emoji') : '🎁';
      var name = $('#giftName').value.trim();
      var desc = $('#giftDesc').value.trim();
      if (!name || !desc) { toast('Give your gift a name and a funny line.'); return; }
      doAction('/api/rooms/' + code + '/submit-gift', { token: myToken(), emoji: emoji, name: name, description: desc }, { toast: '🎁 Your gift is on the table!' });
      return;
    }
  });

  // ------------------------------------------------------- share results
  // Draws a pretty 1200x630 results card on a canvas and downloads it.
  function shareResults() {
    if (!state || !state.results) { toast('Results are not ready yet.'); return; }
    try {
      var cv = document.createElement('canvas');
      cv.width = 1200; cv.height = 630;
      var ctx = cv.getContext('2d');
      if (!ctx) { toast('Your browser cannot draw the results card.'); return; }
      // Navy background + gold glow.
      ctx.fillStyle = '#0a1128'; ctx.fillRect(0, 0, 1200, 630);
      var glow = ctx.createRadialGradient(600, 90, 20, 600, 90, 620);
      glow.addColorStop(0, 'rgba(232,194,106,0.28)');
      glow.addColorStop(1, 'rgba(232,194,106,0)');
      ctx.fillStyle = glow; ctx.fillRect(0, 0, 1200, 630);
      ctx.strokeStyle = '#e8c26a'; ctx.lineWidth = 6;
      ctx.strokeRect(18, 18, 1164, 594);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e8c26a';
      ctx.font = '900 84px Fraunces, Georgia, serif';
      ctx.fillText('Steal This Gift', 600, 120);
      ctx.fillStyle = '#fff8e7';
      ctx.font = '600 34px Inter, sans-serif';
      ctx.fillText('White Elephant results · Room ' + state.code, 600, 178);
      var champ = playerById(state.results.championId);
      var thief = playerById(state.results.biggestThiefId);
      var mostStolen = (state.gifts || []).find(function (g) { return g.id === state.results.mostStolenGiftId; });
      ctx.font = '700 44px Inter, sans-serif';
      ctx.fillStyle = '#e8c26a';
      ctx.fillText('👑 Swap Champion: ' + (champ ? champ.nickname : '—'), 600, 268);
      ctx.fillStyle = '#f4f1e6';
      ctx.font = '400 32px Inter, sans-serif';
      ctx.fillText('🦹 Biggest Thief: ' + (thief ? thief.nickname + ' (' + ((state.stealsBy && state.stealsBy[thief.id]) || 0) + ' steals)' : '—'), 600, 336);
      ctx.fillText('😱 Most Stolen Gift: ' + (mostStolen ? mostStolen.name + ' (×' + mostStolen.stealCount + ')' : '—'), 600, 392);
      ctx.fillStyle = '#b9c0d8';
      ctx.font = '400 26px Inter, sans-serif';
      var haul = (state.gifts || []).map(function (g) {
        var o = playerById(g.ownerId);
        return (o ? o.nickname : '—') + ': ' + (g.name || 'gift');
      }).join('  ·  ');
      ctx.fillText(haul.length > 110 ? haul.slice(0, 110) + '…' : haul, 600, 470);
      ctx.fillStyle = '#e8c26a';
      ctx.font = '600 26px Inter, sans-serif';
      ctx.fillText('Unwrap. Steal. No mercy.  ·  Built with Netlify Server', 600, 560);
      if (cv.toBlob) {
        cv.toBlob(function (blob) {
          if (!blob) { toast('Could not make the image.'); return; }
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url; a.download = 'steal-this-gift-results.png';
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
          toast('📸 Results card downloaded — share it anywhere!');
        }, 'image/png');
      }
    } catch (e) {
      toast('Could not make the results card. Sorry!');
    }
  }

  // ------------------------------------------------------------------- init
  function init() {
    var muteBtn = $('#muteBtn');
    var musicBtn = $('#musicBtn');
    if (muteBtn) {
      muteBtn.textContent = muted ? '🔕' : '🔔';
      muteBtn.classList.toggle('off', muted);
      muteBtn.addEventListener('click', function () { ensureAudio(); setMuted(!muted); });
    }
    if (musicBtn) {
      musicBtn.classList.toggle('off', !musicOn);
      musicBtn.addEventListener('click', function () { setMusic(!musicOn); toast(musicOn ? '🎵 Christmas music on — quiet and jolly.' : '🎵 Music off.'); });
    }
    initSnow();
    route();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
