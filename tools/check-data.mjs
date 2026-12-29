// Shape checks for the text and task files (about, lessons, challenges, examples). Used by tests/static.mjs.
import fs from "node:fs";
import path from "node:path";

export function checkData(root) {
  const errors = [];
  const fail = (m) => errors.push(m);
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
  const json = (f) => { try { return JSON.parse(read(f)); } catch (e) { fail(f + ": " + e.message); return null; } };
  const text = (v) => typeof v === "string" && v.trim() !== "";
  const object = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const list = (v) => Array.isArray(v) && v.length > 0;
  const sameKeys = (got, want, where) => {
    for (const k of want) if (!got.includes(k)) fail(`${where}: "${k}" is missing`);
    for (const k of got) if (!want.includes(k)) fail(`${where}: unknown "${k}"`);
  };

  // About page: every language has exactly one text for each data-a number of about.html
  const numbers = [...read("about.html").matchAll(/<\w+[^<>]*? data-a="(\d+)"/g)].map((m) => Number(m[1]));
  const wanted = Array.from({ length: Math.max(0, ...numbers) + 1 }, (_, i) => String(i));
  for (const f of fs.readdirSync(path.join(root, "i18n")).filter((f) => /^about-.*\.json$/.test(f))) {
    const d = json("i18n/" + f);
    if (d === null) continue;
    if (!object(d)) { fail(f + ": must be an object keyed by the data-a numbers"); continue; }
    sameKeys(Object.keys(d), wanted, f);
    for (const [k, v] of Object.entries(d)) if (!text(v)) fail(`${f}: "${k}" is empty or not text`);
  }

  // Lessons and challenges: the task file, then one text file per language with the same ids
  const tasks = (name, fields, extra) => {
    const d = json(name + ".json");
    if (!d || !list(d[name])) { fail(name + `.json: "${name}" must be a non-empty list`); return; }
    const ids = [];
    for (const x of d[name]) {
      const where = `${name}.json "${x && x.id}"`;
      if (!x || !text(x.id)) { fail(name + ".json: an entry has no id"); continue; }
      if (ids.includes(x.id)) fail(where + ": id is used twice");
      ids.push(x.id);
      if (!list(x.tests) || !x.tests.every((t) => t && typeof t.input === "string" && typeof t.expected === "string")) fail(where + ": needs tests with input and expected text");
      extra(x, where);
    }
    // some lessons have no hint: a language needs one exactly where English has one
    const en = json(name + ".en.json") || {};
    for (const f of fs.readdirSync(root).filter((f) => new RegExp("^" + name + "\\.[a-z]{2}\\.json$").test(f))) {
      const t = json(f);
      if (!object(t)) { fail(f + ": must be an object keyed by id"); continue; }
      sameKeys(Object.keys(t), ids, f);
      for (const id of ids) if (t[id]) for (const k of fields) if ((k !== "hint" || text(en[id] && en[id].hint)) && !text(t[id][k])) fail(`${f} "${id}": "${k}" is empty or not text`);
    }
  };
  tasks("lessons", ["title", "body", "task", "hint"], (x, where) => {
    if (typeof x.starter !== "string") fail(where + ": starter must be text");
    for (const k of ["require", "forbid", "forbidRaw"]) {
      if (x[k] === undefined) continue;
      if (!Array.isArray(x[k])) { fail(`${where}: ${k} must be a list`); continue; }
      for (const p of x[k]) try { if (typeof p !== "string") throw new Error("not text"); new RegExp(p); } catch (e) { fail(`${where}: bad ${k} pattern: ${e.message}`); }
    }
  });
  tasks("challenges", ["title", "text", "hint"], (x, where) => {
    if (!["easy", "medium", "hard"].includes(x.level)) fail(where + ": level must be easy, medium or hard");
    if (!object(x.starter) || !Object.values(x.starter).every((v) => typeof v === "string")) fail(where + ": starter must map a language to code");
  });

  // Examples: language -> list of { title, code, stdin? }
  const ex = json("examples.json");
  if (ex !== null && !object(ex)) fail("examples.json: must be an object keyed by language");
  else for (const [lang, items] of Object.entries(ex || {})) {
    if (!list(items)) { fail(`examples.json "${lang}": must be a non-empty list`); continue; }
    items.forEach((x, i) => {
      if (!x || !text(x.title) || !text(x.code) || (x.stdin !== undefined && typeof x.stdin !== "string")) fail(`examples.json "${lang}" #${i + 1}: needs title and code text (stdin is optional text)`);
    });
  }
  return errors;
}
