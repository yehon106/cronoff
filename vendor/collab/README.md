# Live pair coding libraries (Cronoff Phase 6)

`/collab-lib.js` (in the repo root, so the desktop and phone apps pick it up like any other site file) is a prebuilt, minified IIFE of about 670 KB that sets `window.CronoffCollabLib`: Yjs, y-protocols (awareness) and Trystero with its Nostr, MQTT and BitTorrent strategies. It is committed, so there is no build step on deploy. It is only downloaded when someone starts or joins a live session.
`entry.src.js` (this folder) is the source it was built from. To rebuild (only when upgrading):

    npm i --before=2026-12-20T19:59:00Z esbuild@0.28.2 yjs@13.6.33 y-protocols@1.0.7 lib0@0.2.121 trystero@0.27.0 @trystero-p2p/mqtt@0.27.0 @trystero-p2p/torrent@0.27.0
    npx esbuild entry.src.js --bundle --minify --format=iife --target=es2020 --legal-comments=none --outfile=collab-lib.js --banner:js='/*! Cronoff bundle collab-lib.js: yjs@13.6.33 y-protocols@1.0.7 trystero@0.27.0 | esbuild@0.28.2 */'

This recipe gave a byte-identical `collab-lib.js` on 2027-01-01. Full notices: `vendor/licenses/THIRD-PARTY-NOTICES.txt` (update it when upgrading). Then put the new `collab-lib.js` in the repo root and raise `APP_CACHE` in `sw.js`. All of these are MIT licensed (Yjs, y-protocols, lib0: Kevin Jahns; Trystero: Dan Motzenbecker).
