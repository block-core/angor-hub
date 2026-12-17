// Authoritative on-chain project list vs. what Nostr-first discovery can see.
import WebSocket from 'ws';
const net = process.argv[2] === 'test' ? { idx: 'https://test.indexer.angor.io/', name: 'Angornet', relays: ['wss://relay.angor.io', 'wss://relay2.angor.io', 'wss://nos.lol', 'wss://relay.damus.io'] }
  : { idx: 'https://indexer.angor.io/', name: 'Main', relays: ['wss://relay.angor.io', 'wss://relay2.angor.io', 'wss://nos.lol', 'wss://relay.damus.io'] };
const all = []; const PAGE = 50; let t0 = Date.now();
for (let off = 0; off < 5000; off += PAGE) {
  const r = await fetch(`${net.idx}api/query/Angor/projects?limit=${PAGE}&offset=${off}`); const j = await r.json();
  if (!j.length) break; all.push(...j); if (j.length < PAGE) break;
}
const uniq = new Map(all.map(p => [p.projectIdentifier, p]));
console.log(`${net.name}: indexer lists ${all.length} rows, ${uniq.size} unique, fetched in ${Date.now() - t0}ms`);
const events = new Map(); const where = new Map();
await Promise.all(net.relays.map(url => new Promise(res => {
  let ws; try { ws = new WebSocket(url); } catch { return res(); }
  const t = setTimeout(() => { try { ws.close(); } catch {} res(); }, 8000);
  ws.on('error', () => { clearTimeout(t); res(); });
  ws.on('open', () => ws.send(JSON.stringify(['REQ', 'a', { kinds: [3030], limit: 1000 }])));
  ws.on('message', m => { const [ty, , ev] = JSON.parse(m); if (ty === 'EVENT') { events.set(ev.id, ev); (where.get(ev.id) || where.set(ev.id, []).get(ev.id)).push(url); } if (ty === 'EOSE') { clearTimeout(t); ws.close(); res(); } });
})));
let found = 0; const missing = [];
for (const p of uniq.values()) {
  const ev = events.get(p.nostrEventId);
  if (ev) { found++; const only = where.get(ev.id); if (!only.some(u => u.includes('angor.io'))) console.log(`  only on third-party relay ${only}: ${p.projectIdentifier}`); }
  else missing.push(p);
}
console.log(`on-chain projects whose announcement event IS on a queried relay: ${found}/${uniq.size}`);
console.log(`on-chain projects with NO announcement event on any queried relay: ${missing.length}`);
for (const m of missing.slice(0, 20)) console.log('  ', m.projectIdentifier, 'block', m.createdOnBlock, 'event', m.nostrEventId);
process.exit(0);
