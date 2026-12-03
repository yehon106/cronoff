# CodeMirror 6 local bundle (Cronoff)

`cm.js` is a prebuilt, minified IIFE (about 950 KB, includes the Vim and Emacs keymaps and the merge view of the History panel) that sets `window.CM`. It is committed, so there is no build step on deploy and it works offline.
`entry.src.js` is the source it was built from. To rebuild (only when changing languages or upgrading):

    npm i esbuild @codemirror/state @codemirror/view @codemirror/commands @codemirror/language @codemirror/legacy-modes \
      @codemirror/lang-python @codemirror/lang-javascript @codemirror/lang-cpp @codemirror/lang-sql @codemirror/lang-html @codemirror/lang-css @lezer/highlight @replit/codemirror-vim @replit/codemirror-emacs @codemirror/merge
    npx esbuild entry.src.js --bundle --minify --format=iife --target=es2019 --ignore-annotations --legal-comments=none --outfile=cm.js

Built with: state 6.7.6, view 6.44.2, commands 6.11.2, language 6.13.1, legacy-modes 6.5.5, @replit/codemirror-vim 6.4.0, @replit/codemirror-emacs 6.1.0, @codemirror/merge 6.13.0.
`--ignore-annotations` is required: the Emacs package registers its keys in a call marked `/*@__PURE__*/`, which a minifier would otherwise delete (Emacs keys then do nothing). MIT license (see LICENSE).
