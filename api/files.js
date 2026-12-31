// Cronoff: your tabs saved to your account (made by yehon106). Needs a log in.
// Phase 8: every tab has a stable id (cid) and a revision (rev). A save only lands when the tab's rev is the one the
// browser last saw, so two devices can never silently overwrite each other: the answer lists the conflicts instead.
//   GET /api/files                 -> { files:[{cid,name,code,stdin?,rev}], saved }
//   PUT /api/files {files:[{cid,name,code,stdin?,base}], del:[{cid,base}]}
//                                  -> { saved, files:[{cid,rev}], conflicts:[{cid,cloud}], kept:[cid] }
//   GET /api/files?v=CID           -> { versions:[...], del:[ids] }        version history of one tab
//   PUT /api/files?v=CID {add:[version], del:[ids]} -> { held:[ids], del:[ids], gone? }   gone: no such tab in the account, nothing stored
// Every write of one account goes through commit(): it lands only if nothing else was written since it was read, else it is redone.
// Versions are kept only for tabs that exist, and all of one account's versions together stay under MAX_VTOTAL.
"use strict";
const crypto = require("crypto");
const L = require("./_lib");

const MAX_FILES = 12, MAX_TOTAL = 400000;
const CID = /^[A-Za-z0-9_-]{4,40}$/, VID = /^[A-Za-z0-9_-]{6,40}$/;
const KINDS = new Set(["auto", "run", "manual", "restore", "cloud"]);
const MAX_VERSIONS = 60, MAX_VBYTES = 500000, MAX_TOMBS = 300;
const MAX_VTOTAL = 3000000, TRIES = 8;
const MAX_DEL = 500, MAX_VDEL = 2000;   // ids in one "delete these" list

// ---- atomic writes: "gen:<user>" counts this account's writes ----
const CAS = "if (redis.call('GET', KEYS[1]) or '0') ~= ARGV[1] then return 0 end " +
  "for i = 2, #KEYS do if ARGV[i] == '' then redis.call('DEL', KEYS[i]) else redis.call('SET', KEYS[i], ARGV[i]) end end " +
  "redis.call('INCR', KEYS[1]) return 1";
const readGen = async (user) => String((await L.cmd(["GET", "gen:" + user])) || "0");
// sets: [[key, value]], value "" deletes. false = someone else wrote since `gen` was read: read again and redo.
const commit = async (user, gen, sets) => (await L.cmd(["EVAL", CAS, sets.length + 1, "gen:" + user, ...sets.map((s) => s[0]), gen, ...sets.map((s) => s[1])])) === 1;
const busy = (res) => L.send(res, 409, { error: "Another save is running. Try again in a moment." });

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
  const b = await L.readBody(req, MAX_TOTAL * 3 + 40000);
  if (!b || !Array.isArray(b.files) || b.files.length > MAX_FILES || (b.del !== undefined && (!Array.isArray(b.del) || b.del.length > MAX_DEL))) return L.send(res, 400, { error: "Bad request." });
  for (const f of b.files) if (!f || !CID.test(f.cid || "") || typeof f.name !== "string" || typeof f.code !== "string" || f.name.length > 60) return L.send(res, 400, { error: "Bad tab." });
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const gen = await readGen(user);
    const doc = await loadDoc(user);
    const map = new Map(doc.files.map((f) => [f.cid, f]));
    const out = [], conflicts = [], kept = [], gone = [];
    const now = Date.now();
    let wrote = false;

    for (const f of b.files) {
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
    if (wrote && !(await commit(user, gen, [["f:" + user, JSON.stringify({ files: all.map(pub), saved })], ...gone.map((cid) => ["v:" + user + ":" + cid, ""])]))) continue;
    return L.send(res, 200, { saved, files: out, conflicts, kept });
  }
  return busy(res);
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
const parseRec = (raw) => {
  let rec = null; try { rec = raw ? JSON.parse(raw) : null; } catch {}
  if (!rec || !Array.isArray(rec.items)) rec = { items: [], x: [] };
  if (!Array.isArray(rec.x)) rec.x = [];
  return rec;
};
const recSize = (rec) => Buffer.byteLength(JSON.stringify(rec));

// Delete histories left behind by tabs that are gone. A SCAN of the database, so at most once a week per account.
async function cleanOrphans(user, live) {
  if ((await L.cmd(["SET", "vclean:" + user, "1", "NX", "EX", 604800])) !== "OK") return;
  const prefix = "v:" + user + ":", dead = [];
  let cursor = "0";
  for (let i = 0; i < 200; i++) {
    const [next, keys] = await L.cmd(["SCAN", cursor, "MATCH", prefix + "*", "COUNT", 1000]);
    for (const k of keys) { const cid = k.slice(prefix.length); if (CID.test(cid) && !live.has(cid)) dead.push(k); }
    cursor = String(next);
    if (cursor === "0") break;
  }
  if (!dead.length) return;
  // checked against the tabs again inside commit(): a tab saved meanwhile is not touched
  const gen = await readGen(user), now = new Set((await loadDoc(user)).files.map((f) => prefix + f.cid));
  await commit(user, gen, dead.filter((k) => !now.has(k)).map((k) => [k, ""]));
}

