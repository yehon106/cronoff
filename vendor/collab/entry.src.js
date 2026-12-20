// Cronoff Phase 6 (live pair coding): the libraries, bundled once so there is no build step on deploy.
// Source of /collab-lib.js. Rebuild only when upgrading (see vendor/collab/README.md).
import * as Y from "yjs";
import * as awareness from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import * as nostr from "trystero";
import * as mqtt from "@trystero-p2p/mqtt";
import * as torrent from "@trystero-p2p/torrent";

const pick = (m) => ({ joinRoom: m.joinRoom, getRelaySockets: m.getRelaySockets, defaultRelayUrls: m.defaultRelayUrls });
window.CronoffCollabLib = {
  version: "1",
  Y, awareness, encoding, decoding,
  strategies: { nostr: pick(nostr), mqtt: pick(mqtt), torrent: pick(torrent) },
};
