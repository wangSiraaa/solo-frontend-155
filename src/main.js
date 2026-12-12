// ============================================================================
// 木偶剧团巡演车调度台 —— 应用入口
// 视图：班车目录 / 沿途装载图 / 领笺窗口
// ============================================================================
import {
  makeLongBase, applyMods, bruteStats, modResult, SegmentTree, BlockIndex,
  applyOrderDelta, bruteLoads,
  SHORT_STATIONS, LONG_STATIONS, LONG_ORDERS, CAPACITY, MOD_COUNT,
} from './engine.js';
import { LiveRecord, measureModBook } from './live.js';
import {
  LINES, VARIANTS, ordersFor, loadsFor, statsFor, stationDetail,
} from './data.js';

const VERSION = document.getElementById('app').dataset.version || 'dev';
const APP = document.getElementById('app');

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
};
const fmt = (n) => (typeof n === 'number' ? n.toLocaleString('zh-CN') : n);

// replaceChildren 的安全版本：过滤 null/false/undefined，避免被字符串化成 "null"。
function setKids(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  return el;
}

function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  const path = '/' + (pathPart.split('/')[0] || '');
  const q = {};
  for (const kv of queryPart.split('&')) {
    if (!kv) continue;
    const [k, v = ''] = kv.split('=');
    q[decodeURIComponent(k)] = decodeURIComponent(v);
  }
  return { path, q };
}

// ---------------------------------------------------------------------------
// 顶栏
// ---------------------------------------------------------------------------
function topbar(current) {
  const link = (href, label, key) =>
    h('a', { href, class: current === key ? 'active' : '' }, h('span', { class: 'dot' }), label);
  return h('div', { class: 'topbar' },
    h('div', { class: 'brand' },
      h('b', '木偶剧团 · 巡演车调度'),
      h('span', 'Puppet Tour · Shuttle Dispatch'),
    ),
    h('nav', { class: 'nav' },
      link('#/', '班车目录', '/'),
      link('#/diagram?line=long&variant=base', '沿途装载图', '/diagram'),
      link('#/tickets', '领笺窗口', '/tickets'),
    ),
    h('div', { class: 'spacer' }),
    h('div', { class: 'ver' }, '版本 ', h('b', VERSION)),
  );
}

// ---------------------------------------------------------------------------
// 视图一：班车目录
// ---------------------------------------------------------------------------
function viewCatalog() {
  const lines = [
    {
      key: 'long', title: '长线 · 干线巡演', tag: '65536 站',
      stations: LONG_STATIONS, cap: CAPACITY, orders: LONG_ORDERS,
      stats: statsFor('long', 'base'),
      notes: '站号 0–65535；4096 张托运单；384 笔现场改单。',
    },
    {
      key: 'short', title: '短线 · 支线巡演', tag: '512 站',
      stations: SHORT_STATIONS, cap: CAPACITY,
      orders: ordersFor('short', 'base').length,
      stats: statsFor('short', 'base'),
      notes: '512 站逐站点数；含同站起讫（不上车）与并列峰值。',
    },
  ];
  const card = (L) => {
    const s = L.stats;
    return h('div', { class: 'card linecard' },
      h('div', { class: 'tag' }, L.tag),
      h('h2', {}, L.title),
      h('p', { class: 'muted', style: 'margin:0 0 6px' }, L.notes),
      h('div', { class: 'facts' },
        h('div', { class: 'stat' }, h('span', { class: 'k' }, '站数'), h('span', { class: 'v' }, fmt(L.stations))),
        h('div', { class: 'stat' }, h('span', { class: 'k' }, '托运单'), h('span', { class: 'v' }, fmt(L.orders))),
        h('div', { class: 'stat' }, h('span', { class: 'k' }, '载额'), h('span', { class: 'v' }, L.cap)),
        h('div', { class: 'stat' },
          h('span', { class: 'k' }, '原始全程峰值'),
          h('span', { class: 'v small' }, `${fmt(s.peak)} @ ${fmt(s.earliestPeak)}`)),
      ),
      h('div', { class: 'row' },
        s.passable
          ? h('span', { class: 'pill ok' }, '● 全程可走')
          : h('span', { class: 'pill bad' }, `● 首超站 ${fmt(s.firstOver)}`),
        h('div', { class: 'spacer' }),
        h('a', { class: 'btn', href: `#/diagram?line=${L.key}&variant=base` }, '看装载图'),
        h('a', { class: 'btn', href: `#/tickets?line=${L.key}` }, '去领笺'),
      ),
    );
  };
  const root = h('div', {},
    topbar('/'),
    h('h1', {}, '班车目录'),
    h('p', { class: 'sub' }, '巡演车按站送布景箱。车队只认「离站载量」，同一站先卸再装，刚好满车即可出发。'),
    h('div', { class: 'catalog' }, card(lines[0]), card(lines[1])),
    h('div', { class: 'card', style: 'margin-top:16px' },
      h('h3', {}, '读图口径'),
      h('div', { class: 'grid cols-3', style: 'gap:12px' },
        h('div', {}, h('b', {}, '离站区间 [起, 到)'),
          h('div', { class: 'mini' }, '一张单自起站装车，离站 起..到−1 均占载；到站卸净。')),
        h('div', {}, h('b', {}, '同站起讫不上车'),
          h('div', { class: 'mini' }, '起=到 的单在装载图上不占任何站；先卸后装只看离站数。')),
        h('div', {}, h('b', {}, '满车合法'),
          h('div', { class: 'mini' }, '离站载量 = 载额可走；> 载额才算超载（首个超载站另报）。')),
      ),
    ),
    h('div', { class: 'foot' },
      h('span', {}, '数据确定性生成 · 引擎与界面同源'),
      h('span', { class: 'mono' }, 'v' + VERSION)),
  );
  return { el: root, unmount() {} };
}

