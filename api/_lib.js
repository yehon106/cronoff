// Cronoff shared helpers for the accounts / stats API (made by yehon106).
// The leading underscore keeps Vercel from treating this file as an API route.
//
// Storage: a Redis database over HTTP (Upstash, or Vercel's "KV" integration, which is Upstash too).
// Environment variables (Vercel -> Project -> Settings -> Environment Variables):
//   UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN   (or KV_REST_API_URL / KV_REST_API_TOKEN)
//   SESSION_SECRET   a long random text; needed for log in
"use strict";
const crypto = require("crypto");
const net = require("net");

// Vercel can add a custom prefix to the database variables (e.g. STORAGE_REST_API_URL), so look for any name that ends the right way.
const envFind = (re) => { for (const k of Object.keys(process.env)) if (re.test(k) && process.env[k]) return process.env[k]; return ""; };
// The URL and the token are always taken from the SAME pair, so one service's token is never sent to another service.
function dbPair() {
  const env = process.env;
  const names = ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", ...Object.keys(env).filter((k) => /(REST_API_URL|REDIS_REST_URL)$/.test(k)).sort()];
  for (const k of names) {
    const url = env[k], token = env[k.replace(/URL$/, "TOKEN")];
    if (url && token) return { url: url.replace(/\/$/, ""), token };
  }
  return { url: "", token: "" };
}
const dbUrl = () => dbPair().url;
const dbReady = () => !!dbUrl();
const accountsReady = () => dbReady() && String(process.env.SESSION_SECRET || "").length >= 16;
// A short reason for the log in button staying hidden (no secrets in it).
const notReadyWhy = () => !dbReady() ? "The database variables are missing (the REST URL and token)." : String(process.env.SESSION_SECRET || "").length < 16 ? "SESSION_SECRET is missing or shorter than 16 characters." : "";

const DB_TIMEOUT = 8000;
async function call(path, body) {
  const db = dbPair();
  const r = await fetch(db.url + path, { method: "POST", headers: { Authorization: "Bearer " + db.token, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(DB_TIMEOUT) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new Error("database answered " + r.status);
  return j;
}
// One command, e.g. cmd(["INCR", "key"])
async function cmd(args) {
  const j = await call("", args);
  if (j.error) throw new Error(j.error);
  return j.result;
}
// Many commands in one round trip. Returns the results in order.
async function pipe(list) {
  const j = await call("/pipeline", list);
  return j.map((x) => { if (x && x.error) throw new Error(x.error); return x ? x.result : null; });
}

const send = (res, code, body) => {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(body === undefined ? "" : JSON.stringify(body));
};

// `max` is in bytes and applies to a body the platform already parsed too.
async function readBody(req, max = 600000) {
  let body;
  try { body = req.body; } catch { return null; }   // the platform throws here on broken JSON
  if (body !== undefined && body !== null && body !== "") {
    if (typeof body === "object" && !Buffer.isBuffer(body)) return Buffer.byteLength(JSON.stringify(body)) > max ? null : body;
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
    if (buf.length > max) return null;
    try { return JSON.parse(buf.toString("utf8")); } catch { return null; }
  }
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) return null; chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"); } catch { return null; }
}

const header = (req, k) => { const v = req.headers[k]; return Array.isArray(v) ? v[0] : v || ""; };
const first = (req, k) => String(header(req, k)).split(",")[0].trim();
// Vercel writes these headers itself. Anything that is not an IP address is ignored, so it cannot become part of a database key.
function clientIp(req) {
  for (const k of ["x-vercel-forwarded-for", "x-real-ip", "x-forwarded-for"]) { const v = first(req, k); if (net.isIP(v)) return v; }
  return (req.socket && req.socket.remoteAddress) || "unknown";
}
// The site address as the visitor used it, for robots.txt, the sitemap and sign-in redirects. Only a plain host name is accepted.
const HOST = /^(\[[0-9a-f:.]+\]|[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?)(:\d{1,5})?$/i;
function publicBase(req) {
  let host = first(req, "x-forwarded-host") || first(req, "host");
  if (!HOST.test(host)) host = "cronoff.vercel.app";
  let proto = first(req, "x-forwarded-proto").toLowerCase();
  if (proto !== "http" && proto !== "https") proto = isLocal(req) ? "http" : "https";
  return proto + "://" + host;
}
const today = () => new Date().toISOString().slice(0, 10);

// Allow at most `max` hits per `seconds` for this key. Returns true when the limit is passed.
async function overLimit(key, max, seconds) {
  const out = await pipe([["INCR", key], ["EXPIRE", key, seconds, "NX"]]);
  return out[0] > max;
}

// ---- signed session tokens (no session table: the token itself proves who you are) ----
const b64 = (s) => Buffer.from(s).toString("base64url");
function signToken(payload, secret) {
  const body = b64(JSON.stringify(payload));
  return body + "." + crypto.createHmac("sha256", secret).update(body).digest("base64url");
}
function readToken(token, secret) {
  const [body, sig] = String(token || "").split(".");
  if (!body || !sig) return null;
  const good = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(good);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); return p && p.e > Date.now() ? p : null; } catch { return null; }
}
function cookies(req) {
  const out = {};
  for (const part of header(req, "cookie").split(";")) { const i = part.indexOf("="); if (i <= 0) continue;
    // a broken value (a lone % sign) is skipped: it must not turn every request into an error
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch {}
  }
  return out;
}
const COOKIE = "cronoff_session";
const isLocal = (req) => /^(localhost|127\.0\.0\.1)(:|$)/.test(header(req, "host"));
// Adds a Set-Cookie header without replacing one that is already there.
function addCookie(res, c) { const prev = res.getHeader("Set-Cookie"); res.setHeader("Set-Cookie", prev ? [].concat(prev, c) : c); }
// `name` is what the person sees (for Google accounts, their first name); `user` is the id the saved tabs belong to.
function setSession(req, res, user, name) {
  const days = 30, secret = process.env.SESSION_SECRET;
  const token = signToken({ u: user, n: name || undefined, e: Date.now() + days * 86400000 }, secret);
  addCookie(res, COOKIE + "=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + days * 86400 + (isLocal(req) ? "" : "; Secure"));
}
function clearSession(res) { addCookie(res, COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"); }
function sessionInfo(req) {
  if (!accountsReady()) return null;
  const p = readToken(cookies(req)[COOKIE], process.env.SESSION_SECRET);
  return p && typeof p.u === "string" ? { id: p.u, name: typeof p.n === "string" ? p.n : p.u } : null;
}
function sessionUser(req) { const s = sessionInfo(req); return s ? s.id : null; }
const googleReady = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
// State-changing calls must carry this header: a plain cross-site form cannot add it.
const sameSiteCall = (req) => header(req, "x-cronoff") === "1";

module.exports = { dbReady, accountsReady, notReadyWhy, googleReady, isLocal, addCookie, signToken, readToken, cookies, sessionInfo, cmd, pipe, send, readBody, header, clientIp, publicBase, today, overLimit, sessionUser, setSession, clearSession, sameSiteCall };
