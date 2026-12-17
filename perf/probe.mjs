// Perf probe for Angor Hub explore + project pages.
// Usage: node perf/probe.mjs [explore|project <id>] [--mobile]
import { chromium, devices } from 'playwright';

const args = process.argv.slice(2);
const mobile = args.includes('--mobile');
const mode = args[0] === 'project' ? 'project' : 'explore';
const projectId = mode === 'project' ? args[1] : null;
const url = mode === 'project'
  ? `http://localhost:4200/project/${projectId}`
  : 'http://localhost:4200/explore';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined });
const ctx = await browser.newContext(mobile ? devices['Pixel 7'] : {});
const page = await ctx.newPage();

const t0 = Date.now();
const rel = () => `${String(Date.now() - t0).padStart(6)}ms`;
const reqs = new Map();
const summary = { indexer: [], relayWs: [], images: [], other: [] };

page.on('websocket', ws => {
  const entry = { url: ws.url(), opened: Date.now() - t0, frames: 0, closedAt: null };
  summary.relayWs.push(entry);
  ws.on('framereceived', () => entry.frames++);
  ws.on('close', () => entry.closedAt = Date.now() - t0);
});
page.on('request', r => reqs.set(r, Date.now() - t0));
page.on('requestfinished', async r => {
  const start = reqs.get(r); const dur = Date.now() - t0 - start;
  const u = r.url(); const res = await r.response(); const status = res?.status();
  const rec = { url: u.replace('https://', ''), start, dur, status };
  if (/indexer|angor\.online/.test(u)) summary.indexer.push(rec);
  else if (r.resourceType() === 'image') summary.images.push(rec);
  else if (!u.startsWith('http://localhost')) summary.other.push(rec);
});
page.on('requestfailed', r => {
  const start = reqs.get(r);
  const rec = { url: r.url().replace('https://', ''), start, dur: Date.now() - t0 - start, status: 'FAILED ' + r.failure()?.errorText };
  if (r.resourceType() === 'image') summary.images.push(rec);
  else if (/indexer|angor\.online/.test(r.url())) summary.indexer.push(rec);
  else if (!r.url().startsWith('http://localhost')) summary.other.push(rec);
});
page.on('console', m => {
  const t = m.text();
  if (/Angor|Connected|relay|Validate|timed out|Error|error|DenyService|FeaturedService|NostrListService/i.test(t)) console.log(`${rel()} [console] ${t.slice(0, 200)}`);
});

await page.goto(url, { waitUntil: 'domcontentloaded' });
console.log(`${rel()} DOMContentLoaded`);

const cardSel = mode === 'explore' ? 'a.project-card' : 'h1';
await page.waitForSelector(cardSel, { timeout: 60000 }).catch(() => console.log(`${rel()} first card/heading NOT found`));
console.log(`${rel()} first ${mode === 'explore' ? 'project card' : 'heading'} visible`);

// Let things settle
await page.waitForTimeout(20000);

if (mode === 'explore') {
  const cards = await page.$$eval('a.project-card', els => els.length);
  const imgs = await page.$$eval('a.project-card img', els => els.map(i => ({
    src: i.src.slice(0, 90), complete: i.complete, natural: i.naturalWidth, visible: i.classList.contains('opacity-100'),
  })));
  console.log(`\n=== ${rel()} cards=${cards} imgs=${imgs.length} loaded=${imgs.filter(i => i.natural > 0).length} broken=${imgs.filter(i => i.complete && i.natural === 0).length} pending=${imgs.filter(i => !i.complete).length}`);
  for (const i of imgs) console.log(`  img natural=${i.natural} complete=${i.complete} visible=${i.visible} ${i.src}`);
  const ls = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k).length])));
  console.log('localStorage sizes:', ls);
}

const fmt = r => `  ${String(r.start).padStart(6)}ms +${String(r.dur).padStart(5)}ms ${r.status}  ${r.url.slice(0, 110)}`;
console.log(`\n=== Indexer requests (${summary.indexer.length}), total=${summary.indexer.reduce((a, r) => a + r.dur, 0)}ms`);
summary.indexer.sort((a, b) => a.start - b.start).forEach(r => console.log(fmt(r)));
console.log(`\n=== Relay websockets (${summary.relayWs.length})`);
summary.relayWs.forEach(w => console.log(`  opened ${w.opened}ms frames=${w.frames} closed=${w.closedAt ?? 'open'} ${w.url}`));
console.log(`\n=== Image requests (${summary.images.length})`);
summary.images.sort((a, b) => a.start - b.start).forEach(r => console.log(fmt(r)));
console.log(`\n=== Other external (${summary.other.length})`);
summary.other.sort((a, b) => a.start - b.start).forEach(r => console.log(fmt(r)));

await browser.close();
