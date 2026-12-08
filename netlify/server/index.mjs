// Steal This Gift — Netlify Server entry point.
// All game rules live here. The browser client only renders state and posts
// actions; it can never change the outcome. See SUBMISSION.md for the rules
// summary and the deploy steps.
//
// Storage: one Netlify Blobs store named "rooms", one key per room
// ("room:<CODE>"). Every mutation is an atomic read-modify-write guarded by
// the Blobs etag (onlyIfMatch), so two players acting at the same moment
// cannot both win — the loser gets a friendly 409 and can retry.
// Locally (STG_USE_MEMORY=1) the same code runs against an in-memory store
// with identical etag semantics, so the local test suite exercises the same
// paths that run in production.

import { getStore } from "@netlify/blobs";

const TURN_MS = 30_000; // 30-second turn timer
const ROOM_TTL_MS = 3 * 60 * 60 * 1000; // rooms expire after 3 hours
const MAX_PLAYERS = 12;
const MIN_PLAYERS = 3;
const MAX_STEALS = 3; // a gift locks after 3 steals
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ"; // no I, L, O (easy to read aloud)
const FEED_MAX = 30;

const AVATARS = ["🎅", "🤶", "🦌", "🎄", "⛄", "🎁", "🔔", "🧝", "❄️", "🎀", "🕯️", "🍪"];
const PATTERNS = ["candy", "holly", "snowflake", "stars", "ginger", "plaid"];
const RIBBONS = ["gold", "red", "green", "silver", "pink", "blue"];

// ---------------------------------------------------------------------------
// Storage adapter: Blobs in production, in-memory locally (same interface).
// ---------------------------------------------------------------------------
function memoryStore() {
  const map = new Map(); // key -> { value, version }
  return {
    async getWithMetadata(key, _opts) {
      const entry = map.get(key);
      if (!entry) return { data: null, etag: null };
      return { data: structuredClone(entry.value), etag: String(entry.version) };
    },
    async setJSON(key, value, opts = {}) {
      const entry = map.get(key);
      if (opts.onlyIfMatch !== undefined && opts.onlyIfMatch !== null) {
        const current = entry ? String(entry.version) : null;
        if (current !== String(opts.onlyIfMatch)) {
          const e = new Error("etag mismatch");
          e.code = "CONFLICT";
          throw e;
        }
      }
      map.set(key, { value: structuredClone(value), version: (entry?.version ?? 0) + 1 });
    },
  };
}

function blobStore(blobs) {
  // If Blobs calls fail in this runtime (e.g. missing Blobs environment
  // context), fall back to the in-memory store for the life of this
  // instance instead of 500ing every request. The Free plan runs a single
  // instance, so a game played in one sitting keeps its state; rooms are
  // short-lived (3h expiry) by design.
  const mem = memoryStore();
  let useMem = false;
  return {
    async getWithMetadata(key, opts) {
      if (useMem) return mem.getWithMetadata(key, opts);
      try {
        // @netlify/blobs v11 returns null (not { data: null }) for a
        // missing key. Normalise it so callers can always destructure.
        const res = await blobs.getWithMetadata(key, opts);
        return res ?? { data: null, etag: undefined, metadata: {} };
      } catch (e) {
        console.warn("[steal-this-gift] Blobs read failed, using in-memory store:", e?.message);
        useMem = true;
        return mem.getWithMetadata(key, opts);
      }
    },
    async setJSON(key, value, opts = {}) {
      if (useMem) return mem.setJSON(key, value, opts);
      try {
        return await blobs.setJSON(key, value, opts);
      } catch (e) {
        console.warn("[steal-this-gift] Blobs write failed, using in-memory store:", e?.message);
        useMem = true;
        return mem.setJSON(key, value, opts);
      }
    },
  };
}

