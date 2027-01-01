// Shared test helpers (not a test itself). Wait for a condition; use quiet() only to prove that something does NOT happen.
import { spawn } from "node:child_process";
import path from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A fixed window on purpose: time given to something that must not happen (or latency that a test adds itself).
export const quiet = (ms = 1500) => sleep(ms);

// Polls fn (may be async) until it returns something true; fails with `what` after `timeout` ms.
export async function until(fn, what = "condition", timeout = 30000, every = 100) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out waiting for " + what);
    await sleep(every);
  }
}

// Starts the local server of the site in `dir` and waits until it answers
// (it looks for installed compilers before it listens: seconds on a CI machine).
export async function startServer(port, dir = ".") {
  const url = "http://localhost:" + port;
  const server = spawn("node", [path.join(dir, "local-server/cronoff-server.js"), "--port", String(port)], { cwd: dir, stdio: "ignore" });
  await until(async () => {
    if (server.exitCode !== null) throw new Error("the local server stopped with code " + server.exitCode);
    return fetch(url).then((r) => r.ok, () => false);
  }, "the local server at " + url, 60000, 250);
  return { server, url };
}

// Puts a share link in the address and waits until the page has handled it: the code left the address, or an error is shown.
export async function openShare(page, hash) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForFunction(() => !location.hash || /Could not open/.test(document.getElementById("shMsg").textContent), null, { timeout: 30000 });
}
