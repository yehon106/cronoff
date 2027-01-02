// Part 7d batch 4a: share links. Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium, devices } from "playwright";
import assert from "node:assert";
import { openShare } from "./harness.mjs";

const URL = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
  const context = await browser.newContext(opts);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL);
  await page.waitForFunction(() => window.CronoffShare);
  const tabs = page.locator("#tabs .ftab");
  const link = (tab) => page.evaluate((t) => window.CronoffShare._t.pack({ v: 1, m: "f", a: 0, t }), tab);
  const open = (hash) => openShare(page, hash);

  // the dialog says when the Input text goes into the link
  await page.click("#moreBtn"); await page.click("#shareBtn");
  assert.equal(await page.locator("#shStdin").isVisible(), false, name);
  await page.click("#shClose");

  // opening a link adds the tab and takes the code out of the address
  const body = await link([{ n: "a.js", c: "console.log(1)", i: "5" }]);
  await open("#share=" + body);
  assert.equal(await tabs.count(), 2, name);
  assert.equal(await page.evaluate(() => location.hash), "", name);
  await page.click("#moreBtn"); await page.click("#shareBtn");
  assert.equal(await page.locator("#shStdin").isVisible(), true, name);
  await page.click("#shClose");

  // the warning survives a reload
  await page.reload();
  await page.waitForFunction(() => window.CronoffShare);
  await page.locator("#shareBar").waitFor({ state: "visible" });

  // the same link again does not add a second tab
  await open("#share=" + body);
  assert.equal(await tabs.count(), 2, name);

  // %-encoded links open, also encoded twice
  const b2 = await link([{ n: "b.js", c: "console.log(2)" }]);
  await open("#share%3D" + b2.replace(/\./g, "%2E"));
  assert.equal(await tabs.count(), 3, name);
  const b3 = await link([{ n: "c.js", c: "console.log(3)" }]);
  await open("#share%253D" + b3.replace(/\./g, "%252E"));
  assert.equal(await tabs.count(), 4, name);

  // too big for the receiver: no link is made
  const big = await page.evaluate(() => window.CronoffShare._t.pack({ v: 1, m: "f", a: 0, t: [{ n: "x", c: "x".repeat(2 * 1024 * 1024) }] }).then(() => "ok", (e) => e.shareCode));
  assert.equal(big, "big", name);

  // a broken link says why
  await open("#share=v1.z.@@@@");
  assert.match(await page.locator("#shMsg").textContent(), /Could not open the shared link\. /, name);

  assert.deepEqual(errors, [], name);
  console.log("ok:", name);
  await context.close();
}
await browser.close();
