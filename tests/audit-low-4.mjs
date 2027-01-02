// Audit L11-L14. Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium } from "playwright";
import assert from "node:assert";

const URL = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "he-IL" })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(URL);
await page.waitForSelector("#run:not([disabled])", { timeout: 90000 });

// L11, L12
await page.waitForFunction(() => /[\u0590-\u05ff]/.test(document.title), null, { timeout: 20000 });
await page.click("#moreBtn"); await page.click("#fsBtn");
assert.match(await page.locator("#fsSaveAll").textContent(), /[\u0590-\u05ff].*\(zip\)/, "L12 Save all (zip) is translated");
await page.click("#fsHide");

// L14
assert.ok(!(await page.locator("#resetAll").isVisible()), "L14 rare buttons start hidden");
await page.click("#moreBtn");
assert.ok(await page.locator("#resetAll").isVisible(), "L14 More shows them");
await page.keyboard.press("Escape");
assert.ok(!(await page.locator("#resetAll").isVisible()), "L14 Escape hides them again");

// L12: typing the closing tag by hand leaves one closing tag
await page.selectOption("#lang", "html");
await page.locator("#cm .cm-content").click();
await page.keyboard.press("Control+a");
await page.keyboard.press("Delete");
await page.keyboard.type("<h1>Hi</h1>");
const text = (await page.locator("#cm .cm-content").innerText()).trim();
assert.strictEqual(text, "<h1>Hi</h1>", "L12 one closing tag");

// L13: the checkbox and its words have room, and the expiry list is on its own line
await page.click("#moreBtn"); await page.click("#liveBtn");
const box = await page.locator("#lvRo").boundingBox(), words = await page.locator("#lvRoT").boundingBox();
assert.ok(box.x - (words.x + words.width) >= 6, "L13 gap between checkbox and words in right-to-left");
assert.strictEqual(await page.locator("#lvEnd").evaluate((el) => getComputedStyle(el).display), "block", "L13 expiry list on its own line");
await page.screenshot({ path: "/tmp/live.png" });

assert.deepStrictEqual(errors, []);
await browser.close();
console.log("audit-low-4 ok");
