// Full 4-player game simulation over HTTP (Prompt 6).
// Usage: node test/simulate-4p.mjs
// Exits 0 if every rule passes, 1 otherwise.
import { startServer } from './server.mjs';

const { base, close } = await startServer();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}

async function api(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch { /* ignore */ }
  return { status: res.status, ...data };
}
const getState = (code, token) =>
  api('GET', `/api/rooms/${code}${token ? `?token=${token}` : ''}`);

const NAMES = ['Maya', 'Leo', 'Priya', 'Sam'];
const GIFTS = [
  { emoji: '❄️', name: 'Haunted snow globe', description: 'It hums at night' },
  { emoji: '🧦', name: "Socks with someone else's face", description: 'You will never look at your feet the same way' },
  { emoji: '🕯️', name: 'Candle that smells like regret', description: 'Burns for 400 hours. So does the shame.' },
  { emoji: '🦌', name: 'Reindeer antlers for your car', description: 'Your sedan is now a sleigh. Legally.' },
];
const byId = (s, id) => s.players.find((p) => p.id === id);
const giftById = (s, id) => s.gifts.find((g) => g.id === id);

let failed = false;
process.on('exit', () => { if (failed) process.exitCode = 1; });

try {
  // ---------------------------------------------------------- validation
  const badCode = await getState('ZZZZ');
  check('Unknown room code -> 404 with friendly error', badCode.status === 404 && /No room/.test(badCode.error || ''), `status=${badCode.status}`);

  const tiny = await api('POST', '/api/rooms', { nickname: 'Solo' });
  check('Create room returns 4-letter code + host token', tiny.status === 201 && /^[A-Z]{4}$/.test(tiny.code || '') && !!tiny.token, `code=${tiny.code}`);
  const tinyCode = tiny.code;
  const tinyState = await getState(tinyCode, tiny.token);
  check('New room starts in lobby with 1 player', tinyState.status === 'lobby' && tinyState.players.length === 1);
  const startTooSoon = await api('POST', `/api/rooms/${tinyCode}/start`, { token: tiny.token });
  check('Host cannot start with < 3 players', startTooSoon.status === 400 && /at least 3/.test(startTooSoon.error || ''), startTooSoon.error);
  const joinTiny = await api('POST', `/api/rooms/${tinyCode}/join`, { nickname: 'Duo' });
  check('Second player can join lobby', joinTiny.status === 201 && !!joinTiny.token);

  // ---------------------------------------------------------- main room
  const created = await api('POST', '/api/rooms', { nickname: NAMES[0] });
  const code = created.code;
  const players = [{ name: NAMES[0], token: created.token, id: created.player.id }];
  for (let i = 1; i < 4; i++) {
    const j = await api('POST', `/api/rooms/${code}/join`, { nickname: NAMES[i] });
    players.push({ name: NAMES[i], token: j.token, id: j.player.id });
  }
  check('4 players join one room', (await getState(code)).players.length === 4, `code=${code}`);

  // Rejoin with the same token (refresh) returns the same player.
  const rejoin = await api('POST', `/api/rooms/${code}/join`, { nickname: NAMES[0], token: players[0].token });
  check('Refresh/rejoin with same token returns same player', rejoin.status === 200 && rejoin.rejoined === true && rejoin.player.id === players[0].id, `status=${rejoin.status}`);
  const rejoinState = await getState(code, players[0].token);
  check('State with token identifies you', rejoinState.you && rejoinState.you.id === players[0].id);

  // Host starts; gift drop begins.
  const start = await api('POST', `/api/rooms/${code}/start`, { token: players[0].token });
  check('Host starts the swap (4 players)', start.status === 200);
  let s = await getState(code, players[0].token);
  check('Status is gift-drop after start', s.status === 'gift-drop');

  // Each player submits a gift; check the counter and privacy.
  for (let i = 0; i < 4; i++) {
    const r = await api('POST', `/api/rooms/${code}/submit-gift`, {
      token: players[i].token, ...GIFTS[i],
    });
    if (r.status !== 200) check(`Gift ${i + 1} submitted`, false, JSON.stringify(r));
    if (i === 0) {
      // Duplicate submission while still in gift-drop must be rejected
      // as "already added" (not by the phase change).
      const dupEarly = await api('POST', `/api/rooms/${code}/submit-gift`, { token: players[0].token, ...GIFTS[0] });
      check('Second gift from same player rejected', dupEarly.status === 400 && /already added/.test(dupEarly.error || ''), dupEarly.error);
    }
  }
  s = await getState(code, players[0].token);
  check('4 of 4 gifts ready, swap begins, order shuffled', s.giftsReady === 4 && s.giftsTotal === 4 && s.status === 'swap' && s.turnOrder.length === 4 && !!s.currentPlayerId && s.turnSecondsLeft <= 30 && s.turnSecondsLeft > 0, `ready=${s.giftsReady}/${s.giftsTotal} status=${s.status} secsLeft=${s.turnSecondsLeft}`);
  // Privacy: another player's wrapped gift contents must not leak.
  const leoView = await getState(code, players[1].token);
  const mayasWrapped = leoView.gifts.find((g) => g.submittedBy === players[0].id);
  check('Wrapped gift contents hidden from other players', mayasWrapped && mayasWrapped.wrapped && !mayasWrapped.name && !mayasWrapped.emoji, JSON.stringify(mayasWrapped));
  const mayaView = await getState(code, players[0].token);
  const ownWrapped = mayaView.gifts.find((g) => g.submittedBy === players[0].id);
  check('You can still see your own wrapped gift', ownWrapped && ownWrapped.wrapped && ownWrapped.name === GIFTS[0].name);

  // Duplicate gift submission rejected (phase has moved on by now).
  const dup = await api('POST', `/api/rooms/${code}/submit-gift`, { token: players[0].token, ...GIFTS[0] });
  check('Gift submission after gift-drop rejected', dup.status === 400, dup.error);

  // ---------------------------------------------------------- turn timer
  // Nobody acts for 31s: the server must auto-unwrap a random box for the
  // current player and advance the turn (its own lazy timer resolution).
  console.log('... waiting 31s for the turn timer to expire (server-side) ...');
  await sleep(31_000);
  s = await getState(code, players[0].token);
  const timedOut = s.feed.some((f) => /ran out of time/.test(f.text));
  const wrappedAfterTimeout = s.gifts.filter((g) => g.wrapped).length;
  check('30s timer expiry auto-unwraps a random box + advances turn', timedOut && wrappedAfterTimeout === 3, `wrapped=${wrappedAfterTimeout} feedHasTimeout=${timedOut}`);

  // ---------------------------------------------------------- the swap
  // Adaptive driver: always steal the first-opened ("target") gift when
  // allowed, else steal any other stealable gift, else unwrap. After every
  // steal, probe the two forbidden moves (steal-back, locked steal).
  const targetId = s.gifts.find((g) => !g.wrapped).id;
  const targetName = giftById(s, targetId).name;
  let targetLockedSeen = false;
  let stealBackRejected = false;
  let lockedStealRejected = false;
  let nonTurnRejected = false;
  let turns = 0;

  const stealable = (st, g, meId) =>
    g.ownerId && g.ownerId !== meId && !g.locked && st.blockedGiftId !== g.id;

  while (s.status === 'swap' && !s.finalSteal && turns < 60) {
    turns++;
    const me = players.find((p) => p.id === s.currentPlayerId);
    if (!me) { check('Current player is a known player', false, s.currentPlayerId); break; }
    const target = giftById(s, targetId);

    // A non-current player trying to act must be rejected.
    const other = players.find((p) => p.id !== me.id);
    const wrongTurn = await api('POST', `/api/rooms/${code}/unwrap`, { token: other.token });
    if (wrongTurn.status === 403) nonTurnRejected = true;

    let action = null;
    if (target && stealable(s, target, me.id)) action = { type: 'steal', giftId: targetId };
    else {
      const otherGift = s.gifts.filter((g) => !g.wrapped).find((g) => stealable(s, g, me.id));
      if (otherGift) action = { type: 'steal', giftId: otherGift.id };
      else {
        const wrapped = s.gifts.filter((g) => g.wrapped);
        if (wrapped.length) action = { type: 'unwrap', giftId: wrapped[0].id };
      }
    }
    if (!action) { check('Driver always finds a legal move', false, JSON.stringify(s).slice(0, 300)); break; }

    const res = await api('POST', `/api/rooms/${code}/${action.type}`, { token: me.token, giftId: action.giftId });
    if (res.status !== 200) {
      check(`Turn ${turns}: ${me.name} ${action.type}s`, false, JSON.stringify(res));
      break;
    }
    s = await getState(code, me.token);

    if (action.type === 'steal') {
      // Victim goes next immediately and cannot steal back the gift.
      // (If the steal just locked the gift, the server correctly reports
      // "locked" first — that is also a valid rejection of the steal-back.)
      const victim = players.find((p) => p.id === s.currentPlayerId);
      const back = await api('POST', `/api/rooms/${code}/steal`, { token: victim.token, giftId: action.giftId });
      if (back.status === 400 && /can't steal back/.test(back.error || '')) stealBackRejected = true;
      else if (back.status === 400 && /locked/.test(back.error || '')) { /* locked gift: also rejected, correctly */ }
      else check('Steal-back rejected with friendly error', false, `status=${back.status} ${back.error}`);
      // If this steal locked the gift, the victim's locked-steal probe:
      const g = giftById(s, action.giftId);
      if (g && g.locked) {
        targetLockedSeen = true;
        const lockedTry = await api('POST', `/api/rooms/${code}/steal`, { token: victim.token, giftId: action.giftId });
        if (lockedTry.status === 400 && /locked/.test(lockedTry.error || '')) lockedStealRejected = true;
        else check('Locked gift steal rejected', false, `status=${lockedTry.status} ${lockedTry.error}`);
      }
      s = await getState(code, me.token);
    }
  }
  check('Non-current player action rejected (403)', nonTurnRejected);
  check('Steal-back rejected with friendly error', stealBackRejected);
  const lockedGift = s.gifts.find((g) => g.id === targetId);
  check('A gift reached 3 steals and LOCKED', targetLockedSeen && lockedGift && lockedGift.locked && lockedGift.stealCount === 3, `stealCount=${lockedGift && lockedGift.stealCount} locked=${lockedGift && lockedGift.locked}`);
  check('Swap ended with all boxes open -> final steal phase', s.status === 'swap' && s.finalSteal === true && s.gifts.every((g) => !g.wrapped), `finalSteal=${s.finalSteal} wrapped=${s.gifts.filter((g) => g.wrapped).length}`);

  // ---------------------------------------------------------- final steal
  const firstId = s.currentPlayerId;
  const first = players.find((p) => p.id === firstId);
  const firstGift = s.gifts.find((g) => g.ownerId === firstId);
  check('Final steal goes to the first player in turn order', firstId === s.turnOrder[0].id, `current=${byId(s, firstId).nickname} order0=${s.turnOrder[0].nickname}`);
  // Final-stealing the locked gift must fail. (If the first player happens
  // to own the locked gift, the server correctly reports "already own"
  // first; the locked-specific check is covered by the swap-phase probe
  // above and by the identical `gift.locked` guard in finalSteal.)
  const lockedFinal = await api('POST', `/api/rooms/${code}/final-steal`, { token: first.token, giftId: targetId });
  check('Final steal of a LOCKED gift rejected', lockedFinal.status === 400 && (/locked/.test(lockedFinal.error || '') || /already own/.test(lockedFinal.error || '')), lockedFinal.error);
  // Keep instead.
  const keep = await api('POST', `/api/rooms/${code}/keep`, { token: first.token });
  s = await getState(code, first.token);
  check('First player keeps -> finale', keep.status === 200 && s.status === 'finale', `status=${s.status}`);

  // ---------------------------------------------------------- finale votes
  const selfVote = await api('POST', `/api/rooms/${code}/vote`, { token: players[0].token, playerId: players[0].id });
  check('Cannot vote for yourself', selfVote.status === 400 && /not your own/.test(selfVote.error || ''), selfVote.error);
  const voteOrder = [1, 2, 3, 0]; // each votes for the next player in the list
  for (let i = 0; i < 4; i++) {
    const voter = players[i];
    const targetPlayer = players[voteOrder[i]];
    const v = await api('POST', `/api/rooms/${code}/vote`, { token: voter.token, playerId: targetPlayer.id });
    if (v.status !== 200) check(`Vote ${i + 1} accepted`, false, JSON.stringify(v));
  }
  const doubleVote = await api('POST', `/api/rooms/${code}/vote`, { token: players[0].token, playerId: players[2].id });
  check('Cannot vote twice', doubleVote.status === 400 && /already voted/.test(doubleVote.error || ''), doubleVote.error);
  s = await getState(code, players[0].token);
  const tallySum = s.results ? Object.values(s.results.tally).reduce((a, b) => a + b, 0) : 0;
  check('All 4 votes counted, champion revealed', !!s.results && tallySum === 4 && !!s.results.championId, `tally=${JSON.stringify(s.results && s.results.tally)}`);
  const maxStealCount = Math.max(...s.gifts.map((g) => g.stealCount));
  const mostStolen = s.gifts.find((g) => g.id === (s.results && s.results.mostStolenGiftId));
  check('Most Stolen Gift has the highest steal count (3)', !!s.results && !!mostStolen && mostStolen.stealCount === maxStealCount && maxStealCount === 3, `mostStolenSteals=${mostStolen && mostStolen.stealCount} max=${maxStealCount} target=${targetId}`);
  const maxSteals = Math.max(...Object.values(s.stealsBy || {}));
  check('Biggest Thief has the most steals', s.results && (s.stealsBy[s.results.biggestThiefId] || 0) === maxSteals && maxSteals >= 2, `biggestThief steals=${s.stealsBy && s.stealsBy[s.results.biggestThiefId]} max=${maxSteals}`);

  // ---------------------------------------------------------- play again
  const again = await api('POST', `/api/rooms/${code}/play-again`, { token: players[0].token });
  s = await getState(code, players[0].token);
  check('Play again: round 2, gift-drop, same 4 players, fresh gifts', again.status === 200 && s.round === 2 && s.status === 'gift-drop' && s.gifts.length === 0 && s.players.filter((p) => !p.left).length === 4, `round=${s.round} status=${s.status}`);
  const againNonHost = await api('POST', `/api/rooms/${code}/play-again`, { token: players[1].token });
  check('Only the host can play again', againNonHost.status === 403, againNonHost.error);

  // Round 2: quick no-steal game to test a successful final steal + the
  // concurrent-action guard.
  for (let i = 0; i < 4; i++) {
    await api('POST', `/api/rooms/${code}/submit-gift`, { token: players[i].token, ...GIFTS[(i + 1) % 4] });
  }
  s = await getState(code, players[0].token);
  check('Round 2 swap begins', s.status === 'swap' && s.giftsReady === 4);

  // Two simultaneous unwraps of the SAME box by the current player: exactly
  // one must succeed, the other gets a friendly rejection (either "already
  // open" if it re-reads before the turn moved, or "not your turn" if the
  // winner's unwrap already advanced the turn). Room stays valid.
  const cur = players.find((p) => p.id === s.currentPlayerId);
  const box = s.gifts.find((g) => g.wrapped);
  const [r1, r2] = await Promise.all([
    api('POST', `/api/rooms/${code}/unwrap`, { token: cur.token, giftId: box.id }),
    api('POST', `/api/rooms/${code}/unwrap`, { token: cur.token, giftId: box.id }),
  ]);
  const statuses = [r1.status, r2.status].sort();
  const loser = r1.status === 400 || r1.status === 403 ? r1 : r2;
  check('Concurrent same-box unwraps: one wins, one friendly rejection', statuses[0] === 200 && (statuses[1] === 400 || statuses[1] === 403), `statuses=${r1.status},${r2.status} loser=${loser.error}`);
  s = await getState(code, cur.token);
  const boxAfter = giftById(s, box.id);
  check('Room consistent after race: box owned once, wrapped count -1', boxAfter && !boxAfter.wrapped && boxAfter.ownerId === cur.id && s.gifts.filter((g) => g.wrapped).length === 3, `owner=${boxAfter && boxAfter.ownerId} wrapped=${s.gifts.filter((g) => g.wrapped).length}`);

  // Finish round 2 with plain unwraps.
  let guard = 0;
  while (s.status === 'swap' && !s.finalSteal && guard++ < 20) {
    const me = players.find((p) => p.id === s.currentPlayerId);
    const w = s.gifts.find((g) => g.wrapped);
    if (!w) break;
    const r = await api('POST', `/api/rooms/${code}/unwrap`, { token: me.token, giftId: w.id });
    if (r.status !== 200) { check('Round 2 unwrap', false, JSON.stringify(r)); break; }
    s = await getState(code, me.token);
  }
  check('Round 2 reaches final steal', s.finalSteal === true, `finalSteal=${s.finalSteal}`);
  // Successful final steal: first player takes someone else's gift; the two
  // gifts swap so everyone still holds exactly one.
  const f1 = players.find((p) => p.id === s.currentPlayerId);
  const f1GiftBefore = s.gifts.find((g) => g.ownerId === f1.id);
  const victimGift = s.gifts.find((g) => g.ownerId && g.ownerId !== f1.id && !g.locked);
  const victimBefore = players.find((p) => p.id === victimGift.ownerId);
  const fs = await api('POST', `/api/rooms/${code}/final-steal`, { token: f1.token, giftId: victimGift.id });
  s = await getState(code, f1.token);
  const f1GiftAfter = s.gifts.find((g) => g.ownerId === f1.id);
  const victimGiftAfter = s.gifts.find((g) => g.id === victimGift.id);
  const victimNowHolds = s.gifts.find((g) => g.ownerId === victimBefore.id);
  check('Final steal swaps the two gifts, everyone still holds one', fs.status === 200 && f1GiftAfter.id === victimGift.id && victimGiftAfter.ownerId === f1.id && victimNowHolds.id === f1GiftBefore.id && s.gifts.filter((g) => g.ownerId).length === 4 && s.status === 'finale', `status=${s.status} f1NowHolds=${f1GiftAfter && f1GiftAfter.name} victimNowHolds=${victimNowHolds && victimNowHolds.name}`);
  // Round 2 votes (quick, all vote for player 0 except player 0 votes for 1).
  for (let i = 0; i < 4; i++) {
    const targetPlayer = players[i].id === players[0].id ? players[1] : players[0];
    await api('POST', `/api/rooms/${code}/vote`, { token: players[i].token, playerId: targetPlayer.id });
  }
  s = await getState(code, players[0].token);
  check('Round 2 results computed', !!s.results && !!s.results.championId, JSON.stringify(s.results));

  // ---------------------------------------------------------- leave tests
  const lc = await api('POST', '/api/rooms', { nickname: 'Host2' });
  const lcode = lc.code;
  const lp = [{ name: 'Host2', token: lc.token, id: lc.player.id }];
  for (const n of ['A', 'B', 'C']) {
    const j = await api('POST', `/api/rooms/${lcode}/join`, { nickname: n });
    lp.push({ name: n, token: j.token, id: j.player.id });
  }
  await api('POST', `/api/rooms/${lcode}/start`, { token: lp[0].token });
  for (let i = 0; i < 4; i++) {
    await api('POST', `/api/rooms/${lcode}/submit-gift`, { token: lp[i].token, emoji: '🎁', name: `Gift ${i}`, description: 'test gift' });
  }
  let ls = await getState(lcode, lp[0].token);
  check('Leave-test room in swap with 4 players', ls.status === 'swap' && ls.players.length === 4);
  // The current player leaves: their gift leaves with them, turn advances.
  const leavingCurrent = lp.find((p) => p.id === ls.currentPlayerId);
  const leaveCur = await api('POST', `/api/rooms/${lcode}/leave`, { token: leavingCurrent.token });
  ls = await getState(lcode, lp[0].token);
  const leftPlayer = ls.players.find((p) => p.id === leavingCurrent.id);
  const activeAfter = ls.players.filter((p) => !p.left);
  const giftsAfter = ls.gifts.length;
  check('Current player leaving mid-swap: turn advances, gift leaves with them', leaveCur.status === 200 && leftPlayer.left === true && ls.currentPlayerId !== leavingCurrent.id && activeAfter.length === 3 && giftsAfter === 3 && ls.status === 'swap', `current=${byId(ls, ls.currentPlayerId).nickname} active=${activeAfter.length} gifts=${giftsAfter}`);
  check('Gifts in play == active players after leave', ls.gifts.filter((g) => g.ownerId).length + ls.gifts.filter((g) => g.wrapped).length === activeAfter.length);
  // A leaver cannot rejoin mid-swap.
  const rejoinSwap = await api('POST', `/api/rooms/${lcode}/join`, { nickname: leavingCurrent.name, token: leavingCurrent.token });
  check('Leaver cannot rejoin mid-swap (403)', rejoinSwap.status === 403, rejoinSwap.error);
  // A non-current player leaves: game continues.
  const leavingOther = lp.find((p) => p.id !== ls.currentPlayerId && p.id !== leavingCurrent.id);
  await api('POST', `/api/rooms/${lcode}/leave`, { token: leavingOther.token });
  ls = await getState(lcode, lp[0].token);
  check('Non-current player leaving mid-swap: game continues with 2 players', ls.status === 'swap' && ls.players.filter((p) => !p.left).length === 2 && ls.gifts.length === 2, `active=${ls.players.filter((p) => !p.left).length} gifts=${ls.gifts.length}`);

  // Lobby leave + rejoin: allowed again.
  const lc2 = await api('POST', '/api/rooms', { nickname: 'LobbyHost' });
  const j2 = await api('POST', `/api/rooms/${lc2.code}/join`, { nickname: 'LobbyGuest' });
  await api('POST', `/api/rooms/${lc2.code}/leave`, { token: j2.token });
  const rj2 = await api('POST', `/api/rooms/${lc2.code}/join`, { nickname: 'LobbyGuest', token: j2.token });
  check('Leaver can rejoin from the lobby', rj2.status === 200 && rj2.rejoined === true && rj2.player.id === j2.player.id, `status=${rj2.status}`);
} catch (e) {
  console.error('SIMULATION CRASHED:', e);
  failed = true;
}

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
if (passed !== results.length) { failed = true; console.log('FAILED CHECKS:'); results.filter((r) => !r.ok).forEach((r) => console.log(' - ' + r.name)); }
await close();
process.exit(failed ? 1 : 0);
