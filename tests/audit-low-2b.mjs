// Audit Low part 2b: A19, A20, A21. No browser, no network.
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
let bad = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) bad++; };
const read = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");

// A19
for (const f of ["index.html", "about.html", "about-he.html", "python-runner.html"]) {
  const h = read(f);
  for (const t of ["twitter:card", "twitter:title", "twitter:description", "twitter:image", "twitter:image:alt", "og:image:alt"]) check(h.includes('="' + t + '"'), "A19: " + f + " has " + t);
}
const m = JSON.parse(read("manifest.json"));
check(m.dir === "ltr" && m.description.includes("Scheme") && m.description.includes("Prolog"), "A19: manifest text and direction");

// A20: diag.html must expect the same Pyodide files that are pinned in get-vendor.js
const diag = read("diag.html"), pins = read("local-server/get-vendor.js");
for (const f of ["pyodide.js", "pyodide.asm.js", "pyodide.asm.wasm", "python_stdlib.zip"]) {
  const sha = (diag.match(new RegExp('"' + f.replace(/\./g, "\\.") + '":\\s*\\{[^}]*sha: "([0-9a-f]{64})"')) || [])[1];
  check(!!sha && pins.includes('"' + f + '": "' + sha + '"'), "A20: diag.html hash of " + f + " matches the pinned one");
}

// A21
for (const k of Object.keys(process.env)) if (/(REST_API|REDIS_REST)_(URL|TOKEN)$/.test(k)) delete process.env[k];
Object.assign(process.env, { SESSION_SECRET: "s".repeat(32), UPSTASH_REDIS_REST_URL: "https://db.example", UPSTASH_REDIS_REST_TOKEN: "t", GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "sec" });
const store = new Map();
const one = ([c, k, v, flag]) => {
  if (c === "GET") return store.get(k) ?? null;
  if (c === "INCR") { store.set(k, (store.get(k) || 0) + 1); return store.get(k); }
  if (c === "SET") { if (flag === "NX" && store.has(k)) return null; store.set(k, v); return "OK"; }
  return 1;
};
globalThis.fetch = async (url, init) => {
  if (!url.startsWith("https://db.example")) return { status: 204 };
  const b = JSON.parse(init.body);
  return { ok: true, json: async () => (url.endsWith("/pipeline") ? b.map((x) => ({ result: one(x) })) : { result: one(b) }) };
};
const auth = require("../api/auth.js"), github = require("../api/github.js");
const post = async (handler, body, ip = "1.2.3.4") => {
  const r = { h: {}, setHeader(k, v) { this.h[k] = v; }, getHeader(k) { return this.h[k]; }, end() {} };
  await handler({ method: "POST", headers: { "x-cronoff": "1", "x-real-ip": ip }, body }, r);
  return r.statusCode;
};
check((await post(auth, { action: "register", username: "g_1234567", password: "tomato-river-42" })) === 409 && !store.has("u:g_1234567"), "A21: a Google style name cannot be registered");
check((await post(auth, { action: "register", username: "g_maya", password: "tomato-river-42" })) === 200, "A21: other g_ names still work");
const login = (username, ip) => post(auth, { action: "login", username, password: "wrong-pass-1" }, ip);
for (let i = 0; i < 100; i++) await login("name" + i, "5.5.5.5");
check((await login("another", "5.5.5.5")) === 429, "A21: one address cannot try many names without end");
for (let i = 0; i < 50; i++) await login("target", "10.0.0." + i);
check((await login("target", "10.0.1.1")) === 429, "A21: many addresses cannot try one name without end");
const revoke = () => post(github, { action: "revoke", token: "x".repeat(40) }, "7.7.7.7");
for (let i = 0; i < 30; i++) await revoke();
check((await revoke()) === 429, "A21: token revoke is rate limited");

process.exit(bad ? 1 : 0);
