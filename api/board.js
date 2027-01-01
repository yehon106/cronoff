// Cronoff daily and weekly challenge leaderboard (made by yehon106). Opt-in, no account, no typed names.
//   POST /api/board {a:"list", d, w, pid?}               top times for one day and one week
//   POST /api/board {a:"put", pid, board:"d"|"w", period, secs}   join / improve a time
//   POST /api/board {a:"leave", pid}                     remove every saved time of this browser
// pid is a random id made by the browser. Only its hash is stored, and the public nickname comes from that hash.
// Times are reported by the browser and cannot be verified: this is a friendly board, not a contest.
"use strict";
const crypto = require("crypto");
const L = require("./_lib");

const DAY = 86400000, TOP = 10;
const PID = /^[a-f0-9]{32}$/, DATE = /^\d{4}-\d\d-\d\d$/;
const BOARDS = { d: { keep: 15, max: 2 * 86400 }, w: { keep: 22, max: 8 * 86400 } };
const ADJ = ["Amber", "Brave", "Calm", "Clever", "Cosmic", "Crimson", "Daring", "Eager", "Fuzzy", "Gentle", "Golden", "Happy", "Indigo", "Jolly", "Lucky", "Mellow", "Mighty", "Nimble", "Polar", "Quick", "Quiet", "Rapid", "Rusty", "Silver", "Snowy", "Solar", "Sunny", "Swift", "Teal", "Violet", "Witty", "Zesty"];
const ANIMAL = ["Badger", "Bear", "Beaver", "Bison", "Cat", "Crane", "Dolphin", "Eagle", "Falcon", "Fox", "Gecko", "Hare", "Hedgehog", "Heron", "Ibex", "Koala", "Lemur", "Lion", "Lynx", "Moose", "Octopus", "Otter", "Owl", "Panda", "Puffin", "Raven", "Seal", "Tiger", "Turtle", "Whale", "Wolf", "Yak"];

const member = (pid) => crypto.createHash("sha256").update("board:" + pid).digest("hex").slice(0, 24);
const nick = (m) => {
  const n = (i) => parseInt(m.slice(i, i + 4), 16);
  return ADJ[n(0) % ADJ.length] + " " + ANIMAL[n(4) % ANIMAL.length] + " " + (10 + (n(8) % 90));
};
const dateAt = (ms) => new Date(ms).toISOString().slice(0, 10);
const monday = (date) => { const t = Date.parse(date + "T00:00:00Z"); return dateAt(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY); };
// The browser sends its local date, which can be one day before or after the UTC date.
const nearDays = () => [-1, 0, 1].map((i) => dateAt(Date.now() + i * DAY));
const current = (board, period) => typeof period === "string" && DATE.test(period) && nearDays().map((d) => (board === "w" ? monday(d) : d)).includes(period);
const key = (board, period) => "lb:" + board + ":" + period;

async function list(res, b) {
  if (!current("d", b.d) || !current("w", b.w)) return L.send(res, 400, { error: "Bad date." });
  const me = PID.test(b.pid) ? member(b.pid) : "";
  const out = await L.pipe([["ZRANGE", key("d", b.d), 0, TOP - 1, "WITHSCORES"], ["ZRANGE", key("w", b.w), 0, TOP - 1, "WITHSCORES"]]);
  const rows = (a) => {
    const r = [];
    for (let i = 0; Array.isArray(a) && i < a.length; i += 2) r.push({ n: nick(String(a[i])), s: Number(a[i + 1]), me: a[i] === me });
    return r;
  };
  return L.send(res, 200, { d: rows(out[0]), w: rows(out[1]), you: me ? nick(me) : null });
}

async function put(res, b) {
  const board = BOARDS.hasOwnProperty(b.board) ? BOARDS[b.board] : null;
  if (!board || !PID.test(b.pid) || !current(b.board, b.period) || !Number.isInteger(b.secs) || b.secs < 1 || b.secs > board.max) return L.send(res, 400, { error: "Bad request." });
  const k = key(b.board, b.period), m = member(b.pid);
  await L.pipe([["ZADD", k, "LT", b.secs, m], ["EXPIRE", k, board.keep * 86400]]);
  return L.send(res, 200, { ok: true, you: nick(m) });
}

async function leave(res, b) {
  if (!PID.test(b.pid)) return L.send(res, 400, { error: "Bad request." });
  const m = member(b.pid), keys = new Set();
  for (let i = -1; i <= BOARDS.w.keep; i++) {
    const d = dateAt(Date.now() - i * DAY);
    keys.add(key("d", d)); keys.add(key("w", monday(d)));
  }
  await L.pipe([...keys].map((k) => ["ZREM", k, m]));
  return L.send(res, 200, { ok: true });
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return L.send(res, 405, { error: "method" });
  if (!L.sameSiteCall(req)) return L.send(res, 403, { error: "Blocked." });
  if (!L.dbReady()) return L.send(res, 503, { error: "The database is not set up (see SETUP-ACCOUNTS.md)." });
  try {
    const b = await L.readBody(req, 400);
    const run = b && { list, put, leave }.hasOwnProperty(b.a) ? { list, put, leave }[b.a] : null;
    if (!run) return L.send(res, 400, { error: "Bad request." });
    const who = crypto.createHash("sha256").update(L.clientIp(req)).digest("hex").slice(0, 16);
    if (await L.overLimit("rl:board:" + b.a + ":" + who, b.a === "list" ? 900 : 120, 3600)) return L.send(res, 429, { error: "Too many." });
    return await run(res, b);
  } catch {
    return L.send(res, 503, { error: "The leaderboard is not available right now." });
  }
};
