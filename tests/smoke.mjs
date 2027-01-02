// Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium, devices } from "playwright";
import assert from "node:assert";

const URL = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
  const page = await (await browser.newContext(opts)).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL);
  const palette = async (cmd, item) => {
    await page.click("#moreBtn"); await page.click("#palBtn");
    await page.keyboard.type(cmd);
    await page.keyboard.press("Enter");
    if (item) { await page.keyboard.type(item); await page.keyboard.press("Enter"); }
  };
  const run = async () => {
    await page.waitForSelector("#run:not([disabled])", { timeout: 90000 });
    await page.click("#run");
  };
  const out = (re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById("out").textContent), re, { timeout: 60000 });

  await palette("New from template", "bubble");
  await run();
  await out("1, 2, 5, 7, 9");
  await out("finished in \\d+\\.\\d\\d s");

  await palette("Run time limit", "10 seconds");
  await palette("New from template", "bubble");
  await page.locator(".cm-content:visible").first().fill("while (true) {}");
  await run();
  await out("time limit of 10 s exceeded");

  await palette("Search all tabs", "while");
  assert.deepStrictEqual(errors, [], name + " page errors");
  console.log("ok", name);
}
await browser.close();
