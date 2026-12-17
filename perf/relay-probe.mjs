// Relay probe: how much of kind-3030 is useful for a mainnet user?
import WebSocket from 'ws';

const relay = process.argv[2] || 'wss://relay.angor.io';
const ws = new WebSocket(relay);
const events = new Map();
const t0 = Date.now();
let pages = 0, until;

function req() {
  const f = { kinds: [3030], limit: 500 };
  if (until) f.until = until;
  ws.send(JSON.stringify(['REQ', 'p' + pages, f]));
}
ws.on('open', () => { console.log(`connected ${Date.now() - t0}ms`); req(); });
ws.on('message', (m) => {
  const [type, , ev] = JSON.parse(m.toString());
  if (type === 'EVENT') { events.set(ev.id, ev); if (!until || ev.created_at - 1 < until) until = ev.created_at - 1; }
  if (type === 'EOSE') {
    pages++;
    const got = events.size;
    console.log(`page ${pages} EOSE at ${Date.now() - t0}ms, total events ${got}`);
    if (pages < 10 && got > (pages - 1) * 0) {
      const before = events.size;
      setTimeout(() => { if (events.size === before && pages > 1 && before === lastSize) finish(); else { lastSize = events.size; req(); } }, 50);
    } else finish();
  }
});
let lastSize = -1;
function finish() {
  ws.close();
  const all = [...events.values()];
  const byNet = {}; const byProject = new Map(); const tagKeys = {};
  let parseErr = 0;
  for (const ev of all) {
    for (const t of ev.tags || []) tagKeys[t[0]] = (tagKeys[t[0]] || 0) + 1;
    try {
      const d = JSON.parse(ev.content);
      const n = d.networkName || '(none)';
      byNet[n] = (byNet[n] || 0) + 1;
      if (d.projectIdentifier) byProject.set(d.projectIdentifier, (byProject.get(d.projectIdentifier) || 0) + 1);
    } catch { parseErr++; }
  }
  console.log(`\nrelay=${relay} total kind-3030 events=${all.length} parseErr=${parseErr}`);
  console.log('by networkName:', byNet);
  console.log('tag keys present:', tagKeys);
  const counts = [...byProject.values()];
  console.log(`unique projectIdentifiers=${byProject.size}; events per project: max=${Math.max(...counts)} avg=${(all.length / byProject.size).toFixed(1)}`);
  const dupes = [...byProject.entries()].filter(([, c]) => c > 5).sort((a, b) => b[1] - a[1]).slice(0, 8);
  console.log('worst re-announcers:', dupes);
  const sample = all[0];
  console.log('sample tags:', JSON.stringify(sample.tags), 'content keys:', Object.keys(JSON.parse(sample.content || '{}')));
  process.exit(0);
}
setTimeout(finish, 25000);
