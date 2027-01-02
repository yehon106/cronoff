// Phase 7e batch 3. Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium, devices } from "playwright";
import assert from "node:assert";
import { quiet } from "./harness.mjs";

const URL = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
  const context = await browser.newContext(opts);
  await context.addInitScript(() => {
    window.__saves = 0;
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (k === "pyro-files") window.__saves++; return set.call(this, k, v); };
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL);
  await page.waitForSelector("#run:not([disabled])", { timeout: 90000 });
  const editor = page.locator(".cm-content:visible").first();
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("pyro-files")).files[0].code);

  // typing: few writes, nothing lost
  await editor.fill("");
  await page.evaluate(() => { window.__saves = 0; });
  const text = "# abcdefghijklmnopqrstuvwxyz0123456789";
  const t0 = Date.now();
  await editor.pressSequentially(text, { delay: 20 });
  const most = Math.ceil((Date.now() - t0) / 400) + 2;
  await page.waitForFunction((s) => localStorage.getItem("pyro-files").includes(s), text);
  const saves = await page.evaluate(() => window.__saves);
  assert.ok(saves <= most, name + " saves while typing: " + saves + " > " + most);

  // reload right after typing keeps the last keys
  await editor.pressSequentially("XYZ");
  await page.reload();
  await page.waitForSelector("#run:not([disabled])", { timeout: 90000 });
  assert.ok((await stored()).endsWith("XYZ"), name + " last keys kept");

  // Format button follows the tab without a timer
  assert.ok(await page.locator("#fmtBtn").isEnabled(), name + " format enabled");

  // console: scrolling up is not undone by new output
  // (on the phone profile fill() alone keeps the old text after a reload, on main too, so select everything first)
  const setCode = async (c) => { await editor.click(); await page.keyboard.press("Control+a"); await editor.fill(c); };
  await setCode("import time\nfor i in range(300): print(i)\ntime.sleep(2)\nprint('later')");
  await page.click("#run");
  const out = (s) => page.waitForFunction((x) => document.getElementById("out").textContent.includes(x), s, { timeout: 60000 });
  await out("299");
  await quiet(300);
  await page.evaluate(() => { document.getElementById("out").scrollTop = 0; });
  await out("later");
  await quiet(300);
  assert.strictEqual(await page.evaluate(() => document.getElementById("out").scrollTop), 0, name + " stays where the reader is");

  // and it still follows from the bottom
  await page.waitForSelector("#run:not([disabled])");
  await page.click("#run");
  await out("later");
  await quiet(300);
  assert.ok(await page.evaluate(() => { const o = document.getElementById("out"); return o.scrollHeight - o.scrollTop - o.clientHeight < 40; }), name + " follows");

  // the time limit still stops a loop (its timer now starts with the run)
  await page.click("#moreBtn"); await page.click("#palBtn");
  await page.keyboard.type("Run time limit");
  await page.keyboard.press("Enter");
  await page.keyboard.type("10 seconds");
  await page.keyboard.press("Enter");
  await setCode("while True: pass");
  await page.waitForSelector("#run:not([disabled])", { timeout: 90000 });
  await page.click("#run");
  await out("time limit of 10 s exceeded");

  assert.deepStrictEqual(errors, [], name + " page errors");
  console.log("ok", name);
  await context.close();
}
await browser.close();
