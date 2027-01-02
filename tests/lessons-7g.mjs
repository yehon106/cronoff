// Part 7g: lesson rules and hidden tests, Hebrew content, damaged data, meta.
// Needs python3 and the local server: node local-server/cronoff-server.js --port 3000
import { chromium, devices } from "playwright";
import assert from "node:assert";
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const URL = process.env.URL || "http://localhost:3000";
const html = fs.readFileSync("app.js", "utf8");
const bare = new Function(html.slice(html.indexOf("const PYTOK ="), html.indexOf("function ruleProblems(f)")) + "return bare;")();
const lessons = JSON.parse(fs.readFileSync("lessons.json", "utf8")).lessons;
const solutions = {
  hello: 'print("Hello, Cronoff!")', variables: 'name = "Ada"\nage = 36\nprint(f"{name} is {age}")', math: "a = 7\nb = 5\nprint(a * b + 3)",
  strings: 'word = "python"\nprint(word.upper())\nprint(len(word))', input: 'name = input()\nprint("Hello, " + name + "!")',
  "if-else": 'n = int(input())\nif n > 0:\n    print("positive")\nelif n < 0:\n    print("negative")\nelse:\n    print("zero")',
  "for-loop": "for i in range(1, 6):\n    print(i)", accumulate: "n = int(input())\ntotal = 0\nfor i in range(1, n + 1):\n    total += i\nprint(total)",
  "while-loop": 'n = int(input())\nwhile n > 0:\n    print(n)\n    n -= 1\nprint("Liftoff!")',
  lists: 'fruits = ["apple", "banana"]\nfruits.append("cherry")\nprint(len(fruits))\nprint(fruits[-1])',
  "list-max": "nums = list(map(int, input().split()))\nbest = nums[0]\nfor x in nums:\n    if x > best:\n        best = x\nprint(best)",
  functions: "def square(x):\n    return x * x\nprint(square(int(input())))", parameters: "def area(w, h):\n    return w * h\nprint(area(*map(int, input().split())))",
  dicts: 'ages = {"Ann": 31, "Bob": 27, "Cy": 45}\nprint(ages.get(input(), "unknown"))',
  "split-join": 'w = input().split()\nprint(len(w))\nprint("-".join(w))',
  "try-except": 'try:\n    int(input())\n    print("number")\nexcept ValueError:\n    print("not a number")',
  comprehension: "n = int(input())\nprint([i * i for i in range(1, n + 1)])",
  classes: 'class Dog:\n    def __init__(self, name):\n        self.name = name\n    def speak(self):\n        print(f"{self.name} says woof!")\nDog(input()).speak()',
  "sets": "words = input().split()\nprint(len(set(words)))",
  "sorting": "nums = list(map(int, input().split()))\nprint(*sorted(nums))",
  "counting": "s = input()\nprint(max(s, key=s.count))",
  "recursion": "def fact(n):\n    return 1 if n <= 1 else n * fact(n - 1)\nprint(fact(int(input())))",
  "stack": "s = input()\nd = 0\nfor c in s:\n    d += 1 if c == \"(\" else -1\n    if d < 0:\n        break\nprint(\"yes\" if d == 0 else \"no\")",
  "primes": "n = int(input())\nprint(*[i for i in range(2, n + 1) if all(i % j for j in range(2, i))])",
};
const problems = (l, code) => [].concat((l.require || []).filter((re) => !new RegExp(re).test(bare("py", code))),
  (l.forbid || []).filter((re) => new RegExp(re).test(bare("py", code))), (l.forbidRaw || []).filter((re) => new RegExp(re).test(bare("py", code, true))));
