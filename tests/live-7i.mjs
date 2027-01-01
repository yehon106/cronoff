// Phase 7i: view only, host rejoin after reload, close for everyone, time limit. Same setup as collab.mjs.
import { chromium, devices } from "playwright";
import { createServer } from "node:http";
import { WebSocketServer, createWebSocketStream } from "ws";
import { Aedes } from "aedes";
import assert from "node:assert";
import { quiet } from "./harness.mjs";

const URL = process.env.URL || "http://localhost:3000", PORT = 18832;
const aedes = typeof Aedes.createBroker === "function" ? await Aedes.createBroker() : new Aedes();
const http = createServer();
new WebSocketServer({ server: http, handleProtocols: (p) => (p.has("mqtt") ? "mqtt" : false) }).on("connection", (ws) => aedes.handle(createWebSocketStream(ws)));
await new Promise((r) => http.listen(PORT, "127.0.0.1", r));
const browser = await chromium.launch();
const errors = [];
async function open(device, url = URL) {
  const ctx = await browser.newContext({ ...device, locale: "en-US", serviceWorkers: "block" });
  await ctx.addInitScript((s) => { localStorage.setItem("cronoff-live-signal", s); localStorage.setItem("cronoff-lang", "en"); }, JSON.stringify({ strategy: "mqtt", urls: ["ws://127.0.0.1:" + PORT] }));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.CronoffLive && document.querySelector(".cm-content"));
  return { ctx, page };
}
const st = (P) => P.page.evaluate(() => window.CronoffLive._t.state());
const until = (P, fn, arg) => P.page.waitForFunction(fn, arg, { timeout: 45000 });
const people = (P, n) => until(P, (n) => window.CronoffLive._t.state()?.people.length === n, n);
const shared = (P, text) => until(P, (t) => window.CronoffLive._t.state()?.text === t, text);
const type = async (P, text) => { await P.page.locator(".cm-content:visible").first().click(); await P.page.keyboard.press("Control+End"); await P.page.keyboard.type(text); };
const live = (P) => P.page.evaluate(() => document.getElementById("liveBtn").click());

for (const [name, device] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["Pixel 7", devices["Pixel 7"]]]) {
  const A = await open(device);
  await A.page.locator(".cm-content:visible").first().click();
  await A.page.keyboard.press("Control+a");
  await A.page.keyboard.press("Delete");
  await type(A, "one");
  await live(A);
  await A.page.check("#lvRo");
  await A.page.selectOption("#lvEnd", "60");
  await A.page.click("#lvGo");
  await until(A, () => document.getElementById("lvLink").value.includes("#live="));
  const hash = (await A.page.inputValue("#lvLink")).replace(/^[^#]*/, "");
  await A.page.click("#lvClose3");

  const B = await open(device, URL + "/" + hash);
  await B.page.click("#lvJoinGo");
  await shared(B, "one"); await people(A, 2);
  await until(B, () => window.CronoffLive._t.state().ro && window.CronoffLive._t.state().end > 0);
  await type(B, "XX");
  await quiet();
  assert.equal((await st(B)).text, "one", "guest cannot type");
  assert.equal((await st(A)).text, "one");
  await type(A, " two");
  await shared(B, "one two");
  console.log("ok view only " + name);

  await A.page.reload();
  await until(A, () => window.CronoffLive && document.getElementById("liveDlg").open);
  await A.page.click("#lvBack");
  await people(A, 2); await people(B, 2);
  await A.page.click("#lvClose3");
  await type(A, "!");
  await shared(B, "one two!"); await shared(A, "one two!");
  console.log("ok rejoin, text not doubled " + name);

  await live(A);
  await A.page.click("#lvEndAll");
  await until(B, () => !window.CronoffLive.active());
  assert.equal(await A.page.evaluate(() => window.CronoffLive.active() || !!localStorage.getItem("cronoff-live-host")), false);
  console.log("ok close for everyone " + name);

  // time limit: move the clock instead of waiting an hour
  await live(A);
  await A.page.selectOption("#lvEnd", "60");
  await A.page.click("#lvGo");
  await until(A, () => window.CronoffLive.active());
  await A.page.evaluate(() => { const now = Date.now.bind(Date); Date.now = () => now() + 3600001; });
  await until(A, () => !window.CronoffLive.active());
  console.log("ok time limit " + name);
  await A.ctx.close(); await B.ctx.close();
}
assert.deepStrictEqual(errors, []);
await browser.close();
process.exit(0);
