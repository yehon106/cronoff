// The split page and the language pages. Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium, devices } from "playwright";
import assert from "node:assert";

const URL = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
  const context = await browser.newContext(opts);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const ready = async () => {
    await page.waitForSelector("#run:not([disabled])", { timeout: 90000 });
    assert.ok(await page.evaluate(() => !!document.getElementById("w-common") && document.querySelectorAll("script[data-game]").length === 7), name + ": runner blocks");
    assert.strictEqual(await page.evaluate(() => getComputedStyle(document.body).display !== "" && [...document.styleSheets].some((s) => (s.href || "").includes("/style.css"))), true, name + ": style.css");
  };

  await page.goto(URL);
  await ready();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(async () => {
    for (const f of ["/style.css", "/runners.js", "/layout.js", "/app.js"]) if (!(await caches.match(f, { ignoreSearch: true }))) return false;
    return !!navigator.serviceWorker.controller;
  }, null, { timeout: 60000 });
  await context.setOffline(true);
  await page.reload();
  await ready();
  await context.setOffline(false);
  assert.deepStrictEqual(errors, [], name + " page errors");

  await page.goto(URL + "/about-he.html");
  assert.strictEqual(await page.getAttribute("html", "dir"), "rtl");
  assert.strictEqual(await page.locator('link[hreflang]').count(), 21);
  await page.click("a.cta");
  await ready();
  await page.waitForFunction(() => document.documentElement.lang === "he");
  // a language chosen on this device wins over the link
  assert.strictEqual(await page.evaluate(() => localStorage.getItem("cronoff-lang")), null, "a link must not save the language");
  await page.evaluate(() => localStorage.setItem("cronoff-lang", "he"));
  await page.goto(URL + "/?lang=fr");
  await ready();
  assert.strictEqual(await page.getAttribute("html", "lang"), "he");
  assert.deepStrictEqual(errors, [], name + " page errors");
  console.log("ok", name);
  await context.close();
}
await browser.close();
