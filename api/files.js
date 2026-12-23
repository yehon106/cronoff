// Cronoff: your tabs saved to your account (made by yehon106). Needs a log in.
// Phase 8: every tab has a stable id (cid) and a revision (rev). A save only lands when the tab's rev is the one the
// browser last saw, so two devices can never silently overwrite each other: the answer lists the conflicts instead.
//   GET /api/files                 -> { files:[{cid,name,code,stdin?,rev}], saved }
//   PUT /api/files {files:[{cid,name,code,stdin?,base}], del:[{cid,base}]}
//                                  -> { saved, files:[{cid,rev}], conflicts:[{cid,cloud}], kept:[cid] }
//   GET /api/files?v=CID           -> { versions:[...], del:[ids] }        version history of one tab
//   PUT /api/files?v=CID {add:[version], del:[ids]} -> { held:[ids], del:[ids] }
"use strict";
const crypto = require("crypto");
const L = require("./_lib");

const MAX_FILES = 12, MAX_TOTAL = 400000;
const CID = /^[A-Za-z0-9_-]{4,40}$/, VID = /^[A-Za-z0-9_-]{6,40}$/;
const KINDS = new Set(["auto", "run", "manual", "restore", "cloud"]);
const MAX_VERSIONS = 60, MAX_VBYTES = 500000, MAX_TOMBS = 300;

// Tabs saved before Phase 8 have no id: give them one that every device works out the same way.
const legacyCid = (name, i) => "l" + crypto.createHash("sha1").update(String(name) + "#" + i).digest("hex").slice(0, 10);

async function loadDoc(user) {
  const raw = await L.cmd(["GET", "f:" + user]);
  let doc = null; try { doc = raw ? JSON.parse(raw) : null; } catch {}
  if (!doc || !Array.isArray(doc.files)) return { files: [], saved: 0 };
  const seen = new Set();
  doc.files = doc.files.map((f, i) => {
    let cid = typeof f.cid === "string" && CID.test(f.cid) ? f.cid : legacyCid(f.name, i);
    while (seen.has(cid)) cid += "x";
    seen.add(cid);
    return { cid, name: String(f.name), code: String(f.code), stdin: typeof f.stdin === "string" ? f.stdin : "", rev: Number(f.rev) > 0 ? Number(f.rev) : Number(doc.saved) || 1 };
  });
  return doc;
}
const pub = (f) => (f.stdin ? { cid: f.cid, name: f.name, code: f.code, stdin: f.stdin, rev: f.rev } : { cid: f.cid, name: f.name, code: f.code, rev: f.rev });
const sameContent = (a, b) => a.name === b.name && a.code === b.code && (a.stdin || "") === (b.stdin || "");

async function tabs(req, res, user) {
  if (req.method === "GET") {
    const doc = await loadDoc(user);
    return L.send(res, 200, { files: doc.files.map(pub), saved: doc.saved || 0 });
  }
  if (req.method !== "PUT") return L.send(res, 405, { error: "method" });
  if (!L.sameSiteCall(req)) return L.send(res, 403, { error: "Blocked." });
  if (await L.overLimit("rl:sync:" + user, 720, 3600)) return L.send(res, 429, { error: "Too many saves. Try again later." });
  const b = await L.readBody(req, MAX_TOTAL + 40000);
  if (!b || !Array.isArray(b.files) || b.files.length > MAX_FILES || (b.del !== undefined && !Array.isArray(b.del))) return L.send(res, 400, { error: "Bad request." });
  const doc = await loadDoc(user);
  const map = new Map(doc.files.map((f) => [f.cid, f]));
  const out = [], conflicts = [], kept = [], gone = [];
  const now = Date.now();
  let wrote = false;

  for (const f of b.files) {
    if (!f || !CID.test(f.cid || "") || typeof f.name !== "string" || typeof f.code !== "string" || f.name.length > 60) return L.send(res, 400, { error: "Bad tab." });
    const stdin = typeof f.stdin === "string" ? f.stdin.slice(0, 20000) : "";
    const next = { cid: f.cid, name: f.name, code: f.code, stdin };
    const cur = map.get(f.cid);
    if (cur && cur.rev !== Number(f.base)) {
      if (sameContent(cur, next)) out.push({ cid: cur.cid, rev: cur.rev });   // the same text got there by another way: nothing to do
      else conflicts.push({ cid: cur.cid, cloud: pub(cur) });
      continue;
    }
    if (cur && sameContent(cur, next)) { out.push({ cid: cur.cid, rev: cur.rev }); continue; }
    next.rev = Math.max(now, (cur ? cur.rev : 0) + 1);
    map.set(next.cid, next);
    out.push({ cid: next.cid, rev: next.rev });
    wrote = true;
  }
  for (const d of b.del || []) {
    if (!d || !CID.test(d.cid || "")) continue;
    const cur = map.get(d.cid);
    if (!cur) { gone.push(d.cid); continue; }
    if (cur.rev === Number(d.base)) { map.delete(d.cid); gone.push(d.cid); wrote = true; }
    else kept.push(d.cid);   // it was changed on another device after this one closed it: keep it
  }
  const all = [...map.values()];
  let total = 0;
  for (const f of all) total += f.code.length + f.name.length + (f.stdin || "").length;
  if (all.length > MAX_FILES) return L.send(res, 413, { error: "More than " + MAX_FILES + " tabs in the cloud. Close a tab on another device." });
  if (total > MAX_TOTAL) return L.send(res, 413, { error: "Too big to save (limit about 400 KB)." });
  const saved = now;
  if (wrote) {
    await L.cmd(["SET", "f:" + user, JSON.stringify({ files: all.map(pub), saved })]);
    for (const cid of gone) await L.cmd(["DEL", "v:" + user + ":" + cid]).catch(() => {});
  }
  return L.send(res, 200, { saved, files: out, conflicts, kept });
}

