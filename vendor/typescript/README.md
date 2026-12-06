# vendor/typescript (Phase 10)

The TypeScript language service for JavaScript / TypeScript tabs (completions, hover types, signature help, error underlines). Runs in its own worker (`w-tsls` in index.html).

- `typescript.js` - typescript 5.9.3 `lib/typescript.js`, minified with esbuild (`--minify --target=es2019`), Apache-2.0 (see LICENSE.txt, ThirdPartyNoticeText.txt). TypeScript 7 is a native (Go) port with no JavaScript language service, so stay on 5.x.
- `libs.json` - the ES5-ES2022 `lib.*.d.ts` files (no DOM) as one JSON map. Console, timers, fetch, input() and friends are declared in the worker itself.

Not in any precache list. `sw.js` saves both files in `cronoff-ts-v1` the first time a JS/TS tab is edited, so they work offline from then on.
