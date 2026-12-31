// Audit B14: keyboard and screen reader use of tabs, panels and dividers. Start the local server first.
import { chromium, devices } from "playwright";
import assert from "node:assert/strict";

const URL = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
const errors = [];
const open = async (opts, init) => {
  const context = await browser.newContext(opts);
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL);
  await page.waitForFunction(() => !!window.CronoffLayout && !!window.CronoffSync && !!document.querySelector("#tabs .ftab .tn"));
  return page;
};
const focused = (page) => page.evaluate(() => { const e = document.activeElement; return { id: e.id, cls: e.className, p: e.dataset.p || "" }; });

{
  const page = await open({ viewport: { width: 1280, height: 800 } });
  // file tabs: one tab stop, close button beside the tab, arrows and Delete
  await page.click("#newTab");
  assert.equal(await page.locator('#tabs [role="tab"] button').count(), 0, "button inside a tab");
  assert.equal(await page.locator('#tabs [role="tab"][tabindex="0"]').count(), 1);
  await page.focus("#tabs .ftab.active .tn");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.locator("#tabs .ftab").first().getAttribute("class"), "ftab active");
  assert.equal((await focused(page)).cls, "tn", "focus lost after switching tabs");
  await page.keyboard.press("Delete");
  await page.click("#uiOk");
  await page.waitForFunction(() => document.querySelectorAll("#tabs .ftab").length === 1);

  // panel tabs: tabpanel, roving tabindex, keyboard docking
  const term = '.lyTab[data-p="terminal"]';
  assert.equal(await page.getAttribute("#lyp-terminal", "role"), "tabpanel");
  assert.equal(await page.getAttribute("#lyp-terminal", "aria-labelledby"), "lyt-terminal");
  await page.focus(term);
  await page.keyboard.press("Alt+Shift+ArrowUp");
  assert.equal((await focused(page)).p, "terminal", "focus lost after moving a panel");
  assert.equal(await page.evaluate(() => window.CronoffLayout.state().preset), "custom");
  assert.equal(await page.locator('.lyTabs:has([data-p="terminal"]) [tabindex="0"]').count(), 1);
  const tabs = page.locator('.lyTabs:has([data-p="terminal"]) .lyTab');
  if ((await tabs.count()) > 1) {
    await page.keyboard.press("Home");
    assert.equal((await focused(page)).p, await tabs.first().getAttribute("data-p"));
  }

  // dividers: value, arrows, Home
  await page.evaluate(() => window.CronoffLayout.reset());
  const div = page.locator('.lyDiv[data-d="c"]').first();
  const before = Number(await div.getAttribute("aria-valuenow"));
  await div.focus();
  await page.keyboard.press("ArrowUp");
  assert.ok(Number(await div.getAttribute("aria-valuenow")) < before, "divider value did not change");
  await page.evaluate(() => window.CronoffLayout.render());
  assert.equal((await focused(page)).cls, "lyDiv", "divider focus lost on redraw");

  // history: focus goes in, Escape closes, focus comes back
  await page.focus("#tabs .ftab.active .tn");
  await page.evaluate(() => window.CronoffSync.openHistory());
  assert.ok(await page.evaluate(() => document.getElementById("histDlg").contains(document.activeElement)), "focus not in history");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.getElementById("histDlg").hasAttribute("open"));
  assert.equal((await focused(page)).cls, "tn", "focus not returned after history");

  // right-to-left page: the panel area stays left-to-right, so the arrows match the screen
  await page.evaluate(() => { document.documentElement.dir = "rtl"; });
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".lyDiv")).direction), "ltr");

  await page.emulateMedia({ forcedColors: "active" });
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.querySelector(".lyDiv")).backgroundColor), "rgba(0, 0, 0, 0)");
  await page.context().close();
}
{
  // a saved layout with prototype names is ignored, not a crash
  const bad = { v: 1, preset: "custom", tree: { t: "g", p: ["editor", "__proto__", "constructor"], a: "__proto__" }, ph: "stacked", phTree: { t: "g", p: ["toString", "editor"], a: "toString" } };
  const page = await open({ viewport: { width: 1280, height: 800 } }, `localStorage.setItem("cronoff-layout2", ${JSON.stringify(JSON.stringify(bad))})`);
  assert.equal(await page.locator('.lyTab[data-p="terminal"]').count(), 1);
  await page.context().close();
}
{
  // phone: touch targets
  const page = await open(devices["Pixel 7"]);
  await page.click("#newTab");
  const small = await page.evaluate(() => [...document.querySelectorAll(".ftab .x, .lyActs button, .lyX, #lyBar button")]
    .map((e) => [e.id || e.className, e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.height < 43.5 || r.width < 43.5))
    .map(([n, r]) => n + " " + r.width + "x" + r.height));
  assert.deepEqual(small, []);
  await page.context().close();
}
assert.deepEqual(errors, []);
await browser.close();
console.log("audit B14 checks passed");
