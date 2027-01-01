// api/board.js against an in-memory database: join, best time, random nickname, leave.
import assert from "node:assert";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
process.env.KV_REST_API_URL = "http://db.test";
process.env.KV_REST_API_TOKEN = "t";
const sets = {};
const run = ([c, k, ...a]) => {
  if (c === "INCR") return 1;
  if (c === "EXPIRE") return 1;
  const z = (sets[k] = sets[k] || new Map());
  if (c === "ZADD") { const [, s, m] = a; if (!z.has(m) || s < z.get(m)) z.set(m, s); return 1; }
  if (c === "ZREM") return z.delete(a[0]) ? 1 : 0;
  if (c === "ZRANGE") return [...z].sort((x, y) => x[1] - y[1]).slice(a[0], a[1] + 1).flatMap(([m, s]) => [m, String(s)]);
  throw new Error(c);
};
globalThis.fetch = async (_url, o) => ({ ok: true, json: async () => JSON.parse(o.body).map((c) => ({ result: run(c) })) });
const api = require("../api/board.js");
async function post(body, headers = { "x-cronoff": "1" }) {
  const res = { setHeader() {}, end(t) { this.body = JSON.parse(t); } };
  await api({ method: "POST", headers, body, socket: {} }, res);
  return res;
}
const now = Date.now(), d = new Date(now).toISOString().slice(0, 10);
const w = new Date(now - ((new Date(now).getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
const pid = "a".repeat(32);

assert.strictEqual((await post({ a: "list", d, w }, {})).statusCode, 403);
assert.deepStrictEqual((await post({ a: "list", d, w })).body, { d: [], w: [], you: null });
for (const secs of [90, 60, 200]) assert.strictEqual((await post({ a: "put", pid, board: "d", period: d, secs })).statusCode, 200);
let r = (await post({ a: "list", d, w, pid })).body;
assert.strictEqual(r.d.length, 1);
assert.strictEqual(r.d[0].s, 60);
assert.ok(r.d[0].me);
assert.match(r.d[0].n, /^[A-Z][a-z]+ [A-Z][a-z]+ \d\d$/);
assert.ok(!JSON.stringify(sets, (k, v) => (v instanceof Map ? [...v] : v)).includes(pid), "the raw id is stored");
for (const bad of [{ secs: 0 }, { secs: 1.5 }, { period: "2020-01-01" }, { pid: "x" }, { board: "__proto__" }])
  assert.strictEqual((await post({ a: "put", pid, board: "d", period: d, secs: 5, ...bad })).statusCode, 400, JSON.stringify(bad));
assert.strictEqual((await post({ a: "toString" })).statusCode, 400);
await post({ a: "leave", pid });
assert.strictEqual((await post({ a: "list", d, w })).body.d.length, 0);
console.log("ok board api");
