# Live drawing review

From the repository root with the locked bundle, npm packages and browser dependencies installed:

```sh
node test/readiness/live/check.cjs
READINESS_ENGINE=firefox node test/readiness/live/check.cjs
READINESS_ENGINE=webkit node test/readiness/live/check.cjs
```

Chromium uses `CHROME` or `/usr/bin/google-chrome`. Each run boots Rails 8.1 on a random loopback Puma port, serves BauplanUI from source and Turbo from the gem, then removes its temporary SQLite studio. No build, Redis or external application is needed.

Two independent browser contexts edit one drawing. For each accepted blur or popover-close save, the check matches the Turbo request ID to an actual Action Cable **WebSocket** refresh frame in the peer, then requires a GET, a Turbo page morph and the updated saved revision. In the popover workflow, leaving the field for another control does not save. Closing the popover after an edit does, even with Escape. Rejections appear in the page, not behind a closed popover. It checks focus, selection, the original editor and hidden lock version, stale-write and validation 422s, corrections, clean editors and persistence after reload. Playwright holds real requests at the network boundary to test further typing before success and rejection, and a peer refresh that interrupts a pending save. A click on Save must not duplicate the blur submission. No refresh or response is simulated.

Inspect `build/25-live/<engine>/events.json` and the desktop/light and touch/dark PNGs. Run one check per engine at a time. Scope: one process, async adapter, one outstanding save per editor. The app preserves newer text on rejection and temporarily makes a correction read-only during replacement. It reports an interrupted save outside the popover instead of blindly retrying. Turbo may skip a second refresh during an active visit. This does not test reconnection, guaranteed delivery, offline work or multiple workers.