// ---------------------------------------------------------------------------
// 视图二：沿途装载图
// ---------------------------------------------------------------------------
function viewDiagram(q) {
  let line = LINES[q.line] ? q.line : 'long';
  let variant = VARIANTS[q.variant] ? q.variant : 'base';
  let inspectStation = null;

  const root = h('div', {});
  const cleanups = [];
  const listen = (target, ev, fn, opts) => {
    target.addEventListener(ev, fn, opts);
    cleanups.push(() => target.removeEventListener(ev, fn, opts));
  };

  const header = h('div', {});
  const controls = h('div', { class: 'controls' });
  const summary = h('div', { class: 'grid cols-3', style: 'margin-bottom:16px' });
  const wrap = h('div', { class: 'diagram-wrap' });
  const canvas = h('canvas', { class: 'loadmap' });
  const legend = h('div', { class: 'legend' });
  const inspector = h('div', { class: 'inspector', style: 'margin-top:14px' });
  const inspectHead = h('div', { class: 'row between', style: 'margin:8px 0 6px' });
  wrap.append(canvas, legend);

  root.append(topbar('/diagram'), header, controls, summary, inspectHead, wrap, inspector);

  let loads = null; // Int32Array
  let stations = 0;
  let cap = CAPACITY;
  let stats = null;

  function loadData() {
    loads = loadsFor(line, variant);
    stations = LINES[line].stations;
    cap = LINES[line].cap;
    stats = statsFor(line, variant);
    if (inspectStation == null || inspectStation >= stations) {
      inspectStation = stats.earliestPeak >= 0 ? stats.earliestPeak : 0;
    }
  }

  function segButton(group, val, label) {
    const b = h('button', {
      class: group === val ? 'on' : '',
      onclick: () => {
        if (group === val) return;
        if (group === 'line') line = val; else variant = val;
        inspectStation = null;
        loadData();
        renderControls();
        renderHeader();
        renderSummary();
        renderInspector();
        draw();
        if (group === 'line') {
          const u = new URL(location.href);
          u.hash = `#/diagram?line=${line}&variant=${variant}`;
          history.replaceState(null, '', u);
        }
      },
    }, label);
    return b;
  }

  function renderControls() {
    setKids(controls, 
      h('span', { class: 'mini' }, '线路'),
      h('div', { class: 'seg' }, segButton('line', 'short', '短线 512'), segButton('line', 'long', '长线 65536')),
      h('span', {}, ' '),
      h('span', { class: 'mini' }, '货单'),
      h('div', { class: 'seg' }, segButton('variant', 'base', '未改单'), segButton('variant', 'mod', '改单后')),
      h('div', { class: 'spacer' }),
      h('button', { class: 'ghost', onclick: () => jumpTo(stats.earliestPeak) }, '↦ 定位峰值站'),
      stats.firstOver >= 0
        ? h('button', { class: 'ghost', onclick: () => jumpTo(stats.firstOver) }, '↦ 定位首超站')
        : null,
    );
  }

  function renderHeader() {
    setKids(header, 
      h('h1', {}, '沿途装载图'),
      h('p', { class: 'sub' },
        `${LINES[line].name} · ${VARIANTS[variant].name} · 逐站离站载量（每站先卸再装，只看离站数）`),
    );
  }

  function renderSummary() {
    const cells = [
      ['全程峰值', `${fmt(stats.peak)} 件`, '峰值并列取最早站'],
      ['最早峰站', stats.earliestPeak < 0 ? '—' : `站 ${fmt(stats.earliestPeak)}`, '并列时最早者'],
      [stats.passable ? '超载' : '首个超载站',
        stats.passable ? '全程可走' : `站 ${fmt(stats.firstOver)}`,
        stats.passable ? `峰 ${fmt(stats.peak)} ≤ 载额 ${cap}` : `> 载额 ${cap}`],
    ];
    setKids(summary, ...cells.map(([k, v, note]) =>
      h('div', { class: 'card tight stat' },
        h('span', { class: 'k' }, k),
        h('span', { class: 'v', style: stats.passable && k === '超载' ? 'color:var(--green)' : (k === '首个超载站' ? 'color:var(--danger)' : '') }, v),
        h('span', { class: 'mini' }, note)))
    );
  }

  let buckets = null;
  function computeBuckets(width) {
    const n = Math.min(width || 900, stations);
    const bs = Math.max(1, Math.ceil(stations / n));
    const out = [];
    for (let b = 0; b < stations; b += bs) {
      const end = Math.min(stations, b + bs);
      let mx = 0;
      let firstOver = -1;
      for (let s = b; s < end; s++) {
        const v = loads[s];
        if (v > mx) mx = v;
        if (firstOver < 0 && v > cap) firstOver = s;
      }
      out.push({ s0: b, s1: end, mx, firstOver });
    }
    buckets = { list: out, bs };
    return buckets;
  }

  function draw() {
    if (destroyed || !loads) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = canvas.clientWidth || 900;
    const cssH = canvas.clientHeight || 300;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const pad = { l: 42, r: 12, t: 14, b: 22 };
    const plotW = cssW - pad.l - pad.r;
    const plotH = cssH - pad.t - pad.b;
    const bk = computeBuckets(Math.ceil(plotW));
    const maxVal = Math.max(cap + 2, stats.peak, 1);
    const y = (v) => pad.t + plotH - (v / maxVal) * plotH;
    const bw = plotW / bk.list.length;

    // 网格 + 载额线
    ctx.strokeStyle = '#e7dac2';
    ctx.fillStyle = '#8a7860';
    ctx.font = '10px ui-monospace, monospace';
    ctx.lineWidth = 1;
    for (let g = 0; g <= maxVal; g += Math.max(2, Math.ceil(maxVal / 5))) {
      const yy = y(g);
      ctx.beginPath(); ctx.moveTo(pad.l, yy); ctx.lineTo(cssW - pad.r, yy); ctx.stroke();
      ctx.fillText(String(g), 6, yy + 3);
    }
    // 载额线
    ctx.strokeStyle = '#c69a3f';
    ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.moveTo(pad.l, y(cap)); ctx.lineTo(cssW - pad.r, y(cap)); ctx.stroke();
    ctx.setLineDash([]);

    // 柱形
    for (let i = 0; i < bk.list.length; i++) {
      const cell = bk.list[i];
      if (cell.mx <= 0) continue;
      const x = pad.l + i * bw;
      const over = cell.mx > cap;
      const grad = ctx.createLinearGradient(0, y(cell.mx), 0, y(0));
      if (over) { grad.addColorStop(0, '#c14b3a'); grad.addColorStop(1, '#e7a08f'); }
      else { grad.addColorStop(0, '#6f9c7a'); grad.addColorStop(1, '#bcd6c3'); }
      ctx.fillStyle = grad;
      const top = y(cell.mx);
      ctx.fillRect(x, top, Math.max(1, bw - 0.6), y(0) - top);
    }

    // 峰值 / 首超标线
    const xOf = (s) => pad.l + (s / stations) * plotW;
    if (stats.earliestPeak >= 0) {
      ctx.strokeStyle = '#7a2e3a';
      ctx.lineWidth = 1.5;
      const x = xOf(stats.earliestPeak);
      ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, pad.t + plotH); ctx.stroke();
      ctx.fillStyle = '#7a2e3a';
      ctx.fillText('峰', x - 5, pad.t - 2);
    }
    if (stats.firstOver >= 0) {
      ctx.strokeStyle = '#a8322b';
      ctx.setLineDash([3, 3]);
      const x = xOf(stats.firstOver);
      ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, pad.t + plotH); ctx.stroke();
      ctx.setLineDash([]);
    }
    // 选中站
    if (inspectStation != null) {
      const x = xOf(inspectStation);
      ctx.strokeStyle = '#2b2118';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, pad.t + plotH); ctx.stroke();
      ctx.fillStyle = '#2b2118';
      ctx.fillRect(x - 2, pad.t + plotH - 6, 4, 4);
    }

    // x 轴
    ctx.fillStyle = '#8a7860';
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillText('0', pad.l, cssH - 6);
    const midS = Math.floor(stations / 2);
    ctx.fillText(String(fmt(midS)), xOf(midS) - 14, cssH - 6);
    ctx.fillText(String(fmt(stations - 1)), cssW - pad.r - 30, cssH - 6);

    setKids(legend, 
      h('span', {}, h('i', { style: 'background:#6f9c7a' }), '离站载量'),
      h('span', {}, h('i', { style: 'background:#c14b3a' }), '超载（> 载额）'),
      h('span', {}, h('i', { style: 'background:#c69a3f;height:2px' }), `载额 ${cap}`),
      h('span', {}, h('i', { style: 'background:#7a2e3a;width:2px;height:12px' }), `峰站 ${fmt(stats.earliestPeak)}`),
      stats.firstOver >= 0
        ? h('span', {}, h('i', { style: 'background:#a8322b;width:2px;height:12px' }), `首超 ${fmt(stats.firstOver)}`)
        : null,
      h('span', { class: 'mini' }, `每格 ≈ ${fmt(bk.bs)} 站`),
    );
  }

  function stationFromEvent(e) {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const pad = 42;
    const plotW = rect.width - pad - 12;
    const frac = Math.max(0, Math.min(0.999999, (x - pad) / plotW));
    return Math.min(stations - 1, Math.floor(frac * stations));
  }

  function jumpTo(s) {
    if (destroyed || s == null || s < 0) return;
    inspectStation = s;
    renderInspector();
    draw();
  }

  function renderInspector() {
    const s = inspectStation == null ? 0 : inspectStation;
    const d = stationDetail(line, variant, s);
    const prev = s > 0 ? loads[s - 1] : 0;
    const status = d.departing > cap ? ['bad', '超载'] : (d.departing === cap ? ['warn', '刚好满车'] : ['ok', '余量']);
    const li = (arr) => arr.length
      ? arr.slice(0, 60).map((o) => h('div', { class: 'li' },
          h('span', { class: 'mono' }, `#${o.i} ${fmt(o.S)}→${o.E === LONG_STATIONS ? '65536(卸)' : fmt(o.E)}`),
          h('span', { class: 'tag-q' }, `+${o.Q}`)))
      : [h('div', { class: 'li muted' }, '—')];

    setKids(inspectHead, 
      h('h2', { style: 'margin:0' }, `站 ${fmt(s)} 明细`),
      h('div', { class: 'row' },
        h('label', { class: 'mini' }, '跳到站 '),
        h('input', {
          type: 'number', min: 0, max: stations - 1, value: s,
          onchange: (e) => {
            let v = parseInt(e.target.value, 10);
            if (Number.isNaN(v)) return;
            v = Math.max(0, Math.min(stations - 1, v));
            jumpTo(v);
          },
        }),
        h('span', { class: `pill ${status[0]}` }, status[1]),
      ),
    );

    setKids(inspector, 
      h('div', { class: 'card tight' },
        h('h3', {}, '离站计数'),
        h('div', { class: 'kv' }, h('span', { class: 'k' }, '到站载量'), h('b', { class: 'mono' }, fmt(prev))),
        h('div', { class: 'kv' }, h('span', { class: 'k' }, '卸下（先）'), h('b', { class: 'mono' }, `−${fmt(d.unloadQty)}`)),
        h('div', { class: 'kv' }, h('span', { class: 'k' }, '装上（后）'), h('b', { class: 'mono' }, `+${fmt(d.loadQty)}`)),
        h('div', { class: 'kv', style: 'margin-top:6px;border-top:1px solid var(--line-soft);padding-top:6px' },
          h('span', { class: 'k' }, '离站载量'), h('b', { class: 'mono', style: 'font-size:18px' }, fmt(d.departing))),
        h('div', { class: 'mini', style: 'margin-top:4px' },
          `${fmt(prev)} − ${fmt(d.unloadQty)} + ${fmt(d.loadQty)} = ${fmt(d.departing)} · 载额 ${cap}`),
        h('div', { class: 'mini' }, `同站起讫（不上车）：${d.sameStation.length} 单`),
      ),
      h('div', { class: 'card tight' },
        h('h3', {}, `卸下 · ${d.unload.length} 单`),
        h('div', { class: 'list' }, ...li(d.unload))),
      h('div', { class: 'card tight' },
        h('h3', {}, `装上 · ${d.load.length} 单`),
        h('div', { class: 'list' }, ...li(d.load))),
    );
  }

  // 事件：悬停 / 点击选站
  const onMove = (e) => { if (destroyed) return; inspectStation = stationFromEvent(e); renderInspector(); draw(); };
  const onClick = (e) => { if (destroyed) return; inspectStation = stationFromEvent(e); renderInspector(); draw(); };
  listen(canvas, 'mousemove', onMove);
  listen(canvas, 'click', onClick);
  canvas.setAttribute('tabindex', '0');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '沿途离站载量图；用左右方向键逐站查看明细');
  const onKey = (e) => {
    if (destroyed) return;
    const step = e.shiftKey ? Math.max(1, Math.floor(stations / 64)) : 1;
    let s = inspectStation == null ? (stats.earliestPeak >= 0 ? stats.earliestPeak : 0) : inspectStation;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') s = Math.min(stations - 1, s + step);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') s = Math.max(0, s - step);
    else if (e.key === 'Home') s = 0;
    else if (e.key === 'End') s = stations - 1;
    else return;
    e.preventDefault();
    jumpTo(s);
  };
  listen(canvas, 'keydown', onKey);
  let raf = 0;
  let destroyed = false;
  const schedule = (fn) => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { if (!destroyed) fn(); });
  };
  const onResize = () => schedule(() => { renderInspector(); draw(); });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
  if (ro) { ro.observe(canvas); cleanups.push(() => ro.disconnect()); }
  else listen(window, 'resize', onResize);

  loadData();
  renderControls();
  renderHeader();
  renderSummary();
  renderInspector();
  schedule(() => { renderInspector(); draw(); });

  return {
    el: root,
    unmount() {
      destroyed = true;
      cancelAnimationFrame(raf);
      for (const fn of cleanups) fn();
      cleanups.length = 0;
      // 释放画布与大数据引用
      canvas.width = 0;
      canvas.height = 0;
      loads = null;
      buckets = null;
      stats = null;
      root.replaceChildren();
    },
  };
}