// ---- version history of one tab: { items:[{id,t,kind,label,name,code}], x:[deleted ids] } ----
const bytes = (v) => v.code.length + (v.label || "").length + 80;
function trim(items) {
  items.sort((a, b) => a.t - b.t);
  const size = () => items.reduce((n, v) => n + bytes(v), 0);
  while ((items.length > MAX_VERSIONS || size() > MAX_VBYTES) && items.length > 1) {
    let i = items.findIndex((v) => v.kind !== "manual");   // the oldest ordinary snapshot first, a named one only as the last resort
    if (i < 0) i = 0;
    items.splice(i, 1);
  }
  return items;
}
async function versions(req, res, user, cid) {
  if (!CID.test(cid)) return L.send(res, 400, { error: "Bad tab." });
  const key = "v:" + user + ":" + cid;
  const raw = await L.cmd(["GET", key]);
  let rec = null; try { rec = raw ? JSON.parse(raw) : null; } catch {}
  if (!rec || !Array.isArray(rec.items)) rec = { items: [], x: [] };
  if (!Array.isArray(rec.x)) rec.x = [];
  if (req.method === "GET") return L.send(res, 200, { versions: rec.items, del: rec.x });
  if (req.method !== "PUT") return L.send(res, 405, { error: "method" });
  if (!L.sameSiteCall(req)) return L.send(res, 403, { error: "Blocked." });
  if (await L.overLimit("rl:ver:" + user, 600, 3600)) return L.send(res, 429, { error: "Too many saves. Try again later." });
  const b = await L.readBody(req, MAX_VBYTES + 40000);
  if (!b || (b.add !== undefined && !Array.isArray(b.add)) || (b.del !== undefined && !Array.isArray(b.del))) return L.send(res, 400, { error: "Bad request." });
  const dead = new Set(rec.x);
  for (const id of b.del || []) if (typeof id === "string" && VID.test(id)) dead.add(id);
  const byId = new Map(rec.items.filter((v) => !dead.has(v.id)).map((v) => [v.id, v]));
  for (const v of (b.add || []).slice(0, 80)) {
    if (!v || !VID.test(v.id || "") || dead.has(v.id) || typeof v.code !== "string" || v.code.length > 400000 || !(Number(v.t) > 0) || !KINDS.has(v.kind)) continue;
    if (!byId.has(v.id)) byId.set(v.id, { id: v.id, t: Number(v.t), kind: v.kind, label: typeof v.label === "string" ? v.label.slice(0, 60) : "", name: typeof v.name === "string" ? v.name.slice(0, 60) : "", code: v.code });
  }
  const items = trim([...byId.values()]);
  const x = [...dead].slice(-MAX_TOMBS);
  await L.cmd(["SET", key, JSON.stringify({ items, x })]);
  return L.send(res, 200, { held: items.map((v) => v.id), del: x });
}

module.exports = async (req, res) => {
  // 7d-4b: every call needs the app's own header, so a script cannot load your files with import()
  if (!L.sameSiteCall(req)) return L.send(res, 403, { error: "Blocked." });
  const user = L.sessionUser(req);
  if (!user) return L.send(res, 401, { error: "Log in first." });
  try {
    const q = new URL(req.url, "http://x").searchParams.get("v");
    return q ? await versions(req, res, user, q) : await tabs(req, res, user);
  } catch {
    return L.send(res, 503, { error: "The account service is not available right now." });
  }
};
