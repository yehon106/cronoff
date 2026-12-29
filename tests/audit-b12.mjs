// Audit B12: run time limit, state between Python runs, C++ end of input. (Ruby comes from a CDN, so it is not tested here.)
// Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium } from "playwright";
import assert from "node:assert";

const URL = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
const errors = [];
const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
await ctx.addInitScript(() => {
  localStorage.setItem("cronoff-lang", "en");
  if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("pyro-files", JSON.stringify({ files: [{ name: "a.py", code: "", stdin: "" }, { name: "b.cpp", code: "", stdin: "" }], active: 0 })); }
});
const page = await ctx.newPage();
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(URL);
await page.waitForSelector(".cm-content");

async function run(tab, code, stdin = "", want = /finished|time limit/) {
  await page.locator("#tabs .ftab").nth(tab).click();
  await page.locator(".cm-content:visible").first().click();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await page.keyboard.insertText(code);
  await page.fill("#stdinBox", stdin);
  await page.waitForSelector("#run:not([disabled])", { timeout: 120000 });
  await page.click("#run");
  await page.waitForFunction((s) => new RegExp(s).test(document.getElementById("out").textContent), want.source, { timeout: 120000 });
  return page.locator("#out").textContent();
}

await run(0, "import math, json\nmath.pi = 3\njson.dumps = None");
assert.match(await run(0, "import math, json\nprint(math.pi > 3.1, json.dumps(1))"), /True 1/);
console.log("ok python state");

assert.match(await run(1, "#include <iostream>\nusing namespace std;\nint main(){int x,s=0; while(cin>>x){s+=x;} cout<<\"sum=\"<<s;}", "4\n5"), /sum=9/);
console.log("ok c++ end of input");


await page.evaluate(() => localStorage.setItem("cronoff-time-limit", "junk"));
assert.strictEqual(await page.evaluate(() => window.CronoffLimit()), 60);
await page.evaluate(() => localStorage.setItem("cronoff-time-limit", "3"));
assert.match(await run(0, "while True:\n    pass"), /time limit of 3 s/);
// a drawing followed by a silent loop is stopped too
assert.match(await run(0, "import gfx\ngfx.window(200, 200)\ngfx.clear('red')\ngfx.flip()\nwhile True:\n    pass"), /time limit of 3 s/);
console.log("ok time limit");

assert.deepStrictEqual(errors, []);
await browser.close();
