// Part 7h: progress window, daily challenge, score and streak, friend links, app share. Needs the local server on :3000.
import { chromium, devices } from "playwright";
import assert from "node:assert";
const URL = process.env.URL || "http://localhost:3000/";
const browser = await chromium.launch();
for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
  const ctx = await browser.newContext({ ...opts, locale: "en-US", serviceWorkers: "block" });
  await ctx.addInitScript(() => { window.shared = []; navigator.share = async (d) => { window.shared.push(d); }; });
  const page = await ctx.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL);
  await page.waitForSelector("#run:not([disabled])", { timeout: 90000 });
  await page.click("#pgBtn"); await page.waitForSelector("#pgStats");
  assert.match(await page.textContent("#pgStats"), /Score: 0 .*streak: 0/);
  assert.strictEqual(await page.locator("#pgPath button").count(), 24);
  await page.click("#pgApp");
  assert.strictEqual((await page.evaluate(() => window.shared[0])).url, "https://cronoff.vercel.app/");
  await page.evaluate(() => { localStorage.setItem("cronoff-progress", JSON.stringify({ ch: {}, ls: { hello: Date.now() } })); window.dispatchEvent(new CustomEvent("cronoff-solved", { detail: { kind: "ls", id: "hello" } })); });
  await page.waitForFunction(() => /Score: 10 .*streak: 1/.test(document.getElementById("pgStats").textContent));
  await page.fill("#pgName", "Noa"); await page.click("#pgShare");
  const link = (await page.evaluate(() => window.shared[1])).url;
  await page.evaluate((h) => { location.hash = h; }, link.slice(link.indexOf("#")));
  await page.waitForFunction(() => /Noa/.test(document.getElementById("pgBoard").textContent) && !location.hash);
  await page.click("#pgDaily");
  await page.waitForSelector("#coach:not([hidden])");
  assert.deepStrictEqual(errors, []);
  console.log("ok " + name);
  await ctx.close();
}
await browser.close();
