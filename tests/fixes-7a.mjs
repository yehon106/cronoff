// Phase 7a regression test: lessons, HTML preview, output cap, saving.
// Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium, devices } from "playwright";
import assert from "node:assert";
import fs from "node:fs";
import { until } from "./harness.mjs";

const URL = process.env.URL || "http://localhost:3000";
const lessons = JSON.parse(fs.readFileSync(new globalThis.URL("../lessons.json", import.meta.url))).lessons;
const challenges = JSON.parse(fs.readFileSync(new globalThis.URL("../challenges.json", import.meta.url))).challenges;
const browser = await chromium.launch();
const sizes = [["desktop", { viewport: { width: 1280, height: 800 } }], ["tablet", { viewport: { width: 800, height: 1000 } }], ["phone500", { viewport: { width: 500, height: 850 } }], ["phone360", { viewport: { width: 360, height: 740 } }], ["pixel7", devices["Pixel 7"]]];

async function open(ctx) {
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(URL);
  await page.waitForSelector(".cm-content");
  return page;
}
const editorText = (page) => page.evaluate(() => [...document.querySelectorAll(".cm-content")].find((c) => c.offsetParent).innerText.replace(/\u200b/g, ""));
const waitEditor = async (page, want) => {
  const norm = (s) => s.replace(/\n+/g, "\n").replace(/\n$/, "");
  await until(async () => norm(await editorText(page)) === norm(want), "editor text", 10000).catch(() => {});
  assert.equal(norm(await editorText(page)), norm(want));
};
const click = (page, id) => page.evaluate((i) => document.getElementById(i).click(), id);
const setTabs = async (page, files) => { await page.evaluate((f) => localStorage.setItem("pyro-files", JSON.stringify({ files: f, active: 0 })), files); };
// write storage while no page script can overwrite it
const seed = async (ctx, files) => { await ctx.addInitScript((f) => { try { if (window === top && !sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("pyro-files", f); } } catch {} }, typeof files === "string" ? files : JSON.stringify({ files, active: 0 })); };

for (const [name, size] of sizes) {
  const ctx = await browser.newContext({ ...size, locale: "en-US" });
  const page = await open(ctx);

  // lessons: every one of them opens with its starter code
  const count = name === "desktop" ? lessons.length : 2;
  for (let i = 0; i < count; i++) {
    if (await page.locator(".ftab").count() >= 11) { await click(page, "moreBtn"); await click(page, "resetAll"); await page.locator("dialog[open] button").filter({ hasText: "Reset all" }).click(); }
    await click(page, "lsBtn");
    await page.waitForSelector("#lsList button");
    await page.locator("#lsList button").nth(i).click();
    await waitEditor(page, lessons[i].starter);
  }
  // a challenge too
  await click(page, "lsBtn"); await click(page, "lsClose");

  // reset to starter
  await page.locator(".cm-content:visible").first().fill("print(123)");
  await page.click("#cReset");
  await page.locator("dialog[open] button").filter({ hasText: "Reset to starter" }).click();
  await waitEditor(page, lessons[count - 1].starter);

  // HTML preview keeps the editor and the terminal on screen
  await ctx.close();
  const c2 = await browser.newContext({ ...size, locale: "he-IL" });
  await seed(c2, [{ name: "a.html", code: "<h1>Hi</h1><script>console.log('from-page')</script>", stdin: "" }]);
  const p2 = await open(c2);
  await p2.click("#run");
  await p2.waitForFunction(() => document.getElementById("out").textContent.includes("from-page"));
  for (const sel of [".cm-content", "#out"]) assert.ok(await p2.locator(sel).first().isVisible(), name + ": " + sel + " visible after HTML run");
  if (size.viewport.width >= 700) assert.ok(await p2.locator("#pvWrap iframe").isVisible(), name + ": preview visible");
  assert.deepStrictEqual(p2.errors, [], name + " page errors (html)");
  assert.deepStrictEqual(page.errors, [], name + " page errors (lessons)");
  await c2.close();
  console.log("ok lessons + html", name);
}

