// Part 7d batch 4b: security. Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium, devices } from "playwright";
import assert from "node:assert";

const URL = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
const js = `console.log("idb", typeof indexedDB, "caches", typeof caches, "worker", typeof Worker);
for (const u of [location.origin + "/api/auth", location.origin + "/vendor/%2e%2e%2fapi/auth", "http://127.0.0.1:9/x"])
  await fetch(u).then(() => console.log("REACHED", u), (e) => console.log("no", e.message.slice(0, 7)));
const x = new XMLHttpRequest();
try { x.open("GET", location.origin + "/api/auth"); console.log("REACHED xhr"); } catch (e) { console.log("no xhr"); }
console.log("vendor", (await fetch(location.origin + "/vendor/manifest.json")).status);
postMessage({ type: "out", tabId: "other", text: "forged-tab" });
postMessage({ type: "fsync", changes: [] });`;
const py = `import js
print("idb", js.indexedDB, "caches", js.caches)
print("sum", 1 + 1)`;

for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
  const context = await browser.newContext(opts);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL);
  await page.waitForFunction(() => window.CronoffShare);
  const out = () => page.locator("#output, #out").first().innerText();
  const done = async () => {
    await page.waitForFunction(() => !document.querySelector("#run").disabled, null, { timeout: 120000 });
    await page.click("#run");
    await page.waitForFunction(() => /finished|Preview opened/.test((document.querySelector("#output") || document.querySelector("#out")).innerText), null, { timeout: 120000 });
    return out();
  };
  const open = async (t) => {
    const body = await page.evaluate((t) => window.CronoffShare._t.pack({ v: 1, m: "f", a: 0, t }), t);
    await page.evaluate((h) => { location.hash = h; }, "#share=" + body);
    await page.waitForTimeout(800);
  };

  await open([{ n: "a.js", c: js }]);
  let text = await done();
  assert.match(text, /Safe mode/, name);
  assert.match(text, /idb undefined caches undefined worker undefined/, name + text);
  assert.match(text, /no xhr/, name + text);
  assert.match(text, /vendor 200/, name + text);
  assert.doesNotMatch(text, /REACHED/, name + text);
  assert.match(text, /forged-tab/, name);   // a message naming another tab lands in its own tab

  await open([{ n: "b.py", c: py }]);
  text = await done();
  assert.match(text, /idb None caches None|idb undefined caches undefined/, name + text);
  assert.match(text, /sum 2/, name + text);

  // the mark survives a reload, and the preview of shared HTML gets fewer rights
  await page.reload();
  await page.waitForFunction(() => window.CronoffShare);
  await open([{ n: "c.html", c: "<p>hi</p>" }]);
  await done();
  assert.equal(await page.locator("#pvWrap iframe").last().getAttribute("sandbox"), "allow-scripts allow-forms", name);

  // your own tab still works normally, on a fresh runner
  await page.evaluate(() => { localStorage.setItem("pyro-files", JSON.stringify({ files: [{ id: "fmine00001", name: "m.js", code: 'console.log("idb", typeof indexedDB)', stdin: "" }], active: 0 })); });
  await page.reload();
  await page.waitForFunction(() => window.CronoffShare);
  text = await done();
  assert.match(text, /idb object/, name + text);
  assert.doesNotMatch(text, /Safe mode/, name);

  assert.deepEqual(errors, [], name);
  console.log(name, "ok");
  await context.close();
}
await browser.close();
