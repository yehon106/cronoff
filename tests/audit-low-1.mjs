// Audit Low part 1: runtime downloads are checked against pinned hashes, existing files too (C14, Medium part 4 remainder).
// Runs offline: the network is replaced by a stand-in.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { ensureVendor, PACKAGES } = require("../local-server/get-vendor.js");
const errors = [];
const check = (ok, why) => { if (!ok) errors.push(why); };

for (const p of PACKAGES) {
  check(/^sha512-[A-Za-z0-9+/]{86}==$/.test(p.integrity), p.name + ": no pinned download hash");
  for (const dst of Object.values(p.files)) check(/^[0-9a-f]{64}$/.test(p.sha256[dst]), p.name + "/" + dst + ": no pinned file hash");
}

const out = fs.mkdtempSync(path.join(os.tmpdir(), "cronoff-vendor-"));
const wasm = path.join(out, "sqljs", "sql-wasm.wasm");
fs.mkdirSync(path.dirname(wasm), { recursive: true });
fs.writeFileSync(wasm, "changed file");
fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify({ "sql.js": "1.14.2" }));

const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn) => realSetTimeout(fn, 0);   // no waiting between retries
globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode("not the package").buffer });
const result = await ensureVendor({ out, quiet: true });
globalThis.setTimeout = realSetTimeout;

check(result.failed.length === 3 && result.ok.length === 0, "a wrong download must be refused");
check(result.failed.every((f) => f.error.includes("pinned hash")), "the refusal must name the pinned hash");
check(!fs.existsSync(wasm), "an existing file with the wrong hash must be removed");
check(!("sql.js" in JSON.parse(fs.readFileSync(path.join(out, "manifest.json"), "utf8"))), "the manifest must not list a removed package");
fs.rmSync(out, { recursive: true, force: true });

if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
console.log("audit low 1 checks passed");
