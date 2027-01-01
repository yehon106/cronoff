// Cronoff: optional "Connect GitHub" (made by yehon106).
// Standard OAuth 2.0 "authorization code" flow, all on the server, same pattern as api/google.js.
// The client secret lives only in Vercel environment variables and never reaches the browser.
//   GET  /api/github                   -> { ready }            ready=false when the three variables below are not set
//   GET  /api/github?start=1           -> sends you to GitHub (gists and PUBLIC repositories only)
//   GET  /api/github?start=1&private=1 -> the same, but also asks for private repositories (the person ticked the box)
//   GET  /api/github?code=&state=      -> GitHub sends you back here; the token is parked in a short-lived, encrypted,
//                                         HttpOnly cookie and you are sent to /?github=ready
//   POST /api/github {action:"claim"}  -> hands the parked token to the page once (the page keeps it in IndexedDB only)
//   POST /api/github {action:"revoke", token} -> best effort: asks GitHub to delete the token (used by Disconnect)
// Environment variables: GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, SESSION_SECRET (16+ characters; also used for the accounts).
// Optional: GITHUB_REDIRECT_URI. No database is needed. See SETUP-GITHUB.md.
// The token is never logged and never put in a URL.
"use strict";
const crypto = require("crypto");
const L = require("./_lib");

const AUTH_URL = () => process.env.GITHUB_AUTH_URL || "https://github.com/login/oauth/authorize";
const TOKEN_URL = () => process.env.GITHUB_TOKEN_URL || "https://github.com/login/oauth/access_token";
const API_URL = () => (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
// Least privilege: "repo" is full read and write on every private repository, so it is asked for only when the person opts in.
const SCOPE = "gist public_repo";
const SCOPE_PRIVATE = "gist repo";
const OAUTH_COOKIE = "cronoff_gh_oauth";
const HAND_COOKIE = "cronoff_gh_hand";
const COOKIE_PATH = "/api/github";

const ready = () => !!(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET && String(process.env.SESSION_SECRET || "").length >= 16);
const secure = (req) => (L.isLocal(req) ? "" : "; Secure");

function redirectUri(req) {
  if (process.env.GITHUB_REDIRECT_URI) return process.env.GITHUB_REDIRECT_URI;
  return L.publicBase(req) + "/api/github";
}

// The parked token is encrypted (AES-256-GCM, key from SESSION_SECRET) so it is not readable in the cookie jar.
const key = () => crypto.createHash("sha256").update("cronoff-github|" + process.env.SESSION_SECRET).digest();
function seal(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64url");
}
function unseal(blob) {
  try {
    const raw = Buffer.from(String(blob || ""), "base64url");
    if (raw.length < 29) return null;
    const d = crypto.createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
  } catch { return null; }
}
const setCookie = (req, res, name, value, maxAge) => L.addCookie(res, name + "=" + value + "; Path=" + COOKIE_PATH + "; HttpOnly; SameSite=Lax; Max-Age=" + maxAge + secure(req));
const TOKEN_SHAPE = /^[A-Za-z0-9_\-]{20,255}$/;

module.exports = async (req, res) => {
  const back = (why) => { res.statusCode = 302; res.setHeader("Location", "/?github=" + why); res.setHeader("Cache-Control", "no-store"); res.end(); };

  if (req.method === "GET") {
    const q = new URL(req.url, "http://x").searchParams;
    const code = q.get("code"), state = q.get("state");
    if (!q.get("start") && !code && !q.get("error")) return L.send(res, 200, { ready: ready() });   // the page asks whether to show "Sign in with GitHub"
    if (!ready()) return back("off");
    const secret = process.env.SESSION_SECRET, clientId = process.env.GITHUB_CLIENT_ID;
    try {
      // ---- step 1: send the person to GitHub ----
      if (q.get("start")) {
        try { if (L.dbReady() && await L.overLimit("rl:ghstart:" + L.clientIp(req), 30, 3600)) return back("failed"); } catch {}
        const s = crypto.randomBytes(16).toString("hex");
        setCookie(req, res, OAUTH_COOKIE, L.signToken({ s, e: Date.now() + 600000 }, secret), 600);
        const url = new URL(AUTH_URL());
        url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri(req), scope: q.get("private") === "1" ? SCOPE_PRIVATE : SCOPE, state: s, allow_signup: "true" }).toString();
        res.statusCode = 302; res.setHeader("Location", url.toString()); res.setHeader("Cache-Control", "no-store"); return res.end();
      }

      // ---- step 2: GitHub sent them back ----
      setCookie(req, res, OAUTH_COOKIE, "", 0);
      if (q.get("error") || !code || !state) return back("failed");
      const saved = L.readToken(L.cookies(req)[OAUTH_COOKIE], secret);   // proves this browser started the sign-in (blocks forged callbacks)
      if (!saved || typeof saved.s !== "string") return back("failed");
      const a = Buffer.from(String(state)), b = Buffer.from(saved.s);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return back("failed");

      const r = await fetch(TOKEN_URL(), {
        method: "POST", headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({ client_id: clientId, client_secret: process.env.GITHUB_CLIENT_SECRET, code, redirect_uri: redirectUri(req) }).toString(),
      });
      const j = await r.json().catch(() => null);   // GitHub answers 200 even for errors: look at the body
      if (!r.ok || !j || typeof j.access_token !== "string" || !TOKEN_SHAPE.test(j.access_token)) return back("failed");
      setCookie(req, res, HAND_COOKIE, seal(j.access_token), 120);
      return back("ready");
    } catch {
      return back("failed");
    }
  }

  if (req.method !== "POST") return L.send(res, 405, { error: "method" });
  if (!ready()) return L.send(res, 503, { error: "Sign in with GitHub is not set up on this site." });
  if (!L.sameSiteCall(req)) return L.send(res, 403, { error: "Blocked." });
  const b = await L.readBody(req, 4000);
  if (!b) return L.send(res, 400, { error: "Bad request." });

  if (b.action === "claim") {
    const token = unseal(L.cookies(req)[HAND_COOKIE]);
    setCookie(req, res, HAND_COOKIE, "", 0);                        // one use only
    if (!token || !TOKEN_SHAPE.test(token)) return L.send(res, 404, { error: "The sign in expired. Press Sign in with GitHub again." });
    return L.send(res, 200, { token });
  }

  if (b.action === "revoke") {
    const token = String(b.token || "");
    if (!TOKEN_SHAPE.test(token)) return L.send(res, 400, { error: "Bad request." });
    // this call uses the site's client secret, so it is limited per address (when there is a database to count in)
    try { if (L.dbReady() && await L.overLimit("rl:ghrevoke:" + L.clientIp(req), 30, 3600)) return L.send(res, 429, { error: "Too many tries. Try again later." }); } catch {}
    try {
      const r = await fetch(API_URL() + "/applications/" + encodeURIComponent(process.env.GITHUB_CLIENT_ID) + "/token", {
        method: "DELETE", signal: AbortSignal.timeout(10000),
        headers: { Accept: "application/vnd.github+json", "Content-Type": "application/json", "User-Agent": "cronoff", Authorization: "Basic " + Buffer.from(process.env.GITHUB_CLIENT_ID + ":" + process.env.GITHUB_CLIENT_SECRET).toString("base64") },
        body: JSON.stringify({ access_token: token }),
      });
      return L.send(res, 200, { revoked: r.status === 204 });       // a token from another app answers 404: nothing to do
    } catch {
      return L.send(res, 200, { revoked: false });
    }
  }
  return L.send(res, 400, { error: "Bad request." });
};
