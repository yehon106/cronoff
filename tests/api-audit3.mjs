// Audit part 3 (A1-A4): API checks with an in-memory database, no network. Run from the repo root: node tests/api-audit3.mjs
// REDIS_PORT=6379 runs the same checks against a real, EMPTY local Redis (it is flushed).
import { createRequire } from "node:module";
import net from "node:net";
const require = createRequire(import.meta.url);

// ---- the database: a small fake of the commands used, or a real Redis ----
const store = new Map();
function fake([op, ...a]) {
  const k = a[0];
  if (op === "GET") return store.get(k) ?? null;
  if (op === "SET") { if (a.includes("NX") && store.has(k)) return null; store.set(k, String(a[1])); return "OK"; }
  if (op === "DEL") return store.delete(k) ? 1 : 0;
  if (op === "INCR" || op === "DECR") { const n = Number(store.get(k) || 0) + (op === "INCR" ? 1 : -1); store.set(k, String(n)); return n; }
  if (op === "EXPIRE") return 1;
  if (op === "STRLEN") return Buffer.byteLength(store.get(k) || "");
  if (op === "SCAN") { const p = a[2].slice(0, -1); return ["0", [...store.keys()].filter((x) => x.startsWith(p))]; }
  if (op === "EVAL") {
    const n = a[1], keys = a.slice(2, 2 + n), argv = a.slice(2 + n);
    if ((store.get(keys[0]) || "0") !== argv[0]) return 0;
    for (let i = 1; i < n; i++) argv[i] === "" ? store.delete(keys[i]) : store.set(keys[i], argv[i]);
    store.set(keys[0], String(Number(store.get(keys[0]) || 0) + 1));
    return 1;
  }
  throw new Error("unknown " + op);
}
function real(args) {
  return new Promise((ok, no) => {
    const s = net.connect(Number(process.env.REDIS_PORT), "127.0.0.1");
    let buf = Buffer.alloc(0);
    const parse = (i) => {
      const e = buf.indexOf("\r\n", i); if (e < 0) return null;
      const t = String.fromCharCode(buf[i]), line = buf.toString("utf8", i + 1, e); let p = e + 2;
      if (t === "+") return [line, p];
      if (t === ":") return [Number(line), p];
      if (t === "-") return [new Error(line), p];
      if (t === "$") { const n = +line; if (n < 0) return [null, p]; return buf.length < p + n + 2 ? null : [buf.toString("utf8", p, p + n), p + n + 2]; }
      const out = []; for (let k = 0; k < +line; k++) { const r = parse(p); if (!r) return null; out.push(r[0]); p = r[1]; }
      return [out, p];
    };
    s.on("data", (d) => { buf = Buffer.concat([buf, d]); const r = parse(0); if (r) { s.end(); r[0] instanceof Error ? no(r[0]) : ok(r[0]); } });
    s.on("error", no);
    s.write("*" + args.length + "\r\n" + args.map((x) => "$" + Buffer.byteLength(String(x)) + "\r\n" + x + "\r\n").join(""));
  });
}
const run = process.env.REDIS_PORT ? real : async (a) => fake(a);
if (process.env.REDIS_PORT) await run(["FLUSHALL"]);

Object.assign(process.env, { UPSTASH_REDIS_REST_URL: "http://db.test", UPSTASH_REDIS_REST_TOKEN: "t", SESSION_SECRET: "x".repeat(32), RUNNER_URL: "http://runner.test", GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "s" });
global.fetch = async (url, o) => {
  url = String(url);
  if (url.startsWith("http://runner.test")) return new Response(JSON.stringify({ run: { stdout: "ok", stderr: "", code: 0 } }));
  const body = JSON.parse(o.body);
  if (url.endsWith("/pipeline")) { const out = []; for (const c of body) out.push({ result: await run(c) }); return new Response(JSON.stringify(out)); }
  return new Response(JSON.stringify({ result: await run(body) }));
};

const L = require("../api/_lib.js"), files = require("../api/files.js"), runApi = require("../api/run.js"), gh = require("../api/github.js");
let failed = 0;
const check = (ok, why) => { console.log((ok ? "ok   " : "FAIL ") + why); if (!ok) failed++; };
function call(handler, { method = "GET", url = "/", headers = {}, body } = {}) {
  return new Promise((done, no) => {
    const h = {};
    const res = { statusCode: 200, setHeader: (k, v) => (h[k] = v), getHeader: (k) => h[k], end: (t) => { let j = null; try { j = JSON.parse(t); } catch {} done({ status: res.statusCode, j, h }); } };
    Promise.resolve(handler({ method, url, headers: { host: "c.test", ...headers }, body, socket: {} }, res)).catch(no);
  });
}

// ---- A1 ----
const scope = async (url) => new URL((await call(gh, { url })).h.Location).searchParams.get("scope");
check((await scope("/api/github?start=1")) === "gist public_repo", "A1: default sign-in asks for public repositories only");
check((await scope("/api/github?start=1&private=1")) === "gist repo", "A1: private repositories only when asked");

