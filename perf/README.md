# Performance probes

Throwaway measurement scripts used for the performance investigation
(see `perf/plans/`). They are not part of the app build or `npm test`.

```bash
npm i --no-save playwright ws      # not project dependencies
npm start                          # dev server on http://localhost:4200
export CHROME_BIN=/usr/bin/chromium   # optional: use a system Chromium

node perf/probe.mjs explore [--mobile]        # cold-load timeline, relays, indexer, images
node perf/probe.mjs project <angor1...id>     # same for a project detail page
node perf/sub-leak-probe.mjs                  # open relay REQs while clicking through projects
node perf/image-weight-probe.mjs              # bytes + dimensions of every card image
node perf/relay-probe.mjs wss://relay.angor.io   # size/mix of kind-3030 events on a relay
node perf/indexer-list-probe.mjs main         # on-chain projects vs announcements on relays
node perf/missing-probe.mjs                   # why each mainnet announcement does / does not show
node perf/event-hunt.mjs                      # which public relays hold the missing announcements
```

They hit live relays and indexers (mainnet): run them sparingly. Numbers vary
by ±1 s between runs, so repeat at least 3 times.
