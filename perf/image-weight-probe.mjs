// Bytes + dimensions served for each banner/avatar on /explore (cold, desktop).
import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const sizes = new Map();
p.on('response', async r => { if (r.request().resourceType() === 'image' && !r.url().startsWith('http://localhost')) { try { const body = await r.body(); sizes.set(r.url(), { bytes: body.length, type: r.headers()['content-type'], ms: 0 }); } catch {} } });
await p.goto('http://localhost:4200/explore'); await p.waitForSelector('a.project-card', { timeout: 60000 });
// scroll to trigger all lazy images
for (let i = 0; i < 12; i++) { await p.mouse.wheel(0, 900); await p.waitForTimeout(700); }
await p.waitForTimeout(4000);
const dims = await p.$$eval('a.project-card img', els => els.map(i => ({ src: i.src, nw: i.naturalWidth, nh: i.naturalHeight, rw: Math.round(i.getBoundingClientRect().width), rh: Math.round(i.getBoundingClientRect().height), banner: i.alt === 'Project banner' })));
let total = 0, rows = [];
for (const d of dims) { const s = sizes.get(d.src); if (!s) continue; total += s.bytes; rows.push({ ...d, ...s }); }
rows.sort((a, c) => c.bytes - a.bytes);
for (const r of rows) console.log(`${String(Math.round(r.bytes / 1024)).padStart(6)} KB  ${r.banner ? 'banner' : 'avatar'}  natural ${r.nw}x${r.nh} shown ${r.rw}x${r.rh}  ${r.type}  ${r.src.slice(8, 70)}`);
console.log(`\ntotal image bytes: ${(total / 1048576).toFixed(2)} MB across ${rows.length} images`);
const avatarKB = rows.filter(r => !r.banner).reduce((a, r) => a + r.bytes, 0) / 1024, banKB = rows.filter(r => r.banner).reduce((a, r) => a + r.bytes, 0) / 1024;
console.log(`banners ${banKB.toFixed(0)} KB, avatars ${avatarKB.toFixed(0)} KB`);
await b.close();
