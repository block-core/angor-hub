# Plan 001 — Explore page: cut the serial start-up chain before the first project card

**Status:** IMPLEMENTED on 3 branches (see "Implementation results"); awaiting review/PRs
**Branch:** none (PRs #50, #51, #52 against `main`)
**Scope:** 3 small PRs (one root cause each), 1–2 files per PR

## Problem (what the user sees)

On `/explore` with an empty cache, the first project card appears after
**3.1–4.6 s** and 12 cards after **4–11 s** (headless Chromium, good Wi-Fi,
5 runs). Nothing is slow in itself — it is a chain of 6–8 serial network
round-trips, several of them pure waste.

## Measured timeline (cold load, `node perf/probe.mjs explore`)

| t (ms)    | step                                                          | notes |
|-----------|---------------------------------------------------------------|-------|
| ~750      | DOMContentLoaded                                              | |
| 741       | `Connection attempt 1 failed: No relays connected`            | **bogus** — sockets open at 860–1070 ms |
| 1742      | `Connected to 2 relays`                                       | 1000 ms fixed retry sleep paid every load |
| 1904      | `ExploreComponent.ngOnInit` → `denyService.reloadDenyList()`  | serial, 350–500 ms |
| ~2250     | `loadFeaturedProjects()` (inside `_doFetchProjects`)          | serial, 300–600 ms |
| 2063–2620 | relay page 1 (128 events) → 8 mainnet candidates → 1 valid    | |
| 2620–3470 | validate page 1, relay page 2 → 34 cand → 2 valid             | |
| 3470–4100 | validate, relay page 3 → 5 cand → 2 valid                     | |
| 4100–5200 | validate, relay page 4 (82 events) → 17 cand → 7 valid        | loop stops: ≥8 new projects |
| **3144**  | **first card visible**                                        | |
| **5200**  | **12 cards**                                                  | |

Relay facts (`node perf/relay-probe.mjs wss://relay.angor.io`):

- The **entire** kind‑3030 set is **466 events**; `limit: 500` returns all of
  it in **one request, ~430 ms**.
- `networkName`: Angornet 385, Main 71, none 10 → for a mainnet user **83 %
  of every page is discarded** client-side (`skipNetwork`).
- Events have only a `d` tag (= projectIdentifier); no network tag exists,
  so this cannot be filtered server-side today.
- Duplicate re-announcements: one project has **31** events, another 25.
  Each duplicate costs a validation pass (shares the HTTP lookup, fine).

## Root causes and fixes

### PR-A: `relay.service.ts` — stop paying a fake 1 s retry on every load

**Root cause.** NDK 2.18 `NDKRelay.connect()` resolves as soon as the
`WebSocket` object is *constructed*, not when it opens
(`node_modules/@nostr-dev-kit/ndk/dist/index.mjs:764-805`).
`RelayService.connectWithRetry()` checks `ndk.pool.connectedRelays()`
synchronously after `Promise.allSettled(connect…)`, always sees 0, logs
"attempt 1 failed", sleeps `retryDelay = 1000`, and succeeds on attempt 2
only because the sockets opened during the sleep. On a slow mobile link
attempts 2 and 3 can also miss, so after ~2 s it throws
"Failed to connect to any relay" although the relays *would* have connected
— a plausible cause of "projects never load on my phone".

**Fix (1 file).** After firing `connect()` on all relays, await the pool's
first `relay:connect` event (bounded by the existing
`relayConnectTimeoutMs = 4000`), then a **250 ms grace** so sibling relays
join before `fetchNostrProjects` builds its `relaySet` from
`connectedRelays()` (otherwise the first query could go to `nos.lol` alone,
which has no Angor events). Pool emits `relay:connect` at `index.mjs:4298`.
The implementation is PR #50.

**Measured effect.** Discovery start moved from **2063 ms → 1500–1800 ms**;
the bogus warning is gone; 3/3 runs still connected 2–3 of 4 relays.

### PR-B: `nostr-list.service.ts` — deny/whitelist fetches wait on dead relays

**Root cause.** `searchAllDenyLists()` (line ~520) and
`searchAllWhiteLists()` (line ~828) call `ndk.fetchEvents(filter)` with
**no `relaySet`**. NDK then waits for EOSE from *every* relay in the pool,
including `relay.damus.io` (returns **HTTP 403** on handshake — dead default)
and NDK's own extra outbox relays (`purplepag.es`, `user.kindpag.es`,
`relay.nos.social`, `relay.snort.social` — opened even with
`enableOutboxModel: false`). `fetchNostrProjects` already avoids this with
`new NDKRelaySet(new Set(ndk.pool.connectedRelays()), ndk)` and a comment
explaining why. The two list fetches are also serial with each other
(explore `ngOnInit` → `reloadDenyList`, then `_doFetchProjects` →
`loadFeaturedProjects`).

