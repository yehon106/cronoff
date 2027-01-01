// Audit B10 and B11. Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium } from "playwright";
import assert from "node:assert";
import { until } from "./harness.mjs";

const URL = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
const errors = [];
async function open(init, arg, routes) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  if (init) await context.addInitScript(init, arg);
  if (routes) await routes(context);
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL);
  await page.waitForFunction(() => window.CronoffSync && window.CronoffLiveHost);
  return page;
}
const once = ([items]) => { if (sessionStorage.getItem("seeded")) return; sessionStorage.setItem("seeded", "1"); for (const [k, v] of items) localStorage.setItem(k, v); };

// B10: caps on load, the old data is kept; the access code leaves localStorage
{
  const files = [{ id: "faaaaaaaa1", name: "n".repeat(300) + ".py", code: "x".repeat(2 * 1024 * 1024 + 50), stdin: "" }];
  for (let i = 0; i < 40; i++) files.push({ id: "fbbbbbb" + (100 + i), name: "t" + i + ".py", code: "1", stdin: "" });
  const page = await open(once, [[["pyro-files", JSON.stringify({ files, active: 0 })], ["cronoff-access", "s3cret"]]]);
  const got = await page.evaluate(() => window.CronoffLiveHost.all().map((f) => [f.name.length, f.code.length]));
  assert.equal(got.length, 24);
  assert.ok(got[0][0] <= 60);
  assert.equal(got[0][1], 2 * 1024 * 1024);
  assert.equal(await page.isVisible("#saveWarn"), true);
  assert.deepEqual(await page.evaluate(() => [localStorage.getItem("cronoff-access"), sessionStorage.getItem("cronoff-access")]), [null, "s3cret"]);
}

// B10: a full storage is shown in the save chip, not only "Saved"
{
  const page = await open();
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };
    window.CronoffLiveHost.newTab("q.py", "1");
    window.CronoffLiveHost.setCode(window.CronoffLiveHost.active().id, "2");
  });
  await page.waitForFunction(() => document.getElementById("saveStat").classList.contains("error"));
}

// B11: IndexedDB write failures are not reported as "Saved"
{
  const page = await open();
  assert.equal(await page.evaluate(() => "debug" in window.CronoffSync), false);
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => { throw new DOMException("full", "QuotaExceededError"); };
    window.CronoffLiveHost.openTabs([{ name: "z.py", code: "print(1)" }]);
  });
  await page.waitForFunction(() => document.getElementById("saveStat").classList.contains("error"), null, { timeout: 10000 });
}

// B11: shared tabs are not uploaded, even once trusted, until a yes; same name alone does not join two tabs
{
  const sent = [];
  const cloud = [{ cid: "ccloud0001", name: "main.py", code: "cloud text", rev: 5 }];
  const routes = async (context) => {
    await context.route("**/api/auth", (r) => r.fulfill({ json: { ready: true, user: "tester" } }));
    await context.route("**/api/files**", (r) => {
      if (r.request().method() !== "PUT") return r.fulfill({ json: { files: cloud, versions: [], del: [] } });
      const b = r.request().postDataJSON();
      if (b.files) sent.push(...b.files.map((f) => f.name));
      r.fulfill({ json: { files: (b.files || []).map((f) => ({ cid: f.cid, rev: 9 })), conflicts: [], kept: [], held: [], del: [] } });
    });
  };
  const local = { files: [{ id: "faaaaaaaa1", name: "main.py", code: "local text", stdin: "" }, { id: "faaaaaaaa2", name: "shared.py", code: "not mine", stdin: "", ns: true }], active: 0 };
  const page = await open(once, [[["pyro-files", JSON.stringify(local)]]], routes);
  await page.waitForFunction(() => window.CronoffLiveHost.all().length === 3);
  const tabs = await page.evaluate(() => window.CronoffLiveHost.all().map((f) => f.code).sort());
  assert.deepEqual(tabs, ["cloud text", "local text", "not mine"]);
  await page.evaluate(() => window.CronoffSync.syncNow({}));
  await until(() => sent.some((n) => n.startsWith("main")), "main.py to be sent");
  assert.ok(sent.includes("main.py") || sent.some((n) => n.startsWith("main")));
  assert.ok(!sent.includes("shared.py"));
  await page.evaluate(() => { window.CronoffSync.syncNow({ manual: true }); });
  await page.locator("dialog[open]").getByRole("button", { name: "Save them" }).click();
  await until(() => sent.includes("shared.py"), "shared.py to be sent", 10000);
  assert.ok(sent.includes("shared.py"));
}

// B11: version history has a byte cap
{
  const page = await open();
  await page.evaluate(() => window.CronoffLiveHost.openTabs([{ name: "big.py", code: "a" }]));
  for (let i = 0; i < 6; i++) {
    await page.evaluate((n) => { const H = window.CronoffLiveHost; H.setCode(H.active().id, String(n).repeat(200000)); window.CronoffSync.snapshotRun(H.active().id); }, i);
  }
  const read = () => page.evaluate(() => new Promise((ok) => {
    const r = indexedDB.open("cronoff-sync", 1);
    r.onsuccess = () => { const q = r.result.transaction("versions").objectStore("versions").getAll(); q.onsuccess = () => ok({ bytes: q.result.reduce((n, v) => n + v.code.length, 0), last: q.result.some((v) => v.code.startsWith("5")) }); };
  }));
  let bytes = 0;
  await until(async () => { const v = await read(); bytes = v.bytes; return v.last && bytes <= 500000; }, "the last version, within the cap", 10000).catch(() => {});
  assert.ok(bytes > 0 && bytes <= 500000, "versions use " + bytes);
}

assert.deepEqual(errors, []);
await browser.close();
console.log("audit b10 b11 OK");
