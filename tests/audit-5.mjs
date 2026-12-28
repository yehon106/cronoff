// Audit part 5 (L5-L10). Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium } from "playwright";
import assert from "node:assert";

const URL = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
const context = await browser.newContext({ serviceWorkers: "block" });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(URL);
await page.waitForFunction(() => window.CronoffTests);
const editor = () => page.locator(".cm-content:visible").first();

// L5: an emptied lesson tab gets the starter code again when the lesson is opened
await page.evaluate(() => window.CronoffTests.openLesson("variables"));
await page.waitForFunction(() => [...document.querySelectorAll(".cm-content")].some((e) => e.innerText.includes("Ada")));
await editor().click();
await page.keyboard.press("Control+a");
await page.keyboard.press("Delete");
await page.evaluate(() => window.CronoffTests.openLesson("variables"));
await page.waitForFunction(() => [...document.querySelectorAll(".cm-content")].some((e) => e.innerText.includes("Ada")), null, { timeout: 10000 });

// L8: the share link is shown in a field
await page.click("#shareBtn");
await page.waitForSelector("#shUrl:visible");
assert.match(await page.inputValue("#shUrl"), /^https?:\/\/.+#/);
await page.click("#shClose");

// L7: the tab limit is explained
for (let i = 0; i < 12 && (await page.locator(".ftab").count()) < 12; i++) await page.click("#newTab");
assert.equal(await page.getAttribute("#newTab", "aria-disabled"), "true");
assert.match(await page.getAttribute("#newTab", "title"), /12/);
await page.click("#newTab", { force: true });
await page.waitForSelector("dialog[open]");
assert.equal(await page.locator(".ftab").count(), 12);

// L6: main without a return gives no error
const out = await page.evaluate(async () => {
  const src = document.getElementById("w-cpp").textContent;
  const code = src.slice(src.indexOf("function returnZero"), src.indexOf("const LANG"));
  await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "/jscpp.js"; s.onload = ok; s.onerror = no; document.head.append(s); });
  const returnZero = new Function(code + "return returnZero;")();
  let text = "";
  window.JSCPP.run(returnZero('#include <iostream>\nusing namespace std;\nint main() {\n  if (1) { cout << "}"; } // }\n}\n'), "", { stdio: { write: (s) => { text += s; } } });
  return text;
});
assert.equal(out, "}");

// L10: Ruby asks before its first big download
const fresh = await (await browser.newContext({ serviceWorkers: "block" })).newPage();
let asked = false;
fresh.on("request", (r) => { if (r.url().includes("ruby+stdlib.wasm") && r.method() === "GET") asked = true; });
await fresh.goto(URL);
await fresh.waitForFunction(() => window.CronoffTests);
await fresh.click("#newTab");
await fresh.selectOption("#lang", "rb");
await fresh.waitForSelector("dialog[open]");
assert.match(await fresh.locator("dialog[open]").innerText(), /30 MB/);
assert.equal(asked, false);

// L9: the branded 404 page
await page.goto(URL + "/404.html");
assert.equal(await page.getAttribute("a", "href"), "/");

assert.deepEqual(errors, []);
await browser.close();
console.log("audit-5: ok");
