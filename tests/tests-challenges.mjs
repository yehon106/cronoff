// Phase 3 + 4 check: test runner, challenges, lessons. Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium, devices } from "playwright";
import assert from "node:assert";
import fs from "node:fs";

const URL = process.env.URL || "http://localhost:3000";
const ALL = process.env.ALL === "1";                       // ALL=1 also checks every challenge and lesson with its reference solution
const refs = ALL ? JSON.parse(fs.readFileSync(process.env.REFS)) : {};
const lsols = ALL ? JSON.parse(fs.readFileSync(process.env.LSOLS)) : {};
const browser = await chromium.launch();
for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
  let page = await (await browser.newContext(opts)).newPage();
  const errors = [];
  const watch = () => page.on("pageerror", (e) => errors.push(e.message));
  watch();
  await page.goto(URL);
  const setCode = async (code) => {   // a real paste event (Playwright's fill() drops some multi-line text in CodeMirror)
    const ed = page.locator(".cm-content:visible").first();
    await ed.click(); await page.keyboard.press("Control+A"); await page.keyboard.press("Delete");
    await page.evaluate((c) => { const dt = new DataTransfer(); dt.setData("text/plain", c); [...document.querySelectorAll(".cm-content")].find((e) => e.offsetParent).dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, code);
  };
  const ready = () => page.waitForSelector("#run:not([disabled])", { timeout: 90000 });
  const palette = async (cmd) => { await page.click("#moreBtn"); await page.click("#palBtn"); await page.keyboard.type(cmd); await page.keyboard.press("Enter"); };
  const resultText = () => page.locator("#cRes").innerText();
  const freshTabs = async () => { if ((await page.locator("#tabs .ftab").count()) >= 9) { await page.context().close(); page = await (await browser.newContext(opts)).newPage(); watch(); await page.goto(URL); await ready(); } };
  await ready();

  // 1. Tests dialog on a plain tab
  await setCode("a, b = map(int, input().split())\nprint(a + b)\n");
  await page.click("#moreBtn"); await page.click("#tpBtn");
  await page.click("#tpAdd"); await page.locator("#tpList textarea").nth(0).fill("2 3"); await page.locator("#tpList textarea").nth(1).fill("5");
  await page.click("#tpAdd"); await page.locator("#tpList textarea").nth(2).fill("1 1"); await page.locator("#tpList textarea").nth(3).fill("3");
  await page.click("#tpRun");
  await page.waitForFunction(() => /1 of 2 tests passed/.test(document.getElementById("tpSum").textContent), null, { timeout: 60000 });
  assert.ok(await page.locator(".tpBadge.pass").count() === 1, name + " one pass badge");
  await page.waitForSelector(".tDiff .tRowM", { timeout: 5000 });
  await page.click("#tpClose");
  // saved per tab: survives a reload
  await page.reload(); await ready();
  await page.click("#moreBtn"); await page.click("#tpBtn");
  assert.strictEqual(await page.locator("#tpList textarea").count(), 4, name + " tests saved per tab");
  await page.click("#tpClose");
  // the console of the tab did not change
  assert.ok(!/finished/.test(await page.locator("#out").innerText()), name + " console untouched by tests");

  // 2. time limit
  await setCode("while True:\n    pass\n");
  await page.click("#moreBtn"); await page.click("#tpBtn");
  await page.locator("#tpLimit").fill("1"); await page.locator("#tpLimit").dispatchEvent("change");
  await page.click("#tpRun");
  await page.waitForFunction(() => /TIME LIMIT/.test(document.getElementById("tpList").textContent), null, { timeout: 90000 });
  await page.click("#tpClose");

  // 3. a challenge
  await page.click("#moreBtn"); await page.click("#chBtn"); await page.waitForSelector("#chList button");
  const nCh = await page.locator("#chList button").count();
  assert.ok(nCh >= 30, name + " at least 30 challenges, got " + nCh);
  await page.locator("#chList button", { hasText: "Add two numbers" }).click();
  await page.waitForSelector("#coach:not([hidden])");
  await setCode("a, b = map(int, input().split())\nprint(a + b)\n");
  await page.click("#cCheck");
  await page.waitForFunction(() => /Solved\./.test(document.getElementById("cRes").textContent), null, { timeout: 90000 });
  assert.ok(/6 of 6 tests passed/.test(await resultText()), name + " challenge passes");
  await setCode("print(0)\n");
  await page.click("#cCheck");
  await page.waitForFunction(() => /tests passed/.test(document.getElementById("cRes").textContent) && /First failing/.test(document.getElementById("cRes").textContent), null, { timeout: 90000 });
  await page.reload(); await ready();
  await page.click("#moreBtn"); await page.click("#chBtn"); await page.waitForSelector("#chList button");
  assert.ok(/1 of \d+ solved/.test(await page.locator("#chProg").innerText()), name + " progress saved");
  await page.click("#chClose");

  // 4. a lesson
  await page.click("#moreBtn"); await page.click("#lsBtn"); await page.waitForSelector("#lsList button");
  const nLs = await page.locator("#lsList button").count();
  assert.ok(nLs >= 15, name + " at least 15 lessons, got " + nLs);
  await page.locator("#lsList button").first().click();
  await page.waitForSelector("#coach:not([hidden])");
  await page.click("#cCheck");
  await page.waitForFunction(() => /tests passed/.test(document.getElementById("cRes").textContent), null, { timeout: 90000 });
  assert.ok(/0 of 1 tests passed/.test(await resultText()), name + " the starter code does not pass yet");
  await setCode('print("Hello, Cronoff!")\n');
  await page.click("#cCheck");
  await page.waitForFunction(() => /Lesson complete/.test(document.getElementById("cRes").textContent), null, { timeout: 90000 });

  if (ALL) {
    for (const id of Object.keys(refs)) {
      await freshTabs(); console.log(name, "challenge", id, await page.locator("#tabs .ftab").count());
      await page.click("#moreBtn"); await page.click("#chBtn"); await page.waitForSelector("#chList button");
      const row = page.locator("#chList button").nth(Object.keys(refs).indexOf(id));
      await page.locator("#chHide").uncheck(); await page.locator("#chLevel").selectOption("");
      await row.click();
      await page.waitForSelector("#coach:not([hidden])");
      await setCode(refs[id]);
      await page.click("#cCheck");
      await page.waitForFunction(() => /\d+ of \d+ tests passed/.test(document.getElementById("cRes").textContent), null, { timeout: 120000 });
      const t = await resultText();
      assert.ok(/Solved\./.test(t) || /(\d+) of \1 tests/.test(t), name + " challenge " + id + ": " + t.slice(0, 200));
    }
    const ids = Object.keys(lsols);
    for (let i = 0; i < ids.length; i++) {
      await freshTabs();
      await page.click("#moreBtn"); await page.click("#lsBtn"); await page.waitForSelector("#lsList button");
      await page.locator("#lsList button").nth(i).click();
      await page.waitForSelector("#coach:not([hidden])");
      await page.click("#cCheck");
      await page.waitForFunction(() => /\d+ of \d+ tests passed|Lesson complete/.test(document.getElementById("cRes").textContent), null, { timeout: 120000 });
      assert.ok(!/Lesson complete/.test(await resultText()) || ids[i] === "hello" , name + " starter of " + ids[i] + " must not pass");
      await setCode(lsols[ids[i]]);
      await page.click("#cCheck");
      await page.waitForFunction(() => /Lesson complete/.test(document.getElementById("cRes").textContent), null, { timeout: 120000 });
    }
  }
  assert.deepStrictEqual(errors, [], name + " page errors");
  console.log("ok", name);
}
await browser.close();