**Fix (1–2 files).**
1. In both `searchAll*` methods pass `relaySet` of connected relays (same
   pattern as `fetchNostrProjects`) and `closeOnEose: true`.
2. In `explore.component.ts` `ngOnInit`, run `reloadDenyList()` and
   `featuredService.loadFeaturedProjects()` with `Promise.all` instead of
   serially (or drop the explicit `reloadDenyList()` and let
   `_doFetchProjects` do both in its existing `Promise.all`). Keep the
   semantics: discovery must not start before both lists are loaded.

**Expected effect.** ~400–800 ms off the critical path. Measure by
comparing the `Connected to …` → `_doFetchProjects:` gap (currently
500–1400 ms).

### PR-C: `indexer.service.ts` — one relay round-trip instead of four

**Root cause.** `LIMIT = 128` + 83 % testnet pollution + duplicates means a
mainnet page yields 1–7 usable projects, so `_doFetchProjects` loops
relay→validate→relay→validate four times (`MAX_BATCHES = 5`). Each relay
page is ~500 ms and each validation round is the slowest of N parallel
indexer calls (150–520 ms each).

**Fix (1 file).** Raise `LIMIT` to **500** (one page covers the whole
dataset today; pagination still works when it grows). Also dedupe
`candidateEvents` by `projectIdentifier` keeping only the newest event
*before* validation — note this changes behaviour: today every re-announce
is validated and only the one matching the on-chain OP_RETURN event id
wins. Keep that: group by id, validate the address once (already shared),
then pick the event whose id matches `onChain.nostrEventId`. Don't skip
events, just avoid 31 log lines per project.

**Caveat to handle.** `validateAndAddProjects` adds cards only after
`Promise.allSettled` of the whole batch, so a single 500-event batch means
~50 unique mainnet addresses validated in parallel and the user sees
**nothing until the slowest returns** (today 1 card at 3.1 s). Mitigate by
pushing each valid project into `_allProjects` as its lookup resolves
(move the `_allProjects.update` + `fetchProfile` into the per-candidate
callback, guarded by `generation`). Then cards stream in. Check 50
parallel requests do not trip indexer rate-limits (17 parallel took
150–515 ms with no errors; try 50 and look for 429/5xx in the probe's
"Indexer requests" table).

**Expected effect.** 12 cards in ~1 relay RTT + 1 validation round ≈
1.0–1.5 s after discovery starts (vs 3.1 s today).

## How to verify (all PRs)

```bash
npm start                                   # localhost:4200
node perf/probe.mjs explore                 # desktop, prints timeline + tables
node perf/probe.mjs explore --mobile        # Pixel 7 emulation
node perf/relay-probe.mjs wss://relay.angor.io
```
Look at: `first project card visible`, `total projects now N` timestamps,
absence of `Connection attempt 1 failed`, and the Indexer/Image tables.
Run ≥3 times; variance is ±1 s.

**Real device:** serve on LAN (`ng serve --host 0.0.0.0 --port 4200`,
UFW rule, verify listener + LAN IP per global rules) and open
`/explore` on the phone with cache cleared; note first-card time by eye
and whether all banners/avatars appear. State done/not done in the PR.

## Real-device baseline (2026-12-17, before any fix)

Laptop served `--host 0.0.0.0 --port 4200` on Wi-Fi "Antidote Guest"
(10.4.20.0/24) with a temporary scoped UFW rule (removed afterwards).
Phone 10.4.20.122 reached the laptop (verified via rule packet counter and
established connection).

| Browser   | First card | Notes |
|-----------|-----------:|-------|
| Brave     | "quick"    | no number given; no image problems reported |
| Vanadium  | ~5 s       | user estimate; image status not reported |
| Pixel 7 emulation (`probe.mjs --mobile`) | 4.3 s | 10 cards at 5.7 s; below-fold images lazy as designed |

