// Big audit part 1. Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium } from "playwright";
import assert from "node:assert";
import { openShare } from "./harness.mjs";

const URL = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
const context = await browser.newContext({ serviceWorkers: "block" });
const page = await context.newPage();
let posts = 0;
await page.route("**/api/run", (route) => {
  const post = route.request().method() === "POST";
  if (post) posts++;
  route.fulfill({ json: post ? { stdout: "ran\n", code: 0 } : { ready: true, local: true } });
});
await page.goto(URL);
await page.waitForFunction(() => window.CronoffShare);
const body = await page.evaluate(() => window.CronoffShare._t.pack({ v: 1, m: "f", a: 0, t: [{ n: "Main.java", c: "class Main {}" }] }));
await openShare(page, "#share=" + body);
await page.waitForFunction(() => !document.querySelector("#run").disabled);

// shared Java never reaches the local server before Trust
await page.click("#run");
await page.getByText("would run outside safe mode").waitFor();
assert.equal(posts, 0);

await page.locator("#shareBar button", { hasText: "Trust this code" }).click();
await page.getByRole("button", { name: "Trust this code" }).last().click();
await page.click("#run");
await page.getByText("--- finished ---").waitFor();
assert.equal(posts, 1);
console.log("ok: shared server-language code needs Trust on a local server");
await browser.close();
