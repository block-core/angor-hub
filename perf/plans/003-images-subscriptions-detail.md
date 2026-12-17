# Plan 003 - Images, leaked subscriptions, project detail page

**Status:** subscriptions -> PR #53, detail page -> PR #54 (both open).
Images: backend/product decision needed, no hub PR (see below).
Probes: `perf/image-weight-probe.mjs`, `perf/sub-leak-probe.mjs`, `perf/probe.mjs project <id>`.

## 1. Leaked relay subscriptions (FIXED in PR #53) - cause of "stuff stops loading"

`fetchProfile()` / `fetchContent()` never closed their subscriptions
(`// sub.close();` was commented out). relay.angor.io and relay2.angor.io are
strfry with NIP-11 `max_subscriptions: 20`. Clicking through 10 projects:

| per angor relay | after load / 3 / 6 / 10 visits | `too many concurrent REQs` refusals |
|---|---|---|
| before | 4 / 13 / 20 / 28 open | 26 |
| after  | 0 / 1 / 1 / 1 open    | 0 |

After ~6 visits the relay refuses new profile/content REQs, so avatars,
banners, project text and members silently fail to load until a reload.

## 2. Project detail page (FIXED in PR #54)

Serial chain after relays connect: deny list (+300 ms) -> whitelist (+330 ms)
-> on-chain lookup (+330 ms) -> heading, i.e. heading 1.2-1.5 s after connect.
The lookup is plain HTTP and needs neither. Now overlapped: heading 0.4-0.9 s
after connect (4 runs). PR #51 (parallel lists) and #50 (connect wait) also
speed this page since it shares those services.

## 3. Images - NOT fixable in the hub without a product decision

`node perf/image-weight-probe.mjs` (Explore, cold, all cards scrolled):
**6.5 MB for 20 images**; 81% is four files from blossom.angor.io:

| bytes | use | natural size | shown at |
|---:|---|---|---|
| 2.5 MB | banner | 2400x1080 PNG | 286x208 |
| 1.8 MB | avatar | 1024x1024 PNG | 72x72 |
| 0.85 MB | avatar | 580x584 PNG | 72x72 |
| 6.0 MB (not in view in that run) | banner | 3651x2058 PNG | 286x208 |

All blossom.angor.io images together: **8.58 MB**. Individual heavy images take
1.5-1.8 s on a fast desktop link; on a phone connection this is the dominant
"images load slowly" cost. No broken images were seen on desktop (0 broken of 24).

Experiment (not shipped): resizing the same blossom images via the public
resizer `wsrv.nl` (w=640 banners / w=160 avatars, WebP q75) gives
**8.58 MB -> 0.11 MB** (outputs verified to be real WebP). That is a 98% cut.

Why there is no hub PR: any hub-side fix means routing every image URL
through a third-party service (wsrv.nl or similar) or self-hosting a resizer.
That adds a privacy leak (third party sees what users browse), an availability
dependency and a trust decision, which is a product/ops call, not a perf tweak.

Options, best first:
1. **Backend: blossom.angor.io generates thumbnails** (e.g. BUD-05 style media
   optimization or `?w=` variants) and the hub requests the small variant.
   Hub change afterwards is ~2 files.
2. **Upload side:** the Angor app / publishing flow downsizes avatars (<=512 px)
   and banners (<=1600 px) and re-encodes to WebP/JPEG before upload.
3. Hub-hosted resizer (self-hosted imgproxy/weserv) with a configurable base
   URL in `environment.ts`, default off.
4. Public third-party resizer by default - not recommended.

Hub-only micro-optimisations (`decoding="async"`, `fetchpriority`) were
considered and not shipped: no measurable effect, so they fail the
"measure before and after" rule.

## Other findings
- relay.damus.io (a default relay): 403/503 on handshake at times, and now
  `rate-limited: read bandwidth budget exhausted (1048570 bytes/min per IP)`.
  Recommend removing it from defaults.
- Testnet could not be analysed: test indexers return 404 for
  `/api/query/Angor/projects`; `signet*.angor.online` time out.
