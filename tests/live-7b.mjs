// Phase 7b: live connection and safety. Same setup as collab.mjs (local server on :3000, local MQTT broker).
import { chromium } from "playwright";
import { createServer } from "node:http";
import { WebSocketServer, createWebSocketStream } from "ws";
import { Aedes } from "aedes";
import assert from "node:assert";
import { quiet, sleep, until } from "./harness.mjs";

const URL = process.env.URL || "http://localhost:3000", PORT = 18831;
const aedes = typeof Aedes.createBroker === "function" ? await Aedes.createBroker() : new Aedes();
const http = createServer();
const wss = new WebSocketServer({ server: http, handleProtocols: (p) => (p.has("mqtt") ? "mqtt" : false) });
wss.on("connection", (ws) => aedes.handle(createWebSocketStream(ws)));
await new Promise((r) => http.listen(PORT, "127.0.0.1", r));
const browser = await chromium.launch();
const errors = [];
async function open(extra = {}, url = URL) {
  const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
  await ctx.addInitScript((kv) => { for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v); },
    { "cronoff-live-signal": JSON.stringify({ strategy: "mqtt", urls: ["ws://127.0.0.1:" + PORT] }), "cronoff-lang": "en", ...extra });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.CronoffLive && document.querySelector(".cm-content"));
  return { ctx, page };
}
const msg = (P, re, timeout = 30000) => P.page.waitForFunction((r) => new RegExp(r).test(document.getElementById("liveMsg").textContent), re.source, { timeout });
const st = (P) => P.page.evaluate(() => window.CronoffLive._t.state());
async function host(name, extra) {
  const A = await open(extra);
  await A.page.locator(".cm-content:visible").first().click();
  await A.page.keyboard.type("one");
  await A.page.evaluate(() => document.getElementById("liveBtn").click());
  await A.page.fill("#lvName", name);
  await A.page.click("#lvGo");
  await A.page.waitForFunction(() => document.getElementById("lvLink").value.includes("#live="));
  A.hash = (await A.page.inputValue("#lvLink")).replace(/^[^#]*/, "");
  await A.page.click("#lvClose3");
  return A;
}
async function join(hash, name, extra) {
  const B = await open(extra, URL + "/" + hash);
  await B.page.fill("#lvName2", name);
  await B.page.click("#lvJoinGo");
  return B;
}

// wrong link: a clear reason, Retry, and leaving removes the empty tab
{
  const B = await open({ "cronoff-live-timeout": "3000" }, URL + "/#live=aaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbb.cccccccccccccccccccccccccc");
  const tabs = await B.page.locator(".ftab").count();
  await B.page.click("#lvJoinGo");
  await msg(B, /Nobody answered/);
  await B.page.click("#liveRetry");
  await msg(B, /Looking for/);
  await msg(B, /Nobody answered/);
  await B.page.click("#liveLeave");
  assert.equal(await B.page.locator(".ftab").count(), tabs, "empty tab removed");
  assert.match(await B.page.locator("#toast").textContent(), /Stopped joining/);
  await B.ctx.close(); console.log("ok wrong link");
}
// three people, hostile and equal names, unique colours, tab close, reload
{
  const A = await host("Ann");
  const B = await join(A.hash, "Ann\u202e\u200b");
  await msg(A, /People here: 2/);
  const C = await join(A.hash, "<img src=x>");
  for (const P of [A, B, C]) await msg(P, /People here: 3/);
  const names = (await st(A)).people;
  assert.equal(new Set(names).size, 3, "unique names " + names);
  assert.ok(names.every((n) => !/[<>\u202e\u200b]/.test(n)), "clean names " + names);
  const colors = await A.page.$$eval(".liveChip", (l) => l.map((e) => e.style.getPropertyValue("--rc")));
  assert.equal(new Set(colors).size, 3, "unique colours");
  // simultaneous edits converge
  for (const [P, t] of [[A, "A"], [B, "B"], [C, "C"]]) { await P.page.locator(".cm-content:visible").first().click(); await P.page.keyboard.press("Control+End"); }
  await Promise.all([A, B, C].map((P, i) => P.page.keyboard.type("abc"[i].repeat(5), { delay: 30 })));
  await until(async () => { const t = await Promise.all([A, B, C].map(async (P) => (await st(P)).text)); return t[0] === t[1] && t[1] === t[2] && t[0].length === 18; }, "the three texts to converge", 20000).catch(() => {});
  const texts = await Promise.all([A, B, C].map(async (P) => (await st(P)).text));
  assert.ok(texts[0] === texts[1] && texts[1] === texts[2] && texts[0].length === 18, "converge " + texts);
  await C.page.close();
  await msg(A, /People here: 2/, 10000);
  await B.page.reload();
  await msg(A, /Waiting for others/, 10000);
  await A.ctx.close(); await B.ctx.close(); await C.ctx.close(); console.log("ok three people");
}
// full room
{
  const max = { "cronoff-live-max": "2" };
  const A = await host("Ann", max), B = await join(A.hash, "Bob", max);
  await msg(A, /People here: 2/);
  const C = await join(A.hash, "Cat", max);
  await C.page.waitForFunction(() => /session is full/.test(document.getElementById("lvStatus").textContent), null, { timeout: 30000 });
  await quiet();
  assert.equal((await st(A)).people.length, 2);
  assert.equal((await st(B)).people.length, 2);
  await A.ctx.close(); await B.ctx.close(); await C.ctx.close(); console.log("ok full room");
}
// cancel while the library is loading
{
  const A = await open();
  await A.page.route("**/collab-lib.js", async (r) => { await sleep(3000); await r.continue(); });
  await A.page.evaluate(() => document.getElementById("liveBtn").click());
  await A.page.click("#lvGo");
  await A.page.click("#lvCancelWait");
  await quiet(4000);
  assert.equal(await A.page.evaluate(() => window.CronoffLive.active()), false);
  await A.ctx.close(); console.log("ok cancel");
}
assert.deepStrictEqual(errors, []);
await browser.close();
await new Promise((r) => { wss.close(); http.close(r); aedes.close(); });
process.exit(0);
