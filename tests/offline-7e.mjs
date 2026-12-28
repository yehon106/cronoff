// Part 7e batch 1: small install, background download, true offline reload, vendor version names.
// Run from the repo root: node tests/offline-7e.mjs   (starts and stops its own local server)
import { chromium, devices } from "playwright";
import assert from "node:assert";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";

const sw = fs.readFileSync("sw.js", "utf8");
const val = (n) => sw.match(new RegExp("const " + n + ' = "([^"]+)"'))[1];
const man = JSON.parse(fs.readFileSync("vendor/manifest.json", "utf8"));
assert.deepStrictEqual([val("PYO_VERSION"), val("SQL_VERSION"), val("LUA_VERSION")], [man.pyodide, man["sql.js"], man.wasmoon], "versions");
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(d + "/" + f.name) : [d + "/" + f.name]));
const h = createHash("sha256");
for (const f of ["prettier", "sqlformatter", "ruff", "fonts", "acorn"].flatMap((d) => walk("vendor/" + d)).sort()) h.update(f + "\0").update(fs.readFileSync(f));
assert.strictEqual(val("VENDOR_HASH"), h.digest("hex").slice(0, 10), "VENDOR_HASH in sw.js is out of date");

const PORT = 3457, URL = "http://localhost:" + PORT;
// The server looks for installed compilers before it listens: seconds on a CI machine. So wait until it answers.
async function ready(server) {
  for (let i = 0; i < 240; i++) {
    if (server.exitCode !== null) throw new Error("the local server stopped with code " + server.exitCode);
    if (await fetch(URL).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("the local server did not answer at " + URL + " within 60 seconds");
}
const browser = await chromium.launch();
for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
  const server = spawn("node", ["local-server/cronoff-server.js", "--port", String(PORT)], { stdio: "ignore" });
  await ready(server);
  const context = await browser.newContext(opts);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL);
  const need = ["/", "/vendor/pyodide/pyodide.asm.wasm", "/vendor/acorn/acorn.js", "/vendor/prettier/standalone.js", "/i18n/ko.json", "/jscpp.js"];
  // (waitForFunction cannot be used here: an async check returns a promise, which counts as true at once)
  let missing = need;
  for (let i = 0; i < 240 && missing.length; i++) {
    await page.waitForTimeout(500);
    missing = await page.evaluate(async (list) => { const m = []; for (const u of list) if (!(await caches.match(u))) m.push(u); return m; }, need).catch(() => need);
  }
  assert.deepStrictEqual(missing, [], name + " files not saved");
  server.kill();                       // truly offline: the server is gone
  await page.reload();
  await page.waitForSelector("#run:not([disabled])", { timeout: 90000 });
  await page.locator(".cm-content:visible").first().fill("print(6*7)");
  await page.click("#run");
  await page.waitForFunction(() => document.getElementById("out").textContent.includes("42"), null, { timeout: 90000 });
  assert.deepStrictEqual(errors, [], name + " page errors");
  console.log("ok offline", name);
  await context.close();
}
await browser.close();
