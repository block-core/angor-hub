// Which relays hold the announcements for on-chain projects the hub can't show?
import WebSocket from 'ws';
const list = []; for (let o = 0; o < 100; o += 50) { const j = await (await fetch(`https://indexer.angor.io/api/query/Angor/projects?limit=50&offset=${o}`)).json(); list.push(...j); if (j.length < 50) break; }
const ids = list.map(p => p.nostrEventId);
const RELAYS = ['wss://relay.angor.io','wss://relay2.angor.io','wss://relay.damus.io','wss://nos.lol','wss://relay.primal.net','wss://nostr.wine','wss://relay.nostr.band','wss://nostr-pub.wellorder.net','wss://relay.snort.social','wss://offchain.pub','wss://purplepag.es','wss://relay.nostr.bg','wss://nostr.mom','wss://relay.mostr.pub','wss://relay.current.fyi','wss://relayable.org','wss://nostr.oxtr.dev','wss://relay.nostrplebs.com','wss://relay.orangepill.dev','wss://strfry.iris.to','wss://nostr.bitcoiner.social','wss://relay.noswhere.com','wss://wot.utxo.one'];
const found = new Map(); const perRelay = {};
await Promise.all(RELAYS.map(url => new Promise(res => {
  let ws; try { ws = new WebSocket(url, { headers: {} }); } catch { perRelay[url] = 'ERR'; return res(); }
  const t = setTimeout(() => { perRelay[url] ??= 'timeout'; try { ws.close(); } catch {} res(); }, 10000);
  ws.on('error', e => { perRelay[url] = 'ERR ' + e.message.slice(0, 40); clearTimeout(t); res(); });
  ws.on('open', () => { perRelay[url] = 0; ws.send(JSON.stringify(['REQ', 'a', { ids, kinds: [3030] }])); });
  ws.on('message', m => { const [ty, , ev] = JSON.parse(m); if (ty === 'EVENT') { perRelay[url]++; (found.get(ev.id) || found.set(ev.id, new Set()).get(ev.id)).add(url); } if (ty === 'EOSE' || ty === 'CLOSED') { clearTimeout(t); ws.close(); res(); } });
})));
console.log('events found per relay (of', ids.length, 'on-chain announcements):'); for (const [u, n] of Object.entries(perRelay)) console.log(' ', String(n).padEnd(8), u);
console.log(`\nannouncements found on at least one relay: ${found.size}/${ids.length}`);
const byRelayUnique = {}; for (const [, s] of found) if (s.size === 1) { const u = [...s][0]; byRelayUnique[u] = (byRelayUnique[u] || 0) + 1; }
console.log('found ONLY on a single relay:', byRelayUnique);
process.exit(0);
