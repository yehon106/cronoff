// Audit A7, A8, A10, A11, A12 (server helpers and service worker). No browser, no network.
import { createRequire } from "node:module";
import fs from "node:fs";
import vm from "node:vm";
const require = createRequire(import.meta.url);
let bad = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) bad++; };
for (const k of Object.keys(process.env)) if (/(REST_API|REDIS_REST)_(URL|TOKEN)$/.test(k)) delete process.env[k];
const L = require("../api/_lib.js"), files = require("../api/files.js");
const res = () => ({ h: {}, body: "", setHeader(k, v) { this.h[k] = v; }, getHeader(k) { return this.h[k]; }, end(s) { this.body = s || ""; } });

const big = { a: "x".repeat(5000) };
for (const [kind, body] of [["object", big], ["string", JSON.stringify(big)], ["buffer", Buffer.from(JSON.stringify(big))]]) {
  check((await L.readBody({ body }, 4000)) === null, "A7: a decoded " + kind + " body over the cap is refused");
  check((await L.readBody({ body }, 6000)).a.length === 5000, "A7: a decoded " + kind + " body under the cap is read");
}
check((await L.readBody({ get body() { throw new Error("Invalid JSON"); } })) === null, "A7: broken JSON does not throw");

const ip = (headers) => L.clientIp({ headers, socket: { remoteAddress: "10.0.0.9" } });
check(ip({ "x-forwarded-for": "rl:run:all" }) === "10.0.0.9", "A8: a forwarded value that is not an IP is ignored");
check(ip({ "x-real-ip": "2.2.2.2", "x-forwarded-for": "1.1.1.1" }) === "2.2.2.2", "A8: the platform header wins");
const xml = res();
require("../api/sitemap.js")({ headers: { "x-forwarded-host": "a.com</loc><x>", "x-forwarded-proto": "javascript" } }, xml);
check(!xml.body.includes("<x>") && xml.body.includes("<loc>https://cronoff.vercel.app/</loc>"), "A8: a bad host or protocol stays out of the sitemap");
check(L.publicBase({ headers: { host: "localhost:3000" } }) === "http://localhost:3000", "A8: a local address is kept");

process.env.SESSION_SECRET = "s".repeat(32);
process.env.A_REDIS_REST_URL = "https://a.example";            // no token of its own
process.env.B_REST_API_URL = "https://b.example/"; process.env.B_REST_API_TOKEN = "token-b";
const calls = [];
globalThis.fetch = async (url, init) => { calls.push({ url, init }); return { ok: true, json: async () => ({ result: null }) }; };
await L.cmd(["GET", "k"]);
check(calls[0].url === "https://b.example" && calls[0].init.headers.Authorization === "Bearer token-b", "A12: URL and token come from the same pair");
check(!!calls[0].init.signal, "A12: the database call has a time limit");

const token = L.signToken({ u: "me", e: Date.now() + 60000 }, process.env.SESSION_SECRET);
const put = async (url, body) => { const r = res(); await files({ method: "PUT", url, headers: { "x-cronoff": "1", cookie: "cronoff_session=" + token }, body }, r); return r.statusCode; };
globalThis.fetch = async () => ({ ok: true, json: async () => [{ result: 1 }, { result: 1 }] });
check((await put("/api/files", { files: [], del: Array(501).fill({ cid: "abcd" }) })) === 400, "A7: a huge tab delete list is refused");
check((await put("/api/files?v=abcd", { del: Array(2001).fill("abcdef") })) === 400, "A7: a huge version delete list is refused");

// ---- service worker, in a sandbox with fake caches ----
const on = {}, store = new Map();
const cacheOf = (name) => {
  if (!store.has(name)) store.set(name, new Map());
  const m = store.get(name);
  return { keys: async () => [...m.keys()], delete: async (k) => m.delete(k), put: async (k, v) => { m.set(k, v); }, match: async (k) => m.get(k) };
};
const caches = { keys: async () => [...store.keys()], delete: async (k) => store.delete(k), open: async (k) => cacheOf(k), has: async (k) => store.has(k), match: async () => undefined };
const sw = { self: { addEventListener: (t, f) => { on[t] = f; }, location: { origin: "https://cronoff.vercel.app" }, clients: { claim: async () => {} } }, caches, Response, Headers, URL, AbortSignal, setTimeout };
vm.createContext(sw);
vm.runInContext(fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8") + "\nglobalThis.T = { isolate, trim, cors, APP_CACHE };", sw);
for (const status of [204, 205, 304]) {
  let ok = false; try { ok = sw.T.isolate({ status, headers: new Headers(), body: {}, url: "" }).status === status; } catch {}
  check(ok, "A10: a " + status + " answer is passed on");
}
const now = Number(sw.T.APP_CACHE.match(/\d+$/)[0]);
for (const n of [now - 2, now - 1, now]) cacheOf("cronoff-app-v" + n);
let done; on.activate({ waitUntil: (p) => { done = p; } }); await done;
check(store.has("cronoff-app-v" + (now - 1)) && !store.has("cronoff-app-v" + (now - 2)), "A10: only the previous app cache is kept");
const pkgs = cacheOf("cronoff-pkgs-v1");
for (let i = 0; i < 205; i++) await pkgs.put("k" + i, 1);
await sw.T.trim("cronoff-pkgs-v1", pkgs);
const left = await pkgs.keys();
check(left.length === 200 && left[0] === "k5", "A11: the package cache is capped, oldest first");
check(sw.T.cors("https://cdn.jsdelivr.net/npm/sql.js@1.14.2/dist/sql-wasm.wasm").integrity.startsWith("sha384-"), "A11: CDN runtime files are checked");

if (bad) { console.log(bad + " failed"); process.exit(1); }
console.log("audit-medium-1: all passed");