// Keep the account's total under MAX_VTOTAL: the biggest history loses its oldest ordinary snapshots first.
// Returns the writes needed for the OTHER tabs; `mine` is trimmed in place.
async function fitTotal(user, cid, mine, live) {
  const others = [...live].filter((c) => c !== cid);
  const lens = others.length ? await L.pipe(others.map((c) => ["STRLEN", "v:" + user + ":" + c])) : [];
  const list = others.map((c, i) => ({ cid: c, size: Number(lens[i]) || 0, rec: null })).filter((e) => e.size > 0);
  list.push({ cid, size: recSize(mine), rec: mine });
  let total = list.reduce((n, e) => n + e.size, 0);
  const changed = new Set();
  while (total > MAX_VTOTAL) {
    list.sort((a, b) => b.size - a.size);
    const e = list.find((x) => !x.full);
    if (!e) break;
    if (!e.rec) e.rec = parseRec(await L.cmd(["GET", "v:" + user + ":" + e.cid]));
    const items = e.rec.items;
    if (items.length <= 1) { e.full = true; continue; }
    let i = items.findIndex((v) => v.kind !== "manual");
    if (i < 0) i = 0;
    items.splice(i, 1);
    const size = recSize(e.rec);
    total += size - e.size; e.size = size;
    changed.add(e);
  }
  // every history is down to one snapshot and it is still too much: drop the biggest other ones
  for (const e of list.sort((a, b) => b.size - a.size)) {
    if (total <= MAX_VTOTAL) break;
    if (e.cid === cid) continue;
    total -= e.size; e.drop = true; changed.add(e);
  }
  return [...changed].filter((e) => e.cid !== cid).map((e) => ["v:" + user + ":" + e.cid, e.drop ? "" : JSON.stringify(e.rec)]);
}

async function versions(req, res, user, cid) {
  if (!CID.test(cid)) return L.send(res, 400, { error: "Bad tab." });
  const key = "v:" + user + ":" + cid;
  if (req.method === "GET") {
    const rec = parseRec(await L.cmd(["GET", key]));
    return L.send(res, 200, { versions: rec.items, del: rec.x });
  }
  if (req.method !== "PUT") return L.send(res, 405, { error: "method" });
  if (!L.sameSiteCall(req)) return L.send(res, 403, { error: "Blocked." });
  if (await L.overLimit("rl:ver:" + user, 600, 3600)) return L.send(res, 429, { error: "Too many saves. Try again later." });
  const b = await L.readBody(req, MAX_VBYTES * 3 + 40000);
  if (!b || (b.add !== undefined && !Array.isArray(b.add)) || (b.del !== undefined && (!Array.isArray(b.del) || b.del.length > MAX_VDEL))) return L.send(res, 400, { error: "Bad request." });
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const gen = await readGen(user);
    const live = new Set((await loadDoc(user)).files.map((f) => f.cid));
    // not an error: a tab deleted on another device would otherwise stop this browser's sync for good
    if (!live.has(cid)) return L.send(res, 200, { held: [], del: [], gone: true });
    if (attempt === 0) await cleanOrphans(user, live).catch(() => {});
    if (attempt === 0 && (await readGen(user)) !== gen) continue;
    const rec = parseRec(await L.cmd(["GET", key]));
    const dead = new Set(rec.x);
    for (const id of b.del || []) if (typeof id === "string" && VID.test(id)) dead.add(id);
    const byId = new Map(rec.items.filter((v) => !dead.has(v.id)).map((v) => [v.id, v]));
    for (const v of (b.add || []).slice(0, 80)) {
      if (!v || !VID.test(v.id || "") || dead.has(v.id) || typeof v.code !== "string" || v.code.length > 400000 || !(Number(v.t) > 0) || !KINDS.has(v.kind)) continue;
      if (!byId.has(v.id)) byId.set(v.id, { id: v.id, t: Number(v.t), kind: v.kind, label: typeof v.label === "string" ? v.label.slice(0, 60) : "", name: typeof v.name === "string" ? v.name.slice(0, 60) : "", code: v.code });
    }
    const mine = { items: trim([...byId.values()]), x: [...dead].slice(-MAX_TOMBS) };
    const rest = await fitTotal(user, cid, mine, live);
    if (await commit(user, gen, [[key, JSON.stringify(mine)], ...rest])) return L.send(res, 200, { held: mine.items.map((v) => v.id), del: mine.x });
  }
  return busy(res);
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