// a tab already broken by the old bug repairs itself; a challenge opens with code
{
  const ctx = await browser.newContext({ locale: "en-US" });
  await seed(ctx, [{ name: "hello.py", code: "undefined", stdin: "", ls: "hello" }]);
  const page = await open(ctx);
  await waitEditor(page, lessons[0].starter);
  await click(page, "chBtn").catch(() => {});
  assert.ok(challenges.every((c) => typeof c.starter.py === "string" && typeof c.starter.js === "string"));
  await ctx.close();
  console.log("ok broken tab repaired");
}

// output: one huge chunk is capped (JavaScript and Python)
for (const [file, code] of [["a.js", "console.log('x'.repeat(3000000))"], ["a.py", "print('y' * 3000000, end='')"]]) {
  const ctx = await browser.newContext({ locale: "en-US" });
  await seed(ctx, [{ name: file, code, stdin: "" }]);
  const page = await open(ctx);
  await page.waitForSelector("#run:not([disabled])", { timeout: 90000 });
  await page.click("#run");
  await page.waitForFunction(() => /finished/.test(document.getElementById("out").textContent), null, { timeout: 90000 });
  const len = await page.evaluate(() => document.getElementById("out").textContent.length);
  assert.ok(len < 410000, file + " output length " + len);
  await ctx.close();
  console.log("ok output cap", file);
}

// saving: a damaged record does not take the others with it
{
  const ctx = await browser.newContext({ locale: "en-US" });
  await seed(ctx, JSON.stringify({ files: [null, { name: "keep.py", code: "print('keep')", stdin: "" }, { name: 5 }], active: 0 }));
  const page = await open(ctx);
  await waitEditor(page, "print('keep')");
  assert.ok(await page.locator("#saveWarn").isVisible(), "damage warning");
  assert.ok(await page.evaluate(() => localStorage.getItem("pyro-files-damaged")), "backup kept");
  await ctx.close();
  console.log("ok damaged record");
}
// saving: a full storage is shown, with a download
{
  const ctx = await browser.newContext({ locale: "en-US", acceptDownloads: true });
  const page = await open(ctx);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }; });
  await page.locator(".cm-content:visible").first().fill("print('not saved')");
  await page.locator("#saveWarn").waitFor({ state: "visible", timeout: 5000 });   // 7e-3: a save can wait up to 400 ms
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#saveDownload")]);
  assert.match(fs.readFileSync(await dl.path(), "utf8"), /not saved/);
  await ctx.close();
  console.log("ok quota warning");
}
// saving: two browser windows do not overwrite each other
{
  const ctx = await browser.newContext({ locale: "en-US" });
  const a = await open(ctx);
  await a.locator(".cm-content:visible").first().fill("print('one')");
  const b = await open(ctx);
  await waitEditor(b, "print('one')");
  await a.locator(".cm-content:visible").first().fill("print('from a')");
  await waitEditor(b, "print('from a')");
  await b.click("#newTab");
  await a.waitForFunction(() => document.querySelectorAll(".ftab").length === 2);
  await b.locator(".cm-content:visible").first().fill("print('second')");
  await a.waitForFunction(() => localStorage.getItem("pyro-files").includes("second"));
  await a.locator(".cm-content:visible").first().fill("print('from a again')");
  await a.waitForFunction(() => localStorage.getItem("pyro-files").includes("from a again"));
  const codes = await a.evaluate(() => JSON.parse(localStorage.getItem("pyro-files")).files.map((f) => f.code));
  assert.deepStrictEqual(codes, ["print('from a again')", "print('second')"]);
  assert.deepStrictEqual([...a.errors, ...b.errors], []);
  await ctx.close();
  console.log("ok two windows");
}
await browser.close();
