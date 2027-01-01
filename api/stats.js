// Cronoff anonymous usage counts for the hidden stats terminal (made by yehon106). Totals only: no names, code or cookies.
//   POST /api/stats {e:"visit", fresh?:true} | {e:"run", lang}   count one thing
//   GET  /api/stats?code=7412                                    read the totals
// The code is visible in this public repo, so it only hides the screen. Never put private data in the answer.
"use strict";
const crypto = require("crypto");
const L = require("./_lib");

const CODE = "7412";
const LANG = /^[a-z0-9]{1,12}$/;
const DAYS = 14, KEEP = 100 * 86400, SCAN_ROUNDS = 20;

const dayKey = (ago) => new Date(Date.now() - ago * 86400000).toISOString().slice(0, 10);
// HGETALL answers [name, value, name, value, ...]
function hash(list) {
  const out = {};
  for (let i = 0; Array.isArray(list) && i < list.length; i += 2) out[list[i]] = Number(list[i + 1]) || 0;
  return out;
}
// Account names are only counted, never returned. `more` means there are too many to count in one go.
async function countKeys(pattern) {
  const seen = new Set();
  let cursor = "0";
  for (let i = 0; i < SCAN_ROUNDS; i++) {
    const [next, keys] = await L.cmd(["SCAN", cursor, "MATCH", pattern, "COUNT", 1000]);
    keys.forEach((k) => seen.add(k));
    cursor = String(next);
    if (cursor === "0") return { n: seen.size, more: false };
  }
  return { n: seen.size, more: true };
}

async function count(req, res) {
  if (!L.sameSiteCall(req)) return L.send(res, 403, { error: "Blocked." });
  const b = await L.readBody(req, 200);
  if (!b || (b.e !== "visit" && b.e !== "run")) return L.send(res, 400, { error: "Bad request." });
  // the address is hashed and forgotten after an hour: it is only there to stop someone inflating the numbers
  const who = crypto.createHash("sha256").update(L.clientIp(req)).digest("hex").slice(0, 16);
  if (await L.overLimit("rl:stats:" + who, 900, 3600)) return L.send(res, 429, { error: "Too many." });
  const names = b.e === "run" ? ["runs"] : b.fresh === true ? ["visits", "new"] : ["visits"];
  const day = "s:day:" + dayKey(0);
  const list = [["SET", "s:since", dayKey(0), "NX"]];
  for (const n of names) list.push(["HINCRBY", "s:total", n, 1], ["HINCRBY", day, n, 1]);
  list.push(["EXPIRE", day, KEEP]);
  if (b.e === "run" && typeof b.lang === "string" && LANG.test(b.lang)) list.push(["HINCRBY", "s:lang", b.lang, 1]);
  await L.pipe(list);
  return L.send(res, 200, { ok: true });
}

async function read(req, res) {
  const code = new URL(req.url, "http://x").searchParams.get("code");
  if (code !== CODE) return L.send(res, 404, { error: "Not found." });
  const days = Array.from({ length: DAYS }, (_, i) => dayKey(i));
  const out = await L.pipe([["GET", "s:since"], ["HGETALL", "s:total"], ["HGETALL", "s:lang"], ...days.map((d) => ["HGETALL", "s:day:" + d])]);
  const [names, google] = [await countKeys("u:*"), await countKeys("gu:*")];
  const saved = await countKeys("f:*");
  return L.send(res, 200, {
    since: out[0] || null,
    total: hash(out[1]),
    langs: hash(out[2]),
    days: days.map((d, i) => ({ day: d, ...hash(out[3 + i]) })),
    accounts: { password: names.n, google: google.n, withSavedTabs: saved.n, more: names.more || google.more || saved.more },
  });
}

module.exports = async (req, res) => {
  if (req.method !== "GET" && req.method !== "POST") return L.send(res, 405, { error: "method" });
  if (!L.dbReady()) return L.send(res, 503, { error: "The database is not set up (see SETUP-ACCOUNTS.md)." });
  try {
    return await (req.method === "GET" ? read(req, res) : count(req, res));
  } catch {
    return L.send(res, 503, { error: "The stats database is not available right now." });
  }
};