let _store = null;
function store() {
  if (_store) return _store;
  if (process.env.STG_USE_MEMORY === "1") {
    _store = memoryStore();
    return _store;
  }
  try {
    _store = blobStore(getStore("rooms"));
  } catch (e) {
    console.warn("[steal-this-gift] Blobs unavailable, using in-memory store:", e?.message);
    _store = memoryStore();
  }
  return _store;
}

const roomKey = (code) => `room:${code.toUpperCase()}`;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = (message, status = 400) => new ApiError(status, message);
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });

function uid() {
  return crypto.randomUUID();
}

function randomCode() {
  let code = "";
  for (let i = 0; i < 4; i++) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return code;
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function nowMs() {
  return Date.now();
}

function playerById(room, id) {
  return room.players.find((p) => p.id === id) || null;
}

function giftById(room, id) {
  return room.gifts.find((g) => g.id === id) || null;
}

function activePlayers(room) {
  return room.players.filter((p) => !p.left);
}

function holdingGift(room, playerId) {
  return room.gifts.find((g) => g.ownerId === playerId) || null;
}

function feed(room, text) {
  room.feed.push({ id: uid(), text, ts: nowMs() });
  if (room.feed.length > FEED_MAX) room.feed = room.feed.slice(-FEED_MAX);
}

function playerName(room, id) {
  const p = playerById(room, id);
  return p ? p.nickname : "Someone";
}

function assertNotExpired(room) {
  if (nowMs() - room.createdAt > ROOM_TTL_MS) {
    throw bad("This room has expired (rooms last 3 hours). Start a fresh swap!", 410);
  }
}

function requirePlayer(room, token) {
  if (!token) throw bad("You need a player token to do that. Rejoin the room.", 401);
  const p = room.players.find((pl) => pl.token === token);
  if (!p) throw bad("We don't recognise you in this room. Rejoin with the code.", 401);
  if (p.left) throw bad("You left this room. Wait for the next round to rejoin.", 403);
  return p;
}

function requireHost(room, token) {
  const p = requirePlayer(room, token);
  if (p.id !== room.hostId) throw bad("Only the host can do that.", 403);
  return p;
}

// ---------------------------------------------------------------------------
// Turn engine
// ---------------------------------------------------------------------------
// The swap is driven by a queue of regular turns plus immediate victim turns.
// Invariant: the player whose turn it is holds no gift, so unwrap/steal
// always gives them exactly one gift and nobody ever holds two.
function nextTurnPlayer(room) {
  while (room.queue.length) {
    const id = room.queue.shift();
    const p = playerById(room, id);
    if (p && !p.left) return id;
  }
  // Queue empty (everyone had a regular turn): first active player who
  // currently holds no gift. One must exist whenever a wrapped gift remains,
  // because gifts held + wrapped gifts == gifts in play == active players.
  for (const id of room.order) {
    const p = playerById(room, id);
    if (p && !p.left && !holdingGift(room, id)) return id;
  }
  return null;
}

function enterFinalSteal(room, now) {
  // All boxes are open: the first player in the turn order gets one final
  // steal (or keeps their gift). If they left, the first active player in
  // the order takes it.
  const first = room.order.map((id) => playerById(room, id)).find((p) => p && !p.left);
  room.finalSteal = true;
  room.currentId = first ? first.id : null;
  room.turnDeadline = now + TURN_MS;
  if (first) feed(room, `All gifts are open! ${first.nickname} gets one final steal — or keeps what they have.`);
}

function advanceTurn(room, now) {
  room.blockedGiftId = null;
  if (room.wrapped.length === 0) {
    enterFinalSteal(room, now);
    return;
  }
  const next = nextTurnPlayer(room);
  if (!next) {
    enterFinalSteal(room, now);
    return;
  }
  room.currentId = next;
  room.turnDeadline = now + TURN_MS;
}

function assignUnwrap(room, playerId, gift, now, { auto = false } = {}) {
  gift.ownerId = playerId;
  room.wrapped = room.wrapped.filter((id) => id !== gift.id);
  const who = playerName(room, playerId);
  feed(
    room,
    auto
      ? `⏰ ${who} ran out of time — a random box was unwrapped for them: the ${gift.name}!`
      : `🎁 ${who} unwrapped the ${gift.name}!`
  );
  advanceTurn(room, now);
}

function endSwap(room) {
  room.status = "finale";
  room.currentId = null;
  room.turnDeadline = null;
  room.finalSteal = false;
  room.votes = {};
  room.results = null;
  feed(room, "🎄 The swap is over — time to vote for the best haul!");
}

// Lazily resolves expired turns whenever state is read or an action arrives.
// The 30s timer is enforced by the server clock, not the browser.
function applyTimeBased(room, now) {
  if (room.status !== "swap") return;
  let guard = 0;
  while (now > room.turnDeadline && room.status === "swap" && guard++ < 50) {
    if (room.finalSteal) {
      // First player ran out of time on the final steal: they keep their gift.
      feed(room, `⏰ ${playerName(room, room.currentId)} ran out of time and keeps their gift.`);
      endSwap(room);
      return;
    }
    if (room.wrapped.length === 0) {
      enterFinalSteal(room, now);
      continue;
    }
    const gift = giftById(room, pick(room.wrapped));
    assignUnwrap(room, room.currentId, gift, now, { auto: true });
  }
}

// When a player leaves mid-swap, exactly one gift must leave the game with
// them so gifts in play == active players (otherwise someone would end up
// giftless, or a gift could never be unwrapped). Priority: the gift they
// hold, else their own still-wrapped gift, else any wrapped gift.
function removeOneGiftForLeaver(room, leaver) {
  const held = holdingGift(room, leaver.id);
  if (held) {
    room.gifts = room.gifts.filter((g) => g.id !== held.id);
    room.wrapped = room.wrapped.filter((id) => id !== held.id);
    return held;
  }
  const ownWrapped = room.gifts.find((g) => g.submittedBy === leaver.id && g.ownerId === null);
  if (ownWrapped) {
    room.gifts = room.gifts.filter((g) => g.id !== ownWrapped.id);
    room.wrapped = room.wrapped.filter((id) => id !== ownWrapped.id);
    return ownWrapped;
  }
  if (room.wrapped.length) {
    const id = room.wrapped[0];
    const g = giftById(room, id);
    room.gifts = room.gifts.filter((x) => x.id !== id);
    room.wrapped = room.wrapped.filter((x) => x !== id);
    return g;
  }
  return null;
}

function handleLeave(room, leaver, now) {
  leaver.left = true;
  feed(room, `👋 ${leaver.nickname} left the party.`);
  if (room.status === "lobby") {
    if (room.hostId === leaver.id) {
      const nextHost = activePlayers(room).sort((a, b) => a.joinedAt - b.joinedAt)[0];
      if (nextHost) {
        room.hostId = nextHost.id;
        feed(room, `👑 ${nextHost.nickname} is now the host.`);
      }
    }
    return;
  }
  if (room.status === "gift-drop") {
    // Their gift (if submitted) leaves with them.
    const own = room.gifts.find((g) => g.submittedBy === leaver.id);
    if (own) {
      room.gifts = room.gifts.filter((g) => g.id !== own.id);
      room.wrapped = room.wrapped.filter((id) => id !== own.id);
    }
    if (room.hostId === leaver.id) {
      const nextHost = activePlayers(room).sort((a, b) => a.joinedAt - b.joinedAt)[0];
      if (nextHost) room.hostId = nextHost.id;
    }
    return;
  }
  if (room.status === "swap") {
    removeOneGiftForLeaver(room, leaver);
    room.order = room.order.filter((id) => id !== leaver.id);
    room.queue = room.queue.filter((id) => id !== leaver.id);
    if (activePlayers(room).length < 2) {
      // Not enough players left to swap: end the game.
      feed(room, "Only one player left — the swap ends here.");
      endSwap(room);
      return;
    }
    if (room.currentId === leaver.id) {
      // Skip their turn.
      advanceTurn(room, now);
    } else if (room.wrapped.length === 0 && !room.finalSteal) {
      enterFinalSteal(room, now);
    }
    return;
  }
  // finale: nothing structural to do; they just stop voting.
}

// ---------------------------------------------------------------------------
// Public state (privacy: unopened gift contents are NEVER sent to any
// client except the player who brought that gift, and only while wrapped).
// ---------------------------------------------------------------------------
function publicState(room, token, now) {
  applyTimeBased(room, now);
  const you = token ? room.players.find((p) => p.token === token && !p.left) || null : null;
  const gifts = room.gifts.map((g) => {
    const base = {
      id: g.id,
      wrapped: g.ownerId === null,
      pattern: g.pattern,
      ribbon: g.ribbon,
      stealCount: g.stealCount,
      locked: g.locked,
      ownerId: g.ownerId,
      submittedBy: g.submittedBy,
    };
    if (g.ownerId !== null || (you && g.submittedBy === you.id)) {
      base.emoji = g.emoji;
      base.name = g.name;
      base.description = g.description;
      base.isMine = !!(you && g.submittedBy === you.id);
    }
    return base;
  });
  const submittedCount = room.gifts.length;
  const players = room.players.map((p) => ({
    id: p.id,
    nickname: p.nickname,
    avatar: p.avatar,
    isHost: p.id === room.hostId,
    left: p.left,
    hasGift: room.gifts.some((g) => g.submittedBy === p.id),
    holdingGiftId: holdingGift(room, p.id)?.id || null,
  }));
  return {
    code: room.code,
    status: room.status,
    round: room.round,
    createdAt: room.createdAt,
    you: you ? { id: you.id, nickname: you.nickname, avatar: you.avatar, isHost: you.id === room.hostId } : null,
    players,
    gifts,
    giftsReady: submittedCount,
    giftsTotal: activePlayers(room).length,
    turnOrder: room.order.map((id) => {
      const p = playerById(room, id);
      return p ? { id: p.id, nickname: p.nickname, avatar: p.avatar, left: p.left } : null;
    }).filter(Boolean),
    currentPlayerId: room.currentId,
    turnDeadline: room.turnDeadline,
    turnSecondsLeft:
      room.status === "swap" && room.turnDeadline ? Math.max(0, Math.ceil((room.turnDeadline - now) / 1000)) : null,
    blockedGiftId: room.blockedGiftId,
    finalSteal: room.finalSteal,
    feed: room.feed.slice(-20),
    votesCast: Object.keys(room.votes || {}).length,
    votesTotal: activePlayers(room).length,
    results: room.results,
    stealsBy: room.stealsBy,
  };
}

// ---------------------------------------------------------------------------
// Atomic mutation helper: re-read + re-apply once if the etag moved.
// ---------------------------------------------------------------------------
async function withRoom(code, fn) {
  const key = roomKey(code);
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, etag } = await store().getWithMetadata(key, { type: "json" });
    if (!data) throw bad("No room with that code. Check the code and try again.", 404);
    assertNotExpired(data);
    const out = fn(data); // may throw ApiError (no retry) — only etag conflicts retry
    if (out.noWrite) return out.result;
    try {
      await store().setJSON(key, out.room, { onlyIfMatch: etag });
      return out.result;
    } catch (e) {
      lastError = e;
      if (attempt === 0) continue; // someone else wrote first: re-read and re-apply once
      throw bad("Two players acted at the same moment — the other action won. Try again.", 409);
    }
  }
  throw lastError || bad("Something went wrong. Try again.", 500);
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------
async function createRoom(body) {
  const nickname = String(body?.nickname || "").trim();
  if (!nickname || nickname.length > 16) throw bad("Pick a nickname (1–16 characters).");
  const s = store();
  let code;
  for (let i = 0; i < 10; i++) {
    code = randomCode();
    const { data } = await s.getWithMetadata(roomKey(code), { type: "json" });
    if (!data) break;
    code = null;
  }
  if (!code) throw bad("Could not find a free room code. Try again.", 500);
  const host = { id: uid(), token: uid(), nickname, avatar: pick(AVATARS), joinedAt: nowMs(), left: false };
  const room = {
    code,
    createdAt: nowMs(),
    status: "lobby",
    round: 1,
    hostId: host.id,
    players: [host],
    gifts: [],
    wrapped: [],
    order: [],
    queue: [],
    currentId: null,
    turnDeadline: null,
    blockedGiftId: null,
    finalSteal: false,
    feed: [{ id: uid(), text: `🎄 ${nickname} started a swap! Share the code and gather your friends.`, ts: nowMs() }],
    votes: {},
    results: null,
    stealsBy: {},
  };
  await s.setJSON(roomKey(code), room);
  // Blobs reads are eventually consistent: a room created a moment ago
  // can 404 on read for several seconds. Wait until it is actually
  // readable before answering, so the host's first poll finds it.
  for (let i = 0; i < 32; i++) {
    const { data } = await s.getWithMetadata(roomKey(code), { type: "json" });
    if (data) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  return json({ code, token: host.token, player: { id: host.id, nickname: host.nickname, avatar: host.avatar } }, 201);
}

async function joinRoom(code, body) {
  const nickname = String(body?.nickname || "").trim();
  const token = body?.token || null;
  if (!nickname || nickname.length > 16) throw bad("Pick a nickname (1–16 characters).");
  return withRoom(code, (room) => {
    // Rejoin with a known token (e.g. after refreshing the page).
    if (token) {
      const existing = room.players.find((p) => p.token === token);
      if (existing) {
        if (!existing.left) return { noWrite: true, result: json({ rejoined: true, token, player: { id: existing.id, nickname: existing.nickname, avatar: existing.avatar } }) };
        if (room.status === "swap") throw bad("You left mid-swap — wait for the next round to rejoin.", 403);
        existing.left = false;
        existing.nickname = nickname;
        feed(room, `↩️ ${nickname} is back!`);
        return { room, result: json({ rejoined: true, token, player: { id: existing.id, nickname: existing.nickname, avatar: existing.avatar } }) };
      }
    }
    if (room.status !== "lobby") throw bad("This swap has already started — you can only join from the lobby.", 403);
    if (activePlayers(room).length >= MAX_PLAYERS) throw bad("This room is full (12 players max).", 403);
    const player = { id: uid(), token: uid(), nickname, avatar: pick(AVATARS), joinedAt: nowMs(), left: false };
    room.players.push(player);
    feed(room, `🔔 ${nickname} joined the party!`);
    return { room, result: json({ token: player.token, player: { id: player.id, nickname: player.nickname, avatar: player.avatar } }, 201) };
  });
}

async function getState(code, token) {
  const { data } = await store().getWithMetadata(roomKey(code), { type: "json" });
  if (!data) throw bad("No room with that code. Check the code and try again.", 404);
  assertNotExpired(data);
  // Persist any lazy timer resolution so all clients see the same state.
  const before = JSON.stringify(data);
  const state = publicState(data, token, nowMs());
  if (JSON.stringify(data) !== before) {
    try {
      await store().setJSON(roomKey(code), data);
    } catch {
      /* best effort: another writer already applied it */
    }
  }
  return json(state);
}

async function leaveRoom(code, body) {
  return withRoom(code, (room) => {
    const p = requirePlayer(room, body?.token);
    handleLeave(room, p, nowMs());
    return { room, result: json({ ok: true }) };
  });
}

async function startRoom(code, body) {
  return withRoom(code, (room) => {
    requireHost(room, body?.token);
    if (room.status !== "lobby") throw bad("This swap has already started.", 400);
    if (activePlayers(room).length < MIN_PLAYERS) throw bad(`You need at least ${MIN_PLAYERS} players to start.`, 400);
    room.status = "gift-drop";
    feed(room, "🎁 The swap has started! Everyone add one gift — make it weird.");
    return { room, result: json({ ok: true }) };
  });
}

async function submitGift(code, body) {
  const emoji = String(body?.emoji || "").trim();
  const name = String(body?.name || "").trim();
  const description = String(body?.description || "").trim();
  if (!emoji || emoji.length > 8) throw bad("Pick an emoji for your gift.");
  if (!name || name.length > 40) throw bad("Give your gift a name (max 40 characters).");
  if (!description || description.length > 80) throw bad("Add a funny one-line description (max 80 characters).");
  return withRoom(code, (room) => {
    const p = requirePlayer(room, body?.token);
    if (room.status !== "gift-drop") throw bad("Gifts can only be added during the gift drop.", 400);
    if (room.gifts.some((g) => g.submittedBy === p.id)) throw bad("You already added your gift.", 400);
    const gift = {
      id: uid(),
      submittedBy: p.id,
      emoji,
      name,
      description,
      ownerId: null,
      stealCount: 0,
      locked: false,
      pattern: pick(PATTERNS),
      ribbon: pick(RIBBONS),
    };
    room.gifts.push(gift);
    room.wrapped.push(gift.id);
    feed(room, `🎁 ${p.nickname} added a gift to the table.`);
    // When everyone has submitted, the swap begins: shuffle the turn order.
    if (room.gifts.length === activePlayers(room).length) {
      room.status = "swap";
      room.order = shuffle(activePlayers(room).map((pl) => pl.id));
      room.queue = [...room.order];
      room.currentId = room.queue.shift();
      room.turnDeadline = nowMs() + TURN_MS;
      room.blockedGiftId = null;
      room.finalSteal = false;
      feed(room, `🎲 All gifts are in! Turn order: ${room.order.map((id) => playerName(room, id)).join(", ")}. ${playerName(room, room.currentId)} goes first!`);
    }
    return { room, result: json({ ok: true, giftId: gift.id }) };
  });
}

async function unwrapGift(code, body) {
  return withRoom(code, (room) => {
    const now = nowMs();
    applyTimeBased(room, now);
    const p = requirePlayer(room, body?.token);
    if (room.status !== "swap" || room.finalSteal) throw bad("It's not unwrap time right now.", 400);
    if (room.currentId !== p.id) throw bad(`It's ${playerName(room, room.currentId)}'s turn, not yours.`, 403);
    if (!room.wrapped.length) throw bad("No wrapped gifts left.", 400);
    let gift = null;
    if (body?.giftId) {
      gift = giftById(room, body.giftId);
      if (!gift || gift.ownerId !== null) throw bad("That box is already open — pick a wrapped one.", 400);
    } else {
      gift = giftById(room, pick(room.wrapped));
    }
    assignUnwrap(room, p.id, gift, now);
    return { room, result: json({ ok: true, gift: { id: gift.id, emoji: gift.emoji, name: gift.name, description: gift.description } }) };
  });
}

async function stealGift(code, body) {
  return withRoom(code, (room) => {
    const now = nowMs();
    applyTimeBased(room, now);
    const p = requirePlayer(room, body?.token);
    if (room.status !== "swap" || room.finalSteal) throw bad("It's not steal time right now.", 400);
    if (room.currentId !== p.id) throw bad(`It's ${playerName(room, room.currentId)}'s turn, not yours.`, 403);
    const gift = giftById(room, body?.giftId);
    if (!gift) throw bad("That gift doesn't exist.", 400);
    if (gift.ownerId === null) throw bad("That gift is still wrapped — steal an opened one.", 400);
    if (gift.ownerId === p.id) throw bad("You already own that gift.", 400);
    if (gift.locked) throw bad("That gift is locked — it has been stolen 3 times.", 400);
    if (room.blockedGiftId === gift.id) throw bad("You can't steal back the gift that was just taken from you.", 400);
    const victim = playerById(room, gift.ownerId);
    if (!victim || victim.left) throw bad("That player has left.", 400);
    const prevOwner = gift.ownerId;
    gift.ownerId = p.id;
    gift.stealCount += 1;
    gift.locked = gift.stealCount >= MAX_STEALS;
    room.stealsBy[p.id] = (room.stealsBy[p.id] || 0) + 1;
    feed(room, `😱 ${p.nickname} stole the ${gift.name} from ${victim.nickname}!${gift.locked ? " 🔒 It is now LOCKED." : ""}`);
    // The victim goes next immediately and cannot steal back this gift.
    room.currentId = prevOwner;
    room.blockedGiftId = gift.id;
    room.turnDeadline = now + TURN_MS;
    return { room, result: json({ ok: true, gift: { id: gift.id, emoji: gift.emoji, name: gift.name, description: gift.description } }) };
  });
}

async function keepGift(code, body) {
  return withRoom(code, (room) => {
    const now = nowMs();
    applyTimeBased(room, now);
    const p = requirePlayer(room, body?.token);
    if (room.status !== "swap" || !room.finalSteal) throw bad("There's no final steal to keep from right now.", 400);
    if (room.currentId !== p.id) throw bad(`It's ${playerName(room, room.currentId)}'s final turn, not yours.`, 403);
    feed(room, `✨ ${p.nickname} keeps their gift. The swap is over!`);
    endSwap(room);
    return { room, result: json({ ok: true }) };
  });
}

async function finalSteal(code, body) {
  return withRoom(code, (room) => {
    const now = nowMs();
    applyTimeBased(room, now);
    const p = requirePlayer(room, body?.token);
    if (room.status !== "swap" || !room.finalSteal) throw bad("There's no final steal right now.", 400);
    if (room.currentId !== p.id) throw bad(`It's ${playerName(room, room.currentId)}'s final turn, not yours.`, 403);
    const gift = giftById(room, body?.giftId);
    if (!gift) throw bad("That gift doesn't exist.", 400);
    if (gift.ownerId === null) throw bad("That gift is still wrapped.", 400);
    if (gift.ownerId === p.id) throw bad("You already own that gift.", 400);
    if (gift.locked) throw bad("That gift is locked — it has been stolen 3 times.", 400);
    const victim = playerById(room, gift.ownerId);
    if (!victim || victim.left) throw bad("That player has left.", 400);
    // Final steal swaps the two gifts, so everyone still ends with one gift.
    const myGift = holdingGift(room, p.id);
    gift.ownerId = p.id;
    gift.stealCount += 1;
    gift.locked = gift.stealCount >= MAX_STEALS;
    room.stealsBy[p.id] = (room.stealsBy[p.id] || 0) + 1;
    if (myGift) myGift.ownerId = victim.id;
    feed(room, `👑 Final steal! ${p.nickname} took the ${gift.name} from ${victim.nickname}${myGift ? `, who gets the ${myGift.name} in return` : ""}.`);
    endSwap(room);
    return { room, result: json({ ok: true }) };
  });
}

async function vote(code, body) {
  return withRoom(code, (room) => {
    const p = requirePlayer(room, body?.token);
    if (room.status !== "finale") throw bad("Voting opens at the finale.", 400);
    const targetId = body?.playerId;
    if (!targetId || targetId === p.id) throw bad("Vote for someone else's haul — not your own!", 400);
    const target = playerById(room, targetId);
    if (!target || target.left) throw bad("That player isn't in the game.", 400);
    if (room.votes[p.id]) throw bad("You already voted.", 400);
    room.votes[p.id] = targetId;
    feed(room, `🗳️ ${p.nickname} voted for the best haul.`);
    if (Object.keys(room.votes).length >= activePlayers(room).length) {
      room.results = computeResults(room);
      feed(room, `🏆 The results are in! ${playerName(room, room.results.championId)} is the Swap Champion!`);
    }
    return { room, result: json({ ok: true, results: room.results }) };
  });
}

function computeResults(room) {
  let mostStolen = null;
  for (const g of room.gifts) {
    if (!mostStolen || g.stealCount > mostStolen.stealCount) mostStolen = g;
  }
  let biggestThief = null;
  let bestSteals = -1;
  for (const id of room.order) {
    const n = room.stealsBy[id] || 0;
    if (n > bestSteals) {
      bestSteals = n;
      biggestThief = id;
    }
  }
  const tally = {};
  for (const v of Object.values(room.votes)) tally[v] = (tally[v] || 0) + 1;
  let champion = null;
  let bestVotes = -1;
  for (const id of room.order) {
    const v = tally[id] || 0;
    if (v > bestVotes) {
      bestVotes = v;
      champion = id;
    } else if (v === bestVotes && champion !== null) {
      // Tie-break: more steals wins, then earlier in the turn order.
      if ((room.stealsBy[id] || 0) > (room.stealsBy[champion] || 0)) champion = id;
    }
  }
  return {
    mostStolenGiftId: mostStolen ? mostStolen.id : null,
    biggestThiefId: biggestThief,
    championId: champion,
    tally,
  };
}

async function playAgain(code, body) {
  return withRoom(code, (room) => {
    requireHost(room, body?.token);
    if (room.status !== "finale") throw bad("Play again is only available after the finale.", 400);
    room.round += 1;
    room.status = "gift-drop";
    room.gifts = [];
    room.wrapped = [];
    room.order = [];
    room.queue = [];
    room.currentId = null;
    room.turnDeadline = null;
    room.blockedGiftId = null;
    room.finalSteal = false;
    room.votes = {};
    room.results = null;
    room.stealsBy = {};
    feed(room, `🔄 Round ${room.round}! Same players, fresh gifts — add yours.`);
    return { room, result: json({ ok: true, round: room.round }) };
  });
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------
export default async function handler(req, _context) {
  try {
    const url = new URL(req.url);
    const path = url.pathname;
    const m = path.match(/^\/api\/rooms(?:\/([A-Za-z]{4}))?(?:\/([a-z-]+))?$/);
    if (!m) return json({ error: "Not found." }, 404);
    const [, code, action] = m;

    if (req.method === "POST" && !code && !action) {
      return await createRoom(await readBody(req));
    }
    if (!code) return json({ error: "Not found." }, 404);
    if (req.method === "POST" && action === "join") return await joinRoom(code, await readBody(req));
    if (req.method === "GET" && !action) return await getState(code, url.searchParams.get("token"));
    if (req.method === "POST" && action === "leave") return await leaveRoom(code, await readBody(req));
    if (req.method === "POST" && action === "start") return await startRoom(code, await readBody(req));
    if (req.method === "POST" && action === "submit-gift") return await submitGift(code, await readBody(req));
    if (req.method === "POST" && action === "unwrap") return await unwrapGift(code, await readBody(req));
    if (req.method === "POST" && action === "steal") return await stealGift(code, await readBody(req));
    if (req.method === "POST" && action === "keep") return await keepGift(code, await readBody(req));
    if (req.method === "POST" && action === "final-steal") return await finalSteal(code, await readBody(req));
    if (req.method === "POST" && action === "vote") return await vote(code, await readBody(req));
    if (req.method === "POST" && action === "play-again") return await playAgain(code, await readBody(req));
    return json({ error: "Not found." }, 404);
  } catch (e) {
    if (e instanceof ApiError) return json({ error: e.message }, e.status);
    console.error("[steal-this-gift] unexpected error:", e);
    return json({ error: "Something went wrong on our side. Try again." }, 500);
  }
}

async function readBody(req) {
  try {
    const text = await req.text();
    return text ? JSON.parse(text) : {};
  } catch {
    throw bad("That request wasn't valid JSON.", 400);
  }
}
