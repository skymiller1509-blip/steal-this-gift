// Render checks (Prompt 6): jsdom-load public/index.html + app.js at 375px
// and desktop widths and confirm each view renders with zero JS errors.
// Usage: node test/render.mjs
// NOTE: jsdom has no layout engine, so overlaps/tap-target sizes cannot be
// verified here — this checks DOM rendering, wiring and console errors only.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from '/tmp/jsdom-test/node_modules/jsdom/lib/api.js';
import { startServer } from './server.mjs';

const { base, close } = await startServer();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = await readFile(path.join(root, 'public', 'index.html'), 'utf8');

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, p, body) {
  const res = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
}

// Drive a room to a given phase via the API, return { code, players }.
async function makeRoom(phase, n = 4) {
  const names = ['Maya', 'Leo', 'Priya', 'Sam'].slice(0, n);
  const gifts = [
    { emoji: '❄️', name: 'Haunted snow globe', description: 'It hums at night' },
    { emoji: '🧦', name: 'Face socks', description: 'Feet, but make it awkward' },
    { emoji: '🕯️', name: 'Regret candle', description: 'Burns for 400 hours' },
    { emoji: '🦌', name: 'Car antlers', description: 'Your sedan is now a sleigh' },
  ];
  const c = await api('POST', '/api/rooms', { nickname: names[0] });
  const players = [{ name: names[0], token: c.token, id: c.player.id }];
  for (let i = 1; i < n; i++) {
    const j = await api('POST', `/api/rooms/${c.code}/join`, { nickname: names[i] });
    players.push({ name: names[i], token: j.token, id: j.player.id });
  }
  if (phase === 'lobby') return { code: c.code, players };
  await api('POST', `/api/rooms/${c.code}/start`, { token: players[0].token });
  if (phase === 'gift-drop') {
    await api('POST', `/api/rooms/${c.code}/submit-gift`, { token: players[0].token, ...gifts[0] });
    return { code: c.code, players };
  }
  for (let i = 0; i < n; i++) {
    await api('POST', `/api/rooms/${c.code}/submit-gift`, { token: players[i].token, ...gifts[i] });
  }
  if (phase === 'swap') return { code: c.code, players };
  // finale: unwrap everything, keep at the final steal, vote for the next player
  let s = await api('GET', `/api/rooms/${c.code}?token=${players[0].token}`);
  let guard = 0;
  while (s.status === 'swap' && !s.finalSteal && guard++ < 20) {
    const me = players.find((p) => p.id === s.currentPlayerId);
    const w = s.gifts.find((g) => g.wrapped);
    if (!w) break;
    await api('POST', `/api/rooms/${c.code}/unwrap`, { token: me.token, giftId: w.id });
    s = await api('GET', `/api/rooms/${c.code}?token=${me.token}`);
  }
  const first = players.find((p) => p.id === s.currentPlayerId);
  await api('POST', `/api/rooms/${c.code}/keep`, { token: first.token });
  for (let i = 0; i < n; i++) {
    const target = players[(i + 1) % n];
    await api('POST', `/api/rooms/${c.code}/vote`, { token: players[i].token, playerId: target.id });
  }
  return { code: c.code, players };
}

async function loadView({ hash, token, nick, width, waitFor }) {
  const jsErrors = [];
  const resourceErrors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => {
    const msg = String((e && e.message) || e);
    if (/Could not load (link|script|img)/.test(msg)) resourceErrors.push(msg);
    // jsdom has no canvas implementation; the app guards getContext() with
    // a null check, so this is a jsdom limitation, not an app error.
    else if (/HTMLCanvasElement's getContext/.test(msg)) resourceErrors.push(msg);
    else jsErrors.push(msg);
  });
  const dom = new JSDOM(html, {
    url: base + '/' + hash,
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) {
      // Node fetch needs absolute URLs; the SPA uses relative ones, as in
      // a real browser. Resolve them against the test server (harness only).
      window.fetch = (u, o) => fetch(new URL(u, base), o);
      Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: width === 375 ? 700 : 900, configurable: true });
      if (token) {
        const m = hash.match(/\/([A-Z]{4})$/);
        if (m) {
          window.localStorage.setItem('stg:token:' + m[1], token);
          window.localStorage.setItem('stg:nick:' + m[1], nick || 'Player');
        }
      }
    },
  });
  const { window } = dom;
  // Wait for the view to render (poll + render) or timeout.
  const deadline = Date.now() + 6000;
  let ok = false;
  while (Date.now() < deadline) {
    await sleep(250);
    if (waitFor && waitFor(window.document)) { ok = true; break; }
  }
  const doc = window.document;
  dom.window.close();
  return { doc, jsErrors, resourceErrors, rendered: ok };
}

