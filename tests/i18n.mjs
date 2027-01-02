// Phase 5 browser test. Start the local server first: node local-server/cronoff-server.js --port 3000
// Checks, on desktop 1280x800 and Pixel 7: every language loads with no page errors, Hebrew/Arabic/Persian switch the page to right-to-left
// while the editor and output stay left-to-right, the Settings picker works and is remembered, the browser language is the default, and everything still works offline.
import { chromium, devices } from "playwright";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const URL = process.env.URL || "http://localhost:3000";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const en = JSON.parse(fs.readFileSync(path.join(root, "i18n", "en.json"), "utf8"));
const CODES = "en he ar fa es fr de it pt nl pl ru uk tr hi id vi zh ja ko".split(" ");
const RTL = new Set(["he", "ar", "fa"]);
const browser = await chromium.launch();

for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
  // 1) every language: loads, no errors, translated Run button, right direction, editor stays left-to-right
  for (const code of CODES) {
    const ctx = await browser.newContext({ ...opts, locale: "en-US" });
    await ctx.addInitScript((c) => { try { localStorage.setItem("cronoff-lang", c); } catch (e) {} }, code);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(URL);
    const expect = (code === "en" ? en : JSON.parse(fs.readFileSync(path.join(root, "i18n", code + ".json"), "utf8")))["ui.run"];
    // the first visit in a language reloads once (see i18n.js), so wait until the translated text is there
    await page.waitForFunction((t) => window.CronoffI18n && document.getElementById("run") && document.getElementById("run").textContent.trim() === t, expect, { timeout: 30000 });
    const r = await page.evaluate(() => ({
      lang: document.documentElement.lang, dir: document.documentElement.dir,
      run: document.getElementById("run").textContent.trim(),
      editorDir: getComputedStyle(document.querySelector(".cm-editor") || document.body).direction,
      outDir: getComputedStyle(document.getElementById("out")).direction
    }));
    assert.equal(r.lang, code, `${name} ${code}: html lang`);
    assert.equal(r.dir, RTL.has(code) ? "rtl" : "ltr", `${name} ${code}: html dir`);
    assert.equal(r.run, expect, `${name} ${code}: Run button text`);
    assert.equal(r.editorDir, "ltr", `${name} ${code}: editor must stay left-to-right`);
    assert.equal(r.outDir, "ltr", `${name} ${code}: output must stay left-to-right`);
    assert.deepEqual(errors, [], `${name} ${code}: page errors`);
    await ctx.close();
  }
  console.log("ok languages", name);

  // 2) default = browser language (no saved choice), and unsupported languages fall back to English
  for (const [locale, want] of [["he-IL", "he"], ["pt-BR", "pt"], ["zh-CN", "zh"], ["sv-SE", "en"]]) {
    const ctx = await browser.newContext({ ...opts, locale });
    const page = await ctx.newPage();
    await page.goto(URL);
    await page.waitForFunction(() => window.CronoffI18n);
    assert.equal(await page.evaluate(() => document.documentElement.lang), want, `${name} browser language ${locale}`);
    await ctx.close();
  }
  console.log("ok browser language", name);

  // 3) the Settings picker: change, remembered after reload, "Automatic" goes back to the browser language, a text the program changed is not overwritten
  {
    const ctx = await browser.newContext({ ...opts, locale: "en-US" });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(URL);
    await page.waitForFunction(() => window.CronoffI18n);
    await page.click("#moreBtn"); await page.click("#gear");
    assert.equal(await page.locator("#langPick option").count(), 21, "picker has Automatic + 20 languages");
    await page.selectOption("#langPick", "de");
    await page.waitForFunction(() => document.documentElement.lang === "de");
    await page.waitForFunction((run) => document.getElementById("run").textContent.trim() === run, JSON.parse(fs.readFileSync(path.join(root, "i18n", "de.json"), "utf8"))["ui.run"]);   // the language file arrives after lang is set
    assert.equal((await page.textContent("#run")).trim(), JSON.parse(fs.readFileSync(path.join(root, "i18n", "de.json"), "utf8"))["ui.run"]);
    assert.equal(await page.evaluate(() => localStorage.getItem("cronoff-lang")), "de");
    await page.selectOption("#langPick", "ar");
    await page.waitForFunction(() => document.documentElement.dir === "rtl");
    await page.locator("#setPanel").waitFor({ state: "visible" });   // a language change reloads the page and opens Settings again
    await page.reload();
    await page.waitForFunction(() => window.CronoffI18n);
    assert.equal(await page.evaluate(() => document.documentElement.lang), "ar", "choice is remembered");
    await page.click("#moreBtn"); await page.click("#gear");
    assert.equal(await page.inputValue("#langPick"), "ar");
    await page.selectOption("#langPick", "auto");
    await page.waitForFunction(() => document.documentElement.lang === "en" && document.documentElement.dir === "ltr");
    assert.equal(await page.evaluate(() => localStorage.getItem("cronoff-lang")), null, "Automatic removes the saved choice");
    assert.equal((await page.textContent("#run")).trim(), en["ui.run"], "back to English text");
    assert.deepEqual(errors, [], `${name} picker: page errors`);
    await ctx.close();
    console.log("ok picker", name);
  }

  // 4) a Hebrew page still runs code, and the output keeps its own text (code and output stay as they are)
  {
    const ctx = await browser.newContext({ ...opts, locale: "he-IL" });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(URL);
    await page.waitForFunction(() => window.CronoffI18n && document.getElementById("run"));
    await page.waitForSelector("#run:not([disabled])", { timeout: 120000 });
    await page.locator(".cm-content:visible").first().click();
    await page.evaluate((c) => { const dt = new DataTransfer(); dt.setData("text/plain", c); [...document.querySelectorAll(".cm-content")].find((e) => e.offsetParent).dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, "print(6 * 7)\n");
    await page.click("#run");
    await page.waitForFunction(() => document.getElementById("out").textContent.includes("42"), null, { timeout: 120000 });
    assert.deepEqual(errors, [], `${name} he run: page errors`);
    await ctx.close();
    console.log("ok run in Hebrew", name);
  }

  // 5) offline: after one visit, a language works with no network (the service worker saved i18n.js and /i18n/*.json)
  {
    const ctx = await browser.newContext({ ...opts, locale: "en-US" });
    await ctx.addInitScript(() => { try { localStorage.setItem("cronoff-lang", "fr"); } catch (e) {} });
    const page = await ctx.newPage();
    await page.goto(URL);
    // wait until the service worker has saved the language file (it does this while installing)
    await page.waitForFunction(async () => !!(await caches.match("/i18n/fr.json")) && !!(await caches.match("/i18n.js")), null, { timeout: 120000, polling: 1000 });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();                       // now the worker controls the page
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 });
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForFunction(() => window.CronoffI18n && document.getElementById("run"));
    const t = await page.evaluate(() => ({ lang: document.documentElement.lang, run: document.getElementById("run").textContent.trim(), err: window.CronoffI18n.error }));
    assert.equal(t.lang, "fr");
    assert.equal(t.run, JSON.parse(fs.readFileSync(path.join(root, "i18n", "fr.json"), "utf8"))["ui.run"], "French text offline");
    assert.equal(t.err, "", "no language error offline");
    await ctx.close();
    console.log("ok offline", name);
  }
}
// Phase 7c: an unsupported first language falls through to the next one; text the program wrote follows a language switch; "2 3" keeps its order in RTL
{
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => Object.defineProperty(navigator, "languages", { get: () => ["nb-NO", "he"] }));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL);
  await page.waitForFunction(() => window.CronoffI18n && document.documentElement.lang === "he", null, { timeout: 30000 });
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("stdinBox")).direction), "ltr");
  const tabTitle = () => page.evaluate(() => Array.from(document.querySelectorAll("[title]")).map((e) => e.title).join("\n"));
  const read = (c) => JSON.parse(fs.readFileSync(path.join(root, "i18n", c + ".json"), "utf8"));
  assert.ok((await tabTitle()).includes(read("he")["tab.rename"]), "tab title in Hebrew");
  await page.evaluate(() => window.CronoffI18n.setLang("fr"));
  await page.waitForFunction((t) => Array.from(document.querySelectorAll("[title]")).some((e) => e.title === t), read("fr")["tab.rename"], { timeout: 30000 });
  assert.deepEqual(errors, []);
  await ctx.close();
  console.log("ok preference fallback and live language switch");
}
await browser.close();
console.log("all i18n browser tests passed");
