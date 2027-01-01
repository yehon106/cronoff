# Cronoff Phase 7: audit fixes (71 findings)

Status note (2027-01-01): this is the Phase 7 plan. Later audit fixes are in the git history (PRs #41 and after); the "Left" and "Not tested" lines below were true when each part was written.

Rules for every part: one new conversation and one branch per part. Full files, no build step, no paid service, keep what works. Run `tests/i18n-check.mjs` and the browser tests. Never claim an unproven commit. No Vercel or domain changes without Yehonatan's approval (one official domain + redirect is a recommendation only).

## 7a: data loss and blank screen (DONE, merged)
- Lessons opened as `undefined`: fixed, validation, Reset to starter, broken tabs repair themselves.
- Live paste over the cap: blocked before sending, nobody disconnected, no silent drop.
- Saving: visible warning + download, damaged records skipped with backup, two windows merge.
- Output capped, also for one huge chunk (all workers and the console).
- HTML preview no longer blanks the editor and terminal.

## 7b: Live connection and safety (DONE, merged; not tested: real Nostr/torrent signaling, offline merge, undo, split pane)
- Wrong or dead link: timeout with a clear reason, Join can be retried, leave message, no ghost cursor for 30 s.
- "Could not connect directly": clear recovery (Retry, how to switch network), more free STUN servers. No free TURN, so some networks will still fail.
- Stuck status messages, Cancel while loading/connecting, the silent failure.
- Rate limit, flood and fake people, cap of 8 bypass, three strategies = triple traffic.
- Cursor leftovers and accessibility, name/colour collisions, bidi spoofing in names.
- Disclose IP exposure, relay metadata, remote edits being saved and cloud-synced.
- Large documents (full compare on each remote key), absolute paths, library version check, unanchored link regex.
- collab-lib.js: really lazy (out of the precache) or fix the docs.
- Tests: two profiles with cursors and simultaneous editing, offline merge, wrong link, full room, 3+ people, tab close, reload, undo, split pane, hostile name, real Nostr/torrent signaling.

## 7c: languages and right-to-left
- All 40 `live.*` keys translated in 19 languages (incl. the security warning); i18n-check fails on identical-to-English.
- Language switch refreshes dynamic text without reload (onChange).
- About 45 hardcoded English strings in index.html, About text, app dialog, coach and share strings.
- stdin and terminal bidi ("2 3" shows as "3 2"); editor stays LTR.
- RTL clipping (CSS, SQL, lesson numbers, challenge search), physical CSS, LTR-only fields.
- Norwegian default hijack, regional variants, plural/gender, numbers and dates.
- Language file load failure shown in words; better i18n-check coverage.

## 7d: run, share, security (in 4 batches)
### 7d-1: run, output, input (merged)
- Truncate while collecting (SQL rows/cells, JS inspect).
- Time limit: 60 s by default; does not count loading, downloads, input waiting or open graphics; server runs time out.
- stdin: long lines are sent in pieces (no 64 KiB cut, no UTF-8 split); local server output no longer splits characters.
- State between runs: fresh JS/TS/Scheme runner per run, Python globals reset; un-awaited fetch prints before "finished".
- Open: "immediate EOF" (the audit note does not say which case; needs the original finding).
### 7d-2: runtimes
- Worker pool freeing, Ruby pre-warm, C++ iostream, Prolog `:- write`, unsupported-language messaging, per-language gaps, cross-origin isolation fallback, Format loading state.
### 7d-3: tabs
- Name cut must keep the extension; close confirmation, last tab, rename during run.
- Done and merged (PR #22).
### 7d-4: share links and security
- Share: disclose stdin, clear the hash, FNV-32 collision, sender cap, %-encoding, hardcoded text and paths.
- Sandbox shared code, security headers in vercel.json, access code and serverUrl, preview/graphics permissions.
- 4a (merged, PR #23): all the Share items.
- 4b (merged): safe mode for shared code, access code tied to its server, files API header check, security headers.
- Left: cloud sync drops the safe-mode mark on other devices; Gist loads and Live edits are not sandboxed.

## 7e: service worker, offline, speed (in batches)
### 7e-1: service worker (merged, PR #25, merge 95b9578, live v48)
- Small install, the rest downloads after the page asks; waitUntil; network timeout; vendor cache named by version; true offline reload test.
### 7e-2: indicators (merged, PR #26, merge a6918ec, live v49)
- "You are offline", "Update ready: reload", "Saving for offline" / "Ready for offline" / "Offline download incomplete" (click to retry), persist() result in Settings > Offline use. 20 languages.
- Test: `tests/indicators-7e.mjs` (desktop + Pixel 7).
### 7e-3: less work (merged, PR #27, merge e9624d8, live v50)
- Typing saves at once, then at most every 400 ms; flushed when the page is hidden or closed.
- Console follows new output only when it is at the bottom (the one-scroll-per-frame limit was already there).
- Format button: no 400 ms timer. Time-limit timer runs only while a program runs.
- Test: `tests/perf-7e.mjs` (desktop + Pixel 7).
- Bundle size: NOT reduced. index.html is about 825 KB (240 KB gzipped); splitting out rarely used blocks would save only a few percent. Moved to "Split index.html" in 7i.

### Left
- Verify live: true offline refresh and PWA install.

## 7f: layout, mobile, accessibility (merged, PR #28, merge cd6c2c0, live v51)
- Removed a broken, duplicated CSS block.
- One scrolling header button row up to 900px (1100px on touch screens), with edge fade and mouse-wheel scroll. German header: 187 to 99px at 768px, 166 to 145px at 360px.
- Hidden in that compact header: smart completion label, fix note.
- "Stop typing at the right edge" switch in Settings (on by default), 20 languages.
- Stored settings outside the allowed values fall back to safe ones.
- Tabs: aria-selected, arrows/Home/End. Status is announced. Escape closes History and Files when focus is inside them.
- Larger touch targets. Higher contrast for info text and line numbers.
- Not changed: focus styles (already present), editor/console height rules.
- Tests: all 15 scripts in `tests/` pass. `live-7b` "full room" is flaky: in 6 isolated tries it passed 2 on main and 4 on this branch.
- Left: check on a real phone and tablet after deploy. Fix the flaky full-room refusal in `collab.js` (a third person can stay on "Looking for...").

## 7g: lessons, challenges, meta (DONE: merged, PR #29, merge 2d13710, live v52)
- Hebrew text for all 18 lessons and 31 challenges (lessons.he.json, challenges.he.json). Other languages fall back to English. To add one: translate both files, add the code to CONTENT_LANGS in index.html (and to dirOf if right-to-left), add the files to sw.js.
- Coach, test labels and diff strings translated (20 languages). Right-to-left text for Hebrew content; code stays left-to-right.
- Damaged entries are reported on screen. Lesson rules ignore text inside strings; literal-answer printing blocked; hidden lesson tests added.
- Challenge hints, clearer input line order, relative lesson/challenge/manifest/icon paths.
- canonical, og:image, hidden h1, hreflang (en + x-default only), apple-touch-icon, install window follows the browser's install offer.
- Test: `tests/lessons-7g.mjs` (desktop + Pixel 7).
- Left: per-language hreflang needs one URL per language (7i). Hebrew text not reviewed by a person. Real-phone install not checked. `collab` and `live-7b` tests not run for 7g (missing module in the build environment).

## 7h: upgrades 1-3 (DONE: merged, PR #30, merge 1c36004, live v53)
- Progress window (`progress.js`): score, day streak, daily challenge (same for everyone on a date).
- Learning path in 3 levels; 6 new lessons (24 total, English and Hebrew).
- Share results, friend table via `#vs=` links, native share button for https://cronoff.vercel.app/ (copy link where unsupported).
- No server: scores are self-reported and can be faked. The "Reset progress" button also clears streak and friends.
- Test: `tests/progress-7h.mjs` (desktop + Pixel 7).
- Left: new window text is English and Hebrew only (18 other languages show English); Hebrew not reviewed by a person; real-phone share sheet not checked.

## 7i: upgrades 4-6 (DONE, merged)
### 7i-1 (merged, PR #31, v54)
- Backup file for all tabs (`backup.js`; command palette: "Back up all tabs" / "Restore from backup"). No account.
- Live: typing locked until synced, synced indicator, custom-relay indicator (English and Hebrew).
- `tests/static.mjs` and `i18n-check` run in CI.
- Checked in Chromium: backup download and reading it back (same tabs, so nothing new was added). Not tested: restore on a fresh device, Live lock and indicators, other browser tests.
### 7i-2 (merged, PR #32, v55)
- Live: view-only guests, time limit, close for everyone, host rejoin after reload (`collab.js`). New text is English and Hebrew only.
- Test: `tests/live-7i.mjs` (desktop + Pixel 7), added to CI. `live-7b` and `collab` pass locally. Not checked: real phones, real free relays.
### 7i-3 (merged, PR #33, v56)
- index.html split into style.css, runners.js (worker sources, helpers, example game), layout.js and app.js. No build step. index.html: 831 KB to 54 KB; the total download is about the same (nothing is loaded later).
- The four parts are loaded with `?v=56`. On every APP_CACHE bump change that number in index.html and in SPLIT in sw.js (tests/static.mjs checks). CONTENT_LANGS (7g note) is now in app.js.
- One About page per language (about-xx.html) with its own URL, canonical and hreflang; written by `node tools/make-lang-pages.mjs` (static.mjs fails when out of date). Their links open `/?lang=xx`, used only when no language was chosen on the device. Added to the sitemap.
- The app page "/" keeps hreflang en + x-default only: it is one address for all languages.
- Test: `tests/split-7i.mjs` (desktop + Pixel 7), added to CI.
- Not checked: real phones, desktop/Android/native builds, translation quality.
### Recommendation only (needs Yehonatan's approval)
- One official domain, https://cronoff.vercel.app/, with permanent redirects from the others. Ask users of an old domain to back up first: saved tabs do not move between domains.
