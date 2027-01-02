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
  await page.click("#moreBtn"); await page.click("#pgBtn"); await page.waitForSelector("#pgStats");
  assert.match(await page.textContent("#pgStats"), /Score: 0 .*streak: 0/);
  assert.strictEqual(await page.locator("#pgPath button").count(), 24);
  await page.click("#pgApp");
  assert.strictEqual((await page.evaluate(() => window.shared[0])).url, "https://cronoff.vercel.app/");
  await page.evaluate(() => { localStorage.setItem("cronoff-progress", JSON.stringify({ ch: {}, ls: { hello: Date.now() } })); window.dispatchEvent(new CustomEvent("cronoff-solved", { detail: { kind: "ls", id: "hello" } })); });
  await page.waitForFunction(() => /Score: 10 .*streak: 1/.test(document.getElementById("pgStats").textContent));
  await page.fill("#pgName", "Noa"); await page.click("#pgShare");
  const link = (await page.evaluate(() => window.shared[1])).url;
  await page.evaluate((h) => { location.hash = h; }, link.slice(link.indexOf("#")));
  await page.waitForSelector("#pgAsk");   // a friend link asks first
  assert.strictEqual(await page.evaluate(() => (JSON.parse(localStorage.getItem("cronoff-meta")).friends || []).length), 0);
  await page.click("#pgAdd");
  await page.waitForFunction(() => /Noa/.test(document.getElementById("pgBoard").textContent) && !location.hash);
  assert.strictEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("cronoff-meta")).friends.length), 1);
  // damaged saved data does not break the window
  await page.evaluate(() => { localStorage.setItem("cronoff-meta", JSON.stringify({ days: "x", daily: 5, friends: [null, { n: 1 }, "x"] })); localStorage.setItem("cronoff-progress", JSON.stringify({ ls: "abc", ch: { x: "y" } })); });
  await page.keyboard.press("Escape"); await page.click("#moreBtn"); await page.click("#pgBtn");
  await page.waitForFunction(() => /Score: 0 /.test(document.getElementById("pgStats").textContent));
  await page.click("#pgDaily");
  await page.waitForSelector("#coach:not([hidden])");
  assert.deepStrictEqual(errors, []);
  console.log("ok " + name);
  await ctx.close();
}
// Every interface language has its own Progress window text and direction.
{
  const ctx = await browser.newContext({ locale: "en-US", serviceWorkers: "block" });
  const page = await ctx.newPage();
  await page.goto(URL);
  await page.waitForSelector("#pgBtn", { state: "attached" });
  const codes = await page.evaluate(() => window.CronoffI18n.languages.map((l) => [l.code, l.dir]));
  for (const [code, dir] of codes) {
    await page.evaluate((c) => window.CronoffI18n.setLang(c), code);
    await page.waitForFunction((c) => window.CronoffI18n && window.CronoffI18n.lang === c, code);   // a new language reloads the page
    await page.waitForLoadState("load"); await page.waitForSelector("#pgBtn", { state: "attached" });
    if (code !== "en") await page.waitForFunction(() => document.getElementById("pgBtn").textContent !== "Progress");
    await page.click("#moreBtn"); await page.click("#pgBtn"); await page.waitForSelector("#pgStats");
    assert.strictEqual(await page.getAttribute("#pgDlg", "dir"), dir, code);
    if (code !== "en") assert.doesNotMatch(await page.textContent("#pgDlg h2"), /Your progress/, code);
    await page.keyboard.press("Escape");
  }
  console.log("ok languages " + codes.length);
  await ctx.close();
}
await browser.close();
