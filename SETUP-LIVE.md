# Live pair coding

Two or more people edit **one tab** together and see each other's cursors. Press **Live** (or the command *Live pair coding*), type a name, press **Start live session**, and send the link. The other person opens it, presses **Join**, and gets a new tab with the code.

- The code goes **straight between the devices** (WebRTC, Yjs). Cronoff has no server for it, there is no account, and nothing is paid.
- **Nothing runs by itself.** Every person presses Run on their own device.
- **Anyone with the link can join and change the code.** The link holds a secret that never goes to any server (it is after the `#`). Send it only to people you trust, and check the code before you run it. **Leave** ends it for you; the tab stays as an ordinary tab with the code you have.
- One live tab at a time, up to 8 people. The tab name travels once, when someone joins. Input (stdin), Run output and other tabs are not shared. A reload ends the session on that device (the tab keeps its code).

- **Guests can only view** (chosen before starting): only the host's text is accepted.
- **Time limit** (none, 1, 4 or 8 hours) and **Close for everyone** end the session; the code stays in each tab.
- **Host rejoin:** after a reload, press **Rejoin your live session** (same browser, within 12 hours). **Leave** forgets it; guests stay connected to each other.
- These controls protect the host's copy. There is no server to enforce them, so a modified app could still send other guests fake text or notices.
- **Privacy:** others in the session can see your IP address. The free relays see your IP address, a hashed room name and the time. Edits from others are saved in your tab and, if cloud sync is on, uploaded to your account.
- If nobody answers, or the direct connection fails, the bar shows **Retry**. No TURN server is used, so some networks cannot connect.

## How the devices find each other

Browsers need a "meeting point" to find each other. The old public one for Yjs (`signaling.yjs.dev`, and the `y-webrtc` servers) no longer exists, so Cronoff uses [Trystero](https://github.com/dmotz/trystero) on free public relays, **all three kinds at once**: Nostr relays, MQTT brokers and BitTorrent trackers. If some are down, the others still work. The relays only see a hashed room name and an encrypted handshake, never your code.

Free relays are run by strangers and can be slow, blocked on some networks, or gone. The bar above the tabs says plainly when none can be reached. A few networks (strict firewalls, some phone networks) also block the direct connection itself, and there is no free server that fixes that; the message says so, and a different network usually works.

## Use your own relay (optional)

If the free relays are blocked where you are, run any MQTT broker with WebSockets (for example Mosquitto, about 5 minutes) and, **on both devices**, run this once in the browser console:

    localStorage.setItem("cronoff-live-signal", JSON.stringify({ strategy: "mqtt", urls: ["wss://your-broker.example/mqtt"] }))

To go back to the free relays: `localStorage.removeItem("cronoff-live-signal")`. The tests use this same setting with a broker on the same computer.

## Files

`collab.js` (the feature), `collab-lib.js` (Yjs and Trystero, loaded only when needed), `vendor/collab/` (the source of the library and how to rebuild it), `tests/collab.mjs` (two real browsers and a real WebRTC connection, on desktop and phone sizes).
