// Audit B12 and C6 without a browser: Python state between runs, C++ end of input, desktop site address.
import assert from "node:assert";
import fs from "node:fs";
import vm from "node:vm";
import { execFileSync } from "node:child_process";

const read = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const runners = read("runners.js");

assert.strictEqual(JSON.parse(read("desktop/app-config.json")).siteUrl, "https://cronoff.vercel.app");
console.log("ok desktop address");

{ // the Python reset, taken from runners.js and run with the system Python
  const block = /this\._reset = pyodide\.runPython\(\[\n([\s\S]*?)\n\s*\]\.join/.exec(runners)[1];
  const lines = vm.runInNewContext("[" + block + "]");
  assert.strictEqual(lines.pop(), "_make()");
  const script = lines.join("\n") + `
reset = _make()
def run(code):
    reset()
    reset.remember(['math', 'random', 'json', 'collections'])
    exec(code, {'__name__': '__main__'})
run('''
import math, json, collections, builtins, sys
math.pi = 3
math.sqrt = None
json.dumps = lambda *a: 'patched'
collections.Counter.most_common = lambda self: 'patched'
json.JSONEncoder.extra = lambda self: 1
sys.modules['random'] = None
builtins.print = None
builtins.isinstance = None
builtins.list = None
''')
run('''
import math, json, collections, random
assert math.pi > 3.14 and math.sqrt(4) == 2
assert json.dumps([1]) == '[1]'
assert collections.Counter('aa').most_common() == [('a', 2)]
assert not hasattr(json.JSONEncoder, 'extra')
assert random.randint(1, 1) == 1
print('clean')
''')
`;
  assert.match(execFileSync("python3", ["-c", script], { encoding: "utf8" }), /clean/);
  console.log("ok python state");
}

{ // C++: the w-cpp part of runners.js with the real JSCPP
  const part = /add\("id", "w-cpp", String\.raw`([\s\S]*?)`\);/.exec(runners)[1];
  let lines = [], out = "";
  const box = { console, BASE: "", gfxApi: {}, readLine: () => (lines.length ? lines.shift() : null), emit: (s) => { out += s; } };
  box.self = box.window = box;
  vm.createContext(box);
  box.importScripts = (f) => vm.runInContext(read(f), box);
  vm.runInContext(part + "\nthis.LANG = LANG;", box);
  await box.LANG.init();
  const io = "#include <iostream>\nusing namespace std;\n", c = "#include <cstdio>\n";
  for (const [name, code, stdin, want] of [
    ["while cin", io + "int main(){int x,s=0; while(cin>>x){s+=x;} cout<<s;}", ["1 2", "3"], "6"],
    ["while not eof", io + "int main(){int x,s=0; while(!cin.eof()){cin>>x; s+=x;} cout<<s;}", ["1 2", "3"], "6"],
    ["cin, then check", io + "int main(){int x=7; cin>>x; if(!cin) cout<<\"none \"; cout<<x;}", [], "none 0"],
    ["getline", io + "int main(){char b[50]; int n=0; while(cin.getline(b,50)){n++;} cout<<n;}", ["a", "b"], "2"],
    ["cin.get", io + "int main(){int c,n=0; while((c=cin.get())!=-1){n++;} cout<<n;}", ["ab"], "3"],
    ["getchar", c + "int main(){int c,n=0; while((c=getchar())!=EOF){n++;} printf(\"%d\",n);}", ["ab"], "3"],
    ["scanf", c + "int main(){int x,s=0; while(scanf(\"%d\",&x)==1){s+=x;} printf(\"%d\",s);}", ["1", "2"], "3"],
  ]) {
    lines = stdin.slice(); out = "";
    await box.LANG.run(code);
    assert.strictEqual(out.trim(), want, name);
    console.log("ok c++ " + name);
  }
}
