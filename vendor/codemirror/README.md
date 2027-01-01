# CodeMirror 6 local bundle (Cronoff)

`cm.js` is a prebuilt, minified IIFE (about 950 KB, includes the Vim and Emacs keymaps and the merge view of the History panel) that sets `window.CM`. It is committed, so there is no build step on deploy and it works offline.
`entry.src.js` is the source it was built from. To rebuild (only when changing languages or upgrading):

    npm i --before=2026-12-03T18:44:00Z esbuild@0.28.2 @codemirror/state@6.7.6 @codemirror/view@6.44.2 @codemirror/commands@6.11.2 \
      @codemirror/language@6.13.1 @codemirror/legacy-modes@6.5.5 @codemirror/lang-python@6.2.1 @codemirror/lang-javascript@6.2.5 \
      @codemirror/lang-cpp@6.0.3 @codemirror/lang-sql@6.10.0 @codemirror/lang-html@6.4.12 @codemirror/lang-css@6.3.1 \
      @lezer/highlight@1.2.5 @replit/codemirror-vim@6.4.0 @replit/codemirror-emacs@6.1.0 @codemirror/merge@6.13.0
    npx esbuild entry.src.js --bundle --minify --format=iife --target=es2019 --ignore-annotations --legal-comments=none --outfile=cm.js --banner:js='/*! Cronoff bundle cm.js: @codemirror/state@6.7.6 @codemirror/view@6.44.2 | versions in vendor/codemirror/README.md | esbuild@0.28.2 */'

This recipe gave a byte-identical `cm.js` on 2027-01-01. `--before` also pins the indirect packages. When upgrading, change the versions and the date, and update `vendor/licenses/THIRD-PARTY-NOTICES.txt` (the bundle has no licence comments, so the notices live there).
`--ignore-annotations` is required: the Emacs package registers its keys in a call marked `/*@__PURE__*/`, which a minifier would otherwise delete (Emacs keys then do nothing). MIT license (see LICENSE).
