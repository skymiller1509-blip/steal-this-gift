# Steal This Gift — Netlify Unwrapped submission

## Submit-form values (copy exactly)

**App name:** Steal This Gift

**One-liner:** The White Elephant gift swap, online: unwrap, steal and fight over the worst gifts with friends anywhere.

**Theme:** Gifting or games (Week 1)

**Primitive:** Netlify Server

**How it's used:** Netlify Server is the game's referee. It holds every room's state and enforces turns, steals, locks and votes, so no player can cheat from their browser.

**Live site URL:** https://steal-this-gift.netlify.app/ (update if the real site name differs)

**Netlify team:** (the team name from the Netlify dashboard URL, app.netlify.com/teams/your-team)

**Code repo URL:** https://github.com/skymiller1509-blip/steal-this-gift (update if the repo name differs)

**Description for the showcase:** The White Elephant gift swap, online. Unwrap. Steal. No mercy. 3–12 players, one 4-letter code, no accounts. Netlify Server enforces every rule — turns, steals, the 3-steal lock, the final steal and the vote — and Netlify Blobs holds each room's state.

## Rules summary (what the server enforces)

- 3–12 players per room; rooms expire after 3 hours.
- Each player adds one gift (name max 40, funny line max 80, emoji). Unopened gift contents are never sent to any browser except the player who brought that gift.
- Server shuffles turn order. On your turn, unwrap a wrapped box or steal an opened gift.
- If your gift is stolen, you go next immediately, but you cannot steal back the gift just taken from you.
- A gift locks after 3 steals (gold padlock + LOCKED).
- 30-second turn timer; on timeout the server unwraps a random box for you.
- When all boxes are open, the first player gets one final steal (a swap) or keeps their gift.
- Finale: everyone votes for the best haul (not their own); server counts votes and reveals Most Stolen Gift, Biggest Thief and the Swap Champion.
- Two players acting at the same moment: the server's Blobs etag guard accepts only the valid one; the other gets a friendly "try again".

## Deploy steps (morning of Tue 8 Dec, before 08:59 WAT)

1. Eddie creates the GitHub repo `steal-this-gift` (public) on github.com.
2. Push the project: `git init` (if needed), add all files except `node_modules/`, commit, push to the new repo. Do NOT publish `node_modules`.
3. In Netlify: Add new site → Import an existing project → GitHub → pick `steal-this-gift`. Build settings: publish directory `public`, no build command. (netlify.toml already sets publish and Node 24.)
4. Deploy the site, open the production URL, and play one full round with 3–4 browser tabs (lobby, gift drop, swap rules, finale, play again) before submitting.
5. Submit at https://www.netlify.com/unwrapped/submit with the values above, before **Tue 8 Dec 2026 08:59 WAT**.
6. **No new production deploys after 08:59 WAT until winners are announced (18 Dec).**

## Notes

- The og image and og URLs point at `https://steal-this-gift.netlify.app/og.png`. If the real Netlify site name is different, update the two og URLs in `public/index.html` (og:image, og:url, twitter:image) and redeploy BEFORE submitting — do not deploy after the deadline.
- The server file is `netlify/server/index.mjs` (Netlify Server). Storage is one Netlify Blobs store named `rooms`, one key per room. Locally it runs with `STG_USE_MEMORY=1`.
- Sounds are synthesized with WebAudio (no audio files). Music is off by default.