for (const l of lessons) {
  assert.deepStrictEqual(problems(l, solutions[l.id]), [], l.id + " rejects a correct solution");
  for (const c of l.tests) assert.strictEqual(execFileSync("python3", ["-c", solutions[l.id]], { input: c.input + "\n" }).toString().trimEnd(), c.expected, l.id + " " + c.input);
}
const byId = Object.fromEntries(lessons.map((l) => [l.id, l]));
for (const [id, cheat] of [["variables", 'print("Ada is 36")'], ["math", 'x = "a * b"\nprint(38)'], ["strings", 'word.upper(); len(word)\nprint("PYTHON")\nprint(6)'],
  ["for-loop", 'for i in range(0): pass\nprint("1\\n2\\n3\\n4\\n5")'], ["lists", 'x.append(1)\nprint(3)\nprint("cherry")']]) assert.ok(problems(byId[id], cheat).length, id + " accepts printing the answer");
console.log("ok rules and tests");

for (const f of ["lessons", "challenges"]) assert.deepStrictEqual(Object.keys(JSON.parse(fs.readFileSync(f + ".he.json"))).sort(), Object.keys(JSON.parse(fs.readFileSync(f + ".en.json"))).sort());
// every translated lesson file: same lessons, same fields, same list lengths, same code blocks as English
const enText = JSON.parse(fs.readFileSync("lessons.en.json"));
const codeOf = (s) => s.match(/```[\s\S]*?```/g) || [];
for (const code of ["he", "ar", "fa", "es", "fr", "de", "it", "pt", "nl", "pl", "ru", "uk", "tr", "hi", "id", "vi", "zh", "ja", "ko"]) {
  const tr = JSON.parse(fs.readFileSync("lessons." + code + ".json"));
  assert.deepStrictEqual(Object.keys(tr).sort(), Object.keys(enText).sort(), code);
  for (const [id, e] of Object.entries(enText)) {
    const x = tr[id], at = code + " " + id;
    if (code !== "he") assert.deepStrictEqual(Object.keys(x).sort(), Object.keys(e).sort(), at);
    for (const k of ["needs", "avoid", "avoidRaw"]) if (x[k]) assert.strictEqual(x[k].length, (e[k] || []).length, at + " " + k);
    if (code !== "he") assert.deepStrictEqual(codeOf(x.body), codeOf(e.body), at + " code blocks");
  }
}
console.log("ok translated lesson files");

const browser = await chromium.launch();
for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["Pixel 7"]]]) {
  const ctx = await browser.newContext({ ...opts, locale: "he-IL", serviceWorkers: "block" });
  const page = await ctx.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await ctx.route("**/lessons.json", async (route) => { const r = await route.fetch(), j = await r.json(); j.lessons.push({ id: "broken" }); await route.fulfill({ json: j }); });
  await page.goto(URL);
  await page.waitForSelector("#run:not([disabled])", { timeout: 90000 });
  await page.click("#moreBtn"); await page.click("#lsBtn"); await page.waitForSelector("#lsList button");
  assert.match(await page.locator("#lsList").innerText(), /אומרים שלום/);
  assert.match(await page.locator("#lsMsg").innerText(), /1 רשומות/);
  await page.locator("#lsList button").first().click();
  await page.waitForSelector("#cBody .cText[dir=rtl] p");
  assert.strictEqual(await page.locator("#cBody pre").first().evaluate((e) => getComputedStyle(e).direction), "ltr");
  await page.click("#cCheck");
  await page.waitForSelector("#cRes .cBad", { timeout: 90000 });
  await page.click("#moreBtn"); await page.click("#chBtn"); await page.waitForSelector("#chList button");
  await page.locator("#chList button", { hasText: "חיבור שני מספרים" }).click();
  await page.waitForFunction(() => /prompt|input/.test(document.getElementById("cBody").textContent) && !document.getElementById("cHint").hidden);
  await page.click("#cHint");
  assert.ok(await page.locator("#cHintP").isVisible(), name + " challenge hint");
  assert.strictEqual(await page.locator('link[rel="canonical"]').count(), 1);
  assert.strictEqual(await page.locator("h1:visible, h1.srOnly").count(), 1);
  for (const u of ["/og-image.png", "/apple-touch-icon.png", "/manifest.json"]) assert.ok((await page.request.get(URL + u)).ok(), u);
  assert.deepStrictEqual(errors, [], name);
  console.log("ok", name);
  await ctx.close();
}
await browser.close();
