// Why are mainnet projects missing? Classify every mainnet announcement on the relays.
import WebSocket from 'ws';
import { bech32, bech32m } from '@scure/base';

const RELAYS = ['wss://relay.angor.io', 'wss://relay2.angor.io', 'wss://nos.lol', 'wss://relay.damus.io'];
const INDEXER = 'https://indexer.angor.io/';

function fetchAll(url) {
  return new Promise(res => {
    const evs = new Map(); let ws;
    try { ws = new WebSocket(url); } catch { return res(evs); }
    const done = () => { try { ws.close(); } catch {} res(evs); };
    const t = setTimeout(done, 8000);
    ws.on('error', () => { clearTimeout(t); res(evs); });
    ws.on('open', () => ws.send(JSON.stringify(['REQ', 'a', { kinds: [3030], limit: 1000 }])));
    ws.on('message', m => { const [ty, , ev] = JSON.parse(m); if (ty === 'EVENT') evs.set(ev.id, ev); if (ty === 'EOSE') { clearTimeout(t); done(); } });
  });
}
function addr(id) {
  let d, m = false;
  try { d = bech32m.decode(id); m = true; } catch { d = bech32.decode(id); }
  const [v, ...rest] = d.words;
  return (v === 0 || !m) ? bech32.encode('bc', [v, ...rest]) : bech32m.encode('bc', [v, ...rest]);
}
const hex = b => Buffer.from(b).toString('hex');
function opReturnEventId(spk) {
  const bytes = Buffer.from(spk, 'hex'); const ops = []; let i = 0;
  while (i < bytes.length) { const o = bytes[i++];
    if (o === 0x6a) ops.push(Buffer.alloc(0)); else if (o >= 1 && o <= 0x4b) { ops.push(bytes.subarray(i, i + o)); i += o; }
    else if (o === 0x4c) { const l = bytes[i++]; ops.push(bytes.subarray(i, i + l)); i += l; } else ops.push(Buffer.alloc(0)); }
  if (ops.length < 4 || ops[1].length !== 33) return null;
  return ops[3]?.length === 32 ? hex(ops[3]) : '';
}
async function txs(a) {
  const all = []; let last;
  for (let p = 0; p < 20; p++) {
    const r = await fetch(`${INDEXER}api/v1/address/${a}/txs${last ? '?after_txid=' + last : ''}`, { signal: AbortSignal.timeout(15000) });
    const j = await r.json(); if (!j.length) break; all.push(...j); last = j[j.length - 1].txid; if (j.length < 10) break;
  }
  return all;
}

const perRelay = {};
for (const r of RELAYS) perRelay[r] = await fetchAll(r);
const union = new Map();
for (const [r, m] of Object.entries(perRelay)) { console.log(`${r}: ${m.size} events`); for (const [id, e] of m) union.set(id, e); }
console.log(`union: ${union.size} events`);

const projects = new Map();
for (const ev of union.values()) {
  let d; try { d = JSON.parse(ev.content); } catch { continue; }
  if (!d.projectIdentifier?.startsWith('angor1')) continue;
  if (d.networkName && d.networkName !== 'Main') continue;
  if (!projects.has(d.projectIdentifier)) projects.set(d.projectIdentifier, []);
  projects.get(d.projectIdentifier).push(ev.id);
}
console.log(`unique mainnet/legacy project ids: ${projects.size}\n`);

const cls = { ok: [], unfunded: [], noOpReturn: [], onChainEventNotOnAnyRelay: [], error: [] };
await Promise.all([...projects].map(async ([id, evIds]) => {
  try {
    const t = await txs(addr(id));
    if (!t.length) return cls.unfunded.push(id);
    t.sort((a, b) => (a.status.confirmed ? a.status.block_height : 1e12) - (b.status.confirmed ? b.status.block_height : 1e12));
    let on = null;
    for (const tx of t) { if (tx.vout.length < 2) continue; const e = opReturnEventId(tx.vout[1].scriptpubkey); if (e !== null) { on = e; break; } }
    if (on === null) return cls.noOpReturn.push(id);
    if (evIds.includes(on)) cls.ok.push(id);
    else cls.onChainEventNotOnAnyRelay.push({ id, onChain: on || '(empty)', relayHas: evIds.length });
  } catch (e) { cls.error.push(id + ' ' + e.message); }
}));
for (const [k, v] of Object.entries(cls)) console.log(`${k}: ${v.length}`);
console.log('\nonChainEventNotOnAnyRelay:', JSON.stringify(cls.onChainEventNotOnAnyRelay, null, 1));
console.log('noOpReturn:', cls.noOpReturn); console.log('errors:', cls.error);
process.exit(0);
