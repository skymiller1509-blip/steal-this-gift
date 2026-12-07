# Steal This Gift

The White Elephant gift swap, online. Unwrap. Steal. No mercy.

Start a swap, share a 4-letter code (or QR) with friends anywhere, everyone brings one funny gift, and then fight over them. A gift locks after 3 steals. The first player gets one final steal. Best haul wins the crown.

Built for Netlify Unwrapped, Week 1 (Gifting or games).

## Play it

Live site: https://steal-this-gift-4dn1.netlify.app/

No accounts. No downloads. 3 to 12 players per room. Rooms last 3 hours.

## How it works

- Frontend: plain HTML, CSS and JavaScript in `public/`. Mobile first, snow, string lights, gold-foil gift-tag buttons.
- Game server: `netlify/server/index.mjs` on Netlify Server. It is the referee: it holds every room, enforces turns, steals, locks, the 30-second timer and votes, so no player can cheat from their browser.
- Room state: Netlify Blobs, one store called `rooms`, one key per room. Every change is an atomic read-modify-write guarded by the Blobs etag, so two players acting at the same moment cannot both win.
- TV mode: open `/tv/[code]` on a laptop or TV for the big-screen view.
- Sounds are made with WebAudio (sleigh bells, paper rip, whoosh, fanfare). There is a mute toggle and an optional quiet Christmas music loop, off by default.

## Run it locally

```bash
npm install
npx netlify dev
```

That needs Netlify CLI 27.17.0 or later. The server also runs in memory mode for tests:

```bash
STG_USE_MEMORY=1 node test/server.mjs
```

## Test it

```bash
node test/simulate-4p.mjs
```

That plays a full 4-player game over HTTP: lobby, gift drop, every swap rule (steal, steal-back rejection, 3-steal lock, timer expiry, final steal), finale votes and play again. `test/render.mjs` checks every screen at 375px and desktop widths.

## The rules

1. Everyone adds one gift: a name, a funny one-line description and an emoji. Gifts stay secret until unwrapped.
2. On your turn, unwrap a wrapped box or steal an opened gift from another player.
3. If your gift is stolen, you go next immediately, but you cannot steal back the gift just taken from you.
4. A gift locks after 3 steals.
5. 30 seconds a turn. Run out and a random box is unwrapped for you.
6. When all boxes are open, the first player gets one final steal or keeps their gift.
7. Everyone votes for the best haul (not their own). Most stolen gift, biggest thief and the Swap Champion are revealed.

## Files

- `public/` — the app (index.html, styles.css, app.js, favicon.svg, og.png, vendor/qrcode.js)
- `netlify/server/index.mjs` — the game server
- `netlify.toml` — publish directory and Node version
- `test/` — the 4-player simulation, render checks and test server
- `SUBMISSION.md` — the Netlify Unwrapped submit-form text and deploy steps
