# Cronoff

A code runner and editor that runs in your browser, with no sign-up, and keeps working offline. Made by **yehon106**.

Write code, press **Run** (or Ctrl+Enter), see the result. Python, JavaScript, HTML and more run on your own device, so running your code does not upload it (see [Privacy](privacy.html) for what does leave the browser).

## Languages

| Runs inside your browser (no internet needed after the first visit) | Needs a code server |
| --- | --- |
| Python, JavaScript, TypeScript, HTML, CSS, SQL, Lua, Ruby, C / C++, Scheme, Prolog | Java, C#, Go, Rust, Kotlin |

The code-server languages run on the site's code server, or on **your own computer** with the local server or the desktop app (you need the compiler installed).

### Content languages (by design)

- **Interface and Python lessons:** all 20 site languages.
- **Challenges** (titles, texts, hints): **English and Hebrew only**. Other languages see English, and the Challenges window says so.
- **Examples:** the code, its comments and its sample input are **English**.

Developers: this is set in `CONTENT_LANGS` in `app.js` and `challengeLang()` in `progress.js`. To add a challenge language, add `challenges.<code>.json` and list the code in both places.

## What it does

- **Tabs** with several files. Tabs can **work together**: `import utils` in Python, `import` / `require` in JavaScript and TypeScript, `require` in Lua, and `<link>` / `<script src>` in HTML.
- **Several programs at once**, each with its own output.
- **Red markers** for mistakes before you run (a real syntax check for Python, JavaScript, TypeScript, Lua and Prolog) and the failing line marked after a run.
- **Auto-correct**: typos you are sure about are fixed as you finish the word (`pritn` becomes `print`, `retrun` becomes `return`, `teh` becomes `the` in comments and text). Your own names are never touched, and Backspace right after puts back what you typed. It can be switched off in the settings.
- **Autocomplete**: suggestions while you type, what is inside `math.` or `console.`, names from your other tabs, HTML tags and attributes, and small patterns for `for`, `if`, `def`. Ctrl+Space opens it.
- **HTML preview** in a sandboxed frame, with `console.log` shown in the output.
- Graphics and sound windows for Python (turtle, pygame-style) and JavaScript (canvas).
- A **complete example game** (Star Dodger) made of seven tabs that import each other, from the gear menu.
- Works **offline** and can be **installed**: as a real app for Windows, Mac and Linux, or added to a phone's home screen.
- **Share links**: the Share button (or the palette command Share) puts the code, language and Input of one tab or all tabs into the link itself (compressed, after the `#`). No server, no account. *Read-only* links open in a viewer that can Run but not edit (with a Fork button); *Forkable* links open as normal editable tabs. A shared link is never run automatically, and links over 8,000 characters offer a file download instead.
- **Autosave and history**: every tab is saved on your device 1.5 seconds after you stop typing (the chip in the header says *Saving...*, *Saved* or *Offline, will sync*). When you are logged in, changes are also synced to your account and queued while offline. If a tab changed on another device while it had unsynced edits here, nothing is overwritten: you choose *keep mine*, *keep cloud* or *keep both (new tab)*. Versions are saved every 5 minutes of editing, after every successful Run and with **Save Version**; the **History** panel (click the chip, or the palette) shows a side-by-side diff with Restore and Delete. Palette: Save Version, Open History, Sync Now.
- **Step debugger** for Python and JavaScript: click the space left of a line number to set a breakpoint (right-click or long-press for a condition), press **Debug** (F5), then Continue (F8), Step over (F10), Step in (F11), Step out (Shift+F11), Stop (Shift+F5). Variables, call stack, watch expressions and a breakpoint list sit above the output. Breakpoints are saved with the tab. Without cross-origin isolation it falls back to a limited mode and says so.
- **Live pair coding**: the Live button starts a session on the current tab and gives a link; the other person joins and you both edit the same tab with each other's cursors visible. Yjs over WebRTC through free public relays, no server of ours, never auto-runs (every person runs the code on their own device). See `SETUP-LIVE.md`.
- **Optional log in** (name and password, or Google) to save your tabs online. Nobody has to log in.
- **Anonymous usage counts, no ads or profiles.** The site adds up visits, new browsers, runs and which language ran; your code, name and files are not part of it, and browsers that send Do Not Track or Global Privacy Control are not counted. The optional weekly leaderboard sends solve times only after you press Join. When the editor crashes, an error report goes to Sentry (EU); it can quote a piece of your code. Details in `privacy.html`.

