// Part 7e batch 2: offline, update and ready-for-offline indicators, persist() feedback.
// Run from the repo root: node tests/indicators-7e.mjs   (works on a temporary copy of the site and starts its own local server)
import { chromium, devices } from "playwright";
import assert from "node:assert";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cronoff-"));
fs.cpSync(".", dir, { recursive: true, filter: (f) => !/(^|[\\/])(\.git|node_modules)$/.test(f) });

const PORT = 3458, URL = "http://localhost:" + PORT;
const server = spawn("node", [path.join(dir, "local-server/cronoff-server.js"), "--port", String(PORT)], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 1500));
const browser = await chromium.launch();
try {
  for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
    const context = await browser.newContext(opts);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(URL);
    await page.waitForFunction(() => document.getElementById("offReady").textContent.startsWith("Ready for offline"), null, { timeout: 180000 });
    assert.ok(await page.evaluate(() => document.getElementById("offStore").textContent.length > 0), name + " persist feedback");
    assert.ok(await page.locator("#netUpd").isHidden(), name + " no update notice on first visit");

    await context.setOffline(true);
    await page.locator("#netOff").waitFor({ state: "visible" });
    await context.setOffline(false);
    await page.locator("#netOff").waitFor({ state: "hidden" });

    fs.appendFileSync(path.join(dir, "sw.js"), "\n// update " + name + "\n");
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
    await page.locator("#netUpd").waitFor({ state: "visible", timeout: 60000 });
    await Promise.all([page.waitForEvent("load"), page.click("#netUpd")]);
    await page.locator("#netUpd").waitFor({ state: "hidden" });

    assert.deepStrictEqual(errors, [], name + " page errors");
    console.log("ok indicators", name);
    await context.close();
  }
} finally {
  await browser.close();
  server.kill();
  fs.rmSync(dir, { recursive: true, force: true });
}