try {
  // ------------------------------------------------------------ static head
  check('Page title is set', /Steal This Gift/.test(html) && /<title>Steal This Gift — The White Elephant Swap, Online<\/title>/.test(html));
  check('Favicon is a gold gift SVG', /rel="icon"[^>]*href="\/favicon\.svg"/.test(html));
  check('Social share preview (og + twitter) points at og.png', /og:image" content="[^"]*og\.png"/.test(html) && /twitter:image" content="[^"]*og\.png"/.test(html));
  check('Footer credits Netlify Server + #NetlifyUnwrapped', /Built with Netlify Server for #NetlifyUnwrapped/.test(html));

  const lobbyRoom = await makeRoom('lobby');
  const dropRoom = await makeRoom('gift-drop');
  const swapRoom = await makeRoom('swap');
  const finaleRoom = await makeRoom('finale');

  for (const width of [375, 1280]) {
    // Home
    let v = await loadView({
      hash: '#/', width,
      waitFor: (d) => d.querySelector('h1') && d.querySelector('[data-action="start"]'),
    });
    check(`[${width}px] Home renders: headline, Start/Join buttons, 3 how-to steps`, v.rendered &&
      /Steal This Gift/.test(v.doc.querySelector('h1').textContent) &&
      !!v.doc.querySelector('[data-action="join"]') &&
      v.doc.querySelectorAll('.howto .steps li').length === 3,
    v.rendered ? '' : 'view did not render');
    check(`[${width}px] Home: zero JS errors`, v.jsErrors.length === 0, v.jsErrors.join(' | '));

    // Lobby (host, 4 players -> start enabled)
    v = await loadView({
      hash: '#/room/' + lobbyRoom.code, token: lobbyRoom.players[0].token, nick: 'Maya', width,
      waitFor: (d) => d.querySelector('.room-code .code') && d.querySelectorAll('.player-list li').length >= 4,
    });
    const startBtn = v.doc.querySelector('[data-action="start-swap"]');
    check(`[${width}px] Lobby renders: big code, QR, 4 players, host Start enabled`, v.rendered &&
      v.doc.querySelector('.room-code .code').textContent.trim() === lobbyRoom.code &&
      !!v.doc.querySelector('#qrWrap svg') &&
      !!startBtn && !startBtn.disabled,
    v.rendered ? `code=${v.doc.querySelector('.room-code .code')?.textContent}` : 'view did not render');
    check(`[${width}px] Lobby: zero JS errors`, v.jsErrors.length === 0, v.jsErrors.join(' | '));

    // Gift drop (load as a player who has NOT submitted yet, so the form shows)
    v = await loadView({
      hash: '#/room/' + dropRoom.code, token: dropRoom.players[1].token, nick: 'Leo', width,
      waitFor: (d) => d.querySelector('#giftForm'),
    });
    check(`[${width}px] Gift drop renders: form, emoji picker, Surprise me, counter`, v.rendered &&
      v.doc.querySelectorAll('.emoji-pick').length >= 10 &&
      !!v.doc.querySelector('[data-action="surprise"]') &&
      /1 of 4 gifts ready/.test(v.doc.body.textContent),
    v.rendered ? '' : 'view did not render');
    check(`[${width}px] Gift drop: zero JS errors`, v.jsErrors.length === 0, v.jsErrors.join(' | '));

    // Swap
    v = await loadView({
      hash: '#/room/' + swapRoom.code, token: swapRoom.players[0].token, nick: 'Maya', width,
      waitFor: (d) => d.querySelector('.gift-grid') && d.querySelector('.turn-row'),
    });
    check(`[${width}px] Swap renders: turn row, timer ring, gift table, live feed`, v.rendered &&
      !!v.doc.querySelector('#timerNum') &&
      v.doc.querySelectorAll('.gift-grid .gift-card').length === 4 &&
      !!v.doc.querySelector('.feed'),
    v.rendered ? '' : 'view did not render');
    check(`[${width}px] Swap: zero JS errors`, v.jsErrors.length === 0, v.jsErrors.join(' | '));

    // Finale (results computed)
    v = await loadView({
      hash: '#/room/' + finaleRoom.code, token: finaleRoom.players[0].token, nick: 'Maya', width,
      waitFor: (d) => d.querySelector('.champion'),
    });
    check(`[${width}px] Finale renders: champion card, awards, share + play-again`, v.rendered &&
      /Swap Champion/.test(v.doc.body.textContent) &&
      /Most Stolen Gift/.test(v.doc.body.textContent) &&
      !!v.doc.querySelector('[data-action="share-results"]') &&
      !!v.doc.querySelector('[data-action="play-again"]'),
    v.rendered ? '' : 'view did not render');
    check(`[${width}px] Finale: zero JS errors`, v.jsErrors.length === 0, v.jsErrors.join(' | '));

    // TV mode (during swap)
    v = await loadView({
      hash: '#/tv/' + swapRoom.code, width,
      waitFor: (d) => d.querySelector('.tv .room-code .code'),
    });
    check(`[${width}px] TV route #/tv/<CODE> renders large layout`, v.rendered &&
      v.doc.querySelector('.tv .room-code .code').textContent.trim() === swapRoom.code &&
      !!v.doc.querySelector('.tv .gift-grid'),
    v.rendered ? '' : 'view did not render');
    check(`[${width}px] TV: zero JS errors`, v.jsErrors.length === 0, v.jsErrors.join(' | '));
  }
} catch (e) {
  console.error('RENDER CHECK CRASHED:', e);
  results.push({ name: 'render harness completed', ok: false });
}

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
if (passed !== results.length) {
  console.log('FAILED CHECKS:');
  results.filter((r) => !r.ok).forEach((r) => console.log(' - ' + r.name));
}
await close();
process.exit(passed === results.length ? 0 : 1);