// ---- A2 ----
const post = (headers) => call(runApi, { method: "POST", headers: { origin: "https://c.test", ...headers }, body: { lang: "go", code: "x" } });
check((await call(runApi, { method: "POST", headers: { "x-forwarded-for": "9.9.9.9" }, body: { lang: "go", code: "x" } })).status === 403, "A2: no Origin and no access code is refused");
let codes = [];
for (let i = 0; i < 13; i++) codes.push((await post({ "x-forwarded-for": "1.1.1.1" })).status);
check(codes.filter((s) => s === 200).length === 12 && codes[12] === 429, "A2: 12 runs a minute per visitor");
process.env.RUN_PER_MINUTE = "14";
codes = [];
for (let i = 0; i < 4; i++) codes.push((await post({ "x-forwarded-for": "2.2.2." + i })).status);
check(codes.join() === "200,200,429,429", "A2: one limit for all visitors together (" + codes.join() + ")");
delete process.env.RUN_PER_MINUTE;
process.env.ACCESS_CODE = "right";
for (let i = 0; i < 15; i++) if ((await post({ "x-forwarded-for": "3.3.3.3", "x-access-code": "right" })).status === 401) failed++;
check((await post({ "x-forwarded-for": "3.3.3.3", "x-access-code": "no" })).status === 401, "A2: right codes are not counted as failures");
codes = (await Promise.all(Array.from({ length: 30 }, () => post({ "x-forwarded-for": "4.4.4.4", "x-access-code": "no" })))).map((r) => r.status);
check(codes.filter((s) => s === 401).length === 10 && codes.filter((s) => s === 429).length === 20, "A2: parallel wrong codes stop after 10");
check((await post({ "x-forwarded-for": "4.4.4.4", "x-access-code": "right" })).status === 429, "A2: a blocked visitor stays blocked");
delete process.env.ACCESS_CODE;

// ---- A3 and A4 ----
const res = { h: {}, getHeader() { return this.h.c; }, setHeader(k, v) { this.h.c = v; } };
L.setSession({ headers: { host: "c.test" } }, res, "tester");
const auth = { cookie: String(res.h.c).split(";")[0], "x-cronoff": "1" };
const put = (body) => call(files, { method: "PUT", headers: auth, body });
const get = () => call(files, { headers: auth });
const ver = (cid, add) => call(files, { method: "PUT", url: "/api/files?v=" + cid, headers: auth, body: { add } });

await put({ files: [{ cid: "tab0", name: "a.py", code: "start", base: 0 }] });
const rev = (await get()).j.files[0].rev;
const two = await Promise.all(["one", "two"].map((code) => put({ files: [{ cid: "tab0", name: "a.py", code, base: rev }] })));
check(two.every((r) => r.status === 200) && two.filter((r) => r.j.conflicts.length === 1).length === 1, "A4: of two parallel saves one lands, one is told about the conflict");
await Promise.all([1, 2, 3, 4].map((i) => put({ files: [{ cid: "tab" + i, name: i + ".py", code: "c", base: 0 }] })));
check((await get()).j.files.length === 5, "A4: parallel saves of different tabs are all kept");

const snap = (id, n) => ({ id: "ver_" + id, t: Date.now() + n, kind: "auto", code: "z".repeat(160000) });
const no = await ver("nothere", [snap("aaaaaa", 1)]);
check(no.j.gone === true && (await run(["GET", "v:tester:nothere"])) === null, "A3: no history for a tab that does not exist");

await run(["SET", "v:tester:orphan1", "{}"]);
await run(["DEL", "vclean:tester"]);
await put({ files: [5, 6, 7, 8, 9].map((i) => ({ cid: "tab" + i, name: i + ".py", code: "c", base: 0 })) });
const all = await Promise.all(Array.from({ length: 10 }, (_, i) => ver("tab" + i, [snap("a" + i + "aaaa", 1), snap("b" + i + "aaaa", 2), snap("c" + i + "aaaa", 3)])));
check(all.every((r) => r.status === 200 || r.status === 409), "A3: parallel history writes answer");
for (let i = 0; i < 10; i++) await ver("tab" + i, [snap("d" + i + "aaaa", 4)]);
let total = 0;
for (let i = 0; i < 10; i++) total += await run(["STRLEN", "v:tester:tab" + i]);
check(total > 1000000 && total <= 3000000, "A3: all histories together stay under 3 MB (" + total + ")");
check((await run(["GET", "v:tester:orphan1"])) === null, "A3: an orphaned history is removed");
await put({ files: [], del: [{ cid: "tab9", base: (await get()).j.files.find((f) => f.cid === "tab9").rev }] });
check((await run(["GET", "v:tester:tab9"])) === null, "A3: closing a tab deletes its history");

console.log(failed ? failed + " FAILED" : "all passed");
process.exit(failed ? 1 : 0);
