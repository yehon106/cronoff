// Part 7d batch 2: runtimes. Start the local server first: node local-server/cronoff-server.js --port 3000
import { chromium, devices } from "playwright";
import assert from "node:assert";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { until } from "./harness.mjs";

const URL_ = process.env.URL || "http://localhost:3000";
const browser = await chromium.launch();
const open = async (page, file) => {
  await page.click("#moreBtn"); await page.click("#palBtn");
  await page.keyboard.type("New from template");
  await page.keyboard.press("Enter");
  await page.keyboard.type("bubble");
  await page.keyboard.press("Enter");
  await page.selectOption("#lang", file);
};
const run = async (page, code, expect) => {
  await page.locator(".cm-content:visible").first().click();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await page.keyboard.insertText(code);
  await page.waitForSelector("#run:not([disabled])", { timeout: 120000 });
  await page.click("#run");
  await page.waitForFunction((re) => new RegExp(re).test(document.getElementById("out").textContent), expect.source, { timeout: 120000 });
  return page.locator("#out").textContent();
};

for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
  const page = await (await browser.newContext(opts)).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL_);
  await open(page, "cpp");
  await run(page, '#include <iostream>\nint main(){ std::cout << "std::ok" << std::endl; return 0; }', /std::ok[\s\S]*finished/);
  await run(page, "#include <vector>\nint main(){ return 0; }", /<vector> is not supported[\s\S]*finished/);
  await open(page, "pl");
  await run(page, "f(1).\n:- write(hello), nl.\n:- f(X), write(X), nl.\n:- fail.\n?- f(Y).", /hello\n1\nWarning: directive failed: :- fail\.[\s\S]*finished/);
  assert.deepStrictEqual(errors, [], name + " page errors");
  console.log("ok", name);
  await page.context().close();
}

// idle runners are freed (fake clock)
{
  const page = await (await browser.newContext()).newPage();
  let alive = 0;
  page.on("worker", (w) => { alive++; w.on("close", () => alive--); });
  await page.clock.install();
  await page.goto(URL_);
  await open(page, "js");
  await run(page, "console.log('x')", /finished/);
  await page.locator(".cm-content:visible").first().click(); await page.keyboard.press("Control+a"); await page.keyboard.press("Delete");
  await page.selectOption("#lang", "pl");
  await run(page, "a.\n?- a.", /true[\s\S]*finished/);
  const before = alive;
  await page.clock.runFor("06:00");
  await until(() => alive < before, "an idle runner to be freed", 10000).catch(() => {});
  assert.ok(alive < before, "no runner was freed: " + before + " -> " + alive);
  await run(page, "b.\n?- b.", /true[\s\S]*finished/);          // still runs
  await page.locator(".cm-content:visible").first().click(); await page.keyboard.press("Control+a"); await page.keyboard.press("Delete");
  await page.selectOption("#lang", "js");
  await run(page, "console.log('again')", /again[\s\S]*finished/);   // loads again
  console.log("ok idle runners");
  await page.context().close();
}

// a server that sends no isolation headers: the page reloads once and can run
{
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
  const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".wasm": "application/wasm", ".png": "image/png" };
  const srv = http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split("?")[0]);
    if (p === "/") p = "/index.html";
    fs.readFile(path.join(root, path.normalize(p)), (e, d) => { r.writeHead(e ? 404 : 200, { "Content-Type": types[path.extname(p)] || "application/octet-stream" }); r.end(e ? "" : d); });
  });
  await new Promise((ok) => srv.listen(0, "localhost", ok));
  const page = await (await browser.newContext()).newPage();
  await page.goto("http://localhost:" + srv.address().port);
  await page.waitForFunction(() => window.crossOriginIsolated, null, { timeout: 120000 });
  console.log("ok isolation reload");
  await page.context().close();
  srv.close(); srv.closeAllConnections();
}
await browser.close();
