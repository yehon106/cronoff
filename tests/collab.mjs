// Phase 6 browser test: live pair coding between two separate browsers, with a real WebRTC connection.
// Start the local server first (node local-server/cronoff-server.js --port 3000). Needs:  npm install --no-save playwright aedes ws
// The free public relays cannot be used in tests, so a small MQTT broker runs on this machine and both browsers are pointed at it
// through localStorage "cronoff-live-signal" (the same setting a person can use to run their own broker).
import { chromium, devices } from "playwright";
import { createServer } from "node:http";
import { WebSocketServer, createWebSocketStream } from "ws";
import { Aedes } from "aedes";
import assert from "node:assert";
import fs from "node:fs";

const URL = process.env.URL || "http://localhost:3000";
const PORT = 18830;
const aedes = typeof Aedes.createBroker === "function" ? await Aedes.createBroker() : new Aedes();
const http = createServer();
const wss = new WebSocketServer({ server: http, handleProtocols: (p) => (p.has("mqtt") ? "mqtt" : false) });
wss.on("connection", (ws) => aedes.handle(createWebSocketStream(ws)));
await new Promise((r) => http.listen(PORT, "127.0.0.1", r));

const browser = await chromium.launch();
const SIGNAL = JSON.stringify({ strategy: "mqtt", urls: ["ws://127.0.0.1:" + PORT] });

async function open(opts, signal, url) {
  const ctx = await browser.newContext({ ...opts, locale: "en-US" });
  opened.push(ctx);
  await ctx.addInitScript(([s, c]) => { try { localStorage.setItem("cronoff-live-signal", s); localStorage.setItem("cronoff-lang", c); } catch (e) {} }, [signal, "en"]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url || URL);
  await page.waitForSelector(".cm-content");
  await page.waitForFunction(() => window.CronoffLive);
  await page.evaluate(() => {   // a toast is gone after 2 s: keep every message so a slow machine cannot miss one
    window.__toasts = [];
    const t = document.getElementById("toast");
    new MutationObserver(() => { if (t.textContent) window.__toasts.push(t.textContent); }).observe(t, { childList: true, characterData: true, subtree: true });
  });
  return { ctx, page, errors };
}
const text = (page) => page.evaluate(() => document.querySelector(".cm-content").cmView ? "" : [...document.querySelectorAll(".cm-line")].filter((l) => l.offsetParent).map((l) => l.textContent).join("\n"));
const waitText = (page, want, ms = 20000) => page.waitForFunction((w) => [...document.querySelectorAll(".cm-line")].filter((l) => l.offsetParent).map((l) => l.textContent).join("\n").replace(/\u200b/g, "") === w, want, { timeout: ms });

// Press Enter and wait for the new line. On Android, CodeMirror applies Enter a moment after the key, so text typed
// straight after it can arrive first and the line break is lost.
const lineCount = (page) => page.evaluate(() => [...document.querySelectorAll(".cm-line")].filter((l) => l.offsetParent).length);
const newLine = async (page) => {
  const n = await lineCount(page);
  await page.keyboard.press("Enter");
  await page.waitForFunction((n) => [...document.querySelectorAll(".cm-line")].filter((l) => l.offsetParent).length > n, n);
};

// A failed round leaves a screenshot and the page state in test-results/, closes its browsers and lets the other round run.
let opened = [], failed = 0;
async function keep(label) {
  fs.mkdirSync("test-results", { recursive: true });
  for (const [i, ctx] of opened.entries()) for (const page of ctx.pages()) {
    try {
      await page.screenshot({ path: `test-results/${label}-${i}.png` });
      fs.writeFileSync(`test-results/${label}-${i}.json`, JSON.stringify(await page.evaluate(() => ({ live: (document.getElementById("liveMsg") || {}).textContent, toasts: window.__toasts, out: (document.getElementById("out") || {}).textContent })), null, 1));
    } catch (e) {}
  }
}
// Waits poll on a timer (animation frames can stall in a page that is not in front).
const until = (page, fn, arg, timeout = 45000) => page.waitForFunction(fn, arg, { polling: 100, timeout });

