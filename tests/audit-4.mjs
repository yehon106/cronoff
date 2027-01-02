// Audit part 4: languages without a server, Input box end-of-input, backup and restore.
// Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium } from "playwright";
import assert from "node:assert";
import fs from "node:fs";

const URL = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
const errors = [];
async function open(files, noServer) {
  const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 800 }, serviceWorkers: "block", acceptDownloads: true });
  if (noServer) await ctx.route("**/api/run", (r) => r.fulfill({ contentType: "application/json", body: '{"ready":false}' }));
  await ctx.addInitScript((f) => {
    localStorage.setItem("cronoff-lang", "en");
    if (f && !sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("pyro-files", JSON.stringify({ files: f, active: 0 })); }
  }, files || null);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL);
  await page.waitForSelector(".cm-content");
  return { ctx, page };
}
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("pyro-files")).files);

{ // no code server: server languages are marked, their examples hidden, new tabs do not inherit them
  const { ctx, page } = await open([{ name: "Main.java", code: "class Main {}", stdin: "" }], true);
  await page.waitForFunction(() => document.querySelector('#lang option[value="java"]'));
  const sel = await page.evaluate(() => { const s = document.getElementById("lang"), o = s.options[s.selectedIndex]; return { value: s.value, text: o.textContent, disabled: o.disabled }; });
  assert.deepStrictEqual(sel, { value: "java", text: "Java (unavailable)", disabled: true });
  assert.ok(await page.locator("#run").isDisabled(), "Run stays disabled for Java");
  await page.evaluate(() => document.getElementById("exBtn").click());
  await page.waitForSelector("#exList button");
  assert.doesNotMatch(await page.locator("#exList").innerText(), /Java\b(?!Script)|Kotlin|Rust|C#/);
  await page.evaluate(() => document.getElementById("exClose").click());
  await page.locator("#tabs .ftab").first().waitFor();
  await page.keyboard.press("Escape");
  await page.click("#moreBtn"); await page.click("#palBtn");
  await page.keyboard.type("New tab");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelectorAll("#tabs .ftab").length === 2);
  await page.waitForFunction(() => /\.py$/.test(JSON.parse(localStorage.getItem("pyro-files")).files.at(-1).name));
  await ctx.close();
  console.log("ok languages");
}

{ // Input box: one and several input() calls finish without the red note; asking for too much still says so
  const { ctx, page } = await open([{ name: "a.py", code: "", stdin: "" }]);
  const run = async (code, stdin) => {
    await page.locator(".cm-content:visible").first().click();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Delete");
    await page.keyboard.insertText(code);
    await page.fill("#stdinBox", stdin);
    await page.waitForSelector("#run:not([disabled])", { timeout: 120000 });
    await page.click("#run");
    await page.waitForFunction(() => /finished/.test(document.getElementById("out").textContent), null, { timeout: 120000 });
    return page.locator("#out").textContent();
  };
  for (const [code, stdin, want] of [
    ["n = input()\nprint('got', n)", "Ada", /got Ada/],
    ["a = input()\nb = input()\nc = input()\nprint(a + b + c)", "1\n2\n3", /123/],
    ["a = int(input())\nprint(a * 2)", "21\n", /42/],
    ["import sys\nfor line in sys.stdin:\n    print('L', line.strip())", "x\ny", /L x\s+L y/],
  ]) {
    const out = await run(code, stdin);
    assert.match(out, want, code);
    assert.doesNotMatch(out, /No more input|EOFError/, code + "\n" + out);
  }
  // empty box: one typed line answers one input()
  await page.fill("#stdinBox", "");
  await page.locator(".cm-content:visible").first().click();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await page.keyboard.insertText("print('typed', input())");
  await page.click("#run");
  await page.locator("#inputEl").waitFor({ state: "visible", timeout: 60000 });
  await page.fill("#inputEl", "one");
  await page.press("#inputEl", "Enter");
  await page.waitForFunction(() => /typed one[\s\S]*finished/.test(document.getElementById("out").textContent), null, { timeout: 30000 });
  assert.match(await run("input()\ninput()", "only one"), /EOFError[\s\S]*No more input/);
  await ctx.close();
  console.log("ok stdin");
}

{ // backup keeps Input, tests and breakpoints, and restores them
  const tab = { name: "keep.py", code: "print(input())", stdin: "hi", tests: { limit: 5, cases: [{ input: "a", expected: "a" }] }, bps: [{ line: 1, cond: "" }] };
  const { ctx, page } = await open([tab]);
  await page.waitForFunction(() => window.CronoffBackup);
  const [download] = await Promise.all([page.waitForEvent("download"), page.evaluate(() => window.CronoffBackup.save())]);
  const file = await download.path();
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepStrictEqual(data.tabs[0], tab);
  page.on("dialog", (d) => d.accept());
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.evaluate(() => window.CronoffBackup.restore())]);
  await chooser.setFiles(file);
  await page.waitForFunction(() => document.querySelectorAll("#tabs .ftab").length === 2);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("pyro-files")).files.length === 2);
  const { id, name, ...copy } = (await saved(page))[1];
  assert.notStrictEqual(name, "keep.py", "a second tab gets its own name");
  for (const k of ["code", "stdin", "tests", "bps"]) assert.deepStrictEqual(copy[k], tab[k], k);
  await ctx.close();
  console.log("ok backup");
}

assert.deepStrictEqual(errors, [], "page errors");
await browser.close();
