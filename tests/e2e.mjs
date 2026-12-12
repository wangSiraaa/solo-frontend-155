// ============================================================================
// 端到端验收（无头 Chrome）
//   1. 目录 / 装载图 / 领笺 三视图可独立运行、无报错
//   2. 网络：新上下文目录脚本传输合计 ≤ 45000 字节
//   3. 缓存：热返图页 程序正文零重传（强缓存 + 304，正文 0 字节）
//   4. 内存：初到目录回收一次取脚本堆底数；进出装载图 20 回再回收，
//           多占 < 8 MB
//   5. 计时：384 笔改单簿预演，三测取中位 ≤ 12 ms；两法一致
//   6. 领笺/检修/旧笺快照/穿插现场记录的对账
// 以 CDP 的 JSHeapUsedSize 度量脚本堆（经强制 GC 回收后）。
// ============================================================================
import { launch } from './chrome.mjs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const PORT = 8231;
const BASE = `http://127.0.0.1:${PORT}`;

let pass = 0;
let fail = 0;
const results = [];
function check(name, ok, detail = '') {
  if (ok) { pass++; results.push(`  ✓ ${name}`); }
  else { fail++; results.push(`  ✗ ${name}  ${detail}`); }
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? '  — ' + detail : ''}`);
}

async function startServer() {
  const srv = spawn(process.execPath, [join(root, 'tools/serve.mjs')], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server timeout')), 8000);
    srv.stdout.on('data', (d) => { if (String(d).includes('serving')) { clearTimeout(t); resolve(); } });
    srv.on('error', reject);
  });
  return srv;
}

async function heapUsed(cdp, page) {
  for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
  await sleep(120);
  const { metrics } = await cdp.send('Performance.getMetrics');
  const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
  const nodes = await page.evaluate(() => document.getElementsByTagName('*').length);
  return { used: m.JSHeapUsedSize, nodes };
}

async function main() {
  const srv = await startServer();
  const browser = await launch();
  const bv = await browser.version();
  console.log(`Chrome: ${bv}`);
  check('运行于 Chrome 158（验收指定版本）', /158\./.test(bv), bv);
  try {
    // ---------------------------------------------------------------
    // A. 三视图可独立运行
    // ---------------------------------------------------------------
    {
      const page = await browser.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
      for (const hash of ['#/', '#/diagram?line=long&variant=base', '#/diagram?line=short&variant=base', '#/tickets']) {
        await page.goto(BASE + '/' + hash, { waitUntil: 'networkidle0' });
        await sleep(150);
        const title = await page.evaluate(() => document.querySelector('h1')?.textContent || '');
        check(`视图可达 ${hash}`, title.length > 0, title);
      }
      check('三视图全程无 JS 报错', errs.length === 0, errs.join(' | '));

      // 目录关键数字
      await page.goto(BASE + '/#/', { waitUntil: 'networkidle0' });
      const cat = await page.evaluate(() => window.__app.statsFor('long', 'base'));
      check('长线原始 峰值12@32 全程可走',
        cat.peak === 12 && cat.earliestPeak === 32 && cat.passable === true, JSON.stringify(cat));
      const short = await page.evaluate(() => window.__app.statsFor('short', 'base'));
      check('短线 峰值30@408 首超13',
        short.peak === 30 && short.earliestPeak === 408 && short.firstOver === 13, JSON.stringify(short));

      // 装载图键盘可达：聚焦画布后按 End 跳到末站
      await page.goto(BASE + '/#/diagram?line=short&variant=base', { waitUntil: 'networkidle0' });
      await sleep(200);
      await page.focus('canvas.loadmap');
      await page.keyboard.press('End');
      await sleep(80);
      const staVal = await page.evaluate(() => {
        const inp = document.querySelector('input[type=number]');
        return inp ? Number(inp.value) : -1;
      });
      check('装载图键盘可逐站查看', staVal === 511, `End→站 ${staVal}`);

      // 快速切换 60 次：卸载后残留 rAF / 事件不得再触碰已释放数据
      const routes = ['#/diagram?line=long&variant=mod', '#/tickets', '#/diagram?line=short&variant=base', '#/'];
      for (let i = 0; i < 60; i++) {
        await page.evaluate((hh) => { location.hash = hh; }, routes[i % 4]);
      }
      await sleep(400);
      check('快速切换 60 次无报错（卸载后无悬挂回调）', errs.length === 0, errs.join(' | '));
      await page.close();
    }

    // ---------------------------------------------------------------
    // A2. 直接 file:// 双击打开可独立运行（无 http 服务）
    // ---------------------------------------------------------------
    {
      const page = await browser.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
      await page.goto('file://' + join(root, 'dist/index.html'), { waitUntil: 'load' });
      await sleep(400);
      const ver = await page.evaluate(() => window.__app?.version);
      const st = await page.evaluate(() => window.__app?.statsFor('long', 'mod'));
      check('file:// 直开可运行（无需服务器）', !!ver && st?.peak === 35, `version=${ver} peak=${st?.peak}`);
      check('file:// 直开无报错', errs.length === 0, errs.join(' | '));
      await page.close();
    }

    // ---------------------------------------------------------------
    // B. 网络预算：新上下文目录脚本传输合计 ≤ 45000 字节
    // ---------------------------------------------------------------
    let version = null;
    {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      const scriptBytes = [];
      const seen = new Set();
      page.on('response', async (resp) => {
        const url = resp.url();
        const type = resp.request().resourceType();
        if (type !== 'script') return;
        if (seen.has(url)) return;
        seen.add(url);
        let len = 0;
        const h = resp.headers()['content-length'];
        if (h != null) len = Number(h);
        else { try { len = (await resp.buffer()).length; } catch { len = 0; } }
        scriptBytes.push({ url, len });
      });
      await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
      await sleep(300);
      const total = scriptBytes.reduce((a, b) => a + b.len, 0);
      version = await page.evaluate(() => window.__app.version);
      console.log('    scripts:', scriptBytes.map((s) => `${s.url.split('/').pop()}=${s.len}`).join(', '), '合计', total);
      check('目录脚本网络传输合计 ≤ 45000 字节', total > 0 && total <= 45000, `${total} B (${scriptBytes.length} 脚本)`);
      await context.close();
    }

    // ---------------------------------------------------------------
    // C. 缓存：热返图页 程序正文零重传
    //    - 应用内换页/返图走 hash 导航 → 不触发新脚本请求（0 字节）
    //    - 整页重载 → 脚本命中强缓存（fromCache，无正文重传）
    //    - 原始条件请求 → 304，正文 0 字节
    // ---------------------------------------------------------------
    {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      const jsResp = []; // { status, fromCache }
      const jsReqs = [];
      let jsEtag = null;
      page.on('response', (resp) => {
        if (!/\.js(\?|$)/.test(resp.url())) return;
        const et = resp.headers()['etag'];
        if (et) jsEtag = et;
        jsResp.push({ url: resp.url().split('/').pop(), status: resp.status(), fromCache: !!resp.fromCache?.() });
      });
      page.on('request', (r) => { if (/\.js(\?|$)/.test(r.url())) jsReqs.push(r.url()); });

      // 冷加载目录，建立缓存
      await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
      await sleep(200);
      const cold = jsResp.slice();
      check('冷加载脚本取到正文', cold.some((r) => r.status === 200), JSON.stringify(cold));

      // 应用内 hash 导航进入并返回图页：不应重新请求脚本
      jsResp.length = 0; jsReqs.length = 0;
      await page.goto(BASE + '/#/diagram?line=long&variant=base', { waitUntil: 'networkidle0' });
      await sleep(120);
      await page.goto(BASE + '/#/', { waitUntil: 'networkidle0' });
      await sleep(200);
      const hashReqs = jsReqs.length;
      const hashBytes = 0; // 无请求即无正文

      // 整页重载：脚本应命中强缓存（无网络正文）
      jsResp.length = 0; jsReqs.length = 0;
      await page.reload({ waitUntil: 'networkidle0' });
      await sleep(200);
      const reload = jsResp.slice();
      const reloadFromCache = reload.length > 0 && reload.every((r) => r.fromCache === true || r.status === 304);

      const jsUrl = `${BASE}/assets/app.${version}.js`;
      // 原始条件请求：证明 304 + 正文 0 字节
      const cond = await fetch(jsUrl, { headers: { 'If-None-Match': jsEtag || '' } })
        .then(async (r) => ({ status: r.status, bytes: (await r.arrayBuffer()).byteLength }))
        .catch(() => ({ status: -1, bytes: -1 }));

      console.log(`    冷加载:${JSON.stringify(cold)} | hash 导航脚本请求=${hashReqs} | 重载:${JSON.stringify(reload)} | 条件请求 status=${cond.status} body=${cond.bytes}B`);
      check('热返图页（hash 导航）不重传脚本', hashReqs === 0 && hashBytes === 0, `requests=${hashReqs}`);
      check('整页重载脚本走强缓存/304', reloadFromCache, JSON.stringify(reload));
      check('原始条件请求回 304 且正文 0 字节', cond.status === 304 && cond.bytes === 0, `status=${cond.status} body=${cond.bytes}`);
      await context.close();
    }

    // ---------------------------------------------------------------
    // D. 内存：初到目录回收取底数；进出装载图 20 回再回收，多占 < 8MB
    // ---------------------------------------------------------------
    {
      const page = await browser.newPage();
      await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
      const cdp = await page.createCDPSession();
      await cdp.send('Performance.enable');
      await cdp.send('HeapProfiler.enable');
      const baseline = await heapUsed(cdp, page);
      console.log(`    底数 JSHeapUsed=${baseline.used} nodes=${baseline.nodes}`);
      // 真正的 SPA 内导航：改 hash 触发视图卸载/重建，不重载文档
      for (let i = 0; i < 20; i++) {
        await page.evaluate(() => { location.hash = '#/diagram?line=long&variant=base'; });
        await sleep(70);
        await page.evaluate(() => { location.hash = '#/'; });
        await sleep(70);
      }
      const after = await heapUsed(cdp, page);
      const delta = after.used - baseline.used;
      const deltaMB = delta / 1048576;
      console.log(`    20 回（SPA 内导航）JSHeapUsed=${after.used} nodes=${after.nodes} Δ=${delta}B=${deltaMB.toFixed(3)}MB`);
      check('20 回进出后退回目录 DOM 节点复原', after.nodes === baseline.nodes, `${baseline.nodes}→${after.nodes}`);
      check('20 回进出后多占脚本堆 < 8MB', deltaMB < 8, `Δ=${deltaMB.toFixed(3)} MB`);
      await page.close();
    }

    // ---------------------------------------------------------------
    // E. 计时：384 笔预演三测中位 ≤ 12ms；两法一致
    // ---------------------------------------------------------------
    {
      const page = await browser.newPage();
      await page.goto(BASE + '/#/tickets', { waitUntil: 'networkidle0' });
      await sleep(300); // 等预热跑完
      const perf = await page.evaluate(() => window.__ticketsApi.performBook());
      console.log(`    中位 ${perf.median.toFixed(3)}ms  三测 ${perf.times.map((t) => t.toFixed(2)).join('/')}  末笔 ${JSON.stringify(perf.last)}`);
      check('384 笔改单预演中位 ≤ 12ms', perf.median <= 12, `${perf.median.toFixed(3)} ms`);
      check('预演两法三项一致', perf.consistent === true, JSON.stringify(perf.last));
      check('末笔峰值35@32384 首超256',
        perf.last.peak === 35 && perf.last.earliestPeak === 32384 && perf.last.firstOver === 256,
        JSON.stringify({ p: perf.last.peak, e: perf.last.earliestPeak, f: perf.last.firstOver }));

      // 领笺 + 检修 + 旧笺
      const tk = await page.evaluate(() => {
        const api = window.__ticketsApi;
        api.runScenario();
        return { tickets: api.getTickets(), audit: api.getAudit() };
      });
      const v = tk.audit.map((a) => `${a.vehicle}/${a.variant}:${a.verdict}`);
      check('预设流程判定正确', JSON.stringify(v) === JSON.stringify([
        'jia/base:拒发', 'yi/base:准予', 'jia/mod:拒发', 'yi/mod:拒发', 'yi/base:准予',
      ]), v.join(' '));
      check('甲车即使未改单也因检修拒发', tk.audit[0].reason === '检修', tk.audit[0].reason);
      check('改单后两车均超载拒发', tk.audit[2].reason === '超载' && tk.audit[3].reason === '超载', `${tk.audit[2].reason}/${tk.audit[3].reason}`);
      check('旧笺留当时峰值12@32', tk.tickets.length === 2 && tk.tickets.every((t) => t.peak === 12 && t.earliestPeak === 32),
        JSON.stringify(tk.tickets.map((t) => `${t.peak}@${t.earliestPeak}`)));

      // 穿插：改旧单 + 领新笺，两法对账
      const rec = await page.evaluate(() => {
        const api = window.__ticketsApi;
        api.live.setOrder(10, 500, 8);
        api.live.addOrder(100, 300, 4);
        api.live.setOrder(11, 700, 6);
        api.live.addOrder(12000, 12300, 5);
        return api.live.reconcile();
      });
      check('穿插改旧单/领新笺后两法对账一致', rec.match === true, JSON.stringify(rec.seg));
      check('穿插后两种计法统计相同',
        rec.seg.peak === rec.blk.peak && rec.seg.earliestPeak === rec.blk.earliestPeak && rec.seg.firstOver === rec.blk.firstOver,
        JSON.stringify({ seg: rec.seg, blk: rec.blk }));
      await page.close();
    }
  } finally {
    await browser.close();
    srv.kill('SIGTERM');
  }

  console.log(`\n${'='.repeat(50)}\n通过 ${pass} ，失败 ${fail}`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
