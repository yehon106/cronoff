// Audit A5, A9, A6 and the Part 2 remainders. Serves the site itself with the headers of vercel.json.
import { chromium, devices } from "playwright";
import assert from "node:assert";
import { createServer } from "node:http";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const headers = Object.fromEntries(JSON.parse(read("vercel.json")).headers[0].headers.map((h) => [h.key, h.value]));
const csp = headers["Content-Security-Policy"];
for (const d of ["default-src 'self'", "object-src 'none'", "frame-ancestors 'self'", "worker-src 'self' blob:", "wss:"]) assert(csp.includes(d), "CSP: " + d);
assert(JSON.parse(read("native/src-tauri/tauri.conf.json")).app.security.csp.includes("ipc:"), "native CSP");

const rules = ["runners.js", "app.js"].map((f) => { const m = read(f).match(/\/\^\\\[\|.*?\(nip.*?\/i/); assert(m, "egress rule in " + f); return m[0]; });
assert.strictEqual(rules[0], rules[1], "one egress rule");
const PRIVATE = vm.runInNewContext(rules[0]);
for (const h of ["127.0.0.1.nip.io", "10-0-0-1.sslip.io", "localtest.me", "a.lvh.me.", "app.localhost.direct", "printer.local", "router"]) assert(PRIVATE.test(h), "blocked: " + h);
for (const h of ["example.com", "cdn.jsdelivr.net", "mynip.io", "esm.sh"]) assert(!PRIVATE.test(h), "allowed: " + h);

// A9: what an error report may carry
let cfg;
const sb = { window: {}, Sentry: { init: (c) => { cfg = c; } } };
vm.runInNewContext(read("index.html").match(/<script>\n\/\* Sentry privacy[\s\S]*?<\/script>/)[0].slice(8, -9), sb);
sb.window.sentryOnLoad();
const sent = cfg.beforeSend({ user: { ip_address: "1.2.3.4" }, request: { url: "https://x.test/?a=1#share=CODE", headers: { Referer: "https://x.test/#share=CODE" } } });
assert(!JSON.stringify(sent).includes("CODE") && !sent.user, "report scrubbed");
assert.strictEqual(cfg.beforeBreadcrumb({ category: "console", message: "CODE" }), null);
for (let i = 0; i < 9; i++) cfg.beforeSend({});
assert.strictEqual(cfg.beforeSend({}), null, "report cap");

let hits = 0;
const trap = createServer((q, r) => { hits++; r.end("x"); });
await new Promise((r) => trap.listen(0, "127.0.0.1", r));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".wasm": "application/wasm", ".png": "image/png" };
const site = createServer((q, r) => {
  const rel = decodeURIComponent(q.url.split(/[?#]/)[0]), file = path.join(root, rel === "/" ? "index.html" : rel);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { ...headers, "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(r);
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const URL_ = "http://localhost:" + site.address().port;
const browser = await chromium.launch();

for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
  const context = await browser.newContext({ ...opts, acceptDownloads: true });
  const page = await context.newPage();
  const bad = [];
  page.on("pageerror", (e) => bad.push(e.message));
  page.on("console", (m) => { if (/Content Security Policy/i.test(m.text()) && !/frame-src 'none'|Framing 'http:\/\/127|sentry/i.test(m.text())) bad.push(m.text()); });
  await page.goto(URL_);
  await page.waitForFunction(() => window.CronoffShare);
  const open = async (t) => {
    const body = await page.evaluate((t) => window.CronoffShare._t.pack({ v: 1, m: "f", a: 0, t }), t);
    await page.evaluate((h) => { location.hash = h; }, "#share=" + body);
    await page.waitForTimeout(800);
    await page.click("#run");
  };
  const out = () => page.locator("#output, #out").first().innerText();
  const want = async (re) => {
    for (let i = 0; i < 240; i++) { if (re.test(await out())) return; await page.waitForTimeout(500); }
    assert.fail(name + ": no " + re + " in\n" + (await out()));
  };

  // shared page: its own messages still arrive, and it cannot navigate away
  const to = "http://127.0.0.1:" + trap.address().port + "/leak";
  await open([{ n: "a.html", c: `<p>hi</p><script>console.log("inside", 1 + 1); setTimeout(function () { location.href = "${to}"; }, 100);</script>` }]);
  await want(/inside 2/);
  await page.waitForTimeout(1500);
  assert.strictEqual(hits, 0, name + ": the shared page navigated");

  // https passes the site's own policy, so only the inner "frame-src 'none'" can stop it
  const refused = [];
  page.on("console", (m) => { if (/frame-src 'none'/.test(m.text())) refused.push(m.text()); });
  await open([{ n: "b.html", c: `<script>console.log("second"); setTimeout(function () { location.href = "https://example.invalid/x"; }, 100);</script>` }]);
  await want(/second/);
  await page.waitForTimeout(1500);
  assert(refused.length > 0, name + ": https navigation was not refused by the shield");

  // export: has the tabs, leaves the secrets out
  await page.evaluate(() => { localStorage.setItem("cronoff-live-host", "SECRET1"); localStorage.setItem("cronoff-live-signal", "SECRET2"); localStorage.setItem("cronoff-meta", "KEEPME"); localStorage.setItem("other-site", "NOTOURS"); });
  await page.goto(URL_ + "/privacy.html");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#export")]);
  const text = fs.readFileSync(await dl.path(), "utf8"), data = JSON.parse(text);
  assert.strictEqual(data.kind, "my-data");
  assert.match(text, /KEEPME/);
  assert.doesNotMatch(text, /SECRET|NOTOURS/);
  assert.deepStrictEqual(bad, [], name);
  await context.close();
  console.log("ok   " + name);
}
await browser.close();
site.close(); trap.close();
