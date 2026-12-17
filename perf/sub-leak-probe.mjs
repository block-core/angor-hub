// Do REQ subscriptions pile up while browsing? Count REQ/CLOSE frames per relay socket
// and any relay refusals (CLOSED / NOTICE) while clicking through project cards.
import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const socks = new Map(); const notices = [];
p.on('websocket', ws => {
  const s = { url: ws.url(), open: new Set(), reqs: 0, closes: 0, eoseClosed: 0 }; socks.set(ws, s);
  ws.on('framesent', f => { try { const m = JSON.parse(f.payload); if (m[0] === 'REQ') { s.reqs++; s.open.add(m[1]); } if (m[0] === 'CLOSE') { s.closes++; s.open.delete(m[1]); } } catch {} });
  ws.on('framereceived', f => { try { const m = JSON.parse(f.payload); if (m[0] === 'CLOSED' || m[0] === 'NOTICE') notices.push(`${s.url} ${f.payload.slice(0, 140)}`); } catch {} });
});
await p.goto('http://localhost:4200/explore'); await p.waitForSelector('a.project-card', { timeout: 60000 }); await p.waitForTimeout(6000);
const snap = label => { console.log(`-- ${label}`); for (const s of socks.values()) if (/angor\.io/.test(s.url)) console.log(`   ${s.url} REQs sent=${s.reqs} CLOSE sent=${s.closes} STILL OPEN=${s.open.size}`); };
snap('after explore load');
for (let i = 0; i < 10; i++) {
  const cards = await p.$$('a.project-card');
  await cards[i % cards.length].click();
  await p.waitForTimeout(3500);
  await p.goBack();
  await p.waitForSelector('a.project-card', { timeout: 30000 });
  await p.waitForTimeout(800);
  if (i === 2 || i === 5) snap(`after ${i + 1} in-app project visits`);
}
snap('after 10 in-app project visits');
const by = {}; for (const n of notices) { const k = n.split(' ')[0] + ' ' + (n.match(/ERROR: [^"(]*/)?.[0] || n.slice(-60)); by[k] = (by[k] || 0) + 1; } console.log('relay refusals by relay/reason:', by);
await b.close();
