// Rebuilds ts.js, jscpp.js, scheme.js and prolog.js from the exact versions in package-lock.json.
//   cd tools/bundles && npm ci --ignore-scripts
//   node build.mjs            write the four files into the site root
//   node build.mjs --check    fail unless the committed files match byte for byte
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..", "..");

// JSCPP 2.0.9 reads all of stdin once at start. Cronoff asks for more input only when the program reads.
// Each entry: [text in the published file, replacement]. The text must appear exactly once.
const PATCHES = {
  "JSCPP/lib/includes/iostream.js": [
    ["const { stdio } = rt.config;", "const { stdio } = rt.config;\nconst fill = (c) => { c.v.buf += stdio.drain(); };"],
    ["buf: stdio.drain(),", 'buf: "",'],
    [/(rt\.raiseException\(">> operator in istream cannot accept " \+ rt\.makeTypeString\(t\.t\)\);\s*\}\s*)(let b = _cin\.v\.buf;)/, "$1while (!/\\S/.test(_cin.v.buf)) fill(_cin);\n$2"],
    [/(const _cinString = function \(rt, _cin, t\) \{\s*if \(!rt\.isStringType\(t\.t\)\) \{[^}]*\}\s*)(let b = _cin\.v\.buf;)/, "$1while (!/\\S/.test(_cin.v.buf)) fill(_cin);\n$2"],
    [/('\\n';\s*)(const b = _cin\.v\.buf;)/, '$1if (_cin.v.buf === "") fill(_cin);\n$2'],
    [/(const _get = function \(rt, _cin\) \{\s*)(const b = _cin\.v\.buf;)/, '$1if (_cin.v.buf === "") fill(_cin);\n$2'],
  ],
  "JSCPP/lib/includes/cstdio.js": [
    ["let input_stream = stdio.drain();", 'let input_stream = "";'],
    [/(let char_return = "";\s*)(if \(input_stream\.length > 0\))/, "$1if (input_stream.length === 0) input_stream += stdio.drain();\n$2"],
    [/(let retval;\s*)(const next_line_break)/, '$1if (input_stream === "") input_stream += stdio.drain();\n$2'],
    ["let tmp = input_stream;", "while (!/\\S/.test(input_stream)) input_stream += stdio.drain();\nlet tmp = input_stream;"],
  ],
};

// Browser stand-ins for the two Node modules that the printf package loads.
const STUBS = {
  util: 'module.exports={inspect:e=>String(e),format:(...e)=>e.join(" "),inherits(){}};',
  stream: "module.exports={Stream:function(){}};",
};

const patched = new Set();
const plugin = {
  name: "cronoff",
  setup(build) {
    build.onResolve({ filter: /^(util|stream)$/ }, (a) => ({ path: a.path, namespace: "stub" }));
    build.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: STUBS[a.path], loader: "js" }));
    build.onLoad({ filter: /JSCPP[\\/]lib[\\/]includes[\\/](iostream|cstdio)\.js$/ }, (a) => {
      const key = Object.keys(PATCHES).find((k) => a.path.split(path.sep).join("/").endsWith(k));
      let code = fs.readFileSync(a.path, "utf8");
      for (const [find, replace] of PATCHES[key]) {
        const count = typeof find === "string" ? code.split(find).length - 1 : [...code.matchAll(new RegExp(find, "g"))].length;
        if (count !== 1) throw new Error(key + ": patch matched " + count + " times: " + find);
        code = code.replace(find, replace);
      }
      patched.add(key);
      return { contents: code, loader: "js" };
    });
  },
};

const BUNDLES = {
  "ts.js": 'self.sucrase=require("sucrase");',
  "jscpp.js": 'self.JSCPP=require("JSCPP");',
  "scheme.js": 'self.BiwaScheme=require("biwascheme");',
  "prolog.js": 'const pl=require("tau-prolog");require("tau-prolog/modules/lists")(pl);require("tau-prolog/modules/random")(pl);require("tau-prolog/modules/format")(pl);self.pl=pl;',
};

// First line of each file: what is inside and in which version (read from package-lock.json).
const lock = JSON.parse(fs.readFileSync(path.join(here, "package-lock.json"), "utf8")).packages;
const version = (p) => p + "@" + lock["node_modules/" + p].version;
const INSIDE = { "ts.js": "sucrase", "jscpp.js": "JSCPP", "scheme.js": "biwascheme", "prolog.js": "tau-prolog" };

const check = process.argv.includes("--check");
let bad = 0;
for (const [name, entry] of Object.entries(BUNDLES)) {
  const result = await esbuild.build({
    stdin: { contents: entry, resolveDir: here, sourcefile: name },
    absWorkingDir: here,
    bundle: true,
    minify: true,
    write: false,
    format: "iife",
    platform: name === "scheme.js" ? "node" : "browser",
    external: name === "jscpp.js" ? [] : ["fs", "path", "readline", "util", "child_process", "crypto", "os"],
    plugins: name === "jscpp.js" ? [plugin] : [],
    legalComments: "eof",
    banner: { js: "/*! Cronoff bundle " + name + ": " + version(INSIDE[name]) + " | built by tools/bundles with " + version("esbuild") + " */" },
    logLevel: "warning",
  });
  const out = Buffer.from(result.outputFiles[0].contents);
  const target = path.join(root, name);
  if (!check) {
    fs.writeFileSync(target, out);
    console.log("wrote " + name);
    continue;
  }
  const have = fs.readFileSync(target);
  if (out.equals(have)) console.log("ok    " + name);
  else {
    bad++;
    let i = 0;
    while (i < out.length && out[i] === have[i]) i++;
    console.log("DIFF  " + name + "  built " + out.length + " bytes, committed " + have.length + ", first difference at byte " + i);
  }
}
if (patched.size !== Object.keys(PATCHES).length) throw new Error("not every JSCPP patch was applied");
process.exit(bad ? 1 : 0);
