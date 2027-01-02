// Part 7d batch 1: run, output and input. Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium, devices } from "playwright";
import assert from "node:assert";

const URL = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
  const page = await (await browser.newContext(opts)).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL);

  const open = async (file) => {          // a new tab with this file name (made from a template, then renamed by the language picker)
    await page.click("#moreBtn"); await page.click("#palBtn");
    await page.keyboard.type("New from template");
    await page.keyboard.press("Enter");
    await page.keyboard.type("bubble");
    await page.keyboard.press("Enter");
    await page.selectOption("#lang", file);
  };
  const run = async (code, expect, stdin) => {
    await page.locator(".cm-content:visible").first().click();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Delete");
    await page.keyboard.insertText(code);
    await page.evaluate((v) => { const b = document.getElementById("stdinBox") || document.querySelector("#stdinPanel textarea"); b.value = v; b.dispatchEvent(new Event("input", { bubbles: true })); }, stdin || "");
    await page.waitForSelector("#run:not([disabled])", { timeout: 120000 });
    await page.click("#run");
    await page.waitForFunction(() => /finished|time limit/.test(document.getElementById("out").textContent), null, { timeout: 120000 });
    const text = await page.locator("#out").textContent();
    assert.match(text, expect, name + ": " + code + "\n" + text.slice(0, 600));
    return text;
  };

  await open("js");
  await run("globalThis.leak = 1; console.log('set')", /set/);
  await run("console.log(typeof globalThis.leak)", /undefined/);
  await run("console.log(new Array(1e6).fill(7))", /999900 more items/);
  await run("console.log(new Uint8Array(1e7))", /9999900 more items/);
  await run("fetch('" + URL + "/manifest.json').then(r => r.json()).then(j => console.log('got', typeof j))", /got object[\s\S]*finished/);
  await run("fetch('/nope').then(r => r.text())", /TypeError[\s\S]*finished/);   // an error nobody caught must still show
  await run("const s = input(); console.log(s.length, s.slice(-2))", /100000 éé/, "é".repeat(100000));

  await open("py");
  await run("import sys, io, builtins\nprint('a')\nbuiltins.leak = 1\nsys.stdout = io.StringIO()", /a[\s\S]*finished/);
  await run("print('b', 'leak' in dir(__builtins__))", /b False/);
  await run("s = input()\nprint(len(s), s[-1])", /70000 é/, "é".repeat(70000));

  await run("import sys\nprint(sys.stdin.read().split())", /\['x', 'y'\]/, "x\ny");   // end of input still works
  await open("sql");
  await run("WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x < 200000) SELECT x FROM n;", /199000 more rows not shown/);

  await page.evaluate(() => localStorage.removeItem("cronoff-time-limit"));
  if (name === "desktop") {
    await open("js");
    await run("while (true) {}", /time limit of 60 s exceeded/);
  }
  assert.deepStrictEqual(errors, [], name + " page errors");
  console.log("ok", name);
}
await browser.close();