// ---------------------------------------------------------------------------
// 视图三：领笺窗口（派车处 · 检修 · 领笺）
// ---------------------------------------------------------------------------
function viewTickets(q) {
  const registrations = []; // 领笺簿
  let seq = 0;
  const vehicles = {
    jia: { key: 'jia', name: '甲车', available: false, status: '停运（当日检修）' },
    yi: { key: 'yi', name: '乙车', available: true, status: '可出车' },
  };
  const audit = []; // 判定流水

  // 领笺判定：载额合法 + 当日可出
  //   超载 → 不领笺（reason 超载，优先）
  //   否则若检修停运 → 不领笺（reason 检修）；「调回载额以内也要受当天检修限制」
  function evaluate(vehicleKey, line, variant) {
    const v = vehicles[vehicleKey];
    const st = statsFor(line, variant);
    if (!st.passable) {
      return { ok: false, reason: '超载', detail: `首个超载站 ${st.firstOver}，峰值 ${st.peak} > 载额 ${LINES[line].cap}`, stats: st };
    }
    if (!v.available) {
      return { ok: false, reason: '检修', detail: `${v.name}${v.status}，即使回到载额以内也不得领笺`, stats: st };
    }
    return { ok: true, reason: '准予', detail: `峰值 ${st.peak} ≤ 载额 ${LINES[line].cap}，${v.name}${v.status}`, stats: st };
  }

  // 领笺：成功则登记一张票笺，快照「当时峰值 + 最早峰站」
  function issue(vehicleKey, line, variant) {
    const ev = evaluate(vehicleKey, line, variant);
    const rec = {
      seq: ev.ok ? ++seq : null,
      vehicle: vehicleKey,
      line, variant,
      time: new Date().toISOString(),
      verdict: ev.ok ? '准予' : '拒发',
      reason: ev.reason,
      detail: ev.detail,
      peak: ev.stats.peak,
      earliestPeak: ev.stats.earliestPeak,
      firstOver: ev.stats.firstOver,
    };
    audit.push(rec);
    if (ev.ok) registrations.push(rec);
    return rec;
  }

  // 预设流程：先两车办未改单路线，再穿插查改单后结果
  function runScenario() {
    registrations.length = 0;
    audit.length = 0;
    seq = 0;
    const out = [];
    // ① 未改单路线，两车各办一次
    out.push(issue('jia', 'long', 'base')); // 甲：检修 → 拒（载额本可走）
    out.push(issue('yi', 'long', 'base'));  // 乙：准予，旧笺快照 12 @ 32
    // ② 穿插：改单后的结果
    out.push(issue('jia', 'long', 'mod'));  // 甲：超载 → 拒
    out.push(issue('yi', 'long', 'mod'));   // 乙：超载 → 拒
    // ③ 再回看旧笺：仍留当时快照
    out.push(issue('yi', 'long', 'base'));  // 乙：仍可领（未改单路线），新笺
    return out;
  }

  // ------------- 现场记录：改旧单 + 领新笺 穿插，两种计法同步 -------------
  const live = new LiveRecord(ordersFor('long', 'base'), LONG_STATIONS, CAPACITY, 512);
  const liveLog = [];

  function liveSetOrder(target, E, Q) {
    const before = live.orders[target];
    const nw = live.setOrder(target, E, Q);
    liveLog.push({ op: '改旧单', target, before: { S: before.S, E: before.E, Q: before.Q }, after: { ...nw } });
    renderLive();
  }
  function liveAddOrder(S, E, Q) {
    const nw = live.addOrder({ S, E, Q });
    liveLog.push({ op: '领新笺', target: nw.i, after: { ...nw } });
    renderLive();
  }

  // ------------- DOM -------------
  const root = h('div', {});
  const head = h('div', {},
    h('h1', {}, '领笺窗口'),
    h('p', { class: 'sub' }, '派车处另管检修。试办日甲车停运、乙车可出。超载不得领笺；即便调回载额以内，也受当天检修限制。旧笺保留当时峰值与最早峰站，改路线不改原单。'),
  );

  const vehiclesRow = h('div', { class: 'vehicles' });
  const scenarioCard = h('div', { class: 'card', style: 'margin-top:16px' });
  const registrationsCard = h('div', { class: 'card', style: 'margin-top:16px' });
  const auditCard = h('div', { class: 'card', style: 'margin-top:16px' });
  const liveCard = h('div', { class: 'card', style: 'margin-top:16px' });
  const perfCard = h('div', { class: 'card', style: 'margin-top:16px' });

  function renderVehicles() {
    const card = (v) => h('div', { class: 'vehicle ' + (v.available ? '' : 'stopped') },
      h('h2', {}, v.name,
        h('span', { class: 'badge ' + (v.available ? 'avail' : 'stop') }, v.available ? '可出车' : '停运'),
        h('span', { class: 'mini', style: 'font-weight:400' }, v.status)),
      h('div', { class: 'mini', style: 'margin-bottom:8px' }, '对未改单 / 改单后路线申请领笺：'),
      h('div', { class: 'row' },
        ['base', 'mod'].map((vr) =>
          ['long', 'short'].map((ln) =>
            h('button', {
              class: (vr === 'base' && ln === 'long') ? 'primary' : '',
              onclick: () => { const r = issue(v.key, ln, vr); renderAll(); flashAudit(r); },
            }, `${LINES[ln].name}·${VARIANTS[vr].name} 领笺`))),
      ),
    );
    setKids(vehiclesRow, card(vehicles.jia), card(vehicles.yi));
  }

  function verdictPill(r) {
    if (r.verdict === '准予') return h('span', { class: 'pill ok' }, '准予');
    return h('span', { class: 'pill bad' }, '拒发 · ' + r.reason);
  }

  function renderScenario() {
    setKids(scenarioCard, 
      h('div', { class: 'row between' },
        h('h2', { style: 'margin:0' }, '预设试办流程'),
        h('div', { class: 'row' },
          h('button', { class: 'primary', onclick: () => { runScenario(); renderAll(); } }, '▶ 预演试办日流程'),
          h('button', { class: 'ghost', onclick: () => { registrations.length = 0; audit.length = 0; seq = 0; renderAll(); } }, '清空领笺簿'),
        )),
      h('p', { class: 'mini', style: 'margin:8px 0 10px' },
        '顺序：甲·未改单 → 乙·未改单 → 甲·改单后 → 乙·改单后 → 乙·再领未改单（旧笺快照不变）。'),
      h('div', { class: 'log' }, ...audit.map((r, i) =>
        h('div', { class: 'ln ' + (r.verdict === '准予' ? 'ok' : 'bad') },
          `${String(i + 1).padStart(2, '0')}. ${vehicles[r.vehicle].name} · ${LINES[r.line].name}/${VARIANTS[r.variant].name} → `
          + `${r.verdict}${r.reason !== '准予' ? '（' + r.reason + '）' : ''} · 峰 ${r.peak}@${r.earliestPeak}`
          + (r.firstOver >= 0 ? ` · 首超 ${r.firstOver}` : ' · 全程可走'))),
      ),
    );
  }

  function renderRegistrations() {
    const rows = registrations.length
      ? registrations.map((r) => h('tr', {},
          h('td', { class: 'num' }, '#' + r.seq),
          h('td', {}, vehicles[r.vehicle].name),
          h('td', {}, `${LINES[r.line].name} · ${VARIANTS[r.variant].name}`),
          h('td', { class: 'num' }, fmt(r.peak)),
          h('td', { class: 'num' }, fmt(r.earliestPeak)),
          h('td', {}, r.firstOver >= 0 ? h('span', { class: 'pill bad' }, '首超 ' + fmt(r.firstOver)) : h('span', { class: 'pill ok' }, '全程可走')),
        ))
      : [h('tr', {}, h('td', { colspan: 6, class: 'muted' }, '暂无领笺。先预演流程或按车申请。'))];
    setKids(registrationsCard, 
      h('div', { class: 'row between', style: 'margin-bottom:8px' },
        h('h2', { style: 'margin:0' }, '领笺簿'),
        h('span', { class: 'pill neutral' }, `${registrations.length} 张`),
      ),
      h('table', {},
        h('thead', {}, h('tr', {},
          h('th', {}, '笺号'), h('th', {}, '车'), h('th', {}, '路线/货单'),
          h('th', { class: 'num' }, '当时峰值'), h('th', { class: 'num' }, '最早峰站'), h('th', {}, '判定'))),
        h('tbody', {}, ...rows)),
      h('p', { class: 'mini', style: 'margin:8px 0 0' }, '旧笺一经登记即锁存领笺时的峰值与最早峰站；后续改单不再回写原单与旧笺。'),
    );
  }

  function renderAudit() {
    setKids(auditCard, 
      h('h2', { style: 'margin:0 0 8px' }, '判定流水（含拒发）'),
      h('div', { class: 'log' }, ...(audit.length ? audit.map((r, i) =>
        h('div', { class: 'ln ' + (r.verdict === '准予' ? 'ok' : 'bad') },
          `${String(i + 1).padStart(2, '0')}. ${vehicles[r.vehicle].name} · ${LINES[r.line].name}/${VARIANTS[r.variant].name} → ${r.verdict}（${r.reason}） · ${r.detail}`))
        : [h('div', { class: 'ln muted' }, '—')])),
    );
  }

  // 现场记录面板
  const liveStatsEl = h('div', { class: 'reconcile' });
  const liveLogEl = h('div', { class: 'log small' });
  function renderLive() {
    const seg = live.seg.stats();
    const blk = live.blk.stats();
    const rc = live.reconcile();
    const same = seg.peak === blk.peak && seg.earliestPeak === blk.earliestPeak && seg.firstOver === blk.firstOver;
    setKids(liveStatsEl, 
      h('div', { class: 'stat' }, h('span', { class: 'k' }, '分层汇总 峰值'), h('span', { class: 'v small' }, `${seg.peak} @ ${seg.earliestPeak}`)),
      h('div', { class: 'stat' }, h('span', { class: 'k' }, '分组建账 峰值'), h('span', { class: 'v small' }, `${blk.peak} @ ${blk.earliestPeak}`)),
      h('div', { class: 'stat' }, h('span', { class: 'k' }, '首超（两法）'), h('span', { class: 'v small' }, `${seg.firstOver} / ${blk.firstOver}`)),
      h('span', { class: 'pill ' + (same && rc.match ? 'ok' : 'bad') }, same && rc.match ? '两法一致 · 对账通过' : '不一致'),
    );
    setKids(liveLogEl, ...(liveLog.length ? liveLog.slice(-40).map((e) =>
      h('div', { class: 'ln' }, `${e.op} #${e.target} → ${e.after.S}–${e.after.E ?? e.after.E}/${e.after.Q}`))
      : [h('div', { class: 'ln muted' }, '演示：改旧单与领新笺穿插，两种计法同步跟账。')]));
  }

  function renderLiveCard() {
    setKids(liveCard, 
      h('h2', { style: 'margin:0 0 8px' }, '现场记录 · 改旧单与领新笺穿插'),
      h('p', { class: 'mini', style: 'margin:0 0 10px' },
        '同一份记录同时喂给「分层汇总（线段树）」与「分组建账（区块）」：改旧单 = 差量更新，领新笺 = 追加。三项统计两法须一致。'),
      liveStatsEl,
      h('div', { class: 'row', style: 'margin:10px 0' },
        h('span', { class: 'mini' }, '改旧单 #'),
        h('input', { type: 'number', min: 0, max: LONG_ORDERS - 1, value: 0, id: 'lt' }),
        h('span', { class: 'mini' }, '到站'),
        h('input', { type: 'number', min: 0, max: LONG_STATIONS, value: 200, id: 'le' }),
        h('span', { class: 'mini' }, '件数'),
        h('input', { type: 'number', min: 0, max: 99, value: 5, id: 'lq' }),
        h('button', {
          onclick: () => {
            const t = parseInt(document.getElementById('lt').value, 10);
            const E = parseInt(document.getElementById('le').value, 10);
            const Q = parseInt(document.getElementById('lq').value, 10);
            if ([t, E, Q].some(Number.isNaN) || t < 0 || t >= LONG_ORDERS) return;
            liveSetOrder(t, E, Q);
          },
        }, '改旧单'),
      ),
      h('div', { class: 'row', style: 'margin:0 0 10px' },
        h('span', { class: 'mini' }, '领新笺 起'),
        h('input', { type: 'number', min: 0, max: LONG_STATIONS - 1, value: 100, id: 'as' }),
        h('span', { class: 'mini' }, '到'),
        h('input', { type: 'number', min: 0, max: LONG_STATIONS, value: 160, id: 'ae' }),
        h('span', { class: 'mini' }, '件'),
        h('input', { type: 'number', min: 0, max: 99, value: 4, id: 'aq' }),
        h('button', {
          onclick: () => {
            const S = parseInt(document.getElementById('as').value, 10);
            const E = parseInt(document.getElementById('ae').value, 10);
            const Q = parseInt(document.getElementById('aq').value, 10);
            if ([S, E, Q].some(Number.isNaN)) return;
            liveAddOrder(S, E, Q);
          },
        }, '领新笺'),
        h('button', { class: 'ghost', onclick: () => { live.orders.forEach((o, i) => live.setOrder(i, o.E, o.Q)); } }, '重算'),
        h('button', { class: 'ghost', onclick: () => { live.orders.slice().forEach((o) => live.setOrder(o.i, o.E, o.Q)); renderLive(); } }, '对账'),
      ),
      h('div', { class: 'mini' }, '最近改动：'),
      liveLogEl,
    );
  }

  // 改单簿预演 + 计时
  let perfResultEl = null;
  function doPerf(resultEl) {
    const target = resultEl || perfResultEl;
    const r = measureModBook(makeLongBase(), LONG_STATIONS, CAPACITY, 512, 3);
    const last = r.last.steps[r.last.steps.length - 1];
    const ok = r.median <= 12;
    const consistent = last.peak === last.bPeak && last.earliestPeak === last.bEarliest && last.firstOver === last.bFirst;
    if (target) {
      setKids(target,
        h('div', { class: 'row', style: 'margin-top:6px' },
          h('span', { class: 'pill ' + (ok ? 'ok' : 'bad') }, `中位数 ${r.median.toFixed(2)} ms`),
          h('span', { class: 'mini' }, `三测：${r.times.map((t) => t.toFixed(2)).join(' / ')} ms`),
        ),
        h('div', { class: 'mini', style: 'margin-top:4px' },
          `末笔三项：峰值 ${last.peak} · 最早峰站 ${last.earliestPeak} · 首超站 ${last.firstOver}（两法一致 ${consistent}）`),
      );
    }
    const out = { median: r.median, times: r.times, last, consistent, underBudget: ok };
    window.__lastPerf = out;
    return out;
  }

  function renderPerfCard() {
    const result = h('div', { class: 'mini' });
    perfResultEl = result;
    setKids(perfCard,
      h('h2', { style: 'margin:0 0 8px' }, '改单簿预演与计时'),
      h('p', { class: 'mini', style: 'margin:0 0 10px' },
        `重置初始货单后测 3 遍取中位数。每笔从改托运开始，到峰值/最早峰站/首超站三项备好为止；384 笔累计须 ≤ 12 ms（领笺往返单计）。`),
      h('div', { class: 'row' },
        h('button', { class: 'primary', onclick: () => {
          result.textContent = '预演中…';
          setTimeout(() => doPerf(result), 30);
        } }, '▶ 预演并计时'),
      ),
      result,
    );
    // 预热一次，避免首次计时被 JIT 影响
    setTimeout(() => { try { measureModBook(makeLongBase(), LONG_STATIONS, CAPACITY, 512, 1); } catch (_) {} }, 0);
  }

  function renderAll() {
    renderVehicles();
    renderScenario();
    renderRegistrations();
    renderAudit();
    renderLiveCard();
    renderPerfCard();
    renderLive();
  }

  function flashAudit(r) {
    // 简单反馈：滚动到流水
    auditCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  root.append(topbar('/tickets'), head, vehiclesRow, scenarioCard, registrationsCard, auditCard, liveCard, perfCard,
    h('div', { class: 'foot' }, h('span', {}, '超载不得领笺 · 检修限制优先于载额'), h('span', { class: 'mono' }, 'v' + VERSION)));
  renderAll();

  // 对外测试接口
  const api = {
    evaluate,
    issue: (v, l, vr) => { const r = issue(v, l, vr); renderAll(); return r; },
    runScenario: () => { const out = runScenario(); renderAll(); return out; },
    performBook: () => doPerf(),
    getTickets: () => registrations.map((r) => ({ ...r })),
    getAudit: () => audit.map((r) => ({ ...r })),
    vehicles,
    live: {
      setOrder: liveSetOrder, addOrder: liveAddOrder,
      reconcile: () => live.reconcile(),
      segStats: () => live.seg.stats(), blkStats: () => live.blk.stats(),
      orderCount: () => live.orders.length,
    },
    version: VERSION,
  };

  return {
    el: root,
    unmount() { root.replaceChildren(); },
    api,
  };
}

// ---------------------------------------------------------------------------
// 路由
// ---------------------------------------------------------------------------
let currentView = null;
function render() {
  const { path, q } = parseRoute();
  if (currentView && currentView.unmount) {
    try { currentView.unmount(); } catch (_) {}
  }
  APP.querySelectorAll('.topbar, .foot').forEach(() => {}); // noop
  let view;
  if (path === '/diagram') view = viewDiagram(q);
  else if (path === '/tickets') view = viewTickets(q);
  else view = viewCatalog();
  currentView = view;
  APP.replaceChildren(view.el);
  window.__route = path;
  if (view.api) window.__ticketsApi = view.api;
  else if (path !== '/tickets') window.__ticketsApi = null;
}

window.addEventListener('hashchange', render);
render();

// 全局只读测试面（引擎与数据）
window.__app = {
  version: VERSION,
  route: () => window.__route,
  statsFor, loadsFor, ordersFor, stationDetail,
  engine: {
    makeLongBase, applyMods, bruteStats, modResult, SegmentTree, BlockIndex,
    applyOrderDelta, bruteLoads, constants: { SHORT_STATIONS, LONG_STATIONS, LONG_ORDERS, CAPACITY, MOD_COUNT },
  },
  navigate: (href) => { location.hash = href; },
  measureModBook,
};