for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
  opened = [];
  try {
    const A = await open(opts, SIGNAL);
    // A types, then starts a live session on this tab
    await A.page.locator(".cm-content:visible").first().click();
    await A.page.keyboard.type("print('hello')");
    await A.page.evaluate(() => document.getElementById("liveBtn").click());
    await A.page.fill("#lvName", "Ann");
    await A.page.click("#lvGo");
    await A.page.waitForFunction(() => document.getElementById("lvLink").value.includes("#live="));
    const link = await A.page.inputValue("#lvLink");
    assert.match(link, /#live=[a-z2-7]{16}\.[a-z2-7]{16}\.[a-z2-7]{26}$/, name + ": link shape");
    await A.page.click("#lvClose3");
    assert.equal(await A.page.locator("#liveBar").isVisible(), true, name + ": live bar visible");

    // B opens the link: asked first, then gets a NEW tab with the code
    const B = await open(opts, SIGNAL, URL + "/" + link.slice(link.indexOf("#")));
    await B.page.waitForSelector("#liveDlg[open] #lvJoin:not([hidden])");
    await B.page.fill("#lvName2", "Bob");
    const before = await B.page.locator(".ftab").count();
    await B.page.click("#lvJoinGo");
    await waitText(B.page, "print('hello')");
    assert.equal(await B.page.locator(".ftab").count(), before + 1, name + ": joining opens a new tab");
    await B.page.waitForFunction(() => /People here: 2/.test(document.getElementById("liveMsg").textContent), null, { timeout: 20000 });
    await A.page.waitForFunction(() => /People here: 2/.test(document.getElementById("liveMsg").textContent), null, { timeout: 20000 });
    assert.match(await B.page.locator(".ftab.active").innerText(), /main.*\.py/, name + ": the guest is on the joined tab");

    // the guest's tab is untrusted: safe mode, no trust button while live
    // saved flags are written a moment later: wait for the expected value instead of sleeping
    const flags = async (P, index, want, why) => {
      await until(P.page, ([i, w]) => { const f = JSON.parse(localStorage.getItem("pyro-files")).files.at(i); return !!f.un === w.un && !!f.lv === w.lv; }, [index, want]).catch((e) => { throw new Error(name + ": " + why + " (" + e.message + ")"); });
    };
    await flags(B, -1, { un: true, lv: true }, "guest tab runs in safe mode");
    assert.equal(await B.page.locator("#shTrust").isVisible(), false, name + ": no trust button while live");
    await flags(A, 0, { un: false, lv: false }, "host is trusted before anyone else edits");

    // while live there is no second bar (it squeezed the editor away on a phone); the terminal says it is safe mode
    assert.equal(await B.page.locator("#shareBar").isVisible(), false, name + ": no share bar on a live tab");
    assert.match(await B.page.locator("#out").innerText(), /Safe mode/, name + ": guest is told");
    const room = await B.page.evaluate(() => [...document.querySelectorAll(".cm-scroller")].find((e) => e.offsetParent).getBoundingClientRect().height);
    assert.ok(room >= 40, name + ": the live editor has room (" + room + "px)");

    // both directions, and a merge of two edits made at the same time
    await B.page.locator(".cm-content:visible").first().click();
    await B.page.keyboard.press("Control+End");
    await newLine(B.page);
    await B.page.keyboard.type("print('from bob')");
    await waitText(A.page, "print('hello')\nprint('from bob')");
    await flags(A, 0, { un: true, lv: true }, "host tab is untrusted after a guest edit");
    assert.equal(await A.page.locator("#shareBar").isVisible(), false, name + ": no share bar on the host's live tab");
    await A.page.locator(".cm-content:visible").first().click();
    await A.page.keyboard.press("Control+Home");
    await A.page.keyboard.type("# top");
    await newLine(A.page);
    await waitText(B.page, "# top\nprint('hello')\nprint('from bob')");

    // the other person's cursor is drawn, with the name
    await B.page.keyboard.type("x");
    await A.page.waitForSelector('.cm-rc[data-name="Bob"], .cm-rcl[data-name="Bob"]', { timeout: 10000 });

    // nothing runs by itself
    assert.equal((await A.page.locator("#out").innerText()).includes("hello"), false, name + ": host output empty");
    assert.equal((await B.page.locator("#out").innerText()).includes("hello"), false, name + ": guest output empty");

    // a paste over the cap is refused before it is sent, and nobody is disconnected
    const was = await text(A.page);
    await A.page.locator(".cm-content:visible").first().click();
    await A.page.evaluate(() => {
      const dt = new DataTransfer(); dt.setData("text/plain", "z".repeat(400001));
      [...document.querySelectorAll(".cm-content")].find((c) => c.offsetParent).dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await until(A.page, () => window.__toasts.some((m) => /Nobody was disconnected/.test(m)));
    assert.equal(await text(A.page), was, name + ": big paste not added");
    // a later edit arrives after anything sent before it, so once B has it, a leaked paste would be there too
    await A.page.keyboard.press("Control+End");
    await A.page.keyboard.type("q");
    await waitText(B.page, was + "q");
    for (const P of [A, B]) assert.match(await P.page.locator("#liveMsg").textContent(), /People here: 2/, name + ": both still connected");

    // offline: clear message, edits are kept and shared again when the network is back
    await B.ctx.setOffline(true);
    await B.page.waitForFunction(() => /offline/i.test(document.getElementById("liveMsg").textContent), null, { timeout: 10000 });
    await B.ctx.setOffline(false);

    // leaving: the tab stays, as an ordinary tab, and edits stop travelling
    const keep = await text(A.page);
    await B.page.click("#liveLeave");
    assert.equal(await B.page.locator("#liveBar").isVisible(), false, name + ": bar gone after leave");
    await B.page.locator(".cm-content:visible").first().click();
    await B.page.keyboard.type("ZZZ");
    await until(A.page, () => window.CronoffLive._t.state().people.length === 1);   // B is gone: nothing more can arrive
    assert.equal((await text(A.page)).includes("ZZZ"), false, name + ": edits after leaving stay local");
    assert.ok(keep.length > 0);

    // after leaving, safe mode stays (also after a reload) until the person trusts the code
    await until(B.page, () => JSON.parse(localStorage.getItem("pyro-files")).files.at(-1).un === true);
    await B.page.reload();
    await B.page.waitForSelector("#shTrust:not([hidden])");
    await B.page.click("#shTrust");
    await B.page.getByRole("button", { name: "Trust this code" }).last().click();
    await B.page.waitForFunction(() => document.getElementById("shTrust").hidden);
    await flags(B, -1, { un: false, lv: false }, "trusted");
    assert.deepStrictEqual(A.errors.concat(B.errors), [], name + " page errors");
    await A.ctx.close(); await B.ctx.close();
    console.log("ok live", name);

    // failure messages: nothing reachable, and offline at the start
    const D = await open(opts, JSON.stringify({ strategy: "mqtt", urls: ["ws://127.0.0.1:1"] }));
    await D.page.evaluate(() => document.getElementById("liveBtn").click());
    await D.page.click("#lvGo");
    await D.page.waitForFunction(() => /Could not reach the free connection servers/.test(document.getElementById("liveMsg").textContent), null, { timeout: 30000 });
    await D.ctx.close();
    const E = await open(opts, SIGNAL);
    await E.ctx.setOffline(true);
    await E.page.evaluate(() => document.getElementById("liveBtn").click());
    await E.page.click("#lvGo");
    await E.page.waitForFunction(() => /You are offline/.test(document.getElementById("lvStatus").textContent));
    await E.ctx.close();
    console.log("ok messages", name);
  } catch (e) {
    failed++;
    console.error("FAIL", name, e);
    await keep("collab-" + name);
  } finally {
    for (const ctx of opened) await ctx.close().catch(() => {});
  }
}
await browser.close();
await new Promise((r) => { wss.close(); http.close(r); aedes.close(); });
process.exit(failed ? 1 : 0);
