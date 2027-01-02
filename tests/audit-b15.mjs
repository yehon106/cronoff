// Audit B15 in the browser: CDN fallback is hash checked, search has a time limit and never replaces a changed tab.
// Needs the local server on :3000 (with the files in vendor/).
import { chromium } from "playwright";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import { execSync } from "node:child_process";
import path from "node:path";

const URL = process.env.URL || "http://localhost:3000/";
const vendor = path.join(path.dirname(new globalThis.URL(import.meta.url).pathname), "..", "vendor");
// vendor/pyodide/pyodide-lock.json is rewritten for this site; the CDN serves the original, so take it from the npm package.
const npmDir = fs.mkdtempSync(path.join(os.tmpdir(), "cronoff-pyodide-"));
execSync("npm pack --silent pyodide@0.26.4 && tar xzf pyodide-0.26.4.tgz", { cwd: npmDir, stdio: "ignore" });
const browser = await chromium.launch();
const HEADERS = { "access-control-allow-origin": "*", "cross-origin-resource-policy": "cross-origin" };
const TYPES = { js: "text/javascript", wasm: "application/wasm", json: "application/json", zip: "application/zip" };

// This site has no runtime files, and the "CDN" is answered from vendor/ (the same bytes as the real one).
async function cdnPage(tamper) {
  const ctx = await browser.newContext({ locale: "en-US", serviceWorkers: "block" });
  await ctx.route(/\/vendor\/(pyodide|sqljs|wasmoon)\//, (r) => r.fulfill({ status: 404, body: "" }));
  await ctx.route("https://cdn.jsdelivr.net/**", (r) => {
    const u = new globalThis.URL(r.request().url());
    const m = /^\/(?:pyodide\/v0\.26\.4\/full|npm\/(sql\.js|wasmoon)@[^/]+\/dist)\/([^/]+)$/.exec(u.pathname);
    const file = m && path.join(vendor, m[1] === "sql.js" ? "sqljs" : m[1] || "pyodide", m[2]);
    const from = m && m[2] === "pyodide-lock.json" ? path.join(npmDir, "package", m[2]) : file;
    if (!file || !fs.existsSync(from)) return r.fulfill({ status: 404, headers: HEADERS, body: "" });
    let body = fs.readFileSync(from);
    if (tamper === m[2]) body = Buffer.concat([body, Buffer.from("\n// changed on the way\n")]);
    return r.fulfill({ status: 200, headers: { ...HEADERS, "content-type": TYPES[m[2].split(".").pop()] }, body });
  });
  const page = await ctx.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL);
  return { ctx, page, errors };
}
async function runCode(page, lang, code, expect) {
  await page.selectOption("#lang", lang);
  await page.locator(".cm-content:visible").first().fill(code);
  await page.waitForSelector("#run:not([disabled])", { timeout: 90000 });
  await page.click("#run");
  await page.waitForFunction((s) => document.getElementById("out").textContent.includes(s), expect, { timeout: 90000 });
}

{
  const { ctx, page, errors } = await cdnPage();
  await page.waitForSelector("#run:not([disabled])", { timeout: 90000 });
  await runCode(page, "py", "print('py', 6 * 7)", "py 42");
  await runCode(page, "sql", "select 'sq' || 'l' as x;", "sql");
  await runCode(page, "lua", "print('lua', 6 * 7)", "lua");
  assert.deepStrictEqual(errors, []);
  console.log("ok checked CDN files run");
  await ctx.close();
}
{
  const { ctx, page } = await cdnPage("sql-wasm.js");
  await page.selectOption("#lang", "sql");
  await page.waitForFunction(() => /could not|no copy|internet copy|failed/i.test(document.getElementById("out").textContent + document.getElementById("status").textContent), null, { timeout: 90000 });
  console.log("ok a changed CDN file is refused");
  await ctx.close();
}
// search and replace
{
  const ctx = await browser.newContext({ locale: "en-US", serviceWorkers: "block" });
  const page = await ctx.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL);
  await page.waitForSelector("#run:not([disabled])", { timeout: 90000 });
  const code = page.locator(".cm-content:visible").first();
  const open = async () => { await page.click("#moreBtn"); await page.click("#palBtn"); await page.keyboard.type("Search and replace in all tabs"); await page.keyboard.press("Enter"); await page.waitForSelector("#saDlg[open]"); };
  await code.fill("a".repeat(40) + "!");
  await open();
  await page.check("#saRe"); await page.fill("#saFind", "(a+)+$"); await page.click("#saPrev");
  await page.waitForFunction(() => /took too long/.test(document.getElementById("saMsg").textContent), null, { timeout: 15000 });
  assert.ok(await page.isDisabled("#saGo"));
  console.log("ok slow pattern is stopped");
  await page.uncheck("#saRe"); await page.fill("#saFind", "a!"); await page.fill("#saRepl", "b"); await page.click("#saPrev");
  await page.waitForSelector("#saGo:not([disabled])");
  // the tab changes after the preview
  await page.evaluate(() => { const c = [...document.querySelectorAll(".cm-content")].find((e) => e.offsetParent || true); const v = c.cmTile ? c.cmTile.view : c.cmView.view; v.dispatch({ changes: { from: 0, insert: "new " } }); });
  await page.click("#saGo");
  await page.waitForFunction(() => /changed after the preview/.test(document.getElementById("saMsg").textContent));
  assert.match(await code.textContent(), /^new a+!$/);
  await page.click("#saGo");
  await page.waitForFunction(() => /^Replaced 1/.test(document.getElementById("saMsg").textContent));
  assert.match(await code.textContent(), /^new a+b$/);
  assert.deepStrictEqual(errors, []);
  console.log("ok only the previewed code is replaced");
  await ctx.close();
}
await browser.close();