## Three ways to use it

| | How | Guide |
| --- | --- | --- |
| The website | Put these files on GitHub, Vercel deploys them | `START-HERE.md` |
| The desktop app | GitHub builds Windows, Mac and Linux installers; the app updates itself | `SETUP-DESKTOP-APP.md` |
| Cronoff Native (early, separate app) | A second, Tauri + Rust desktop app that runs programs installed on your PC, with languages you can add as JSON files | `native/README.md` |
| Your own PC | `START-CRONOFF.bat` (Windows) or `sh start-cronoff.sh`; also runs Java, C#, Go, Rust, Kotlin | `SETUP-LOCAL-PC.md` |

There are two desktop apps. **Cronoff** (`desktop/`, Electron) is the main one: the website packaged with its languages, self-updating. **Cronoff Native** (`native/`, Tauri) is separate and experimental: built by the `cro-native` workflow (a `cro-v*` tag or run by hand) as a draft release, without self-update.

## The guides

- `START-HERE.md`: upload the files with no folders, and the one-time workflow.
- `SETUP-RUNTIMES.md`: why Python always loads, and what to do if it does not.
- `SETUP-ACCOUNTS.md`: optional log in and Google log in.
- `SETUP-DESKTOP-APP.md`: build the desktop apps, updates, privacy.
- `SETUP-LOCAL-PC.md`: run Cronoff on your own computer.
- `SETUP-SERVER.md`: the online code server for Java, C# and the others.

## How the repo is laid out

```
index.html, style.css, app.js, layout.js, runners.js, safe-worker.js       the editor
sw.js, manifest.json, icons, screenshots/                                  offline use and install
about*.html, privacy.html, privacy.js, python-runner.html, 404.html        other pages
i18n.js, i18n/                                                             interface languages
lessons*.json, challenges*.json, examples.json, progress.js, backup.js     lessons, progress, backup
jscpp.js, ts.js, scheme.js, prolog.js                                      language engines
github.js, api/github.js, SETUP-GITHUB.md                                  GitHub: Gist and repository push
collab.js, collab-lib.js, SETUP-LIVE.md, vendor/collab/                    live pair coding
vercel.json                                                                hosting settings
api/            log in, saved tabs, Google, code server, sitemap           (Vercel runs these)
local-server/   Cronoff on your PC, the language file downloader
desktop/        the desktop app (Electron) and its updater
native/         Cronoff Native, the second desktop app (Tauri)
make-android-app.js                                                        builds the Android app
tests/          checks and browser tests (cd tests && npm ci)
tools/          data checks and the About page generator
vendor/         editor, fonts, formatters and language runtimes; licences in vendor/licenses/
.github/workflows/   cronoff.yml (upload, language files, apps), test.yml, cro-native.yml
```

You do not have to create these folders by hand: see `START-HERE.md`. `arrange-files.js` (loose in the root) moves uploaded files into them.

## Safety

- The code you run in the browser languages stays on your device.
- The local server and the desktop app run code **as you, on your computer**. They only listen on your own computer and refuse other web pages. Do not run code you do not trust.
- The desktop apps are not code-signed, so Windows and Mac show a warning the first time.

## Credits

Cronoff by yehon106. Python runs with [Pyodide](https://pyodide.org), SQL with [sql.js](https://sql.js.org), Lua with [wasmoon](https://github.com/ceifa/wasmoon), Ruby with [ruby.wasm](https://github.com/ruby/ruby.wasm), C / C++ with [JSCPP](https://github.com/felixhao28/JSCPP), TypeScript types are removed with [sucrase](https://github.com/alangpierce/sucrase), Prolog with [Tau Prolog](http://tau-prolog.org). The desktop app uses [Electron](https://www.electronjs.org).

Versions and licences of all bundled software: `vendor/licenses/THIRD-PARTY-NOTICES.txt`.

## Hosting requirement

Serve Cronoff from the root of a domain or subdomain (`https://example.com/`). A sub-folder (`https://example.com/cronoff/`) is not supported: the page, the service worker and the runtime files use paths that start with `/`.
