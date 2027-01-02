// Audit part 5 (L5-L10). Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium } from "playwright";
import assert from "node:assert";

const URL = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
const context = await browser.newContext({ serviceWorkers: "block" });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(URL);
await page.waitForFunction(() => window.CronoffTests);
const editor = () => page.locator(".cm-content:visible").first();

// L5: an emptied lesson tab gets the starter code again when the lesson is opened
await page.evaluate(() => window.CronoffTests.openLesson("variables"));
await page.waitForFunction(() => [...document.querySelectorAll(".cm-content")].some((e) => e.innerText.includes("Ada")));
await editor().click();
await page.keyboard.press("Control+a");
await page.keyboard.press("Delete");
await page.evaluate(() => window.CronoffTests.openLesson("variables"));
await page.waitForFunction(() => [...document.querySelectorAll(".cm-content")].some((e) => e.innerText.includes("Ada")), null, { timeout: 10000 });

// L8: the share link is shown in a field
await page.click("#moreBtn"); await page.click("#shareBtn");
await page.waitForSelector("#shUrl:visible");
assert.match(await page.inputValue("#shUrl"), /^https?:\/\/.+#/);
await page.click("#shClose");

// L7: the tab limit is explained
for (let i = 0; i < 12 && (await page.locator(".ftab").count()) < 12; i++) await page.click("#newTab");
assert.equal(await page.getAttribute("#newTab", "aria-disabled"), "true");
assert.match(await page.getAttribute("#newTab", "title"), /12/);
await page.click("#newTab", { force: true });
await page.waitForSelector("dialog[open]");
assert.equal(await page.locator(".ftab").count(), 12);

// L6: main without a return gives no error
const out = await page.evaluate(async () => {
  const src = document.getElementById("w-cpp").textContent;
  const code = src.slice(src.indexOf("function returnZero"), src.indexOf("const LANG"));
  await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "/jscpp.js"; s.onload = ok; s.onerror = no; document.head.append(s); });
  const returnZero = new Function(code + "return returnZero;")();
  let text = "";
  window.JSCPP.run(returnZero('#include <iostream>\nusing namespace std;\nint main() {\n  if (1) { cout << "}"; } // }\n}\n'), "", { stdio: { write: (s) => { text += s; } } });
  return text;
});
assert.equal(out, "}");

// L10: Ruby asks before its first big download
const fresh = await (await browser.newContext({ serviceWorkers: "block" })).newPage();
let asked = false;
fresh.on("request", (r) => { if (r.url().includes("ruby+stdlib.wasm") && r.method() === "GET") asked = true; });
await fresh.goto(URL);
await fresh.waitForFunction(() => window.CronoffTests);
await fresh.click("#newTab");
await fresh.selectOption("#lang", "rb");
await fresh.waitForSelector("dialog[open]");
assert.match(await fresh.locator("dialog[open]").innerText(), /30 MB/);
assert.equal(asked, false);

// L9: the branded 404 page
await page.goto(URL + "/404.html");
assert.equal(await page.getAttribute("a", "href"), "/");

assert.deepEqual(errors, []);
// Audit part 6 (B7-B9)
const p6 = await (await browser.newContext({ serviceWorkers: "block" })).newPage();
p6.on("pageerror", (e) => errors.push(e.message));
await p6.goto(URL);
await p6.waitForFunction(() => window.CronoffTests && window.CronoffGitHub);

// B8: ".." is not a repository owner or name
assert.deepEqual(await p6.evaluate(() => ["../x", "x/..", "a/.", "a/..git", "me/repo.git", "me/a..b"].map(window.CronoffGitHub._t.parseRepo)), [null, null, null, null, "me/repo", "me/a..b"]);

// B7: names with ".." are refused, a good one is loaded by a safe-mode worker and the list stays capped
await p6.evaluate(() => localStorage.setItem("cronoff-npm", JSON.stringify(Array.from({ length: 100 }, (_, i) => "old" + i))));
await p6.reload();
await p6.waitForFunction(() => window.CronoffTests);
const workers = [];
p6.on("worker", (w) => workers.push(w.url()));
await p6.context().route("https://esm.sh/**", (r) => r.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*", "cross-origin-resource-policy": "cross-origin" }, body: "if (self.indexedDB) throw new Error('not safe'); export default 1;" }));
await p6.click("#moreBtn"); await p6.click("#pkgBtn");
await p6.click("#pkgTabJs");
assert.match(await p6.innerText("#npmWarn"), /runs its code/);
for (const bad of ["..", "lodash/../x", "@../x"]) {
  await p6.fill("#npmName", bad);
  await p6.click("#npmAdd");
  assert.match(await p6.innerText("#pkgMsg"), /lodash/, bad);
}
assert.equal(workers.length, 0);
await p6.fill("#npmName", "newpkg");
await p6.click("#npmAdd");
await p6.waitForFunction(() => JSON.parse(localStorage.getItem("cronoff-npm")).includes("newpkg"));
assert.ok(workers.some((u) => u.endsWith("/safe-worker.js")));
assert.equal(await p6.evaluate(() => JSON.parse(localStorage.getItem("cronoff-npm")).length), 100);
await p6.click("#pkgClose");

// B9: a fork stays in safe mode until the person presses Trust, which leaves it
await p6.click("#moreBtn"); await p6.click("#shareBtn");
await p6.waitForSelector("#shUrl:visible");
const link = await p6.inputValue("#shUrl");
const p9 = await (await browser.newContext({ serviceWorkers: "block" })).newPage();
p9.on("pageerror", (e) => errors.push(e.message));
await p9.goto(link);
await p9.waitForSelector("#shFork:visible");
await p9.click("#shFork");
await p9.waitForSelector("#shTrust:visible");
await p9.click("#shTrust");
await p9.locator("dialog[open]").getByRole("button", { name: "Trust this code" }).click();
await p9.waitForSelector("#shareBar", { state: "hidden" });

// B8: two tabs with one name are not pushed to a gist as one file
const p8 = await (await browser.newContext({ serviceWorkers: "block" })).newPage();
p8.on("pageerror", (e) => errors.push(e.message));
let posted = 0;
await p8.route("https://api.github.com/**", (r) => {
  if (r.request().method() === "POST") posted++;
  return r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-expose-headers": "x-oauth-scopes", "x-oauth-scopes": "gist" }, body: JSON.stringify({ login: "me" }) });
});
await p8.addInitScript(() => {
  if (!sessionStorage.getItem("seeded")) {
    sessionStorage.setItem("seeded", "1");
    const f = (id) => ({ id, name: "main.py", code: "print(1)", stdin: "" });
    localStorage.setItem("pyro-files", JSON.stringify({ files: [f("faaaaaa1"), f("faaaaaa2")], active: 0 }));
  }
});
await p8.goto(URL);
await p8.waitForFunction(() => window.CronoffGitHub);
await p8.evaluate(() => window.CronoffGitHub.open("connect"));
await p8.fill("#ghTok", "ghp_" + "a".repeat(36));
await p8.click("#ghTokBtn");
await p8.waitForSelector("#ghOk:visible");
await p8.evaluate(() => window.CronoffGitHub.open("gist"));
await p8.click("#ghGAll");
await p8.click("#ghGGo");
await p8.waitForSelector("#ghErr:visible");
assert.match(await p8.innerText("#ghErr"), /both named/);
assert.equal(posted, 0);

await browser.close();
console.log("audit-5: ok");
