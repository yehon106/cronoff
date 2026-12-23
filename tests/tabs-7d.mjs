// Part 7d batch 3: tabs. Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium, devices } from "playwright";
import assert from "node:assert";

const URL = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
  const page = await (await browser.newContext(opts)).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL);
  const tabs = page.locator("#tabs .ftab");
  const label = () => page.locator("#tabs .ftab.active span:not(.ind):not(.udot):not(.liveDot)");
  const rename = async (to) => {
    await label().click();
    await page.fill("#fnameInput", to);
    await page.press("#fnameInput", "Enter");
  };

  // the last tab cannot be closed
  assert.equal(await tabs.count(), 1, name);
  assert.equal(await page.locator("#tabs .ftab button.x").count(), 0, name);

  // a long name keeps its extension, also when numbered
  await rename("a".repeat(100) + ".js");
  assert.equal(await label().textContent(), "a".repeat(57) + ".js", name);
  await page.click("#newTab");
  await rename("a".repeat(100) + ".js");
  assert.equal(await label().textContent(), "a".repeat(55) + "_2.js", name);

  // cancel keeps the tab, confirm closes it
  await page.click("#tabs .ftab.active button.x");
  await page.click("#uiNo");
  assert.equal(await tabs.count(), 2, name);

  // a run that ends while the name is being typed: the box stays, the run mark goes
  await rename("slow.js");
  await page.locator(".cm-content:visible").first().click();
  await page.keyboard.insertText("await new Promise(r => setTimeout(r, 4000)); console.log('done')");
  await page.click("#run");
  await page.waitForSelector("#tabs .ftab.active .ind");
  await page.click("#tabs .ftab.active button.x");
  assert.match(await page.textContent("#uiText"), /will be stopped/, name);
  await page.click("#uiNo");
  await label().click();
  await page.fill("#fnameInput", "renamed.js");
  await page.waitForFunction(() => /finished/.test(document.getElementById("out").textContent), null, { timeout: 60000 });
  await page.waitForSelector("#tabs .ftab.active .ind", { state: "detached" });
  assert.equal(await page.inputValue("#fnameInput"), "renamed.js", name);
  await page.press("#fnameInput", "Enter");
  assert.equal(await label().textContent(), "renamed.js", name);

  await page.click("#tabs .ftab.active button.x");
  await page.click("#uiOk");
  assert.equal(await tabs.count(), 1, name);
  assert.deepEqual(errors, [], name);
  console.log("ok " + name);
}
await browser.close();