Target after PR-A/B/C: first card ≈ 1.5–2 s on the phone. Re-run the same
procedure after each PR and fill in this table.

## Backend findings (not fixable in the hub — hand to backend devs)

1. **`fulcrum.angor.online` and `electrs.angor.online` return HTTP 530**
   (Cloudflare origin down) for `/api/v1/address/*/txs`. 2 of 5 mainnet
   fallback indexers are dead; a primary outage would fall through them.
2. **`wss://relay.damus.io` rejects the handshake with 403** — dead default
   relay; consider removing from `defaultRelays`.
3. **Kind‑3030 has no network tag.** Adding e.g. `["n","main"]`/`["n","angornet"]`
   (or a `#t`) would let the hub request only its network — 83 % less data.
4. **Relay keeps every re-announcement** (31× for one project). Kind 3030 is
   outside the replaceable range; relay could dedupe by `d` tag, or the
   publishing app should stop re-publishing identical announcements.
5. Three mainnet announcements (`angor1qdfya5…`, `angor1qfu2aq…`,
   `angor1qw9mh3…`) have **0 transactions on every indexer** — announced on
   Nostr but never funded. Correctly hidden; not a "missing project" bug.

## Not yet investigated (next plans)

- Banner/profile images: on desktop all 24 loaded (0 broken) but banners
  are up to **3651 px wide** served to a 400 px card; no `srcset`/proxy.
  Needs `--mobile` + throttled runs and the project-detail page.
- `relay.service.ts` `fetchProfile()` subscriptions are never closed
  (`sub.close()` commented out) — possible leak over long sessions.
- Project detail page (`/project/:id`) timeline — not probed yet.

## Implementation results (Sonnet 5, 2026-12-17)

Branches, each cut from `main`, one root cause each (PRs #50, #51, #52):

| Branch | Files | Tests |
|---|---|---|
| `perf/relay-connect-wait` (PR-A) | `relay.service.ts`, `relay.service.spec.ts` (+1 regression test) | 5/5 relay specs pass |
| `perf/list-fetch-relayset` (PR-B) | `nostr-list.service.ts`, `explore.component.ts` | full suite 32/32 |
| `perf/discovery-single-page` (PR-C) | `indexer.service.ts`, `indexer.service.spec.ts` (page size parametrized; 5 tests hard-coded 128) | full suite 32/32 |

PRs: #50 (PR-A), #51 (PR-B), #52 (PR-C), all against `main`. A local-only merge
of the three was used for the combined measurements.

Measured (desktop headless, 3 runs; baseline from the table above):

| Metric | Before | PR-A+B+C |
|---|---|---|
| WebSockets open -> discovery starts | 2063 ms | 1650-2000 ms (bogus "attempt 1 failed" gone) |
| connect -> discovery gap (PR-B alone) | 500-1400 ms | ~300 ms |
| First card | 3.1-4.6 s | 2.8-4.2 s (noisy, mostly relay RTT) |
| All 12 cards present | 5.2-11 s | 3.2-3.9 s |
| Cards shown | 12 | 12 (identical set) |
| Pixel 7 emulation first card | 4.3 s | 3.6-4.3 s |

Honest caveat: first-card gains are small. The single page now returns 545
events (~1.0-1.2 s) instead of 128 (~0.5 s), and that response gates every
card. Real-device re-test of the combined build is still TODO (see below).
Also seen: 77 of the 545 events are not JSON (junk kind-3030 from
nos.lol/damus) - harmless, skipped as parse-error.

Mistake worth recording: PR-C was first committed with 5 failing specs
(they hard-coded the old 128 page size); fixed in a follow-up commit
before any PR. Always run the full suite before committing.

## Real-device result, combined build (PR-A+B+C), 2026-12-17

Same procedure as the baseline (LAN, "Antidote Guest", private/cleared tab,
temporary scoped UFW rule, removed afterwards). Phone 10.4.20.122 confirmed
reaching the laptop via rule packet counter + established connection
(34 packets through the rule by the end of the session).

| Browser  | Before | After | Notes |
|----------|-------:|------:|-------|
| Brave (private)    | "quick" | "good" | qualitative only |
| Vanadium (private) | ~5 s    | "much better", approved | no exact seconds given |

These are user impressions, not stopwatch numbers. Not recorded: exact
first-card time, final card count, image behaviour. Re-run with a screen
recording if a hard number is wanted for the PR description.
