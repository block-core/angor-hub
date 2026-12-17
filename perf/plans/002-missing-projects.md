# Plan 002 - "Projects that should show are not showing" (mainnet)

**Status:** researched. Root cause is NOT in the hub's filtering; it is missing
Nostr data. Hub-side change is a product decision (see Options).
Probes: `perf/indexer-list-probe.mjs`, `perf/event-hunt.mjs`,
`perf/missing-probe.mjs`, `perf/split-probe.mjs`.

## Finding

| | count |
|---|---:|
| On-chain mainnet projects (`GET https://indexer.angor.io/api/query/Angor/projects`, header `pagination-total`) | **39** |
| ...whose announcement event (id from the indexer's `nostrEventId`) exists on any reachable relay | **12** |
| ...with NO announcement event anywhere | **27** |
| Mainnet announcements on relays whose address has 0 txs (never funded) | 4 |

- The hub shows exactly those 12. The hub's validation, deny list and hub-mode
  filters lose **nothing**: `missing-probe.mjs` classified all 16 mainnet
  announcement ids -> 12 ok, 4 unfunded, 0 event-mismatch, 0 no-OP_RETURN.
- The 27 missing events were looked up by id on 23 public relays (angor x2,
  damus, nos.lol, primal, snort, purplepag.es, nostr.mom, offchain.pub, ...):
  found on none. Not recoverable by the client.
- No age pattern: found blocks 909701-976923, missing blocks 892392-962934
  (ranges overlap), so it is not a simple retention cutoff. Likely the
  relay DB was reset/migrated or those events were never published to
  these relays (older app versions / other relays).
- Without the announcement the hub has no `nostrPubKey`, name, banner,
  target or stages, so it cannot render a meaningful card from Nostr.
  Indexer `/projects/{id}` returns only founderKey, trxId, block, eventId.

## Backend asks (the real fix)

1. Re-publish or restore the 27 missing kind-3030 events to `relay.angor.io`
   / `relay2.angor.io`. The exact ids are the `nostrEventId` values from the
   indexer list; run `node perf/indexer-list-probe.mjs main` for the list.
2. Add the network to kind-3030 as a tag so clients can filter server side.
3. Indexer list endpoint caps `limit` at 50 and misbehaves above it (limit=100
   returned 4 rows); worth a 400 instead.
4. Testnet indexers (`test.indexer.angor.io`, `test2...`) return 404 for
   `/api/query/Angor/projects`; `signet.angor.online` and `signet2...` time
   out (15 s). Testnet missing-project analysis was not possible.
5. Dead mainnet fallbacks `fulcrum.angor.online`, `electrs.angor.online` (HTTP 530).

## Hub-side options (needs a product decision, then a small PR)

A. **Do nothing in the hub**; fix data at the source (recommended first).
B. Use the indexer list as the discovery source of truth (1 request, 39
   rows, ~480 ms, includes `nostrEventId`) and then fetch announcements by
   id with `ids:[...]` filter. Faster than scanning 545 relay events and
   removes the 83% testnet noise, but still shows only 12 cards until A
   happens. Files: `indexer.service.ts` (+ spec). Mainnet only: testnet
   indexers lack the endpoint, so keep the relay scan as fallback.
C. Show "unannounced" on-chain-only cards (id, block, trx, founder key, no
   name/images). UI/product change; risk of showing unvetted projects, and
   deny-list entries are keyed by nostr pubkey which we lack. Not
   recommended without sign-off.

## Verify

```bash
node perf/indexer-list-probe.mjs main   # 39 on-chain, 12 with announcement
node perf/event-hunt.mjs                # 12/39 found on any relay
node perf/probe.mjs explore             # hub shows 12 cards
```
