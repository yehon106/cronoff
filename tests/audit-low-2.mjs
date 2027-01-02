// Audit Low part 2a: A13, A14, A16, A17, A18. No browser, no network.
import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";
const require = createRequire(import.meta.url);
let bad = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) bad++; };
const read = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
for (const k of Object.keys(process.env)) if (/(REST_API|REDIS_REST)_(URL|TOKEN)$|^RUNNER_|^ACCESS_CODE$/.test(k)) delete process.env[k];
process.env.SESSION_SECRET = "s".repeat(32);
process.env.UPSTASH_REDIS_REST_URL = "https://db.example"; process.env.UPSTASH_REDIS_REST_TOKEN = "t";

const store = new Map();
const one = ([c, k, v, flag]) => {
  if (c === "GET") return store.get(k) ?? null;
  if (c === "SET") { if ((flag === "NX" && store.has(k)) || (flag === "XX" && !store.has(k))) return null; store.set(k, v); return "OK"; }
  return 1;
};
globalThis.fetch = async (url, init) => { const b = JSON.parse(init.body); return { ok: true, json: async () => (url.endsWith("/pipeline") ? b.map((x) => ({ result: one(x) })) : { result: one(b) }) }; };

const L = require("../api/_lib.js"), auth = require("../api/auth.js"), run = require("../api/run.js");
const res = () => ({ h: {}, body: "", setHeader(k, v) { this.h[k] = v; }, getHeader(k) { return this.h[k]; }, end(s) { this.body = s || ""; } });
const call = async (handler, req) => { const r = res(); await handler(req, r); return { code: r.statusCode, body: JSON.parse(r.body) }; };

// A13
const broken = { method: "GET", headers: { cookie: "x=%; cronoff_session=%E0%A4%A" } };
check(L.sessionUser(broken) === null, "A13: a broken cookie is ignored");
check((await call(auth, broken)).code === 200, "A13: a broken cookie does not cause a 500");

// A14
const post = (body) => call(auth, { method: "POST", headers: { "x-cronoff": "1" }, body });
const salt = crypto.randomBytes(16);
store.set("u:old_user", JSON.stringify({ salt: salt.toString("base64"), hash: crypto.scryptSync("old-pass-123", salt, 32, { N: 16384, r: 8, p: 1 }).toString("base64"), created: 5 }));
check((await post({ action: "login", username: "old_user", password: "wrong-pass-1" })).code === 401, "A14: a wrong password is refused");
check(!JSON.parse(store.get("u:old_user")).v, "A14: a refused log in changes nothing");
check((await post({ action: "login", username: "old_user", password: "old-pass-123" })).code === 200, "A14: an old account can still log in");
const up = JSON.parse(store.get("u:old_user"));
check(up.v === 2 && up.created === 5, "A14: the old hash is upgraded");
check((await post({ action: "login", username: "old_user", password: "old-pass-123" })).code === 200, "A14: the upgraded account logs in");
check((await post({ action: "register", username: "newuser", password: "Password123" })).code === 400, "A14: a common password is refused");
check((await post({ action: "register", username: "newuser1", password: "newuser1" })).code === 400, "A14: the name as password is refused");
check((await post({ action: "register", username: "newuser", password: "tomato-river-42" })).code === 200 && JSON.parse(store.get("u:newuser")).v === 2, "A14: a new account uses version 2");

// A16
process.env.RUNNER_URL = "https://runner.example"; process.env.ACCESS_CODE = "c";
const db = globalThis.fetch, log = console.error;
for (const type of ["piston", "judge0"]) {
  process.env.RUNNER_TYPE = type;
  globalThis.fetch = async (url, init) => (url.startsWith("https://db.example") ? db(url, init) : { ok: false, status: 500, json: async () => ({ message: "SECRET-HOST", error: "SECRET-HOST" }) });
  console.error = () => {};
  const out = await call(run, { method: "POST", headers: { "x-access-code": "c" }, body: { lang: "go", code: "x" }, socket: { remoteAddress: "1.1.1.1" } });
  console.error = log;
  check(out.code === 502 && !JSON.stringify(out.body).includes("SECRET"), "A16: " + type + " error details stay on the server");
}
const urls = [];
globalThis.fetch = async (url, init) => {
  if (url.startsWith("https://db.example")) return db(url, init);
  urls.push(url);
  return { ok: true, status: 200, json: async () => (urls.length === 1 ? { token: "a/../b?x" } : { status: { id: 3 }, stdout: "" }) };
};
await call(run, { method: "POST", headers: { "x-access-code": "c" }, body: { lang: "go", code: "x" }, socket: { remoteAddress: "1.1.1.1" } });
check(urls[1] && urls[1].includes("/submissions/a%2F..%2Fb%3Fx?"), "A16: the runner token is encoded in the path");

// A17, A18
const ignored = read(".vercelignore").split("\n");
for (const p of ["/tests", "/diag.html", "/*.md"]) check(ignored.includes(p), "A17: " + p + " is not deployed");
check(!ignored.includes("/local-server"), "A17: the build scripts are deployed");
const cfg = JSON.parse(read("vercel.json"));
for (const source of ["/((?!safe-worker\\.js).*)", "/safe-worker.js"]) check(cfg.headers.find((h) => h.source === source).headers.some((h) => h.key === "Strict-Transport-Security"), "A18: HSTS on " + source);
check(cfg.headers.every((h) => !JSON.stringify(h.headers).includes("immutable") || (h.has || []).some((c) => c.type === "query" && c.key === "v")), "A18: a file is immutable only when asked for by version (?v=)");

if (bad) { console.log(bad + " failed"); process.exit(1); }
console.log("audit-low-2: all passed");
